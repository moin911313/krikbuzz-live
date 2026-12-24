import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { migrate } from '../src/migrate.js';
import { pointsFor, type Bucket } from '../src/predictions.js';
import { bowlNextBall } from '../src/simulator.js';
import { createTestDatabase, startApp } from './helpers.js';

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let app: Awaited<ReturnType<typeof startApp>>;
beforeAll(async () => {
  database = await createTestDatabase();
  await migrate(database.pool);
  app = await startApp(database.pool);
});
afterAll(async () => {
  app.stop();
  await database.remove();
});

async function addMatch(id: string, overs = 20) {
  await database.pool.query(
    `insert into matches (id, title, team_a, team_b, overs_per_innings, status)
     values ($1, $1, 'India', 'Australia', $2, 'live')`,
    [id, overs],
  );
}
async function newFan(name: string) {
  const { body } = await app.call('/api/auth/signup', {
    body: { email: `${name}@test.dev`, password: 'cricket123', name },
  });
  const token = body.token as string;
  return {
    predict: (match: string, over: unknown, bucket: unknown, innings: unknown = 1) =>
      app.call(`/api/matches/${match}/predictions`, { token, body: { innings, over, bucket } }),
    mine: async (match: string) =>
      (await app.call(`/api/matches/${match}/predictions/me`, { token })).body.predictions,
  };
}
// These random numbers always give the same ball: see "chances" in cricket.ts.
const single = 0.4, four = 0.8, wide = 0.92;
async function bowl(match: string, ...balls: number[]) {
  for (const random of balls) await bowlNextBall(database.pool, match, { random: () => random });
}
const six = (ball: number) => Array<number>(6).fill(ball);
const board = async (match: string) =>
  (await app.call(`/api/matches/${match}/leaderboard`)).body.leaderboard;

test.each<[Bucket, number, number]>([
  ['0-5', 0, 10], ['0-5', 5, 10], ['0-5', 6, 3], ['0-5', 10, 3], ['0-5', 11, 0],
  ['6-10', 5, 3], ['6-10', 6, 10], ['6-10', 10, 10], ['6-10', 11, 3],
  ['11+', 5, 0], ['11+', 6, 3], ['11+', 11, 10], ['11+', 36, 10],
])('%s when the over gives %i runs is %i points', (guess, runs, points) => {
  expect(pointsFor(guess, runs)).toBe(points);
});

describe('locking', () => {
  test('an over is open until its first ball, even if that ball is a wide', async () => {
    await addMatch('lock');
    const asha = await newFan('asha');
    const ravi = await newFan('ravi');
    expect((await asha.predict('lock', 1, '0-5')).status).toBe(201);
    await bowl('lock', wide);
    expect(await ravi.predict('lock', 1, '0-5')).toEqual({
      status: 409, body: { error: 'This over has started, so predictions are locked' },
    });
    expect((await ravi.predict('lock', 2, '0-5')).status).toBe(201);
    await bowl('lock', ...six(single));
    // Over 1 is done and over 2 has not started.
    expect((await asha.predict('lock', 2, '6-10')).status).toBe(201);
    await bowl('lock', single);
    expect((await asha.predict('lock', 2, '6-10')).status).toBe(409);
    expect((await asha.predict('lock', 1, '6-10')).status).toBe(409);
  });

  test('a guess that arrives while the first ball is being saved waits, then is refused', async () => {
    await addMatch('race');
    await addMatch('twin');
    await bowl('twin', single); // gives us the situation after a first ball
    const fan = await newFan('racer');
    const bowler = await database.pool.connect();
    try {
      await bowler.query('begin');
      await bowler.query(
        `update matches set sim_state = (select sim_state from matches where id = 'twin') where id = 'race'`,
      );
      const guess = fan.predict('race', 1, '11+');
      await new Promise((done) => setTimeout(done, 300));
      await bowler.query('commit');
      expect((await guess).status).toBe(409);
    } finally {
      bowler.release();
    }
  });

  test('ten guesses at the same moment count as one', async () => {
    await addMatch('double');
    const fan = await newFan('fast-finger');
    const results = await Promise.all(Array.from({ length: 10 }, () => fan.predict('double', 1, '0-5')));
    expect(results.filter((result) => result.status === 201)).toHaveLength(1);
    expect(results.filter((result) => result.status === 409)).toHaveLength(9);
  });

  test('wrong input, unknown match and visitors are refused', async () => {
    await addMatch('input');
    const fan = await newFan('input');
    for (const [over, bucket, innings] of [
      [1, '7-9', 1], [0, '0-5', 1], [1.5, '0-5', 1], [21, '0-5', 1], [1, '0-5', 3], ['1', '0-5', 1],
    ]) {
      expect((await fan.predict('input', over, bucket, innings)).status).toBe(400);
    }
    expect((await fan.predict('nope', 1, '0-5')).status).toBe(404);
    expect((await app.call('/api/matches/nope/leaderboard')).status).toBe(404);
    const visitor = await app.call('/api/matches/input/predictions', {
      body: { innings: 1, over: 1, bucket: '0-5' },
    });
    expect(visitor.status).toBe(401);
  });
});

describe('points', () => {
  test('points come right after the over, wides count, and equal fans share a rank', async () => {
    await addMatch('score');
    // One after the other, because fans with equal points are listed by sign-up order.
    const right = await newFan('right');
    const alsoRight = await newFan('also');
    const near = await newFan('near');
    const far = await newFan('far');
    // Over 1 is six singles and a wide: 7 runs. Over 2 is six fours: 24 runs.
    await right.predict('score', 1, '6-10');
    await alsoRight.predict('score', 1, '6-10');
    await near.predict('score', 1, '0-5');
    await far.predict('score', 2, '0-5');
    await bowl('score', wide, ...six(single).slice(1));
    expect(await board('score')).toEqual([]); // not finished yet
    await bowl('score', single);
    expect(await right.mine('score')).toEqual([
      { gameNo: 1, innings: 1, over: 1, bucket: '6-10', overRuns: 7, points: 10 },
    ]);
    await bowl('score', ...six(four));
    expect((await board('score')).map((row: any) => [row.rank, row.name, row.points, row.correct])).toEqual([
      [1, 'right', 10, 1], [1, 'also', 10, 1], [3, 'near', 3, 0], [4, 'far', 0, 0],
    ]);
  });

  test('innings 2 and the next game are separate, and an early finish is scored', async () => {
    await addMatch('games', 1);
    const fan = await newFan('games');
    expect((await fan.predict('games', 1, '6-10', 1)).status).toBe(201);
    expect((await fan.predict('games', 1, '6-10', 2)).status).toBe(201);
    await bowl('games', ...six(single)); // 6 runs, target 7
    expect((await fan.predict('games', 1, '0-5', 1)).status).toBe(409); // innings 1 is over
    await bowl('games', four, four); // 8 runs in 2 balls: the game is won
    expect((await fan.predict('games', 1, '0-5', 1)).status).toBe(201); // over 1 of game 2
    expect((await fan.mine('games')).map((p: any) => [p.gameNo, p.innings, p.overRuns, p.points])).toEqual([
      [2, 1, null, null], [1, 2, 8, 10], [1, 1, 6, 10],
    ]);
  });
});
