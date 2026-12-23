import { createServer } from 'node:http';
import { createApp } from './app.js';
import { config } from './config.js';
import { createPool } from './db.js';
import { migrate } from './migrate.js';

const pool = createPool(config.databaseUrl);

// The tables must be ready before the first fan arrives.
try {
  const added = await migrate(pool);
  if (added.length > 0) console.log(`Database updated: ${added.join(', ')}`);
} catch (error) {
  console.error('Could not prepare the database. On your computer, run "npm run db:start" first.');
  console.error(error);
  process.exit(1);
}

// We make the HTTP server ourselves (instead of app.listen) because the
// WebSocket hub will share this same server and port.
const server = createServer(createApp({ db: pool }));

server.listen(config.port, () => {
  console.log(`Server is running on http://localhost:${config.port}`);
});

// When the host restarts us, finish cleanly.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close(async () => {
      await pool.end();
      process.exit(0);
    });
  });
}
