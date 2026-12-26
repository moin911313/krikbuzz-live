import compression from 'compression';
import express, { type NextFunction, type Request, type Response } from 'express';
import { askRoutes, type AskAboutFacts } from './ask.js';
import { createAuth } from './auth.js';
import { chatRoutes, type ChatMessage } from './chat.js';
import type pg from 'pg';
import { matchRoutes } from './matches.js';
import type { Moderate } from './moderation.js';
import { predictionRoutes } from './predictions.js';
import { pushRoutes } from './push.js';
import { summaryRoutes } from './summary.js';

type Options = {
  db: pg.Pool;
  jwtSecret: string;
  moderate: Moderate;
  askAi: AskAboutFacts | null; // null: answer the common questions without AI
  onChatMessage: (message: ChatMessage) => void;
  websiteFolder?: string; // the built website, on the live server
};

// The app receives everything it needs from outside, so tests can pass their
// own database and a pretend AI.
export function createApp({ db, jwtSecret, moderate, askAi, onChatMessage, websiteFolder }: Options) {
  const app = express();
  const auth = createAuth(db, jwtSecret);
  app.disable('x-powered-by');
  // The live host puts one proxy in front of us. This gives us the fan's real
  // address in req.ip instead of the proxy's.
  app.set('trust proxy', 1);
  // Makes big answers about 10 times smaller, such as a long list of balls.
  app.use(compression());
  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff', // never guess a file type
      'X-Frame-Options': 'DENY', // no other site may show our page inside its own
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    });
    next();
  });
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
  app.use('/api/matches', summaryRoutes(db));
  app.use('/api/matches', pushRoutes(db));

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  // One server for the website and the API, so there is one address and one free
  // service. File names in /assets change with their content, so phones may keep
  // them. The page itself is always checked, or fans would keep an old version.
  if (websiteFolder) {
    app.use(
      express.static(websiteFolder, {
        setHeaders: (res, file) =>
          res.set(
            'Cache-Control',
            /[\\/]assets[\\/]/.test(file) ? 'public, max-age=31536000, immutable' : 'no-cache',
          ),
      }),
    );
  }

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
