import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import { pool } from './db.js';
import { readUser, requireJson, apiLimiter, HttpError } from './middleware.js';
import authRoutes from './routes/auth.js';
import catalogRoutes from './routes/catalog.js';
import orderRoutes from './routes/orders.js';

for (const key of ['DATABASE_URL', 'JWT_SECRET', 'MULTICARD_APP_ID', 'MULTICARD_SECRET', 'MULTICARD_STORE_ID']) {
  if (!process.env[key]) throw new Error(`Missing environment variable ${key} (see .env.example)`);
}
// Production sends real email through Mailtrap: without a token nobody could receive their code
if (process.env.NODE_ENV === 'production' && !process.env.MAILTRAP_TOKEN) {
  throw new Error('Missing environment variable MAILTRAP_TOKEN (required in production, see .env.example)');
}

export const app = express();
const publicDir = fileURLToPath(new URL('../public/', import.meta.url));
const vendorDir = fileURLToPath(new URL('../node_modules/', import.meta.url));

// Behind nginx: trust X-Forwarded-* so req.ip is the real client (rate limits, Multicard IP check)
app.set('trust proxy', 1);

// Security headers. CSP: scripts/styles only from our own site, images also as data: (QR codes).
// One exception: Cloudflare (our proxy) adds its Web Analytics beacon to every page.
const csp = {
  'img-src': ["'self'", 'data:'],
  'style-src': ["'self'"],
  'script-src': ["'self'", 'https://static.cloudflareinsights.com'],
  'connect-src': ["'self'", 'https://cloudflareinsights.com'],
};
app.use(helmet({ contentSecurityPolicy: { directives: csp } }));
app.use(express.json({ limit: '10kb' }));

app.get('/', (req, res) => res.redirect('/menu/'));
// In production nginx serves the UI and only proxies /api to Node. Local/test environments serve public/ through Node.
if (process.env.NODE_ENV !== 'production') {
  app.use(express.static(publicDir, { setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }));
  app.get('/vendor/bootstrap.min.css', (req, res) => res.sendFile('bootstrap/dist/css/bootstrap.min.css', { root: vendorDir }));
}

// No CORS middleware on purpose: the frontend is on the same origin, other sites can't call the API from a browser
app.use('/api', apiLimiter, requireJson, readUser);

app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', db: 'ok' });
  } catch {
    res.status(503).json({ status: 'ok', db: 'down' });
  }
});

app.use('/api/auth', authRoutes);
app.use('/api', catalogRoutes);
app.use('/api', orderRoutes);
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// Errors -> JSON. Unexpected errors are logged and hidden from the client
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request body too large' });
  if (!(err instanceof HttpError)) console.error(err);
  const status = err instanceof HttpError ? err.status : 500;
  res.status(status).json({ error: status === 500 ? 'Internal server error' : err.message, code: err.code });
});

// Start listening only when run directly (tests import the app without opening a port)
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // Loopback only: nginx is the public entry point. Set HOST=0.0.0.0 only where a platform's router must reach the app.
  const port = process.env.PORT || 3000;
  const host = process.env.HOST || '127.0.0.1';
  app.listen(port, host, () => console.log(`Maria Coffee listening on ${host}:${port}`));
}
