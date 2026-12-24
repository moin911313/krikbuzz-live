import { Router, type Request, type RequestHandler, type Response } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import type { User } from './auth.js';
import { canPredict, type Delivery, type GameState } from './cricket.js';
import { inTransaction, type Db } from './db.js';
import { getLastSeq } from './matches.js';

export const buckets = ['0-5', '6-10', '11+'] as const;
export type Bucket = (typeof buckets)[number];

export function bucketOf(runs: number): Bucket {
  if (runs <= 5) return '0-5';
  return runs <= 10 ? '6-10' : '11+';
}

// 10 for the right bucket, 3 for the one beside it, 0 for two away.
export function pointsFor(guess: Bucket, runs: number): number {
  const distance = Math.abs(buckets.indexOf(guess) - buckets.indexOf(bucketOf(runs)));
  return [10, 3, 0][distance]!;
}

// Called by the simulator inside the same transaction that saves the last ball
// of an over. So an over is always scored, and only once.
// If the innings ends in the middle of an over, the runs made so far count.
export async function scoreOver(db: Db, matchId: string, last: Delivery): Promise<void> {
  const over = [matchId, last.gameNo, last.innings, last.over];
  const { rows } = await db.query<{ runs: number }>(
    `select sum(runs_bat + extras)::int as runs from balls
     where match_id = $1 and game_no = $2 and innings = $3 and over_no = $4`,
    over,
  );
  const runs = rows[0]!.runs;
  await db.query(
    `update predictions
     set over_runs = $5, points = case bucket when '0-5' then $6::int when '6-10' then $7::int else $8::int end
     where match_id = $1 and game_no = $2 and innings = $3 and over_no = $4 and points is null`,
    [...over, runs, ...buckets.map((bucket) => pointsFor(bucket, runs))],
  );
}

export type LeaderboardRow = {
  rank: number;
  userId: number;
  name: string;
  points: number;
  correct: number;
  predictions: number;
};

// All games of this match together. Fans with equal points share a rank.
export async function getLeaderboard(db: Db, matchId: string): Promise<LeaderboardRow[]> {
  const { rows } = await db.query<LeaderboardRow>(
    `select rank() over (order by sum(p.points) desc)::int as rank,
            u.id::int as "userId", u.name, sum(p.points)::int as points,
            count(*) filter (where p.points = 10)::int as correct, count(*)::int as predictions
     from predictions p join users u on u.id = p.user_id
     where p.match_id = $1 and p.points is not null
     group by u.id
     order by points desc, correct desc, u.id
     limit 50`,
    [matchId],
  );
  return rows;
}

const predictionColumns = `
  game_no as "gameNo", innings, over_no as over, bucket, over_runs as "overRuns", points`;

const input = z.object({
  innings: z.union([z.literal(1), z.literal(2)], { error: 'innings must be 1 or 2' }),
  over: z.int({ error: 'over must be a whole number' }).min(1, { error: 'over must be 1 or more' }),
  bucket: z.enum(buckets, { error: 'bucket must be 0-5, 6-10 or 11+' }),
});

type Answer = { status: number; body: object };

async function savePrediction(
  pool: pg.Pool,
  matchId: string,
  userId: number,
  { innings, over, bucket }: z.infer<typeof input>,
): Promise<Answer> {
  return inTransaction(pool, async (db) => {
    // "for share" makes the simulator wait until we finish. So the first ball of
    // an over can never slip in between our check and our insert.
    const { rows } = await db.query<{ overs: number; game_no: number; sim_state: GameState | null }>(
      `select overs_per_innings as overs, game_no, sim_state from matches where id = $1 for share`,
      [matchId],
    );
    const match = rows[0];
    if (!match) return { status: 404, body: { error: 'Match not found' } };
    if (over > match.overs) {
      return { status: 400, body: { error: `This match has ${match.overs} overs` } };
    }
    if (!canPredict(match.sim_state, innings, over)) {
      return { status: 409, body: { error: 'This over has started, so predictions are locked' } };
    }
    const saved = await db.query(
      `insert into predictions (match_id, game_no, innings, over_no, user_id, bucket)
       values ($1, $2, $3, $4, $5, $6)
       on conflict do nothing
       returning ${predictionColumns}`,
      [matchId, match.game_no, innings, over, userId, bucket],
    );
    if (!saved.rows[0]) {
      return { status: 409, body: { error: 'You already predicted this over' } };
    }
    return { status: 201, body: { prediction: saved.rows[0] } };
  });
}

export function predictionRoutes(pool: pg.Pool, requireUser: RequestHandler): Router {
  const router = Router();

  router.post('/:id/predictions', requireUser, async (req: Request, res: Response) => {
    const body = input.safeParse(req.body ?? {});
    if (!body.success) {
      return void res.status(400).json({ error: body.error.issues[0]?.message });
    }
    const user = res.locals.user as User;
    const answer = await savePrediction(pool, String(req.params.id), user.id, body.data);
    res.status(answer.status).json(answer.body);
  });

  // The fan's own last guesses, newest first.
  router.get('/:id/predictions/me', requireUser, async (req: Request, res: Response) => {
    const { rows } = await pool.query(
      `select ${predictionColumns} from predictions
       where user_id = $1 and match_id = $2 order by created_at desc limit 10`,
      [(res.locals.user as User).id, req.params.id],
    );
    res.json({ predictions: rows });
  });

  router.get('/:id/leaderboard', async (req, res) => {
    if ((await getLastSeq(pool, req.params.id)) === null) {
      return void res.status(404).json({ error: 'Match not found' });
    }
    res.json({ leaderboard: await getLeaderboard(pool, req.params.id) });
  });

  return router;
}
