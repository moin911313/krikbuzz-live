import { formatOvers, runRate, type Delivery } from './cricket.js';
import type { Db } from './db.js';
import { simpleLine } from './simpleLine.js';

// One ball as fans receive it, from the API and from the WebSocket.
export type Ball = {
  type: 'ball';
  seq: number;
  matchId: string;
  gameNo: number;
  innings: number;
  battingTeam: string;
  over: number;
  ball: number;
  batter: string;
  nonStriker: string;
  bowler: string;
  runs: number; // everything this ball added to the score
  runsBat: number;
  extras: number;
  extraType: Delivery['extraType'];
  wicket: { type: string; playerOut: string } | null;
  // The scoreboard after this ball
  score: { runs: number; wickets: number; overs: string; runRate: number; target: number | null };
  ended: Delivery['ended'];
  result: string | null;
  commentary: string | null; // a simple line first, then one from AI
  createdAt: string;
};

// Database columns are snake_case and flat. This makes the shape above.
export function toBall(row: any): Ball {
  return {
    type: 'ball',
    seq: row.seq,
    matchId: row.match_id,
    gameNo: row.game_no,
    innings: row.innings,
    battingTeam: row.batting_team,
    over: row.over_no,
    ball: row.ball_no,
    batter: row.batter,
    nonStriker: row.non_striker,
    bowler: row.bowler,
    runs: row.runs_bat + row.extras,
    runsBat: row.runs_bat,
    extras: row.extras,
    extraType: row.extra_type,
    wicket: row.wicket_type && { type: row.wicket_type, playerOut: row.player_out },
    score: {
      runs: row.total_runs,
      wickets: row.total_wickets,
      overs: formatOvers(row.total_legal_balls),
      runRate: runRate(row.total_runs, row.total_legal_balls),
      target: row.target,
    },
    ended: row.ended,
    result: row.result,
    commentary: row.commentary,
    createdAt: row.created_at.toISOString(),
  };
}

export async function saveBall(db: Db, matchId: string, seq: number, d: Delivery): Promise<Ball> {
  const { rows } = await db.query(
    `insert into balls (
       match_id, seq, game_no, innings, batting_team, over_no, ball_no,
       batter, non_striker, bowler, runs_bat, extras, extra_type, wicket_type, player_out,
       total_runs, total_wickets, total_legal_balls, target, ended, result,
       commentary, commentary_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21,
             $22, 'template')
     returning *`,
    [
      matchId, seq, d.gameNo, d.innings, d.battingTeam, d.over, d.ball,
      d.batter, d.nonStriker, d.bowler, d.runsBat, d.extras, d.extraType, d.wicketType, d.playerOut,
      d.totalRuns, d.totalWickets, d.totalLegalBalls, d.target, d.ended, d.result,
      simpleLine(d),
    ],
  );
  return toBall(rows[0]);
}

// Every ball after "since", oldest first.
export async function ballsAfter(db: Db, matchId: string, since: number): Promise<Ball[]> {
  const { rows } = await db.query(
    'select * from balls where match_id = $1 and seq > $2 order by seq',
    [matchId, since],
  );
  return rows.map(toBall);
}
