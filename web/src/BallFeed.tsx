import { BallMark } from './BallMark';
import { ballPosition, ballText } from './ballText';
import type { Ball } from './types';

export function BallFeed({ balls }: { balls: Ball[] }) {
  return (
    <ol className="feed">
      {balls.map((ball) => (
        <li key={ball.seq}>
          {ball.ended && (
            <p className={`divider ${ball.ended}`}>
              <span>{ball.result ?? (ball.ended === 'innings' ? 'End of innings' : `End of over ${ball.over}`)}</span>
              <span>{ball.battingTeam} {ball.score.runs}/{ball.score.wickets}</span>
            </p>
          )}
          <div className="ball">
            <span className="position"><span className="hidden">Over </span>{ballPosition(ball)}</span>
            <BallMark ball={ball} />
            <p>
              <b>{ballText(ball)}</b>
              {ball.commentary ?? `${ball.bowler} to ${ball.batter}`}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}
