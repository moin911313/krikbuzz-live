import { ballMark, ballPosition, ballText } from './ballText';
import type { Ball } from './types';

function kind(ball: Ball): string {
  if (ball.wicket) return 'wicket';
  return ball.runsBat === 4 || ball.runsBat === 6 ? 'boundary' : '';
}

export function BallFeed({ balls }: { balls: Ball[] }) {
  return (
    <section className="card" aria-labelledby="feed-title">
      <h2 id="feed-title">Ball by ball</h2>
      <ol className="feed">
        {balls.map((ball) => (
          <li key={ball.seq}>
            {ball.ended && (
              <p className="divider">
                {ball.result ?? (ball.ended === 'innings' ? 'End of innings' : `End of over ${ball.over}`)}
                {`: ${ball.battingTeam} ${ball.score.runs}/${ball.score.wickets}`}
              </p>
            )}
            <div className="ball">
              <span className="position">{ballPosition(ball)}</span>
              <span className={`mark ${kind(ball)}`} aria-hidden="true">{ballMark(ball)}</span>
              <span>
                <b>{ballText(ball)}</b>
                <small>{ball.commentary ?? `${ball.bowler} to ${ball.batter}`}</small>
              </span>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
