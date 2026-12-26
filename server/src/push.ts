import { Router } from 'express';
import { generateVAPIDKeys, sendNotification } from 'web-push';
import { z } from 'zod';
import type { Ball } from './balls.js';
import type { Db } from './db.js';
import { createRateLimiter } from './rateLimit.js';

// Wicket alerts for fans who do not have the page open. The WebSocket cannot
// reach them, so we give the message to the push service of their browser
// (Google, Apple, Mozilla or Microsoft), and it wakes up our service worker.
//
// The demo has a wicket about once a minute, forever. So alerts are off until a
// fan asks for them, and they stop by themselves when the game ends.

export type Subscription = { endpoint: string; keys: { p256dh: string; auth: string } };
export type Notice = { title: string; body: string };
// Sends one message. Throws an error with a statusCode if the service refuses.
export type SendPush = (subscription: Subscription, notice: Notice) => Promise<unknown>;

const CONTACT = 'https://github.com/moin911313/krikbuzz-live'; // push services want to know who we are
const EXPIRES_AFTER_S = 120; // an old wicket is no news for a phone that was off

// Our server sends requests to the address a visitor gives us. Without this list,
// they could make it call any computer, also inside the host's own network.
const pushServices = [
  /^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/,
  /^[\w.-]+\.push\.apple\.com$/, /^[\w.-]+\.notify\.windows\.com$/,
];
function isPushService(address: string): boolean {
  const url = URL.parse(address);
  return url !== null && url.protocol === 'https:' && url.port === '' && pushServices.some((host) => host.test(url.hostname));
}

const endpoint = z.string().max(1000).refine(isPushService, { error: 'This is not a known push service' });
const key = z.string().regex(/^[\w-]{16,200}=*$/, { error: 'The keys are wrong' });
const subscriptionInput = z.object({ endpoint, keys: z.object({ p256dh: key, auth: key }) });

// Two servers may start together, so the database decides whose keys stay.
export async function getPushKeys(db: Db): Promise<{ publicKey: string; privateKey: string }> {
  const read = async () =>
    (await db.query('select public_key as "publicKey", private_key as "privateKey" from push_keys')).rows[0];
  const saved = await read();
  if (saved) return saved;
  const made = generateVAPIDKeys();
  await db.query('insert into push_keys (public_key, private_key) values ($1, $2) on conflict do nothing', [
    made.publicKey, made.privateKey,
  ]);
  return read();
}

export function pushRoutes(db: Db): Router {
  const router = Router();
  const limiter = createRateLimiter(10, 60_000);

  router.get('/:id/push/key', async (_req, res) => {
    res.json({ key: (await getPushKeys(db)).publicKey });
  });

  // No login needed: a phone's address is all we save, and it says nothing
  // about the person.
  router.post('/:id/push', async (req, res) => {
    const body = subscriptionInput.safeParse(req.body ?? {});
    if (!body.success) return void res.status(400).json({ error: body.error.issues[0]?.message });
    if (!limiter.tryUse(String(req.ip))) {
      return void res.status(429).json({ error: 'Slow down and try again in a minute' });
    }
    const { rows } = await db.query<{ gameNo: number }>(
      `insert into push_subscriptions (endpoint, match_id, game_no, p256dh, auth)
       select $2, id, game_no, $3, $4 from matches where id = $1
       on conflict (endpoint) do update
       set match_id = excluded.match_id, game_no = excluded.game_no, p256dh = excluded.p256dh, auth = excluded.auth
       returning game_no as "gameNo"`,
      [req.params.id, body.data.endpoint, body.data.keys.p256dh, body.data.keys.auth],
    );
    if (!rows[0]) return void res.status(404).json({ error: 'Match not found' });
    res.status(201).json(rows[0]);
  });

  // Only this phone knows its address, so knowing it is enough to stop.
  router.post('/:id/push/stop', async (req, res) => {
    const body = z.object({ endpoint }).safeParse(req.body ?? {});
    if (!body.success) return void res.status(400).json({ error: body.error.issues[0]?.message });
    await db.query('delete from push_subscriptions where endpoint = $1', [body.data.endpoint]);
    res.json({ stopped: true });
  });

  return router;
}

export async function createSender(db: Db): Promise<SendPush> {
  const keys = await getPushKeys(db);
  return (subscription, notice) =>
    sendNotification(subscription, JSON.stringify(notice), {
      vapidDetails: { subject: CONTACT, ...keys },
      TTL: EXPIRES_AFTER_S,
      urgency: 'high',
      timeout: 8000,
    });
}

const ways: Record<string, string> = {
  bowled: 'bowled', caught: 'caught', lbw: 'lbw', runout: 'run out', stumped: 'stumped',
};

function noticeFor({ wicket, result, battingTeam, score }: Ball): Notice | null {
  const now = `${battingTeam} ${score.runs}/${score.wickets} after ${score.overs} overs`;
  if (result) return { title: result, body: `${now}. Your wicket alerts for this game are finished.` };
  if (wicket) return { title: `OUT! ${wicket.playerOut}, ${ways[wicket.type]}`, body: now };
  return null;
}

// Called for every ball after it was sent to the open pages. Never throws.
export function createWicketAlerts(db: Db, send: SendPush) {
  return async function add(ball: Ball): Promise<void> {
    const notice = noticeFor(ball);
    if (!notice) return;
    try {
      const { rows } = await db.query<{ endpoint: string; p256dh: string; auth: string }>(
        'select endpoint, p256dh, auth from push_subscriptions where match_id = $1 and game_no = $2',
        [ball.matchId, ball.gameNo],
      );
      const gone: string[] = [];
      const queue = rows.values();
      // Ten at a time, so many fans cannot use up our connections.
      const worker = async () => {
        for (const { endpoint, p256dh, auth } of queue) {
          await send({ endpoint, keys: { p256dh, auth } }, notice).catch((error) => {
            // 404 and 410 mean that this phone does not want messages any more.
            if (error.statusCode === 404 || error.statusCode === 410) gone.push(endpoint);
            else console.error('Could not send an alert:', error.statusCode ?? error.message);
          });
        }
      };
      await Promise.all(Array.from({ length: 10 }, worker));
      if (gone.length > 0) await db.query('delete from push_subscriptions where endpoint = any($1)', [gone]);
      if (ball.result) {
        await db.query('delete from push_subscriptions where match_id = $1 and game_no <= $2', [ball.matchId, ball.gameNo]);
      }
    } catch (error) {
      console.error('Could not send wicket alerts:', (error as Error).message);
    }
  };
}
