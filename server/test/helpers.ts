import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import pg from 'pg';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { createPool, type Db } from '../src/db.js';

// Makes a new empty database for one test file and deletes it at the end, so
// tests use real Postgres but never touch the data of the running app.
export async function createTestDatabase() {
  const name = `krik_test_${randomBytes(6).toString('hex')}`;
  const admin = new pg.Client({ connectionString: config.databaseUrl });
  await admin.connect();
  await admin.query(`create database ${name}`);

  const url = new URL(config.databaseUrl);
  url.pathname = `/${name}`;
  const pool = createPool(url.toString());

  const remove = async () => {
    await pool.end();
    await admin.query(`drop database ${name}`);
    await admin.end();
  };
  return { pool, remove };
}

// Starts the app on a free port, makes one GET request, and stops the app.
export async function get(db: Db, path: string) {
  const server = createApp({ db }).listen(0);
  try {
    await new Promise((done) => server.once('listening', done));
    const { port } = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${port}${path}`);
    return { status: response.status, body: await response.json() };
  } finally {
    server.close();
  }
}
