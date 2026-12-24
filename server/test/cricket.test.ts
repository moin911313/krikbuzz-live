import { describe, expect, test } from 'vitest';
import {
  formatOvers, newGame, pickOutcome, playBall, runRate,
  type Delivery, type GameState, type Outcome, type Rules,
} from '../src/cricket.js';
import { getTeam } from '../src/teams.js';

const india = getTeam('India');
const australia = getTeam('Australia');
const rules: Rules = { teams: [india, australia], overs: 20 };
const [arjun, rohan, vikram] = india.players;

// Random numbers that are the same on every run, so a failure can be repeated.
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Plays these balls one after another from a new game.
function play(outcomes: Outcome[], start: Partial<GameState> = {}, overs = 20) {
  let state: GameState = { ...newGame(1, seeded(1)), ...start };
  const balls = outcomes.map((outcome) => {
    const result = playBall(state, outcome, { ...rules, overs }, seeded(1));
    state = result.next;
    return result.delivery;
  });
  return { balls, last: balls.at(-1)!, state };
}

const dots = (count: number): Outcome[] => Array(count).fill({ bat: 0 });

describe('one ball', () => {
  test('a wide adds 1 run, is not a legal ball, and the same batter stays', () => {
    const { balls, state } = play([{ bat: 4 }, { bat: 0, extra: 'wide' }, { bat: 0 }]);
    expect(balls.map((b) => [b.over, b.ball, b.totalRuns])).toEqual([[1, 1, 4], [1, 1, 5], [1, 2, 5]]);
    expect(balls.map((b) => b.batter)).toEqual([arjun, arjun, arjun]);
    expect(state.legalBalls).toBe(2);
  });

  test('a wide as the first ball of an over is ball 0', () => {
    expect(play([{ bat: 0, extra: 'wide' }]).last).toMatchObject({ over: 1, ball: 0, totalLegalBalls: 0 });
  });

  test('a four off a no-ball is 5 runs and not a legal ball', () => {
    const { last } = play([{ bat: 4, extra: 'noball' }]);
    expect(last).toMatchObject({ totalRuns: 5, runsBat: 4, extras: 1, totalLegalBalls: 0 });
  });

  test('a bye is a legal ball, gives the batter nothing, and they change ends', () => {
    const { balls } = play([{ bat: 0, extra: 'bye' }, { bat: 0 }]);
    expect(balls[0]).toMatchObject({ runsBat: 0, extras: 1, totalRuns: 1, totalLegalBalls: 1 });
    expect(balls[1]!.batter).toBe(rohan);
  });

  test('after a single the other batter is on strike', () => {
    expect(play([{ bat: 1 }, { bat: 0 }]).last).toMatchObject({ batter: rohan, nonStriker: arjun });
  });

  test('a wicket names the player and brings the next one in', () => {
    const { balls } = play([{ bat: 0, wicket: 'bowled' }, { bat: 0 }]);
    expect(balls[0]).toMatchObject({ playerOut: arjun, wicketType: 'bowled', totalWickets: 1 });
    expect(balls[1]!.batter).toBe(vikram);
  });
});

describe('overs', () => {
  test('six legal balls end the over, with a new bowler and the other batter', () => {
    const { balls } = play([...dots(5), { bat: 0, extra: 'wide' }, { bat: 0 }, { bat: 0 }]);
    expect(balls.map((b) => b.ended)).toEqual([null, null, null, null, null, null, 'over', null]);
    expect(balls[7]).toMatchObject({ over: 2, ball: 1, batter: rohan });
    expect(balls[7]!.bowler).not.toBe(balls[6]!.bowler);
  });

  test('a single on the last ball keeps the same batter on strike', () => {
    expect(play([...dots(5), { bat: 1 }, { bat: 0 }]).last.batter).toBe(arjun);
  });

  test('overs and run rate are written the cricket way', () => {
    expect([0, 1, 6, 63, 120].map(formatOvers)).toEqual(['0.0', '0.1', '1.0', '10.3', '20.0']);
    expect(runRate(86, 63)).toBe(8.19);
    expect(runRate(1, 0)).toBe(0); // a wide before the first legal ball
  });
});

describe('innings and games', () => {
  test('the innings ends after the last over, and the target is one more run', () => {
    const { balls, state } = play([...dots(11), { bat: 6 }], {}, 2);
    expect(balls.at(-1)).toMatchObject({ ended: 'innings', result: null, totalRuns: 6 });
    expect(state).toMatchObject({ innings: 2, batting: 1, target: 7, runs: 0, wickets: 0, legalBalls: 0 });
  });

  test('ten wickets end the innings early', () => {
    const { balls } = play(Array(10).fill({ bat: 0, wicket: 'caught' }));
    expect(balls.map((b) => b.ended).filter((ended) => ended === 'innings')).toHaveLength(1);
    expect(balls.at(-1)).toMatchObject({ ended: 'innings', totalWickets: 10 });
  });

  const chase = { innings: 2, batting: 1, target: 101 } as const;
  test.each([
    ['reaching the target wins at once', { runs: 98, wickets: 3 }, { bat: 4 }, 'Australia won by 7 wickets'],
    ['a wide can win the game', { runs: 100, wickets: 9 }, { bat: 0, extra: 'wide' }, 'Australia won by 1 wicket'],
    ['level scores are a tie', { runs: 99, legalBalls: 119 }, { bat: 1 }, 'Match tied'],
    ['falling short loses by runs', { runs: 90, legalBalls: 119 }, { bat: 2 }, 'India won by 8 runs'],
    ['all out loses', { runs: 99, wickets: 9 }, { bat: 0, wicket: 'lbw' }, 'India won by 1 run'],
  ] as const)('%s', (_name, situation, outcome, result) => {
    const { last, state } = play([outcome], { ...chase, ...situation });
    expect(last).toMatchObject({ ended: 'game', result });
    // The next game starts from zero and the other team bats first.
    expect(state).toMatchObject({ gameNo: 2, innings: 1, batting: 1, runs: 0, legalBalls: 0, target: null });
  });
});

test('300 random games always follow the rules', () => {
  const random = seeded(2026);
  let state = newGame(1, random);
  const innings = new Map<string, Delivery[]>();
  while (state.gameNo <= 300) {
    const { delivery, next } = playBall(state, pickOutcome(random), rules, random);
    const key = `${delivery.gameNo}-${delivery.innings}`;
    innings.set(key, [...(innings.get(key) ?? []), delivery]);
    state = next;
  }
  expect(innings.size).toBe(600);

  for (const [key, balls] of innings) {
    // Score the innings again here, from the single balls only.
    let runs = 0, wickets = 0, legal = 0;
    const out = new Set<string>();
    const bowlerByOver = new Map<number, string>();
    for (const b of balls) {
      const isLegal = b.extraType !== 'wide' && b.extraType !== 'noball';
      expect(b.over, key).toBe(Math.floor(legal / 6) + 1);
      runs += b.runsBat + b.extras;
      wickets += b.wicketType ? 1 : 0;
      legal += isLegal ? 1 : 0;
      expect([b.totalRuns, b.totalWickets, b.totalLegalBalls], key).toEqual([runs, wickets, legal]);
      expect(b.batter).not.toBe(b.nonStriker);
      expect(out.has(b.batter) || out.has(b.nonStriker), `${key}: a player who is out bats again`).toBe(false);
      if (b.playerOut) out.add(b.playerOut);
      expect(bowlerByOver.get(b.over) ?? b.bowler, `${key}: bowler changed inside an over`).toBe(b.bowler);
      bowlerByOver.set(b.over, b.bowler);
    }
    expect(legal).toBeLessThanOrEqual(120);
    expect(wickets).toBeLessThanOrEqual(10);
    const bowlers = [...bowlerByOver.values()];
    bowlers.forEach((bowler, i) => expect(bowler, `${key}: two overs in a row`).not.toBe(bowlers[i + 1]));
    for (const bowler of new Set(bowlers)) {
      expect(bowlers.filter((name) => name === bowler).length, `${key}: over limit`).toBeLessThanOrEqual(4);
    }
    // Only the last ball ends the innings.
    expect(balls.findIndex((b) => b.ended === 'innings' || b.ended === 'game')).toBe(balls.length - 1);
  }

  const first = [...innings].filter(([key]) => key.endsWith('-1')).map(([, balls]) => balls.at(-1)!.totalRuns);
  const average = first.reduce((sum, runs) => sum + runs, 0) / first.length;
  expect(average).toBeGreaterThan(130); // looks like a real T20 score
  expect(average).toBeLessThan(180);
}, 30_000);
