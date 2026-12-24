import { ballMark } from './ballText';
import type { Ball } from './types';

// The round mark of a ball. Its letter says the same as its colour.
export function BallMark({ ball }: { ball: Ball }) {
  const kind = ball.wicket ? 'wicket' : ball.runsBat === 4 || ball.runsBat === 6 ? 'boundary' : ball.extraType ? 'extra' : '';
  return <span className={`mark ${kind}`} aria-hidden="true">{ballMark(ball)}</span>;
}
