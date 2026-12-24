import { createServer } from 'node:http';
import { createApp } from './app.js';
import { createAdmin } from './auth.js';
import { config } from './config.js';
import { createPool } from './db.js';
import { createHub } from './hub.js';
import { migrate } from './migrate.js';
import { startSimulator } from './simulator.js';

const pool = createPool(config.databaseUrl);

// The tables and the admin must be ready before the first fan arrives.
try {
  const added = await migrate(pool);
  if (added.length > 0) console.log(`Database updated: ${added.join(', ')}`);
  await createAdmin(pool, config.adminEmail, config.adminPassword);
} catch (error) {
  console.error('Could not prepare the database. On your computer, run "npm run db:start" first.');
  console.error(error);
  process.exit(1);
}

// We make the HTTP server ourselves (instead of app.listen) because the
// WebSocket hub shares this same server and port.
const server = createServer(createApp({ db: pool, jwtSecret: config.jwtSecret }));

server.listen(config.port, () => {
  console.log(`Server is running on http://localhost:${config.port}`);
});

const hub = createHub(server, pool);
const stopSimulator = startSimulator(pool, (ball) => {
  hub.publish(ball);
  if (ball.result) console.log(`Game ${ball.gameNo} finished: ${ball.result}`);
});

// When the host restarts us, finish cleanly: no new balls, tell the fans to
// connect again, finish open requests, close the database.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    await stopSimulator();
    hub.close();
    server.close(async () => {
      await pool.end();
      process.exit(0);
    });
  });
}
