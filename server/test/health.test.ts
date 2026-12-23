import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterEach, expect, test } from 'vitest';
import { createApp } from '../src/app.js';

let server: Server | undefined;
afterEach(() => server?.close());

async function get(path: string, checkDatabase: () => Promise<void>) {
  server = createApp({ checkDatabase }).listen(0);
  await new Promise((done) => server!.once('listening', done));
  const { port } = server.address() as AddressInfo;
  const response = await fetch(`http://127.0.0.1:${port}${path}`);
  return { status: response.status, body: await response.json() };
}

test('health is ok when the database answers', async () => {
  expect(await get('/api/health', async () => {})).toEqual({ status: 200, body: { status: 'ok' } });
});

test('health is 503 when the database is down', async () => {
  const down = async () => {
    throw new Error('no database');
  };
  expect(await get('/api/health', down)).toEqual({ status: 503, body: { status: 'error' } });
});

test('an unknown API path returns a JSON 404', async () => {
  expect(await get('/api/nothing', async () => {})).toEqual({ status: 404, body: { error: 'Not found' } });
});
