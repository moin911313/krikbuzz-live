import type { LeaderboardRow } from './types';

export function Leaderboard({ rows, userId }: { rows: LeaderboardRow[] | null; userId?: number }) {
  return (
    <section className="card" aria-labelledby="board-title">
      <h2 id="board-title">Leaderboard</h2>
      {!rows && <p>Loading...</p>}
      {rows?.length === 0 && <p>No points yet. Predict an over and be the first.</p>}
      {rows && rows.length > 0 && (
        <table>
          <thead>
            <tr>
              <th scope="col">Rank</th>
              <th scope="col">Fan</th>
              <th scope="col">Right</th>
              <th scope="col">Points</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 10).map((row) => (
              <tr key={row.userId} className={row.userId === userId ? 'me' : ''}>
                <td>{row.rank}</td>
                <td>{row.name}{row.userId === userId && ' (you)'}</td>
                <td>{row.correct} of {row.predictions}</td>
                <td>{row.points}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
