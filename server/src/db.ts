import pg from 'pg';

// The small part of the pool that most code needs. Tests can pass a fake one.
export type Db = Pick<pg.Pool, 'query'>;

// A database on another computer is always reached with encryption. With its
// certificate (DATABASE_CA) we also check that it is really our database.
export function databaseOptions(databaseUrl: string, ca?: string): pg.PoolConfig {
  const url = new URL(databaseUrl);
  if (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return { connectionString: databaseUrl };
  url.searchParams.delete('sslmode'); // it would win over the setting below
  return { connectionString: url.toString(), ssl: ca ? { ca } : { rejectUnauthorized: false } };
}

// A pool keeps a few database connections open and shares them between requests,
// because opening a new connection every time is slow.
export function createPool(databaseUrl: string, ca?: string): pg.Pool {
  const pool = new pg.Pool({
    ...databaseOptions(databaseUrl, ca),
    // The free database allows 15 connections. During an update the old and the
    // new server run together for a moment, so each may take only half.
    max: 7,
    connectionTimeoutMillis: 5000,
  });
  // Without this, a lost idle connection would crash the whole server.
  pool.on('error', (error) => console.error('Database connection lost:', error.message));
  return pool;
}

// Runs the work completely, or not at all if anything fails.
export async function inTransaction<T>(pool: pg.Pool, work: (db: Db) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const result = await work(client);
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
