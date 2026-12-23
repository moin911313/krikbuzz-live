import pg from 'pg';
import { config } from './config.js';

// A pool keeps a few database connections open and shares them between requests,
// because opening a new connection every time is slow.
export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  max: 10,
  connectionTimeoutMillis: 3000,
});

// Without this, a lost idle connection would crash the whole server.
pool.on('error', (error) => console.error('Database connection lost:', error.message));

export async function checkDatabase(): Promise<void> {
  await pool.query('select 1');
}
