import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import pg from 'pg';
import type { AskAboutFacts } from '../src/ask.js';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import type { Ball } from '../src/balls.js';
import { createPool, type Db } from '../src/db.js';
import type { Moderate } from '../src/moderation.js';
import { createHub } from '../src/hub.js';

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
// "moderate" is a pretend AI here, so tests are fast and need no key.
export async function startApp(
  db: Db,
  moderate: Moderate = async () => ({ allowed: true, by: 'ai' }),
  askAi: AskAboutFacts | null = null,
) {
  const server = createApp({
    db: db as pg.Pool,
    jwtSecret: testSecret,
    moderate,
    askAi,
    onChatMessage: (message) => hub.broadcast(message.matchId, { type: 'chat', message }),
  }).listen(0);
  await new Promise((done) => server.once('listening', done));
  const { port } = server.address() as AddressInfo;
  const hub = createHub(server, db);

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
  const stop = () => {
    hub.close();
    server.close();
  };
  return { call, publish: hub.publish, wsUrl: `ws://127.0.0.1:${port}/ws`, stop };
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

// A fan's phone: connects and keeps every ball it receives. It uses the
// WebSocket that is built into Node, which works like the one in a browser.
export async function connectFan(wsUrl: string, matchId: string, since?: number) {
  const query = new URLSearchParams({ matchId, ...(since !== undefined && { since: String(since) }) });
  const socket = new WebSocket(`${wsUrl}?${query}`);
  const balls: Ball[] = [];
  const arrivedAt: number[] = [];
  socket.addEventListener('message', (event) => {
    arrivedAt.push(Date.now());
    balls.push(JSON.parse(event.data));
  });
  const closed = new Promise<number>((done) =>
    socket.addEventListener('close', (event) => done(event.code)),
  );
  await new Promise((done) => {
    socket.addEventListener('open', done);
    socket.addEventListener('error', done);
  });
  return {
    arrivedAt,
    closed,
    seqs: () => balls.map((ball) => ball.seq),
    leave: () => {
      socket.close();
      return closed;
    },
  };
}
