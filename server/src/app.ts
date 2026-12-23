import express, { type NextFunction, type Request, type Response } from 'express';
import type { Db } from './db.js';
import { matchRoutes } from './matches.js';

// The app receives the database from outside, so tests can pass their own.
export function createApp({ db }: { db: Db }) {
  const app = express();
  app.disable('x-powered-by');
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

  app.use('/api/matches', matchRoutes(db));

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
