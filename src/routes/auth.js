// Register (email code) and log in. The JWT is returned in the body; the browser keeps it in localStorage.
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { z } from 'zod';
import { pool } from '../db.js';
import { HttpError, validate, signToken, authLimiter } from '../middleware.js';
import { sendMail, otpEmail } from '../services/mail.js';

const router = Router();
router.use(authLimiter);

const email = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email'));
const password = z.string().min(8, 'Password must be at least 8 characters').max(72);
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser', 12);

// Codes are stored as HMAC hashes, like passwords: a database leak doesn't reveal them
const hashCode = (code) => crypto.createHmac('sha256', process.env.JWT_SECRET).update(code).digest('hex');

async function sendCode(user) {
  // DEV_FIXED_OTP: testing without real email (every code = that value). Never honoured in production.
  const fixed = process.env.NODE_ENV !== 'production' && process.env.DEV_FIXED_OTP;
  const code = fixed || String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  await pool.query(`UPDATE email_otps SET used_at = now() WHERE user_id = $1 AND used_at IS NULL`, [user.id]);
  await pool.query(
    `INSERT INTO email_otps (user_id, purpose, code_hash, expires_at) VALUES ($1, 'verify_email', $2, now() + interval '10 minutes')`,
    [user.id, hashCode(code)],
  );
  await sendMail({ to: user.email, ...otpEmail(code) });
}

const loggedIn = (user) => ({
  token: signToken(user),
  user: { id: user.id, fullName: user.full_name, email: user.email, role: user.role },
});

router.post('/register', validate(z.object({ fullName: z.string().trim().min(2).max(100), email, password })), async (req, res) => {
  const { fullName, email, password } = req.body;
  // New account, or replace one that never verified its email
  const { rows } = await pool.query(
    `INSERT INTO users (full_name, email, password_hash) VALUES ($1, $2, $3)
     ON CONFLICT (email) DO UPDATE SET full_name = EXCLUDED.full_name, password_hash = EXCLUDED.password_hash
       WHERE users.email_verified_at IS NULL
     RETURNING *`,
    [fullName, email, await bcrypt.hash(password, 12)],
  );
  if (!rows[0]) throw new HttpError(409, 'An account with this email already exists');
  await sendCode(rows[0]);
  res.status(201).json({ message: 'We sent a 6-digit code to your email' });
});

router.post('/verify-email', validate(z.object({ email, code: z.string().regex(/^\d{6}$/, 'Code must be 6 digits') })), async (req, res) => {
  const { rows } = await pool.query(
    `SELECT u.*, o.id AS otp_id, o.code_hash, o.attempts FROM users u
     JOIN email_otps o ON o.user_id = u.id AND o.used_at IS NULL AND o.expires_at > now()
     WHERE u.email = $1 ORDER BY o.created_at DESC LIMIT 1`,
    [req.body.email],
  );
  const user = rows[0];
  // 5 wrong attempts kill the code (stops guessing all 1 000 000 combinations)
  if (!user || user.attempts >= 5 || user.code_hash !== hashCode(req.body.code)) {
    if (user) await pool.query(`UPDATE email_otps SET attempts = attempts + 1 WHERE id = $1`, [user.otp_id]);
    throw new HttpError(400, 'Invalid or expired code');
  }
  await pool.query(`UPDATE email_otps SET used_at = now() WHERE id = $1`, [user.otp_id]);
  await pool.query(`UPDATE users SET email_verified_at = now() WHERE id = $1`, [user.id]);
  res.json(loggedIn(user));
});

router.post('/login', validate(z.object({ email, password: z.string().min(1).max(72) })), async (req, res) => {
  const { rows } = await pool.query(`SELECT * FROM users WHERE email = $1`, [req.body.email]);
  const user = rows[0];
  // Compare even for unknown emails so the response time doesn't reveal which emails exist
  const ok = await bcrypt.compare(req.body.password, user?.password_hash ?? DUMMY_HASH);
  if (!user || !ok) throw new HttpError(401, 'Wrong email or password');
  if (!user.email_verified_at) {
    await sendCode(user);
    throw new HttpError(403, 'Please verify your email: we sent a new code', 'EMAIL_NOT_VERIFIED');
  }
  res.json(loggedIn(user));
});

export default router;
