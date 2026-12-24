import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { ballsAfter, type Ball } from '../src/balls.js';
import { createCommentator, createGemini, type AskAi, type Line } from '../src/commentary.js';
import { problemWith } from '../src/commentaryCheck.js';
import { OverLimit } from '../src/gemini.js';
import { migrate } from '../src/migrate.js';
import { simpleLine } from '../src/simpleLine.js';
import { bowlNextBall } from '../src/simulator.js';
import { createTestDatabase } from './helpers.js';

afterEach(() => vi.restoreAllMocks());

const makeBall = (changes: Partial<Ball> = {}): Ball => {
  const ball = { bowler: 'Oscar Flynn', batter: 'Vikram Sandhu', runsBat: 0, extras: 0, extraType: null, wicket: null, ...changes };
  return { seq: 1, matchId: 'demo', ...ball, runs: ball.runsBat + ball.extras } as Ball;
};
const single = makeBall({ runsBat: 1 });
const four = makeBall({ runsBat: 4 });
const six = makeBall({ runsBat: 6 });
const wide = makeBall({ extras: 1, extraType: 'wide' });
const caught = makeBall({ wicket: { type: 'caught', playerOut: 'Vikram Sandhu' } });
const runOut = makeBall({ wicket: { type: 'runout', playerOut: 'Kabir Nair' } });

describe('checking a line from AI', () => {
  test.each<[string, Ball]>([
    ['Vikram Sandhu sends it racing away for a brilliant four!', four],
    ['What a hit! Sandhu launches Flynn for a huge six!', six],
    ['Sandhu takes a quick single and keeps things moving.', single],
    ['Oscar Flynn loses his line, and that is a wide.', wide],
    ['OUT! Vikram Sandhu is caught, and Oscar Flynn is thrilled!', caught],
    ['Disaster! Kabir Nair is run out!', runOut],
    ['Flynn keeps Sandhu quiet with a tidy delivery.', makeBall()],
  ])('allows "%s"', (line, ball) => expect(problemWith(line, ball)).toBeNull());

  test.each<[string, Ball]>([
    ['Vikram Sandhu takes a single to reach fifty.', single], // a real AI answer from our trial
    ['Sandhu hits a four and moves to 48.', four],
    ['Another boundary for Vikram Sandhu!', four],
    ['Sandhu drives it through extra cover for four!', four],
    ['Sandhu smashes a massive six!', four],
    ['Vikram Sandhu finds the boundary!', single],
    ['Arjun Mehra hits a lovely four!', four],
    ['Sandhu hits it like Kohli for four!', four],
    ['A lovely four, what a shot!', four],
    ['Sandhu is gone! Flynn gets the wicket!', single],
    ['Vikram Sandhu is bowled by Oscar Flynn!', caught],
    ['Oscar Flynn gets the wicket he wanted!', caught],
    ['Vikram Sandhu plays and Flynn smiles.', caught],
    ['Flynn bowls a wide to Sandhu.', makeBall()],
    ['Vikram Sandhu takes a quick single!', makeBall({ extras: 1, extraType: 'legbye' })],
    ['Farhan Ali bowls and Vikram Sandhu blocks it safely.', makeBall()], // real answer
    ['', four],
    [`Sandhu ${'very '.repeat(40)}good four`, four],
    ['Sandhu hits four <b>now</b>', four],
  ])('refuses "%s"', (line, ball) => expect(problemWith(line, ball)).not.toBeNull());
});

describe('writing commentary', () => {
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  beforeAll(async () => {
    database = await createTestDatabase();
    await migrate(database.pool);
  });
  afterAll(() => database.remove());

  let matches = 0;
  async function setUp(askAi: AskAi, isWatched = () => true) {
    const matchId = `match${++matches}`;
    await database.pool.query(
      `insert into matches (id, title, team_a, team_b, overs_per_innings, status)
       values ($1, $1, 'India', 'Australia', 20, 'live')`, [matchId]);
    const sent: Line[] = [];
    const commentator = createCommentator({
      db: database.pool, askAi, isWatched, onLines: (_match, lines) => sent.push(...lines),
    });
    // 0.1 always gives "no run", 0.99 always gives a wicket.
    const bowl = async (random = 0.1) =>
      (await bowlNextBall(database.pool, matchId, { random: () => random }))!;
    const saved = async () => (await ballsAfter(database.pool, matchId, 0)).map((ball) => ball.commentary);
    return { commentator, bowl, sent, saved };
  }
  const good: AskAi = async (_model, balls) =>
    balls.map((ball) => ({ seq: ball.seq, text: `${ball.bowler} is all energy in this contest.` }));

  test('a ball has a simple line at once, and three balls share one AI call', async () => {
    const askAi = vi.fn(good);
    const { commentator, bowl, sent, saved } = await setUp(askAi);
    const balls = [await bowl(), await bowl(), await bowl()];
    expect(balls[0]!.commentary).toBe(`${balls[0]!.bowler} to ${balls[0]!.batter}, no run.`);
    await commentator.add(balls[0]!);
    await commentator.add(balls[1]!);
    expect(askAi).not.toHaveBeenCalled();
    await commentator.add(balls[2]!);
    expect(askAi).toHaveBeenCalledOnce();
    expect(sent.map((line) => line.seq)).toEqual([1, 2, 3]);
    expect(await saved()).toEqual(sent.map((line) => line.text));
  });

  test('a wicket does not wait for the group', async () => {
    const askAi = vi.fn(good);
    const { commentator } = await setUp(askAi);
    await commentator.add(caught);
    expect(askAi).toHaveBeenCalledOnce();
  });

  test('nobody watching means no AI call', async () => {
    const askAi = vi.fn(good);
    const { commentator, bowl } = await setUp(askAi, () => false);
    for (let i = 0; i < 6; i++) await commentator.add(await bowl());
    expect(askAi).not.toHaveBeenCalled();
  });

  test('a made-up line is thrown away and the simple line stays', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { commentator, bowl, sent, saved } = await setUp(async (_model, [a, b]) => [
      { seq: a!.seq, text: `${a!.batter} reaches fifty in style!` },
      { seq: b!.seq, text: `${b!.bowler} keeps it tight.` },
      { seq: 999, text: `${b!.bowler} keeps it tight.` }, // a ball we did not ask about
    ]);
    const balls = [await bowl(), await bowl(), await bowl()];
    for (const ball of balls) await commentator.add(ball);
    expect(sent.map((line) => line.seq)).toEqual([2]);
    expect(await saved()).toEqual([balls[0]!.commentary, `${balls[1]!.bowler} keeps it tight.`, balls[2]!.commentary]);
  });

  test('a model over its limit rests, and the second model takes over', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const used: string[] = [];
    const { commentator, bowl, sent } = await setUp(async (model, balls) => {
      used.push(model);
      if (model === 'gemini-3.5-flash-lite') throw new OverLimit('limit');
      return good(model, balls);
    });
    for (let i = 0; i < 6; i++) await commentator.add(await bowl());
    expect(used).toEqual(['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.1-flash-lite']);
    expect(sent).toHaveLength(6);
  });

  test('when every model fails, the simple lines stay and nothing breaks', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { commentator, bowl, sent, saved } = await setUp(async () => { throw new Error('down'); });
    for (let i = 0; i < 3; i++) await commentator.add(await bowl());
    expect(sent).toEqual([]);
    expect((await saved()).every((line) => line!.endsWith('no run.'))).toBe(true);
  });
});

describe('asking Gemini', () => {
  const answer = (text: string, status = 200) =>
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      Response.json({ candidates: [{ content: { parts: [{ text }] } }] }, { status }));

  test('sends only the facts of the ball, never the score', async () => {
    const call = answer('[{"seq":1,"text":"hello"},{"seq":"x"},null]');
    expect(await createGemini('key')('some-model', [caught])).toEqual([{ seq: 1, text: 'hello' }]);
    const body = JSON.parse(call.mock.calls[0]![1]!.body as string);
    expect(JSON.parse(body.contents[0].parts[0].text)).toEqual([
      { seq: 1, bowler: 'Oscar Flynn', batter: 'Vikram Sandhu', result: 'WICKET: Vikram Sandhu is out, caught' },
    ]);
  });

  test('a limit, an error and a broken answer all throw', async () => {
    answer('', 429);
    await expect(createGemini('key')('m', [four])).rejects.toBeInstanceOf(OverLimit);
    answer('', 503);
    await expect(createGemini('key')('m', [four])).rejects.toThrow('503');
    answer('not json');
    await expect(createGemini('key')('m', [four])).rejects.toThrow();
  });
});

test('simple lines say what happened', () => {
  const base = { bowler: 'Flynn', batter: 'Rao', runsBat: 0, extraType: null, wicketType: null, playerOut: null } as const;
  expect(simpleLine({ ...base, runsBat: 1 })).toBe('Flynn to Rao, 1 run.');
  expect(simpleLine({ ...base, runsBat: 6 })).toBe('Rao hits Flynn for SIX!');
  expect(simpleLine({ ...base, runsBat: 4, extraType: 'noball' })).toBe('Flynn bowls a no-ball to Rao, who also takes 4 runs.');
  expect(simpleLine({ ...base, wicketType: 'runout', playerOut: 'Nair' })).toBe('Nair is run out. OUT!');
});
