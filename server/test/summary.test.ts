import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import type { Ball } from '../src/balls.js';
import type { Fact } from '../src/facts.js';
import { migrate } from '../src/migrate.js';
import { bowlNextBall } from '../src/simulator.js';
import { createSummarizer, partIsTrue, type AskForSummary, type Summary } from '../src/summary.js';
import { createTestDatabase, get } from './helpers.js';

describe('checking a sentence of the report', () => {
  const facts: Fact[] = [
    { id: 'score', text: 'Final score: Australia 150/7 after 20 overs, run rate 7.5.' },
    { id: 'result', text: 'This game is finished. Result: India won by 14 runs.' },
    { id: 'target', text: 'Australia need 165 runs to win.' },
    { id: 'top-scorer', text: 'Top scorer: Liam Carter with 45 runs.' },
  ];
  const check = (text: string, ...used: string[]) => partIsTrue({ text, used }, facts, 140);
  test.each([
    ['India won by 14 runs.', 'result'],
    ['Australia finished on 150/7, and India won by 14 runs.', 'score', 'result'],
    ['Australia need 165 runs to win.', 'target'],
    ['Australia lost 7 wickets, 150/7.', 'score'],
    ['Liam Carter led the way with 45 runs.', 'top-scorer'],
  ])('allows "%s"', (text, ...used) => expect(check(text, ...used)).toBe(true));
  test.each([
    ['Australia won by 14 runs.', 'score', 'result'], // the wrong winner
    ['India were beaten by 14 runs.', 'result'],
    ['Australia will win this.', 'target'],
    ['India won by 15 runs.', 'result'],
    ['Liam Carter led the way with 45 runs.', 'score'], // true, but not in the fact it names
    ['Liam Carter led the way with 45 runs.'],
    ['Ethan Doyle made 45 runs.', 'top-scorer'],
  ])('refuses "%s"', (text, ...used) => expect(check(text, ...used)).toBe(false));
});

describe('an innings ends', () => {
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  let ends: Ball[]; // the last ball of innings 1 and of the game
  beforeAll(async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
    database = await createTestDatabase();
    await migrate(database.pool);
    await database.pool.query(`update matches set overs_per_innings = 2 where id = 'demo'`);
    ends = [];
    while (ends.length < 2) {
      const ball = (await bowlNextBall(database.pool, 'demo'))!;
      if (ball.ended === 'innings' || ball.ended === 'game') ends.push(ball);
    }
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await database.remove();
  });
  async function run(askAi: AskForSummary | null, ball = ends[0]!, watched = true) {
    const sent: Summary[] = [];
    await createSummarizer({
      db: database.pool, askAi, isWatched: () => watched, onSummary: (_id, summary) => sent.push(summary),
    })(ball);
    return sent;
  }
  const good: AskForSummary = async (_model, facts) => ({
    summary: { text: facts.find((fact) => fact.id === 'score')!.text, used: ['score'] },
    highlights: ['top-scorer', 'best-over', 'boundaries'].map((id) => ({ text: facts.find((fact) => fact.id === id)!.text, used: [id] })),
  });

  test('fans get a simple report at once, then the one from AI, and it is saved', async () => {
    const [simple, better] = await run(good);
    const { score, battingTeam } = ends[0]!;
    expect(simple).toMatchObject({ writtenBy: 'template', innings: 1, battingTeam, score: `${score.runs}/${score.wickets}` });
    expect(simple!.text).toContain(`need ${score.runs + 1} runs to win`);
    expect(simple!.highlights).toHaveLength(3);
    expect(better).toMatchObject({ writtenBy: 'ai' });
    const { body } = await get(database.pool, '/api/matches/demo/summaries');
    expect(body.summaries).toEqual([better]);
  });

  test('an invented highlight keeps our own three, and a true text is still used', async () => {
    const [simple, better] = await run(async (model, facts) => {
      const answer = await good(model, facts);
      answer.highlights[1] = { text: 'The crowd saw 99 sixes.', used: ['best-over'] };
      return answer;
    });
    expect(better!.highlights).toEqual(simple!.highlights);
    expect(better!.text).not.toBe(simple!.text);
  });

  test('without viewers, or when the AI is down, the simple report stays', async () => {
    const askAi = vi.fn(good);
    expect(await run(askAi, ends[0]!, false)).toHaveLength(1);
    expect(askAi).not.toHaveBeenCalled();
    expect(await run(async () => { throw new Error('down'); })).toHaveLength(1);
  });

  test('the report of the last innings says who won, and an ordinary ball gives none', async () => {
    const [simple] = await run(null, ends[1]!);
    expect(simple!.text).toContain(ends[1]!.result);
    expect(await run(null, { ...ends[0]!, ended: 'over' })).toEqual([]);
    expect((await get(database.pool, '/api/matches/nope/summaries')).status).toBe(404);
  });
});
