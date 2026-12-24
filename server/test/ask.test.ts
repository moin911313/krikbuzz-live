import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { AI_IS_DOWN, answerWithoutAi, isTrueTo, REFUSAL, type AskAboutFacts } from '../src/ask.js';
import type { Ball } from '../src/balls.js';
import { formatOvers, newGame, pickOutcome, playBall, runRate, type Delivery } from '../src/cricket.js';
import { matchFacts, type Fact } from '../src/facts.js';
import { migrate } from '../src/migrate.js';
import { bowlNextBall } from '../src/simulator.js';
import { getTeam } from '../src/teams.js';
import { createTestDatabase, startApp } from './helpers.js';

const about = { title: 'India vs Australia', teamA: 'India', teamB: 'Australia', oversPerInnings: 20 };
const textOf = (facts: Fact[], id: string) => facts.find((fact) => fact.id === id)?.text;

const toBall = (d: Delivery): Ball => ({
  ...d, runs: d.runsBat + d.extras, wicket: d.wicketType && { type: d.wicketType, playerOut: d.playerOut! },
  score: {
    runs: d.totalRuns, wickets: d.totalWickets, overs: formatOvers(d.totalLegalBalls),
    runRate: runRate(d.totalRuns, d.totalLegalBalls), target: d.target,
  },
}) as unknown as Ball;

describe('facts', () => {
  // A short innings that we can count by hand.
  const make = (outcomes: Parameters<typeof playBall>[1][]) => {
    let state = newGame(1, () => 0);
    return outcomes.map((outcome) => {
      const { delivery, next } = playBall(state, outcome, { teams: [getTeam('India'), getTeam('Australia')], overs: 20 }, () => 0);
      state = next;
      return toBall(delivery);
    });
  };

  test('counts runs, balls, extras and wickets by the rules of cricket', () => {
    // Mehra: 4, wide, 6, no-ball + 4, leg bye. Then Kapse: out caught.
    const facts = matchFacts(about, make([
      { bat: 4 }, { bat: 0, extra: 'wide' }, { bat: 6 }, { bat: 4, extra: 'noball' },
      { bat: 0, extra: 'legbye' }, { bat: 0, wicket: 'caught' },
    ]), null);
    expect(textOf(facts, 'score-1')).toBe('Score now in innings 1 (India batting): India 17/1 after 0.4 overs, run rate 25.5.');
    expect(textOf(facts, 'bat Arjun Mehra-1')).toBe('Arjun Mehra (India) batting: 14 runs from 4 balls, 2 fours, 1 six, strike rate 350, not out.');
    expect(textOf(facts, 'bat Rohan Kapse-1')).toContain('0 runs from 1 ball, 0 fours, 0 sixes, strike rate 0, out (caught, bowler ');
    expect(facts.find((fact) => fact.id.startsWith('bowl '))!.text).toContain('0.4 overs, 16 runs given, 1 wicket'); // not the leg bye
    expect(textOf(facts, 'extras-1')).toContain('3 (1 wide, 1 no-ball, 0 byes, 1 leg bye)');
    expect(textOf(facts, 'top-scorer-1')).toContain('Arjun Mehra with 14 runs');
    expect(textOf(facts, 'status')).toContain('no winner yet');
  });

  test('a tie for the most runs names both players', () => {
    const facts = matchFacts(about, make([{ bat: 1 }, { bat: 1 }]), null);
    expect(textOf(facts, 'top-scorer-1')).toContain('Arjun Mehra and Rohan Kapse with 1 run');
  });

  test('in 100 random games the players always add up to the score', () => {
    for (let game = 0; game < 100; game++) {
      let state = newGame(1, Math.random);
      const balls: Ball[] = [];
      do {
        const { delivery, next } = playBall(state, pickOutcome(Math.random), { teams: [getTeam('India'), getTeam('Australia')], overs: 20 }, Math.random);
        balls.push(toBall(delivery));
        state = next;
      } while (state.gameNo === 1);
      const facts = matchFacts(about, balls, null);
      const sum = (start: string, innings: number, pattern: RegExp) => facts
        .filter((fact) => fact.id.startsWith(start) && fact.id.endsWith(`-${innings}`))
        .reduce((total, fact) => total + Number(fact.text.match(pattern)![1]), 0);
      for (const innings of [1, 2]) {
        const { runs } = balls.findLast((ball) => ball.innings === innings)!.score;
        const extras = Number(textOf(facts, `extras-${innings}`)!.match(/: (\d+) \(/)![1]);
        expect(sum('bat ', innings, /: (\d+) runs?/) + extras).toBe(runs);
        expect(sum('over ', innings, /: (\d+) runs?/)).toBe(runs);
      }
      expect(textOf(facts, 'result')).toContain(balls.at(-1)!.result);
    }
  });
});

describe('checking an answer', () => {
  const facts = [{ id: 'a', text: 'Top scorer in innings 1 (India batting): Arjun Mehra with 45 runs, strike rate 132.4.' }];
  test.each(['Arjun Mehra has 45 runs.', 'Mehra is the top scorer.', 'Sabse zyada run Arjun Mehra ne banaye hain, 45.', 'His strike rate is 132.4.'])(
    'allows "%s"', (answer) => expect(isTrueTo(answer, facts)).toBe(true),
  );
  test.each([
    'Arjun Mehra has 46 runs.', 'Rohan Kapse has 45 runs.', 'Arjun Mehra hit a fifty.', 'Arjun Mehra has 45 runs, like Kohli.',
    'Arjun Mehra ने ४५ रन बनाए', 'His strike rate is 132.5.', '', 'Arjun Mehra has 45 runs, you idiot bitch.',
  ])('refuses "%s"', (answer) => expect(isTrueTo(answer, facts)).toBe(false));
});

describe('asking', () => {
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  beforeAll(async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
    database = await createTestDatabase();
    await migrate(database.pool);
    for (const random of [0.8, 0.1, 0.1]) await bowlNextBall(database.pool, 'demo', { random: () => random });
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await database.remove();
  });
  async function ask(askAi: AskAboutFacts | null, question: unknown = 'who is the top scorer?', path = 'demo') {
    const app = await startApp(database.pool, undefined, askAi);
    try {
      return await app.call(`/api/matches/${path}/ask`, { body: { question } });
    } finally {
      app.stop();
    }
  }
  const topScorer = async () => (await ask(null)).body.answer as string;

  test('a true answer is sent with the facts it is based on', async () => {
    const { status, body } = await ask(async () => ({ used: ['top-scorer-1'], answer: 'Arjun Mehra leads the scoring.' }));
    expect(status).toBe(200);
    expect(body).toEqual({ answer: 'Arjun Mehra leads the scoring.', basedOn: [await topScorer()] });
  });

  test('an invented number never reaches the fan: they get the facts', async () => {
    const { body } = await ask(async () => ({ used: ['top-scorer-1'], answer: 'Arjun Mehra has 250 runs.' }));
    expect(body.answer).toBe(await topScorer());
    expect(body.answer).toContain('Arjun Mehra');
  });

  test('no fact, or a fact that does not exist, means our own refusal', async () => {
    expect((await ask(async () => ({ used: [], answer: 'It will rain, 80%.' }))).body.answer).toBe(REFUSAL);
    expect((await ask(async () => ({ used: ['weather'], answer: 'Sunny.' }))).body.answer).toBe(REFUSAL);
  });

  test('when the AI is down, common questions still work', async () => {
    const down: AskAboutFacts = async () => { throw new Error('down'); };
    expect((await ask(down)).body.answer).toBe(await topScorer());
    expect((await ask(down, 'what about the pitch?')).body).toEqual({ answer: AI_IS_DOWN, basedOn: [] });
  });

  test('a match without any ball', async () => {
    await database.pool.query(`insert into matches (id, title, team_a, team_b, overs_per_innings) values ('new', 'New', 'India', 'Australia', 20)`);
    const seen: Fact[] = [];
    await ask(async (_model, _question, facts) => (seen.push(...facts), { used: [], answer: '' }), 'score?', 'new');
    expect(seen.map((fact) => fact.id)).toEqual(['match', 'not-started']);
  });

  test('wrong input, unknown match, and more than 10 questions a minute', async () => {
    for (const question of ['', '  ', 'x'.repeat(201), 5, undefined]) {
      expect((await ask(null, question === undefined ? null : question)).status).toBe(400);
    }
    expect((await ask(null, 'score?', 'nope')).status).toBe(404);
    const app = await startApp(database.pool);
    const results = await Promise.all(Array.from({ length: 12 }, () => app.call('/api/matches/demo/ask', { body: { question: 'score?' } })));
    app.stop();
    expect(results.filter((result) => result.status === 429)).toHaveLength(2);
  });

  test('simple answers find a player by name', () => {
    const facts = [{ id: 'bat Dev Malhotra-1', text: 'Dev' }, { id: 'score-1', text: 'one' }, { id: 'score-2', text: 'two' }];
    expect(answerWithoutAi('how many runs for Malhotra?', facts).map((fact) => fact.text)).toEqual(['Dev']);
    expect(answerWithoutAi('What is the score', facts).map((fact) => fact.text)).toEqual(['two']);
    expect(answerWithoutAi('device help', facts)).toEqual([]);
  });
});
