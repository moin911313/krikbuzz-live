import { readdir, readFile } from 'node:fs/promises';
import type pg from 'pg';

const folder = new URL('../migrations/', import.meta.url);

// Runs every .sql file in /migrations once, in name order, and remembers which
// ones are done. A finished file must never be edited: add a new one instead.
export async function migrate(pool: pg.Pool): Promise<string[]> {
  const files = (await readdir(folder)).filter((name) => name.endsWith('.sql')).sort();
  const client = await pool.connect();
  try {
    await client.query('begin');
    // If two servers start together, the second one waits here for the first.
    await client.query(`select pg_advisory_xact_lock(hashtext('krikbuzz:migrate'))`);
    await client.query(`
      create table if not exists migrations (
        name   text primary key,
        run_at timestamptz not null default now()
      )`);

    const { rows } = await client.query<{ name: string }>('select name from migrations');
    const done = new Set(rows.map((row) => row.name));
    const pending = files.filter((name) => !done.has(name));

    for (const name of pending) {
      await client.query(await readFile(new URL(name, folder), 'utf8'));
      await client.query('insert into migrations (name) values ($1)', [name]);
    }
    await client.query('commit');
    return pending;
  } catch (error) {
    // All or nothing: a broken file leaves the database as it was.
    await client.query('rollback').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
