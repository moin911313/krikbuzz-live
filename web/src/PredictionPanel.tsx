import { useState } from 'react';
import { nextOver } from './nextOver';
import type { Ball, Bucket, Match, Prediction } from './types';

const buckets: Bucket[] = ['0-5', '6-10', '11+'];

type Props = {
  match: Match;
  ball: Ball;
  loggedIn: boolean;
  onLogIn: () => void;
  mine: Prediction[];
  predict: (innings: number, over: number, bucket: Bucket) => Promise<void>;
};

export function PredictionPanel({ match, ball, loggedIn, onLogIn, mine, predict }: Props) {
  const [problem, setProblem] = useState({ over: '', text: '' });
  const [busy, setBusy] = useState(false);
  const open = nextOver(ball, match.oversPerInnings);
  const overKey = open ? `${open.gameNo}/${open.innings}/${open.over}` : '';
  const guess =
    open &&
    mine.find((one) => one.gameNo === open.gameNo && one.innings === open.innings && one.over === open.over);

  const canChoose = loggedIn && !busy && !guess;

  async function choose(bucket: Bucket) {
    if (!open || !canChoose) return;
    setBusy(true);
    setProblem({ over: '', text: '' });
    try {
      await predict(open.innings, open.over, bucket);
    } catch (error) {
      setProblem({ over: overKey, text: (error as Error).message });
    } finally {
      setBusy(false);
    }
  }

  function outcome(one: Prediction): string {
    if (one.points !== null) return `${one.overRuns} runs, +${one.points} points`;
    // An innings can end early, so some guessed overs are never bowled.
    const passed =
      one.gameNo < ball.gameNo || (one.gameNo === ball.gameNo && one.innings < ball.innings);
    return passed ? 'Not bowled' : 'Waiting';
  }

  return (
    <section aria-labelledby="predict-title">
      <h2 id="predict-title">Predict the next over</h2>
      {!open && <p>This is the last over. Predictions open again with the next game.</p>}
      {open && (
        <>
          <p id="predict-question">
            How many runs in over {open.over}
            {open.gameNo > ball.gameNo ? ' of the next game' : open.innings > ball.innings ? ' of innings 2' : ''}?
          </p>
          <div className="buckets" role="group" aria-labelledby="predict-question">
            {buckets.map((bucket) => (
              <button
                key={bucket}
                type="button"
                className={guess?.bucket === bucket ? 'chosen' : ''}
                aria-pressed={guess?.bucket === bucket}
                // Not "disabled": the browser would throw the keyboard back to the
                // top of the page right after the guess.
                aria-disabled={!canChoose}
                onClick={() => choose(bucket)}
              >
                {bucket}<small> runs</small>
              </button>
            ))}
          </div>
          <p className="hint" role="status">
            {guess
                ? `Your guess is ${guess.bucket}. Good luck!`
                : 'Right guess 10 points, one group away 3 points.'}
          </p>
          {!loggedIn && <button type="button" className="main" onClick={onLogIn}>Log in to predict</button>}
          {problem.text && problem.over === overKey && (
            <p className="error" role="alert">{problem.text}</p>
          )}
        </>
      )}
      {mine.length > 0 && (
        <>
          <h3>My last guesses</h3>
          <ul className="guesses">
            {mine.slice(0, 5).map((one) => (
              <li key={`${one.gameNo}/${one.innings}/${one.over}`}>
                <span>Innings {one.innings}, over {one.over}: <b>{one.bucket}</b></span>
                <span>{outcome(one)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
