import { Router, type Request, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import { ballsAfter } from './balls.js';
import type { Db } from './db.js';

export type Match = {
  id: string;
  title: string;
  teamA: string;
  teamB: string;
  oversPerInnings: number;
  status: 'upcoming' | 'live' | 'finished';
  lastSeq: number;
};

const matchColumns = `
  id, title, team_a as "teamA", team_b as "teamB",
  overs_per_innings as "oversPerInnings", status, last_seq as "lastSeq"`;

export async function listMatches(db: Db): Promise<Match[]> {
  const { rows } = await db.query<Match>(
    `select ${matchColumns} from matches order by (status = 'live') desc, created_at desc, id`,
  );
  return rows;
}

// The number of the newest ball, or null if there is no such match.
export async function getLastSeq(db: Db, id: string): Promise<number | null> {
  const { rows } = await db.query<{ last_seq: number }>(
    'select last_seq from matches where id = $1',
    [id],
  );
  return rows[0]?.last_seq ?? null;
}

// "since" is the last seq the fan already has. Without it they get everything.
export const sinceInput = z.coerce.number().int().min(0).max(2_147_483_647);

export function matchRoutes(db: Db, requireAdmin: RequestHandler[]): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    res.json({ matches: await listMatches(db) });
  });

  router.get('/:id/balls', async (req, res) => {
    const since = sinceInput.default(0).safeParse(req.query.since);
    if (!since.success) return void res.status(400).json({ error: 'since must be a whole number' });
    if ((await getLastSeq(db, req.params.id)) === null) {
      return void res.status(404).json({ error: 'Match not found' });
    }
    res.json({ balls: await ballsAfter(db, req.params.id, since.data) });
  });

  // Makes a match live. The simulator bowls in every live match, so it starts
  // within one ball. Doing this twice is harmless.
  router.post('/:id/simulate', requireAdmin, async (req: Request, res: Response) => {
    const { rows } = await db.query<Match>(
      `update matches set status = 'live' where id = $1 returning ${matchColumns}`,
      [req.params.id],
    );
    if (!rows[0]) return void res.status(404).json({ error: 'Match not found' });
    res.json({ match: rows[0] });
  });

  return router;
}
