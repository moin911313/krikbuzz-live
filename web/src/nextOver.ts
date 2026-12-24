import type { Ball } from './types';

export type OpenOver = { gameNo: number; innings: 1 | 2; over: number };

// Which over can be guessed now, seen from the newest ball. The server makes
// the real decision; this only picks what to show.
export function nextOver(ball: Ball, oversPerInnings: number): OpenOver | null {
  const { gameNo } = ball;
  if (ball.ended === 'game') return { gameNo: gameNo + 1, innings: 1, over: 1 };
  if (ball.ended !== 'innings' && ball.over < oversPerInnings) {
    return { gameNo, innings: ball.innings as 1 | 2, over: ball.over + 1 };
  }
  // The last over of innings 1 is running, or innings 1 just ended.
  if (ball.innings === 1) return { gameNo, innings: 2, over: 1 };
  return null; // the last over of the game is running
}
