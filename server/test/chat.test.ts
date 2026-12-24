import { createServer } from 'node:http';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { deleteOldMessages } from '../src/chat.js';
import { migrate } from '../src/migrate.js';
import { createModerator, hasBadWord } from '../src/moderation.js';
import { createTestDatabase, startApp } from './helpers.js';

afterEach(() => vi.restoreAllMocks());

describe('chat', () => {
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  let app: Awaited<ReturnType<typeof startApp>>;
  let checked: string[] = [];
  beforeAll(async () => {
    database = await createTestDatabase();
    await migrate(database.pool);
    app = await startApp(database.pool, async (text) => {
      checked.push(text);
      return { allowed: !text.includes('RUDE'), by: 'ai' };
    });
  });
  afterAll(async () => {
    app.stop();
    await database.remove();
  });
  async function newFan(name: string) {
    const { body } = await app.call('/api/auth/signup', {
      body: { email: `${name}@test.dev`, password: 'cricket123', name },
    });
    return (text: unknown, match = 'demo') =>
      app.call(`/api/matches/${match}/chat`, { token: body.token, body: { text } });
  }
  const history = async () => (await app.call('/api/matches/demo/chat')).body.messages;

  test('a message reaches every connected fan and is saved without private data', async () => {
    const say = await newFan('asha');
    const socket = new WebSocket(`${app.wsUrl}?matchId=demo`);
    await new Promise((done) => (socket.onopen = done));
    await new Promise((done) => setTimeout(done, 100)); // the server adds us to the room
    const received = new Promise<any>((done) => (socket.onmessage = ({ data }) => done(JSON.parse(data))));
    const sent = await say('  What a shot!  ');
    expect(sent.status).toBe(201);
    expect(sent.body.message).toMatchObject({ name: 'asha', text: 'What a shot!', matchId: 'demo' });
    expect(await received).toEqual({ type: 'chat', message: sent.body.message });
    socket.close();
    expect(await history()).toEqual([sent.body.message]);
    expect(Object.keys(sent.body.message).sort()).toEqual(
      ['createdAt', 'id', 'matchId', 'name', 'text', 'userId'],
    );
  });

  test('an abusive message gets 422 and is not saved', async () => {
    const say = await newFan('rude');
    expect((await say('RUDE words')).status).toBe(422);
    expect((await history()).some((message: any) => message.text.includes('RUDE'))).toBe(false);
  });

  test('the sixth message in 10 seconds gets 429, without using the AI', async () => {
    const [say, other] = [await newFan('fast'), await newFan('calm')];
    checked = [];
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) => say(`message ${i}`)));
    expect(results.filter((result) => result.status === 201)).toHaveLength(5);
    expect(results.filter((result) => result.status === 429)).toHaveLength(3);
    expect(checked).toHaveLength(5);
    expect((await other('hello')).status).toBe(201); // the limit is per fan
  });

  test('old messages are deleted, and other matches are left alone', async () => {
    const { pool } = database;
    await newFan('keeper');
    await pool.query(`insert into matches (id, title, team_a, team_b, overs_per_innings) values ('m2', 'm2', 'A', 'B', 20)`);
    for (const match of ['demo', 'm2']) {
      await pool.query(
        `insert into chat_messages (match_id, user_id, text)
         select $1, (select max(id) from users), 'old ' || n from generate_series(1, 20) n`, [match]);
    }
    await deleteOldMessages(pool, 'demo', 5);
    const left = await pool.query('select match_id, count(*)::int as n from chat_messages group by 1 order by 1');
    expect(left.rows).toEqual([{ match_id: 'demo', n: 5 }, { match_id: 'm2', n: 20 }]);
    expect((await history()).at(-1).text).toBe('old 20'); // the newest are kept
    await deleteOldMessages(pool, 'demo', 5); // fewer than the limit: nothing to do
    expect(await history()).toHaveLength(5);
  });

  test('wrong input, unknown match and visitors are refused', async () => {
    const say = await newFan('input');
    for (const text of ['', '   ', 'x'.repeat(301), 5, undefined]) {
      expect((await say(text)).status).toBe(400);
    }
    expect((await say('hello', 'nope')).status).toBe(404);
    expect((await app.call('/api/matches/nope/chat')).status).toBe(404);
    expect((await app.call('/api/matches/demo/chat', { body: { text: 'hi' } })).status).toBe(401);
  });
});

describe('word list', () => {
  test.each(['fuck you', 'F.U fuuuck', 'you b!tch', 'tu chutiya hai', 'MADARCHOD', 'तू कमीना है', 'sh1t'])(
    'blocks "%s"', (text) => expect(hasBadWord(text)).toBe(true),
  );
  test.each([
    'What a shot!', 'First class innings', 'Terrible bowling, drop him', 'Cook and Dickson at the crease',
    'क्या शानदार छक्का!', '4 4 6 1 0 W', 'Kya mast ball thi yaar', '100 up!!! 50 @ 5.3',
  ])('allows "%s"', (text) => expect(hasBadWord(text)).toBe(false));
});

describe('AI check', () => {
  // Answers like Google's API does.
  const aiSays = (status: number, body: object) =>
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(body, { status }));
  const probability = (noul: number) => ({ answers: { abusive: { type: 'noul', noul } } });

  test('uses the probability, and sends only the text', async () => {
    const call = aiSays(200, probability(0.93));
    expect(await createModerator('key')('your family is a disgrace')).toEqual({ allowed: false, by: 'ai' });
    expect(JSON.parse(call.mock.calls[0]![1]!.body as string).input).toBe('your family is a disgrace');
    aiSays(200, probability(0.04));
    expect(await createModerator('key')('great over')).toEqual({ allowed: true, by: 'ai' });
  });

  test("a message that Google's own filter refuses is blocked", async () => {
    aiSays(400, { error: { code: 'prohibited_content', message: '...' } });
    expect((await createModerator('key')('something terrible')).allowed).toBe(false);
  });

  test('when the AI is over its limit or answers nonsense, the word list decides', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    aiSays(429, { error: { code: 'rate_limit' } });
    expect(await createModerator('key')('great over')).toEqual({ allowed: true, by: 'words-only' });
    expect(await createModerator('key')('fuck off')).toEqual({ allowed: false, by: 'words' });
    aiSays(200, {});
    expect((await createModerator('key')('great over')).by).toBe('words-only');
  });

  test('a silent AI cannot hold a message back for long', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const silent = createServer(() => {}).listen(0); // accepts, never answers
    await new Promise((done) => silent.once('listening', done));
    const { port } = silent.address() as { port: number };
    const realFetch = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation((_url, options) =>
      realFetch(`http://127.0.0.1:${port}`, options));
    const start = performance.now();
    expect((await createModerator('key', 200)('great over')).by).toBe('words-only');
    expect(performance.now() - start).toBeLessThan(1500);
    silent.closeAllConnections();
    silent.close();
  });
});
