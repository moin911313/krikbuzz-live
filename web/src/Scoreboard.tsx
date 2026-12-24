import type { Ball, Match } from './types';

export function Scoreboard({ match, ball }: { match: Match; ball: Ball }) {
  const { score } = ball;
  const [overs = 0, extraBalls = 0] = score.overs.split('.').map(Number);
  const ballsLeft = match.oversPerInnings * 6 - (overs * 6 + extraBalls);

  let note = `Innings ${ball.innings} of 2`;
  if (ball.result) note = ball.result;
  else if (ball.ended === 'innings') note = `Innings over. Target is ${score.runs + 1}.`;
  else if (score.target !== null) note = `Need ${score.target - score.runs} runs from ${ballsLeft} balls`;

  return (
    <section className="card" aria-label="Scoreboard">
      <p className="team">{ball.battingTeam}</p>
      <p className="score">
        <strong>{score.runs}/{score.wickets}</strong>
        <span>{score.overs} overs</span>
      </p>
      <p className="note">{note}</p>
      <dl>
        <div><dt>Run rate</dt><dd>{score.runRate.toFixed(2)}</dd></div>
        <div><dt>Facing</dt><dd>{ball.batter}</dd></div>
        <div><dt>Bowling</dt><dd>{ball.bowler}</dd></div>
      </dl>
    </section>
  );
}
