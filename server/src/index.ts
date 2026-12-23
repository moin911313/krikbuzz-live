import { createServer } from 'node:http';
import { createApp } from './app.js';
import { config } from './config.js';
import { checkDatabase, pool } from './db.js';

// We make the HTTP server ourselves (instead of app.listen) because the
// WebSocket hub will share this same server and port.
const server = createServer(createApp({ checkDatabase }));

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
