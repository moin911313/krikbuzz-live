import { expect, test } from 'vitest';
import type { Db } from '../src/db.js';
import { get } from './helpers.js';

const working = { query: async () => ({ rows: [] }) } as unknown as Db;
const broken = {
  query: async () => {
    throw new Error('no database');
  },
} as unknown as Db;

test('health is ok when the database answers', async () => {
  expect(await get(working, '/api/health')).toEqual({ status: 200, body: { status: 'ok' } });
});

test('health is 503 when the database is down', async () => {
  expect(await get(broken, '/api/health')).toEqual({ status: 503, body: { status: 'error' } });
});

test('an unknown API path returns a JSON 404', async () => {
  expect(await get(working, '/api/nothing')).toEqual({ status: 404, body: { error: 'Not found' } });
});
