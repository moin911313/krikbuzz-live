import http from 'node:http';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { Db } from '../src/db.js';
import { migrate } from '../src/migrate.js';
import { bowlNextBall } from '../src/simulator.js';
import { connectFan, createTestDatabase, startApp } from './helpers.js';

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

async function addMatch(id: string) {
  await database.pool.query(
    `insert into matches (id, title, team_a, team_b, overs_per_innings, status)
     values ($1, $1, 'India', 'Australia', 20, 'live')`,
    [id],
  );
}
// Bowls and sends balls the way the running server does.
async function bowl(matchId: string, count = 1) {
  for (let i = 0; i < count; i++) app.publish((await bowlNextBall(database.pool, matchId))!);
}
const fan = (matchId: string, since?: number) => connectFan(app.wsUrl, matchId, since);
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe('live balls', () => {
  test('50 fans all get every ball, in order, within 1 second', async () => {
    await addMatch('crowd');
    const fans = await Promise.all(range(1, 50).map(() => fan('crowd', 0)));
    const sentAt: number[] = [];
    for (const _ of range(1, 10)) {
      sentAt.push(Date.now());
      await bowl('crowd');
    }
    for (const one of fans) await expect.poll(one.seqs).toEqual(range(1, 10));
    const delays = fans.flatMap((one) => one.arrivedAt.map((time, i) => time - sentAt[i]!));
    expect(Math.max(...delays)).toBeLessThan(1000);
  });

  test('fans of one match do not get balls of another match', async () => {
    await addMatch('one');
    await addMatch('two');
    const [first, second] = await Promise.all([fan('one', 0), fan('two', 0)]);
    await bowl('one', 3);
    await bowl('two', 1);
    await expect.poll(first.seqs).toEqual([1, 2, 3]);
    await expect.poll(second.seqs).toEqual([1]);
  });
});

describe('missed balls', () => {
  test('a fan who loses network gets the missed balls first, then live ones', async () => {
    await addMatch('train');
    const before = await fan('train', 0);
    await bowl('train', 5);
    await expect.poll(before.seqs).toEqual(range(1, 5));
    await before.leave();
    await bowl('train', 7); // the train is in a tunnel

    const after = await fan('train', before.seqs().at(-1));
    await bowl('train', 3);
    await expect.poll(after.seqs).toEqual(range(6, 15));
  });

  test('fans joining while balls are flying get no gap, repeat or wrong order', async () => {
    await addMatch('busy');
    const joining: Promise<{ since: number; phone: Awaited<ReturnType<typeof fan>> }>[] = [];
    for (let seq = 1; seq <= 150; seq++) {
      await bowl('busy');
      if (seq <= 120) {
        const since = Math.floor(Math.random() * seq);
        joining.push(fan('busy', since).then((phone) => ({ since, phone })));
      }
    }
    for (const { since, phone } of await Promise.all(joining)) {
      await expect.poll(phone.seqs, { message: `since ${since}` }).toEqual(range(since + 1, 150));
    }
  });

  test('a ball that comes while missed balls are being read is sent at once', async () => {
    await addMatch('gap');
    await bowl('gap', 3);
    // A slow database: it reads the balls, then waits until we say go.
    let reading = () => {};
    let go = () => {};
    const startedReading = new Promise<void>((done) => (reading = done));
    const waitForGo = new Promise<void>((done) => (go = done));
    const slowDb = {
      query: async (text: string, values: unknown[]) => {
        const result = await database.pool.query(text, values);
        if (text.includes('from balls')) {
          reading();
          await waitForGo;
        }
        return result;
      },
    } as unknown as Db;
    const slowApp = await startApp(slowDb);
    const phone = await connectFan(slowApp.wsUrl, 'gap', 0);
    await startedReading;
    slowApp.publish((await bowlNextBall(database.pool, 'gap'))!); // ball 4, at the worst moment
    go();
    await expect.poll(phone.seqs).toEqual([1, 2, 3, 4]);
    slowApp.stop();
  });

  test('a ball bowled by another server is not lost', async () => {
    await addMatch('twins');
    const phone = await fan('twins', 0);
    await bowl('twins', 2);
    await bowlNextBall(database.pool, 'twins'); // ball 3: saved, but our hub never hears of it
    await bowl('twins', 1);
    await expect.poll(phone.seqs).toEqual([1, 2, 3, 4]);
  });

  test('without "since" a fan starts from now', async () => {
    await addMatch('late');
    await bowl('late', 5);
    const phone = await fan('late');
    await bowl('late', 2);
    await expect.poll(phone.seqs).toEqual([6, 7]);
  });

  test('a "since" from the future still gets new balls', async () => {
    await addMatch('future');
    await bowl('future', 3);
    const phone = await fan('future', 9999);
    await bowl('future', 2);
    await expect.poll(phone.seqs).toEqual([4, 5]);
  });
});

describe('wrong requests', () => {
  test('an unknown match and a wrong since are closed with a clear code', async () => {
    expect(await (await fan('nope', 0)).closed).toBe(4404);
    expect(await (await connectFan(app.wsUrl, 'demo', -5)).closed).toBe(4400);
    expect(await (await connectFan(app.wsUrl, '')).closed).toBe(4400);
  });

  test('another address is refused', async () => {
    const status = await new Promise((done, fail) => {
      const headers = { connection: 'Upgrade', upgrade: 'websocket' };
      const request = http.get(app.wsUrl.replace('ws:', 'http:').replace('/ws', '/other'), { headers });
      request.on('response', (response) => done(response.statusCode)).on('error', fail);
    });
    expect(status).toBe(404);
  });
});
