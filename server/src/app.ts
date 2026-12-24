import express, { type NextFunction, type Request, type Response } from 'express';
import { askRoutes, type AskAboutFacts } from './ask.js';
import { createAuth } from './auth.js';
import { chatRoutes, type ChatMessage } from './chat.js';
import type pg from 'pg';
import { matchRoutes } from './matches.js';
import type { Moderate } from './moderation.js';
import { predictionRoutes } from './predictions.js';

type Options = {
  db: pg.Pool;
  jwtSecret: string;
  moderate: Moderate;
  askAi: AskAboutFacts | null; // null: answer the common questions without AI
  onChatMessage: (message: ChatMessage) => void;
};

// The app receives everything it needs from outside, so tests can pass their
// own database and a pretend AI.
export function createApp({ db, jwtSecret, moderate, askAi, onChatMessage }: Options) {
  const app = express();
  const auth = createAuth(db, jwtSecret);
  app.disable('x-powered-by');
  // The live host puts one proxy in front of us. This gives us the fan's real
  // address in req.ip instead of the proxy's.
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '20kb' }));

  // "ok" means the server is up AND it can reach the database.
  app.get('/api/health', async (_req, res) => {
    try {
      await db.query('select 1');
      res.json({ status: 'ok' });
    } catch {
      res.status(503).json({ status: 'error' });
    }
  });

  app.use('/api/auth', auth.routes);
  app.use('/api/matches', matchRoutes(db, auth.requireAdmin));
  app.use('/api/matches', predictionRoutes(db, auth.requireUser));
  app.use(
    '/api/matches',
    chatRoutes({ db, requireUser: auth.requireUser, moderate, onMessage: onChatMessage }),
  );

  app.use('/api/matches', askRoutes(db, askAi));

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  // Every unexpected error ends here. The fan gets a short message and the
  // details stay in our log. Express needs all four arguments to see this
  // as an error handler.
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status = (error as { status?: number }).status ?? 500;
    if (status >= 500) console.error(error);
    res.status(status).json({ error: status >= 500 ? 'Something went wrong' : 'Bad request' });
  });

  return app;
}
