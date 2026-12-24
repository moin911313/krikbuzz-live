import type { Ball } from './balls.js';
import { everyName } from './teams.js';

// AI can write things that never happened. In our first trial it wrote "takes a
// single to reach fifty", and nobody had told it that. So we never trust a line:
// this file compares it with the ball. If anything does not fit, we throw the
// line away and the fan keeps the simple line.

// Things that depend on other balls, on statistics, or on how and where it was hit.
// The AI does not know any of them, so it can only have made them up.
const unknowable = new RegExp(
  '\\b(' +
    [
      'fifty', 'hundred', 'century', 'half-century', 'ton', 'milestone', 'record', 'hat-?trick', 'maiden',
      'partnership', 'innings', 'target', 'chase', 'win', 'wins', 'match', 'average', 'strike rate', 'career',
      'again', 'another', 'consecutive', 'back-to-back', 'in a row', 'first', 'second', 'third', 'last', 'final',
      'five', 'seven', 'eight', 'nine', 'ten', 'crowd', 'stadium', 'review', 'umpire', 'kph', 'mph',
      'point', 'gully', 'slips?', 'mid-?wicket', 'mid-?on', 'mid-?off', 'long-?on', 'long-?off', 'square leg',
      'fine leg', 'third man', 'extra cover', 'covers', 'yorker', 'bouncer', 'googly',
      'blocks?', 'blocked', 'defends?', 'defended', 'defen[cs]e', 'beats?', 'beaten', 'edges?', 'edged',
      'drives?', 'driven', 'pulls?', 'sweeps?', 'cuts?', 'hooks?', 'flicks?', 'leaves?', 'push(?:es|ed)?',
      'leg side', 'off side',
    ].join('|') +
    ')\\b',
  'i',
);

const has = (line: string, words: string) => new RegExp(`\\b(${words})\\b`, 'i').test(line);

// Returns why the line is wrong, or null if it is fine.
export function problemWith(line: string, ball: Ball): string | null {
  if (line.length < 10 || line.length > 160 || /[\n<>{}]/.test(line)) return 'length or format';
  if (/\d/.test(line)) return 'has a number';
  const made = line.match(unknowable);
  if (made) return `made up: ${made[0]}`;

  // Names: only the players of this ball, and at least one of them.
  const allowed = new Set([ball.bowler, ball.batter, ball.wicket?.playerOut ?? ''].flatMap((name) => name.split(' ')));
  const words: string[] = line.match(/[\p{L}]+/gu) ?? [];
  if (words.some((word) => everyName.has(word) && !allowed.has(word))) return 'wrong player';
  if (!words.some((word) => allowed.has(word))) return 'no player';
  // A capital letter in the middle of a sentence is a name we do not know.
  for (const [, word] of line.matchAll(/[\p{L},;'’-] +(\p{Lu}\p{Ll}+)/gu)) {
    if (!allowed.has(word!)) return `unknown name: ${word}`;
  }

  // Runs. Each word may only be used when the ball really gave that many.
  const runs: number[] = [ball.runs, ball.runsBat];
  const counts: [string, boolean][] = [
    ['single|one run', runs.includes(1)],
    ['two|double|couple|brace', runs.includes(2)],
    ['three|triple', runs.includes(3)],
    ['four', ball.runsBat === 4],
    ['six|maximum', ball.runsBat === 6],
    ['boundary', ball.runsBat === 4 || ball.runsBat === 6],
    ['dot|no run|no runs|scoreless', ball.runs === 0],
    ['wide', ball.extraType === 'wide'],
    ['no-ball|no ball', ball.extraType === 'noball'],
    ['byes?', ball.extraType === 'bye' || ball.extraType === 'legbye'],
    ['leg[- ]byes?', ball.extraType === 'legbye'],
  ];
  for (const [word, right] of counts) if (!right && has(line, word)) return `not true: ${word}`;

  // An extra must be told too, or it sounds as if the batter made the run.
  const extras = { wide: 'wide', noball: 'no-ball|no ball', bye: 'byes?', legbye: 'leg[- ]byes?' };
  if (ball.extraType && !has(line, extras[ball.extraType])) return 'the extra is missing';

  // Wickets. A wicket must be told, with the right player and the right way.
  const { wicket } = ball;
  const ways: [string, string][] = [
    ['caught', 'caught|catch'], ['bowled', 'bowled|clean bowled'], ['lbw', 'lbw|leg before'],
    ['stumped', 'stumped|stumping'], ['runout', 'run[- ]out'],
  ];
  if (!wicket) {
    const out = `out|wicket|dismissed|dismissal|departs|gone|${ways.map(([, word]) => word).join('|')}`;
    return has(line, out) ? 'no wicket fell' : null;
  }
  if (!wicket.playerOut.split(' ').some((name) => words.includes(name))) return 'who is out?';
  for (const [type, word] of ways) if (type !== wicket.type && has(line, word)) return `not true: ${word}`;
  const told = `out|wicket|dismissed|departs|gone|falls|${ways.find(([type]) => type === wicket.type)?.[1]}`;
  return has(line, told) ? null : 'the wicket is missing';
}
