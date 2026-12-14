import pg from 'pg';

// Managed cloud Postgres requires TLS (DATABASE_SSL=true). A database on the same machine is reached over loopback.
export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true } : false,
  connectionTimeoutMillis: 5000,
});

// Without this, a dropped idle connection (DB restart, network blip) crashes the whole server.
pool.on('error', (err) => console.error('Postgres idle client error:', err.message));
