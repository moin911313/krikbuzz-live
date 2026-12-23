import pg from 'pg';

// The small part of the pool that most code needs. Tests can pass a fake one.
export type Db = Pick<pg.Pool, 'query'>;

// A pool keeps a few database connections open and shares them between requests,
// because opening a new connection every time is slow.
export function createPool(databaseUrl: string): pg.Pool {
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    max: 10,
    connectionTimeoutMillis: 3000,
  });
  // Without this, a lost idle connection would crash the whole server.
  pool.on('error', (error) => console.error('Database connection lost:', error.message));
  return pool;
}
