// The rules of cricket and nothing else: no database, no timers, no network.
// That makes them easy to test and easy to trust.
import type { Team } from './teams.js';

export type ExtraType = 'wide' | 'noball' | 'bye' | 'legbye';
export type WicketType = 'bowled' | 'caught' | 'lbw' | 'runout' | 'stumped';

// What happened on one ball. Every extra is worth 1 run.
export type Outcome = { bat: number; extra?: ExtraType; wicket?: WicketType };

export type Rules = { teams: [Team, Team]; overs: number };

// The situation just before a ball is bowled. Players are positions in the team list.
export type GameState = {
  gameNo: number;
  innings: 1 | 2;
  batting: 0 | 1;
  runs: number;
  wickets: number;
  legalBalls: number;
  overStarted: boolean; // also true after a wide as the first ball
  striker: number;
  nonStriker: number;
  nextBatter: number;
  bowler: number;
  oversBowled: number[];
  target: number | null;
};

export type Delivery = {
  gameNo: number;
  innings: 1 | 2;
  battingTeam: string;
  over: number; // starts at 1
  ball: number; // legal balls in this over so far, 0 to 6
  batter: string;
  nonStriker: string;
  bowler: string;
  runsBat: number;
  extras: number;
  extraType: ExtraType | null;
  wicketType: WicketType | null;
  playerOut: string | null;
  totalRuns: number;
  totalWickets: number;
  totalLegalBalls: number;
  target: number | null;
  ended: 'over' | 'innings' | 'game' | null;
  result: string | null;
};

type Random = () => number; // from 0 up to (not including) 1

// How often each thing happens, out of 100.
const chances: [number, Outcome][] = [
  [33, { bat: 0 }],
  [35, { bat: 1 }],
  [8, { bat: 2 }],
  [1, { bat: 3 }],
  [10, { bat: 4 }],
  [4, { bat: 6 }],
  [3, { bat: 0, extra: 'wide' }],
  [0.7, { bat: 0, extra: 'noball' }],
  [0.3, { bat: 4, extra: 'noball' }],
  [0.5, { bat: 0, extra: 'bye' }],
  [0.5, { bat: 0, extra: 'legbye' }],
  [2, { bat: 0, wicket: 'caught' }],
  [1, { bat: 0, wicket: 'bowled' }],
  [0.5, { bat: 0, wicket: 'lbw' }],
  [0.3, { bat: 0, wicket: 'runout' }],
  [0.2, { bat: 0, wicket: 'stumped' }],
];
const totalChance = chances.reduce((sum, [chance]) => sum + chance, 0);

export function pickOutcome(random: Random): Outcome {
  let left = random() * totalChance;
  for (const [chance, outcome] of chances) {
    left -= chance;
    if (left < 0) return outcome;
  }
  return { bat: 0 };
}

// Nobody bowls two overs in a row. Taking the bowler with the fewest overs also
// keeps everyone inside the T20 limit of 4.
function pickBowler(oversBowled: number[], lastBowler: number, random: Random): number {
  const allowed = [5, 6, 7, 8, 9, 10].filter((player) => player !== lastBowler);
  const fewest = Math.min(...allowed.map((player) => oversBowled[player]!));
  const choices = allowed.filter((player) => oversBowled[player] === fewest);
  return choices[Math.floor(random() * choices.length)]!;
}

function newInnings(
  start: Pick<GameState, 'gameNo' | 'innings' | 'batting' | 'target'>,
  random: Random,
): GameState {
  const oversBowled = Array<number>(11).fill(0);
  return {
    ...start,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overStarted: false,
    striker: 0,
    nonStriker: 1,
    nextBatter: 2,
    bowler: pickBowler(oversBowled, -1, random),
    oversBowled,
  };
}

// The teams take turns to bat first.
export function newGame(gameNo: number, random: Random): GameState {
  return newInnings({ gameNo, innings: 1, batting: gameNo % 2 === 1 ? 0 : 1, target: null }, random);
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

// Takes the situation and what happened. Returns the finished ball and the
// situation for the next one.
export function playBall(
  state: GameState,
  outcome: Outcome,
  { teams, overs }: Rules,
  random: Random,
): { delivery: Delivery; next: GameState } {
  const batting = teams[state.batting]!;
  const bowling = teams[state.batting === 0 ? 1 : 0]!;

  const extras = outcome.extra ? 1 : 0;
  const isLegal = outcome.extra !== 'wide' && outcome.extra !== 'noball';
  const runs = state.runs + outcome.bat + extras;
  const wickets = state.wickets + (outcome.wicket ? 1 : 0);
  const legalBalls = state.legalBalls + (isLegal ? 1 : 0);
  const over = Math.floor(state.legalBalls / 6) + 1;

  const overDone = isLegal && legalBalls % 6 === 0;
  const chased = state.target !== null && runs >= state.target;
  const inningsDone = wickets === 10 || legalBalls === overs * 6 || chased;
  const gameDone = inningsDone && state.innings === 2;

  let result: string | null = null;
  if (gameDone && state.target !== null) {
    const shortBy = state.target - 1 - runs;
    if (chased) result = `${batting.name} won by ${plural(10 - wickets, 'wicket')}`;
    else if (shortBy === 0) result = 'Match tied';
    else result = `${bowling.name} won by ${plural(shortBy, 'run')}`;
  }

  const delivery: Delivery = {
    gameNo: state.gameNo,
    innings: state.innings,
    battingTeam: batting.name,
    over,
    ball: legalBalls - (over - 1) * 6,
    batter: batting.players[state.striker]!,
    nonStriker: batting.players[state.nonStriker]!,
    bowler: bowling.players[state.bowler]!,
    runsBat: outcome.bat,
    extras,
    extraType: outcome.extra ?? null,
    wicketType: outcome.wicket ?? null,
    playerOut: outcome.wicket ? batting.players[state.striker]! : null,
    totalRuns: runs,
    totalWickets: wickets,
    totalLegalBalls: legalBalls,
    target: state.target,
    ended: gameDone ? 'game' : inningsDone ? 'innings' : overDone ? 'over' : null,
    result,
  };

  if (gameDone) return { delivery, next: newGame(state.gameNo + 1, random) };
  if (inningsDone) {
    const batting = state.batting === 0 ? 1 : 0;
    return {
      delivery,
      next: newInnings({ gameNo: state.gameNo, innings: 2, batting, target: runs + 1 }, random),
    };
  }

  const next: GameState = {
    ...state,
    runs,
    wickets,
    legalBalls,
    overStarted: !overDone,
    oversBowled: [...state.oversBowled],
  };
  if (outcome.wicket) {
    next.striker = state.nextBatter;
    next.nextBatter += 1;
  }
  // The batters change ends when they ran an odd number. Nobody runs on a plain
  // wide or no-ball, but they do run a bye.
  const ran = outcome.bat + (isLegal ? extras : 0);
  // They also change ends after every over, so doing both cancels out.
  if ((ran % 2 === 1) !== overDone) {
    [next.striker, next.nonStriker] = [next.nonStriker, next.striker];
  }
  if (overDone) {
    next.oversBowled[state.bowler]! += 1;
    next.bowler = pickBowler(next.oversBowled, state.bowler, random);
  }
  return { delivery, next };
}

// A fan may guess an over of this game only before its first ball.
export function canPredict(state: GameState | null, innings: number, over: number): boolean {
  if (!state) return true; // nothing was bowled yet
  if (innings !== state.innings) return innings > state.innings;
  const current = Math.floor(state.legalBalls / 6) + 1;
  return state.overStarted ? over > current : over >= current;
}

// 63 legal balls is "10.3": ten full overs and three balls.
export function formatOvers(legalBalls: number): string {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
}

export function runRate(runs: number, legalBalls: number): number {
  return legalBalls === 0 ? 0 : Math.round((runs / (legalBalls / 6)) * 100) / 100;
}
