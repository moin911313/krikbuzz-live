import type { Ball } from './balls.js';
import { formatOvers, runRate } from './cricket.js';
import { getTeam } from './teams.js';

// Turns the stored balls of one game into short true sentences. Every number is
// counted here, by our own code. "Ask the match" may only use these sentences.
export type Fact = { id: string; text: string };

type Batter = { name: string; runs: number; balls: number; fours: number; sixes: number; out: string | null };
type Bowler = { name: string; balls: number; runs: number; wickets: number; wides: number; noBalls: number; dots: number };

const s = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
const names = (list: { name: string }[]) => list.map((one) => one.name).join(' and ');
const round = (value: number, digits: number) => Number(value.toFixed(digits));

// Everybody who shares the best value, so a tie is never hidden.
function best<T>(list: T[], value: (one: T) => number): T[] {
  const top = Math.max(...list.map(value));
  return list.filter((one) => value(one) === top);
}

function countInnings(balls: Ball[]) {
  const batters = new Map<string, Batter>();
  const bowlers = new Map<string, Bowler>();
  const batter = (name: string) => {
    if (!batters.has(name)) batters.set(name, { name, runs: 0, balls: 0, fours: 0, sixes: 0, out: null });
    return batters.get(name)!;
  };
  for (const ball of balls) {
    const facing = batter(ball.batter);
    batter(ball.nonStriker);
    facing.runs += ball.runsBat;
    if (ball.extraType !== 'wide') facing.balls += 1; // a wide does not count as a ball faced
    if (ball.runsBat === 4) facing.fours += 1;
    if (ball.runsBat === 6) facing.sixes += 1;
    if (ball.wicket) {
      const how = ball.wicket.type === 'runout' ? 'run out' : `${ball.wicket.type}, bowler ${ball.bowler}`;
      batter(ball.wicket.playerOut).out = how;
    }

    if (!bowlers.has(ball.bowler)) {
      bowlers.set(ball.bowler, { name: ball.bowler, balls: 0, runs: 0, wickets: 0, wides: 0, noBalls: 0, dots: 0 });
    }
    const bowling = bowlers.get(ball.bowler)!;
    const isBye = ball.extraType === 'bye' || ball.extraType === 'legbye';
    if (ball.extraType === 'wide') bowling.wides += 1;
    else if (ball.extraType === 'noball') bowling.noBalls += 1;
    else bowling.balls += 1;
    bowling.runs += ball.runsBat + (isBye ? 0 : ball.extras); // byes are not the bowler's fault
    if (ball.wicket && ball.wicket.type !== 'runout') bowling.wickets += 1;
    if (ball.runs === 0) bowling.dots += 1;
  }
  return { batters: [...batters.values()], bowlers: [...bowlers.values()] };
}

function inningsFacts(balls: Ball[], isNow: boolean): Fact[] {
  const last = balls.at(-1)!;
  const { innings, battingTeam: team, score } = last;
  const { batters, bowlers } = countInnings(balls);
  const facts: Fact[] = [];
  const add = (id: string, text: string) => facts.push({ id: `${id}-${innings}`, text });
  const where = `in innings ${innings} (${team} batting)`;
  const count = (test: (ball: Ball) => boolean) => balls.filter(test).length;

  add('score', `${isNow ? 'Score now' : 'Final score'} ${where}: ${team} ${score.runs}/${score.wickets} after ${score.overs} overs, run rate ${score.runRate}.`);
  add('extras', `Extras ${where}: ${balls.reduce((sum, ball) => sum + ball.extras, 0)} (${s(count((b) => b.extraType === 'wide'), 'wide')}, ${s(count((b) => b.extraType === 'noball'), 'no-ball')}, ${s(count((b) => b.extraType === 'bye'), 'bye')}, ${s(count((b) => b.extraType === 'legbye'), 'leg bye')}).`);
  add('boundaries', `Boundaries ${where}: ${s(count((b) => b.runsBat === 4), 'four')} and ${count((b) => b.runsBat === 6) === 1 ? '1 six' : `${count((b) => b.runsBat === 6)} sixes`}.`);

  const top = best(batters, (one) => one.runs);
  add('top-scorer', `Top scorer ${where}: ${names(top)} with ${s(top[0]!.runs, 'run')}.`);
  const bowlingBest = best(bowlers, (one) => one.wickets);
  add('top-bowler', bowlingBest[0]!.wickets === 0
    ? `No bowler has a wicket ${where}.`
    : `Most wickets ${where}: ${names(bowlingBest)} with ${s(bowlingBest[0]!.wickets, 'wicket')}.`);
  const tidy = bowlers.filter((one) => one.balls >= 6);
  if (tidy.length > 0) {
    const economy = best(tidy, (one) => -one.runs / one.balls);
    add('best-economy', `Best economy ${where}, bowlers with at least 1 over: ${names(economy)}, ${runRate(economy[0]!.runs, economy[0]!.balls)} runs per over.`);
  }
  const hitters = best(batters, (one) => one.sixes);
  if (hitters[0]!.sixes > 0) add('most-sixes', `Most sixes ${where}: ${names(hitters)} with ${hitters[0]!.sixes}.`);
  const fourHitters = best(batters, (one) => one.fours);
  if (fourHitters[0]!.fours > 0) add('most-fours', `Most fours ${where}: ${names(fourHitters)} with ${fourHitters[0]!.fours}.`);

  for (const one of batters) {
    const rate = one.balls > 0 ? `, strike rate ${round((one.runs / one.balls) * 100, 1)}` : '';
    add(`bat ${one.name}`, `${one.name} (${team}) batting: ${s(one.runs, 'run')} from ${s(one.balls, 'ball')}, ${s(one.fours, 'four')}, ${one.sixes === 1 ? '1 six' : `${one.sixes} sixes`}${rate}, ${one.out ? `out (${one.out})` : 'not out'}.`);
  }
  const waiting = getTeam(team).players.filter((name) => !batters.some((one) => one.name === name));
  if (waiting.length > 0) add('not-batted', `${isNow ? 'Yet to bat' : 'Did not bat'} for ${team} ${where}: ${waiting.join(', ')}.`);
  for (const one of bowlers) {
    add(`bowl ${one.name}`, `${one.name} bowling ${where}: ${formatOvers(one.balls)} overs, ${s(one.runs, 'run')} given, ${s(one.wickets, 'wicket')}, economy ${runRate(one.runs, one.balls)}, ${s(one.dots, 'dot ball')}, ${s(one.wides, 'wide')}, ${s(one.noBalls, 'no-ball')}.`);
  }

  const overs = Map.groupBy(balls, (ball) => ball.over);
  const totals = [...overs].map(([over, list]) => ({
    over, runs: list.reduce((sum, ball) => sum + ball.runs, 0), wickets: list.filter((ball) => ball.wicket).length,
    done: list.at(-1)!.ball === 6,
  }));
  for (const one of totals) {
    add(`over ${one.over}`, `Over ${one.over} ${where}${one.done ? '' : ', not complete'}: ${s(one.runs, 'run')}, ${s(one.wickets, 'wicket')}.`);
  }
  const big = best(totals, (one) => one.runs);
  add('best-over', `Most runs in one over ${where}: ${s(big[0]!.runs, 'run')}, in over ${big.map((one) => one.over).join(' and ')}.`);

  const wickets = balls.filter((ball) => ball.wicket);
  if (wickets.length > 0) {
    add('wickets', `Fall of wickets ${where}: ${wickets.map((ball) => `${ball.score.runs}/${ball.score.wickets} ${ball.wicket!.playerOut} (${ball.score.overs} overs)`).join('; ')}.`);
  }
  if (isNow && !last.ended?.match(/innings|game/)) {
    const lastWicket = balls.findLastIndex((ball) => ball.wicket);
    const together = balls.slice(lastWicket + 1);
    if (together.length > 0) {
      add('partnership', `Current partnership: ${together.at(-1)!.batter} and ${together.at(-1)!.nonStriker}, ${s(together.reduce((sum, ball) => sum + ball.runs, 0), 'run')} from ${s(together.filter((ball) => ball.extraType !== 'wide' && ball.extraType !== 'noball').length, 'ball')}.`);
    }
  }
  return facts;
}

type About = { title: string; teamA: string; teamB: string; oversPerInnings: number };

// "balls" are all balls of the game that is on now, oldest first.
export function matchFacts(match: About, balls: Ball[], lastResult: string | null): Fact[] {
  const facts: Fact[] = [
    { id: 'match', text: `Match: ${match.title}. ${match.teamA} against ${match.teamB}, ${match.oversPerInnings} overs for each team.` },
  ];
  if (lastResult) facts.push({ id: 'last-game', text: `Result of the game before this one: ${lastResult}.` });
  const last = balls.at(-1);
  if (!last) return [...facts, { id: 'not-started', text: 'No ball has been bowled yet.' }];

  const { target } = last.score;
  if (last.result) facts.push({ id: 'result', text: `This game is finished. Result: ${last.result}.` });
  else facts.push({ id: 'status', text: `This game is not finished. Innings ${last.innings} of 2 is on. There is no winner yet.` });
  if (target !== null) {
    const legalLeft = match.oversPerInnings * 6 - balls.filter((ball) => ball.innings === 2 && ball.extraType !== 'wide' && ball.extraType !== 'noball').length;
    const need = Math.max(0, target - last.score.runs);
    facts.push({ id: 'target', text: `Target for ${last.battingTeam}: ${target}.${last.result ? '' : ` ${last.battingTeam} need ${s(need, 'run')} from ${s(legalLeft, 'ball')}, required run rate ${runRate(need, legalLeft)}.`}` });
  }
  facts.push({
    id: 'last-balls',
    text: `Last balls, oldest first: ${balls.slice(-6).map((ball) => `${ball.bowler} to ${ball.batter} ${ball.wicket ? `wicket (${ball.wicket.playerOut} ${ball.wicket.type})` : `${s(ball.runs, 'run')}${ball.extraType ? ` (${ball.extraType})` : ''}`}`).join('; ')}.`,
  });
  for (const innings of [1, 2]) {
    const own = balls.filter((ball) => ball.innings === innings);
    if (own.length > 0) facts.push(...inningsFacts(own, innings === last.innings && !last.result));
  }
  return facts;
}
