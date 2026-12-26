import type { Summary } from './types';

type Props = { summary: Summary; openAtStart: boolean };

// The report of the last finished innings. On a phone it starts closed, so the
// live balls stay on the screen.
export function InningsSummary({ summary, openAtStart }: Props) {
  return (
    <details className="summary" open={openAtStart}>
      <summary>Innings summary: {summary.battingTeam} {summary.score}</summary>
      <p>{summary.text}</p>
      <ul aria-label="Highlights">
        {summary.highlights.map((highlight) => <li key={highlight}>{highlight}</li>)}
      </ul>
    </details>
  );
}
