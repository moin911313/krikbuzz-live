import { Router, type Request, type RequestHandler, type Response } from 'express';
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

export async function listMatches(db: Db): Promise<Match[]> {
  const { rows } = await db.query<Match>(`
    select id, title, team_a as "teamA", team_b as "teamB",
           overs_per_innings as "oversPerInnings", status, last_seq as "lastSeq"
    from matches
    order by (status = 'live') desc, created_at desc, id`);
  return rows;
}

export function matchRoutes(db: Db, requireAdmin: RequestHandler[]): Router {
  const router = Router();
  router.get('/', async (_req, res) => {
    res.json({ matches: await listMatches(db) });
  });

  // Step 4 connects this to the ball simulator. The admin check is already real.
  router.post('/:id/simulate', requireAdmin, (_req: Request, res: Response) => {
    res.status(501).json({ error: 'The simulator is not built yet' });
  });
  return router;
}
