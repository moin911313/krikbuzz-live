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

export const testSecret = 'a-secret-only-for-tests-0123456789abcdef';

type Options = { method?: string; body?: unknown; token?: string };

// Starts the app on a free port. Use one app for tests that depend on memory,
// such as the login limit.
export async function startApp(db: Db) {
  const server = createApp({ db, jwtSecret: testSecret }).listen(0);
  await new Promise((done) => server.once('listening', done));
  const { port } = server.address() as AddressInfo;

  const call = async (path: string, { method, body, token }: Options = {}) => {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method: method ?? (body === undefined ? 'GET' : 'POST'),
      headers: {
        ...(body !== undefined && { 'content-type': 'application/json' }),
        ...(token && { authorization: `Bearer ${token}` }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: (await response.json()) as any };
  };
  return { call, stop: () => server.close() };
}

// For tests that need only one GET request.
export async function get(db: Db, path: string) {
  const app = await startApp(db);
  try {
    return await app.call(path);
  } finally {
    app.stop();
  }
}
