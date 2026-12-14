import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';

// Error with an HTTP status; the error handler in server.js turns it into JSON.
export class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// Validate req.body / req.query with a zod schema; replaces it with the parsed (clean) value.
export const validate = (schema, where = 'body') => (req, res, next) => {
  const result = schema.safeParse(req[where] ?? {});
  if (!result.success) {
    return res.status(400).json({
      error: 'Validation failed',
      details: result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
    });
  }
  req[where] = result.data;
  next();
};

export function signToken(user) {
  return jwt.sign({ sub: user.id, role: user.role, name: user.full_name }, process.env.JWT_SECRET, {
    expiresIn: '1d',
  });
}

// Reads "Authorization: Bearer <JWT>". The browser keeps the token in localStorage and adds the header itself,
// so it is never sent automatically by the browser (no CSRF). Sets req.user = { id, role, name } or leaves it undefined.
export function readUser(req, res, next) {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme === 'Bearer' && token) {
    try {
      // algorithms pinned: a token signed with another algorithm (or "none") is rejected
      const p = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
      req.user = { id: p.sub, role: p.role, name: p.name };
    } catch {
      // invalid or expired token: treated as not logged in
    }
  }
  next();
}

export function requireAuth(req, res, next) {
  if (!req.user) return next(new HttpError(401, 'Please log in'));
  next();
}

export const requireRole = (...roles) => (req, res, next) => {
  if (!req.user) return next(new HttpError(401, 'Please log in'));
  if (!roles.includes(req.user.role)) return next(new HttpError(403, 'You do not have access to this'));
  next();
};

// State-changing API calls must be JSON (consistent API, rejects form posts from other sites).
export function requireJson(req, res, next) {
  // Empty bodies (Content-Length: 0, e.g. fetch POST without body) are fine; non-empty ones must be JSON
  const hasBody = req.headers['transfer-encoding'] || Number(req.headers['content-length']) > 0;
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && hasBody && !req.is('application/json')) {
    return next(new HttpError(415, 'Content-Type must be application/json'));
  }
  next();
}

const limiter = (windowMin, limit) =>
  rateLimit({
    windowMs: windowMin * 60 * 1000,
    limit: process.env.NODE_ENV === 'test' ? 10_000 : limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many requests, please try again later' },
  });

export const authLimiter = limiter(15, 30); // login/register/OTP: 30 per 15 min per IP
export const apiLimiter = limiter(1, 300); // everything else: 300 per minute per IP
