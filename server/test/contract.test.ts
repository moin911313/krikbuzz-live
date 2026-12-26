// The required contract, written the way the problem statement writes it: every
// address, what goes in, and what comes back. The other test files check the
// details. If this file passes, a client that only knows the contract works.
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { Ball } from '../src/balls.js';
import { migrate } from '../src/migrate.js';
import { bowlNextBall } from '../src/simulator.js';
import { createTestDatabase, startApp } from './helpers.js';

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let app: Awaited<ReturnType<typeof startApp>>;
let fan: string;
let admin: string;

const asha = { email: 'asha@test.dev', password: 'cricket-123', name: 'Asha' };

async function bowl(count: number) {
  const balls: Ball[] = [];
  for (let i = 0; i < count; i++) {
    const ball = (await bowlNextBall(database.pool, 'demo'))!;
    app.publish(ball);
    balls.push(ball);
  }
  return balls;
}

beforeAll(async () => {
  database = await createTestDatabase();
  await migrate(database.pool);
  app = await startApp(database.pool, async (text) => ({ allowed: !text.includes('idiot'), by: 'ai' }));
  fan = (await app.call('/api/auth/signup', { body: asha })).body.token;
  const boss = { email: 'boss@test.dev', password: 'cricket-123', name: 'Boss' };
  await app.call('/api/auth/signup', { body: boss });
  await database.pool.query(`update users set role = 'admin' where email = $1`, [boss.email]);
  admin = (await app.call('/api/auth/login', { body: boss })).body.token;
});
afterAll(async () => {
  app.stop();
  await database.remove();
});

test('GET /api/health gives exactly { status: "ok" }', async () => {
  expect(await app.call('/api/health')).toEqual({ status: 200, body: { status: 'ok' } });
});

test('signup and login give a token and the user, never the password', async () => {
  const signup = await app.call('/api/auth/signup', {
    body: { email: 'ravi@test.dev', password: 'cricket-123', name: 'Ravi' },
  });
  const login = await app.call('/api/auth/login', { body: { email: asha.email, password: asha.password } });
  for (const { status, body } of [signup, login]) {
    expect(status).toBeLessThan(300);
    expect(body).toEqual({ token: expect.any(String), user: expect.objectContaining({ role: 'fan' }) });
    expect(JSON.stringify(body)).not.toMatch(/password|argon2/i);
  }
});

test('GET /api/matches has the always-live match "demo"', async () => {
  const { status, body } = await app.call('/api/matches');
  expect(status).toBe(200);
  expect(body.matches).toContainEqual(expect.objectContaining({ id: 'demo', status: 'live' }));
});

test('GET balls?since=<seq> gives every ball after seq, in order', async () => {
  const bowled = await bowl(8);
  const since = bowled[2]!.seq;
  const { status, body } = await app.call(`/api/matches/demo/balls?since=${since}`);
  expect(status).toBe(200);
  expect(body).toEqual({ balls: bowled.slice(3) });
});

test('the WebSocket sends missed balls, then live ones, as type "ball" with a growing seq', async () => {
  const [first] = await bowl(4);
  const socket = new WebSocket(`${app.wsUrl}?matchId=demo&since=${first!.seq}`);
  const messages: any[] = [];
  socket.onmessage = ({ data }) => messages.push(JSON.parse(data));
  await new Promise((done) => (socket.onopen = done));
  await bowl(3);

  const balls = () => messages.filter((message) => message.type === 'ball');
  await expect.poll(() => balls().map((ball) => ball.seq)).toEqual([1, 2, 3, 4, 5, 6].map((n) => first!.seq + n));
  expect(balls().every((ball) => Number.isInteger(ball.seq))).toBe(true);
  socket.close();
});

test('POST predictions takes { innings, over, bucket }, once per over', async () => {
  const newest = (await bowl(1))[0]!;
  const guess = { innings: newest.innings, over: newest.over + 1, bucket: '6-10' };
  const send = () => app.call('/api/matches/demo/predictions', { token: fan, body: guess });
  expect((await send()).status).toBeLessThan(300);
  expect((await send()).status).toBe(409);
});

test('GET leaderboard is public', async () => {
  const { status, body } = await app.call('/api/matches/demo/leaderboard');
  expect(status).toBe(200);
  expect(body).toEqual({ leaderboard: expect.any(Array) });
});

test('POST chat takes { text }, and abuse gets 422', async () => {
  const say = (text: string) => app.call('/api/matches/demo/chat', { token: fan, body: { text } });
  expect((await say('What a six!')).status).toBeLessThan(300);
  expect((await say('you idiot')).status).toBe(422);
});

test('POST ask takes { question } and gives an answer', async () => {
  const { status, body } = await app.call('/api/matches/demo/ask', { body: { question: 'What is the score?' } });
  expect(status).toBe(200);
  expect(body.answer).toMatch(/\d/);
});

test('POST simulate is for admins only', async () => {
  const simulate = (token?: string) => app.call('/api/matches/demo/simulate', { method: 'POST', token });
  expect((await simulate()).status).toBe(401);
  expect((await simulate(fan)).status).toBe(403);
  expect((await simulate(admin)).status).toBe(200);
});
