import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type pg from 'pg';
import { createApp } from '../src/app.js';
import { databaseOptions } from '../src/db.js';

let folder: string;
let server: ReturnType<ReturnType<typeof createApp>['listen']>;
let site: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), 'krik-web-'));
  await mkdir(path.join(folder, 'assets'));
  await writeFile(path.join(folder, 'index.html'), '<h1>Krikbuzz</h1>');
  await writeFile(path.join(folder, 'assets', 'app-abc123.js'), `// ${'x'.repeat(5000)}`);
  server = createApp({
    db: {} as pg.Pool, jwtSecret: 'x'.repeat(32), askAi: null,
    moderate: async () => ({ allowed: true, by: 'ai' }), onChatMessage: () => {}, websiteFolder: folder,
  }).listen(0);
  await new Promise((done) => server.once('listening', done));
  site = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(async () => {
  server.close();
  await rm(folder, { recursive: true });
});

test('the page is always checked for a new version, its files are kept', async () => {
  const page = await fetch(site);
  expect(await page.text()).toContain('Krikbuzz');
  expect(page.headers.get('cache-control')).toBe('no-cache');
  const script = await fetch(`${site}/assets/app-abc123.js`);
  expect(script.headers.get('cache-control')).toContain('immutable');
  expect(script.headers.get('content-encoding')).toBe('gzip');
});

test('unknown addresses are 404, and the API still answers JSON', async () => {
  expect((await fetch(`${site}/nothing`)).status).toBe(404);
  const api = await fetch(`${site}/api/nothing`);
  expect(api.status).toBe(404);
  expect(await api.json()).toEqual({ error: 'Not found' });
  expect((await fetch(`${site}/..%2f..%2f.env`)).status).not.toBe(200);
});

test('a database on the internet is always reached with encryption', () => {
  expect(databaseOptions('postgres://a:b@127.0.0.1:5433/x').ssl).toBeUndefined();
  const remote = databaseOptions('postgres://a:b@db.example.com:5432/x?sslmode=disable');
  expect(remote.ssl).toEqual({ rejectUnauthorized: false });
  expect(remote.connectionString).not.toContain('sslmode'); // it would switch our setting off
  expect(databaseOptions('postgres://a:b@db.example.com/x', 'CERT').ssl).toEqual({ ca: 'CERT' });
});
