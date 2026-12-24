import { Router, type Request, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import type { User } from './auth.js';
import type { Db } from './db.js';
import { getLastSeq } from './matches.js';
import type { Moderate } from './moderation.js';
import { createRateLimiter } from './rateLimit.js';

export type ChatMessage = {
  id: number;
  matchId: string;
  userId: number;
  name: string;
  text: string;
  createdAt: string;
};

const LAST_MESSAGES = 50;
const MESSAGES_TO_KEEP = 1000; // per match, so the table cannot grow forever

const input = z.object({
  text: z
    .string({ error: 'text must be a message' })
    .trim()
    .min(1, { error: 'Write a message first' })
    .max(300, { error: 'A message can have at most 300 characters' }),
});

type Options = {
  db: Db;
  requireUser: RequestHandler;
  moderate: Moderate;
  onMessage: (message: ChatMessage) => void;
};

export async function deleteOldMessages(db: Db, matchId: string, keep = MESSAGES_TO_KEEP) {
  await db.query(
    `delete from chat_messages
     where match_id = $1 and id <= (
       select id from chat_messages where match_id = $1 order by id desc offset $2 limit 1)`,
    [matchId, keep],
  );
}

export function chatRoutes({ db, requireUser, moderate, onMessage }: Options): Router {
  const router = Router();
  const limiter = createRateLimiter(5, 10_000);

  // Everybody can read, also without an account.
  router.get('/:id/chat', async (req, res) => {
    if ((await getLastSeq(db, req.params.id)) === null) {
      return void res.status(404).json({ error: 'Match not found' });
    }
    const { rows } = await db.query<ChatMessage>(
      `select c.id::int as id, c.match_id as "matchId", c.user_id::int as "userId", u.name, c.text,
              c.created_at as "createdAt"
       from chat_messages c join users u on u.id = c.user_id
       where c.match_id = $1 order by c.id desc limit $2`,
      [req.params.id, LAST_MESSAGES],
    );
    res.json({ messages: rows.reverse() }); // oldest first, ready to read
  });

  router.post('/:id/chat', requireUser, async (req: Request, res: Response) => {
    const user = res.locals.user as User;
    const matchId = String(req.params.id);
    const body = input.safeParse(req.body ?? {});
    if (!body.success) return void res.status(400).json({ error: body.error.issues[0]?.message });
    if ((await getLastSeq(db, matchId)) === null) {
      return void res.status(404).json({ error: 'Match not found' });
    }
    // Before the AI check, so a spammer cannot use up our AI limit. Blocked
    // messages count too.
    if (!limiter.tryUse(`${user.id}/${matchId}`)) {
      res.set('Retry-After', '10');
      return void res.status(429).json({ error: 'Slow down: 5 messages in 10 seconds is the limit' });
    }
    if (!(await moderate(body.data.text)).allowed) {
      return void res.status(422).json({ error: 'This message looks abusive, so it was not sent' });
    }
    const { rows } = await db.query<{ id: number; createdAt: string }>(
      `insert into chat_messages (match_id, user_id, text) values ($1, $2, $3)
       returning id::int as id, created_at as "createdAt"`,
      [matchId, user.id, body.data.text],
    );
    const message = { ...rows[0]!, matchId, userId: user.id, name: user.name, text: body.data.text };
    onMessage(message);
    res.status(201).json({ message });
    // The fan already has the answer, so cleaning up never makes them wait.
    await deleteOldMessages(db, matchId).catch((error) =>
      console.error('Could not delete old chat messages:', error.message),
    );
  });

  return router;
}
