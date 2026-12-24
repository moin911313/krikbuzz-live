import type pg from 'pg';
import { saveBall, type Ball } from './balls.js';
import { newGame, pickOutcome, playBall, type GameState, type Rules } from './cricket.js';
import { scoreOver } from './predictions.js';
import { getTeam } from './teams.js';

// The task says at least one ball every 3 seconds, so we stay a little faster.
const BALL_EVERY_MS = 2500;

// We keep the last few games. Without this the table would grow by about 35,000
// balls a day, and a new fan asking for "every ball" would get all of them.
const GAMES_TO_KEEP = 5;

type MatchRow = {
  team_a: string;
  team_b: string;
  overs_per_innings: number;
  last_seq: number;
  sim_state: GameState | null;
};

// Bowls one ball and saves it. Returns null if it is not time for a ball yet.
//
// Everything is one transaction, so a ball is saved completely or not at all.
// "for update" locks the match row: if two servers try together, one waits for
// the other. Then it sees the new last_ball_at and does nothing. That is why two
// servers never bowl the same ball twice or bowl too fast.
export async function bowlNextBall(
  pool: pg.Pool,
  matchId: string,
  { minGapMs = 0, random = Math.random } = {},
): Promise<Ball | null> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const { rows } = await client.query<MatchRow>(
      `select team_a, team_b, overs_per_innings, last_seq, sim_state
       from matches
       where id = $1 and status = 'live'
         and (last_ball_at is null
              or last_ball_at <= clock_timestamp() - $2 * interval '1 millisecond')
       for update`,
      [matchId, minGapMs],
    );
    const match = rows[0];
    if (!match) {
      await client.query('rollback');
      return null;
    }

    const rules: Rules = {
      teams: [getTeam(match.team_a), getTeam(match.team_b)],
      overs: match.overs_per_innings,
    };
    const state = match.sim_state ?? newGame(1, random);
    const { delivery, next } = playBall(state, pickOutcome(random), rules, random);

    const ball = await saveBall(client, matchId, match.last_seq + 1, delivery);
    await client.query(
      `update matches
       set last_seq = $2, sim_state = $3, game_no = $4, last_ball_at = clock_timestamp()
       where id = $1`,
      [matchId, ball.seq, JSON.stringify(next), next.gameNo],
    );
    if (delivery.ended) await scoreOver(client, matchId, delivery);
    if (delivery.ended === 'game') {
      await client.query('delete from balls where match_id = $1 and game_no <= $2', [
        matchId,
        next.gameNo - GAMES_TO_KEEP,
      ]);
    }
    await client.query('commit');
    return ball;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

// Bowls in every live match, forever. Returns a function that stops it.
// onBall runs only after the ball is safely in the database.
export function startSimulator(pool: pg.Pool, onBall: (ball: Ball) => void) {
  const bowlEverywhere = async () => {
    const { rows } = await pool.query<{ id: string }>(`select id from matches where status = 'live'`);
    await Promise.all(
      rows.map(async ({ id }) => {
        const ball = await bowlNextBall(pool, id, { minGapMs: BALL_EVERY_MS * 0.8 });
        if (ball) onBall(ball);
      }),
    );
  };

  let running: Promise<void> | null = null;
  const timer = setInterval(() => {
    if (running) return; // the last round is still busy
    running = bowlEverywhere()
      // One failed round must not stop the match. The next one tries again.
      .catch((error) => console.error('Could not bowl a ball:', error.message))
      .finally(() => {
        running = null;
      });
  }, BALL_EVERY_MS);

  return async function stop() {
    clearInterval(timer);
    await running;
  };
}
