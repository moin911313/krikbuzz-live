import { BallMark } from './BallMark';
import { ballText } from './ballText';
import type { Ball, Match } from './types';

// One number plate for each sign. The key holds the sign itself, so a changed
// number is a new plate, and only that plate turns.
function Plates({ text }: { text: string }) {
  return (
    <span className="plates" aria-hidden="true">
      {[...text].map((sign, i) => (
        <span key={`${text.length - i}${sign}`} className={/\d/.test(sign) ? 'plate' : 'sign'}>{sign}</span>
      ))}
    </span>
  );
}

function situation(match: Match, ball: Ball): string {
  const { score } = ball;
  if (ball.result) return ball.result;
  if (ball.ended === 'innings') return `Innings over. Target is ${score.runs + 1}.`;
  if (score.target === null) return `Innings 1 of 2, run rate ${score.runRate.toFixed(2)}`;
  const [overs = 0, extraBalls = 0] = score.overs.split('.').map(Number);
  const ballsLeft = match.oversPerInnings * 6 - (overs * 6 + extraBalls);
  const need = score.target - score.runs;
  return `Need ${need} ${need === 1 ? 'run' : 'runs'} from ${ballsLeft} ${ballsLeft === 1 ? 'ball' : 'balls'}`;
}

type Props = { match: Match; balls: Ball[]; status: string };

// "4:32 PM", with the date if it was not today.
function timeOf(ball: Ball): string {
  const time = new Date(ball.createdAt);
  const today = time.toDateString() === new Date().toDateString();
  return time.toLocaleString([], { timeStyle: 'short', ...(!today && { dateStyle: 'medium' }) });
}

export function Scoreboard({ match, balls, status }: Props) {
  const ball = balls[0]!; // the newest
  const { score } = ball;
  const thisOver = balls
    .filter((one) => one.gameNo === ball.gameNo && one.innings === ball.innings && one.over === ball.over)
    .reverse();
  const emptySeats = 6 - ball.ball;

  return (
    <>
      {/* This part stays on the screen while the fan scrolls. */}
      <section className="board" aria-label="Score">
        <div className="board-line">
          <p className="team">{ball.battingTeam}</p>
          <p className={`status ${status}`} role="status">
            {status === 'live' ? 'Live' : status === 'offline' ? `Offline, score from ${timeOf(ball)}` : 'Reconnecting...'}
          </p>
        </div>
        <p className="score">
          <span className="hidden">{score.runs} for {score.wickets} after {score.overs} overs</span>
          <Plates text={`${score.runs}/${score.wickets}`} />
          <span className="overs" aria-hidden="true">{score.overs}<small> overs</small></span>
        </p>
      </section>

      <section className="board-more" aria-label="This over">
        <p className="situation">{situation(match, ball)}</p>
        <ol className="over" aria-label={`Balls in over ${ball.over}`}>
          {thisOver.map((one) => (
            <li key={one.seq}><BallMark ball={one} /><span className="hidden">{ballText(one)}</span></li>
          ))}
          {Array.from({ length: emptySeats }, (_, i) => <li key={`empty${i}`} className="seat" aria-hidden="true" />)}
        </ol>
        <dl>
          <div><dt>Batting</dt><dd>{ball.batter}</dd></div>
          <div><dt>Bowling</dt><dd>{ball.bowler}</dd></div>
        </dl>
      </section>
    </>
  );
}
