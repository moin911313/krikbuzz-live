import type { Ball } from './types';

const extraNames = { wide: 'Wide', noball: 'No-ball', bye: 'Bye', legbye: 'Leg bye' };
const outNames: Record<string, string> = {
  bowled: 'bowled', caught: 'caught', lbw: 'lbw', runout: 'run out', stumped: 'stumped',
};

// Over 11, ball 3 is written "10.3": ten overs finished, then three balls.
export const ballPosition = (ball: Ball) => `${ball.over - 1}.${ball.ball}`;

// The short mark in the circle, like on a real scorecard.
export function ballMark(ball: Ball): string {
  if (ball.wicket) return 'W';
  if (ball.extraType === 'wide') return 'wd';
  if (ball.extraType === 'noball') return ball.runsBat > 0 ? `${ball.runsBat}nb` : 'nb';
  if (ball.extraType === 'bye') return 'b';
  if (ball.extraType === 'legbye') return 'lb';
  return String(ball.runs);
}

export function ballText(ball: Ball): string {
  if (ball.wicket) {
    return `OUT! ${ball.wicket.playerOut}, ${outNames[ball.wicket.type] ?? ball.wicket.type}`;
  }
  const bat =
    ball.runsBat === 4 ? 'FOUR' : ball.runsBat === 6 ? 'SIX'
    : ball.runsBat === 0 ? 'No run' : ball.runsBat === 1 ? '1 run' : `${ball.runsBat} runs`;
  if (!ball.extraType) return bat;
  const extra = extraNames[ball.extraType];
  return ball.runsBat > 0 ? `${extra} and ${bat}` : `${extra}, 1 run`;
}
