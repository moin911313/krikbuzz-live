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
