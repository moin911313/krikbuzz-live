import { afterAll, beforeAll, expect, test } from 'vitest';
import { createAdmin } from '../src/auth.js';
import type { Ball } from '../src/balls.js';
import { createPool } from '../src/db.js';
import { migrate } from '../src/migrate.js';
import { bowlNextBall } from '../src/simulator.js';
import { createTestDatabase, startApp } from './helpers.js';

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let app: Awaited<ReturnType<typeof startApp>>;

beforeAll(async () => {
  database = await createTestDatabase();
  await migrate(database.pool);
  await createAdmin(database.pool, 'boss@test.dev', 'admin-password');
  app = await startApp(database.pool);
});
afterAll(async () => {
  app.stop();
  await database.remove();
});

// Every test gets its own match, so they cannot disturb each other.
async function addMatch(id: string, { overs = 20, status = 'live' } = {}) {
  await database.pool.query(
    `insert into matches (id, title, team_a, team_b, overs_per_innings, status)
     values ($1, $1, 'India', 'Australia', $2, $3)`,
    [id, overs, status],
  );
}
const seqs = (balls: Ball[]) => balls.map((ball) => ball.seq);
const upTo = (count: number) => Array.from({ length: count }, (_, i) => i + 1);

test('20 requests at the same moment give 20 balls with no gap and no repeat', async () => {
  await addMatch('crowd');
  await Promise.all(upTo(20).map(() => bowlNextBall(database.pool, 'crowd')));
  const { body } = await app.call('/api/matches/crowd/balls?since=0');
  expect(seqs(body.balls)).toEqual(upTo(20));
});

test('two servers share one match and still bowl only one ball per turn', async () => {
  await addMatch('shared');
  const turn = () => bowlNextBall(database.pool, 'shared', { minGapMs: 60_000 });
  const results = await Promise.all([turn(), turn()]);
  expect(results.filter(Boolean)).toHaveLength(1);
});

test('after a restart the match goes on from the exact same place', async () => {
  await addMatch('restart');
  for (const _ of upTo(9)) await bowlNextBall(database.pool, 'restart');
  const before = (await app.call('/api/matches/restart/balls')).body.balls.at(-1) as Ball;

  // A new server knows nothing except what is in the database.
  const { rows } = await database.pool.query('select current_database() as name');
  const { config } = await import('../src/config.js');
  const url = new URL(config.databaseUrl);
  url.pathname = `/${rows[0].name}`;
  const newServer = createPool(url.toString());
  const after = (await bowlNextBall(newServer, 'restart'))!;
  await newServer.end();

  expect(after.seq).toBe(before.seq + 1);
  expect(after.score.runs).toBe(before.score.runs + after.runs);
  expect([before.batter, before.nonStriker, before.wicket && after.batter]).toContain(after.batter);
});

test('seq keeps going up across games, and only the last 5 games are kept', async () => {
  await addMatch('loop', { overs: 1 });
  let ball: Ball;
  let count = 0;
  do {
    ball = (await bowlNextBall(database.pool, 'loop'))!;
    count += 1;
    expect(ball.seq).toBe(count);
  } while (ball.gameNo < 8);

  const { balls } = (await app.call('/api/matches/loop/balls?since=0')).body as { balls: Ball[] };
  expect([...new Set(balls.map((b) => b.gameNo))]).toEqual([4, 5, 6, 7, 8]);
  // Still no gap inside what is kept.
  expect(seqs(balls)).toEqual(upTo(balls.length).map((i) => count - balls.length + i));
});

test('GET balls gives exactly the balls after "since", in order, with the score', async () => {
  await addMatch('replay');
  for (const _ of upTo(8)) await bowlNextBall(database.pool, 'replay', { random: () => 0.4 });
  const replay = (since: string) => app.call(`/api/matches/replay/balls${since}`);
  expect(seqs((await replay('?since=5')).body.balls)).toEqual([6, 7, 8]);
  expect(seqs((await replay('')).body.balls)).toEqual(upTo(8));
  expect((await replay('?since=8')).body).toEqual({ balls: [] });
  expect((await replay('?since=abc')).status).toBe(400);
  expect((await replay('?since=-1')).status).toBe(400);
  expect((await app.call('/api/matches/nope/balls')).status).toBe(404);

  // random = 0.4 is always a single, so after 8 balls it is 8 runs in 1.2 overs.
  // Rohan's single on ball 6 keeps him on strike for ball 7, so Arjun faces ball 8.
  expect((await replay('?since=7')).body.balls[0]).toEqual({
    type: 'ball', seq: 8, matchId: 'replay', gameNo: 1, innings: 1, battingTeam: 'India',
    over: 2, ball: 2, batter: 'Arjun Mehra', nonStriker: 'Rohan Kapse', bowler: expect.any(String),
    runs: 1, runsBat: 1, extras: 0, extraType: null, wicket: null,
    score: { runs: 8, wickets: 0, overs: '1.2', runRate: 6, target: null },
    ended: null, result: null, commentary: expect.any(String), createdAt: expect.any(String),
  });
});

test('only an admin can start a match, and it goes live', async () => {
  await addMatch('later', { status: 'upcoming' });
  expect(await bowlNextBall(database.pool, 'later')).toBeNull();

  const login = await app.call('/api/auth/login', {
    body: { email: 'boss@test.dev', password: 'admin-password' },
  });
  const start = (id: string) =>
    app.call(`/api/matches/${id}/simulate`, { method: 'POST', token: login.body.token });
  expect(await start('later')).toMatchObject({ status: 200, body: { match: { id: 'later', status: 'live' } } });
  expect((await start('nope')).status).toBe(404);
  expect((await bowlNextBall(database.pool, 'later'))!.seq).toBe(1);
});
