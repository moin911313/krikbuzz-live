import { createECDH, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import type { Ball } from '../src/balls.js';
import { migrate } from '../src/migrate.js';
import { createWicketAlerts, getPushKeys, type Notice } from '../src/push.js';
import { createTestDatabase, startApp } from './helpers.js';

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let app: Awaited<ReturnType<typeof startApp>>;
beforeAll(async () => {
  database = await createTestDatabase();
  await migrate(database.pool);
});
beforeEach(async () => {
  await database.pool.query('delete from push_subscriptions');
  app = await startApp(database.pool); // a new one each time, because of the limit
  return () => app.stop();
});
afterAll(() => database.remove());

const phone = (name: string, host = 'https://fcm.googleapis.com') => {
  const pair = createECDH('prime256v1');
  return {
    endpoint: `${host}/fcm/send/${name}`,
    keys: { p256dh: pair.generateKeys('base64url'), auth: randomBytes(16).toString('base64url') },
  };
};
const subscribe = (body: unknown, match = 'demo') => app.call(`/api/matches/${match}/push`, { body });
const saved = async () => (await database.pool.query('select endpoint from push_subscriptions order by 1')).rows.map((row) => row.endpoint.split('/').pop());
const ball = (changes: object) => ({
  matchId: 'demo', gameNo: 1, battingTeam: 'Australia', score: { runs: 23, wickets: 3, overs: '4.2' }, wicket: null, result: null, ...changes,
}) as unknown as Ball;
const wicket = { type: 'runout', playerOut: 'Tom Brennan' };

test('two servers starting together end up with the same keys', async () => {
  const [one, two] = await Promise.all([getPushKeys(database.pool), getPushKeys(database.pool)]);
  expect(one).toEqual(two);
  expect((await app.call('/api/matches/demo/push/key')).body).toEqual({ key: one.publicKey });
});

test('a wicket goes to every phone of this game, other balls to nobody', async () => {
  expect(await subscribe(phone('a'))).toEqual({ status: 201, body: { gameNo: 1 } });
  await subscribe(phone('b'));
  await subscribe(phone('b')); // the same phone twice is still one phone
  const sent: Notice[] = [];
  const alert = createWicketAlerts(database.pool, async (_phone, notice) => sent.push(notice));
  await alert(ball({}));
  await alert(ball({ gameNo: 2, wicket }));
  expect(sent).toEqual([]);
  await alert(ball({ wicket }));
  expect(sent).toEqual(Array(2).fill({ title: 'OUT! Tom Brennan, run out', body: 'Australia 23/3 after 4.2 overs' }));
});

test('phones that are gone are deleted, and one failure does not stop the others', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  for (const name of ['busy', 'gone', 'works']) await subscribe(phone(name));
  const reached: string[] = [];
  await createWicketAlerts(database.pool, async ({ endpoint }) => {
    if (endpoint.endsWith('gone')) throw Object.assign(new Error(), { statusCode: 410 });
    if (endpoint.endsWith('busy')) throw Object.assign(new Error(), { statusCode: 500 });
    reached.push(endpoint);
  })(ball({ wicket }));
  expect(reached).toHaveLength(1);
  expect(await saved()).toEqual(['busy', 'works']);
  vi.restoreAllMocks();
});

test('alerts stop when the game ends, or when the fan stops them', async () => {
  await subscribe(phone('a'));
  await subscribe(phone('b'));
  await app.call('/api/matches/demo/push/stop', { body: { endpoint: phone('b').endpoint } });
  expect(await saved()).toEqual(['a']);
  const sent: Notice[] = [];
  await createWicketAlerts(database.pool, async (_phone, notice) => sent.push(notice))(ball({ result: 'India won by 5 runs' }));
  expect(sent[0]!.title).toBe('India won by 5 runs');
  expect(await saved()).toEqual([]);
});

test('only real push services are allowed, and there is a limit', async () => {
  for (const host of ['http://fcm.googleapis.com', 'https://localhost', 'https://169.254.169.254', 'https://evil.com',
    'https://fcm.googleapis.com.evil.com', 'https://fcm.googleapis.com:8080', 'https://fcm.googleapis.com@evil.com']) {
    expect((await subscribe(phone('x', host))).status, host).toBe(400);
  }
  for (const body of [{}, { endpoint: phone('x').endpoint }, { ...phone('x'), keys: { p256dh: '<>', auth: '' } }]) {
    expect((await subscribe(body)).status).toBe(400);
  }
  expect((await subscribe(phone('x'), 'nope')).status).toBe(404);
  const results = await Promise.all(Array.from({ length: 12 }, () => subscribe(phone('x'))));
  expect(results.filter((one) => one.status === 429)).toHaveLength(3); // one was used by "nope"
});
