import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { createGeminiAsk } from './ask.js';
import { createAdmin } from './auth.js';
import { createCommentator, createGemini } from './commentary.js';
import { config } from './config.js';
import { createPool } from './db.js';
import { createHub } from './hub.js';
import { migrate } from './migrate.js';
import { createModerator } from './moderation.js';
import { getLeaderboard } from './predictions.js';
import { createSender, createWicketAlerts } from './push.js';
import { startSimulator } from './simulator.js';
import { createGeminiSummary, createSummarizer } from './summary.js';

const pool = createPool(config.databaseUrl, config.databaseCa);

// The tables and the admin must be ready before the first fan arrives.
let sendPush;
try {
  const added = await migrate(pool);
  if (added.length > 0) console.log(`Database updated: ${added.join(', ')}`);
  await createAdmin(pool, config.adminEmail, config.adminPassword);
  sendPush = await createSender(pool);
} catch (error) {
  console.error('Could not prepare the database. On your computer, run "npm run db:start" first.');
  console.error(error);
  process.exit(1);
}

// We make the HTTP server ourselves (instead of app.listen) because the
// WebSocket hub shares this same server and port.
const server = createServer(
  createApp({
    db: pool,
    jwtSecret: config.jwtSecret,
    moderate: createModerator(config.geminiApiKey),
    askAi: config.geminiApiKey ? createGeminiAsk(config.geminiApiKey) : null,
    websiteFolder: fileURLToPath(new URL('../../web/dist', import.meta.url)),
    onChatMessage: (message) => hub.broadcast(message.matchId, { type: 'chat', message }),
  }),
);
if (!config.geminiApiKey) console.log('GEMINI_API_KEY is not set: no AI commentary, simple answers, and chat uses only the word list.');

server.listen(config.port, () => {
  console.log(`Server is running on http://localhost:${config.port}`);
});

const hub = createHub(server, pool);
const commentator =
  config.geminiApiKey &&
  createCommentator({
    db: pool,
    askAi: createGemini(config.geminiApiKey),
    isWatched: hub.isWatched,
    onLines: (matchId, lines) => hub.broadcast(matchId, { type: 'commentary', lines }),
  });
const summarize = createSummarizer({
  db: pool,
  askAi: config.geminiApiKey ? createGeminiSummary(config.geminiApiKey) : null,
  isWatched: hub.isWatched,
  onSummary: (matchId, summary) => hub.broadcast(matchId, { type: 'summary', summary }),
});
const alertWickets = createWicketAlerts(pool, sendPush);
const stopSimulator = startSimulator(pool, (ball) => {
  hub.publish(ball);
  if (commentator) void commentator.add(ball); // not awaited: the next ball never waits for AI
  void summarize(ball);
  void alertWickets(ball);
  // An over is finished, so the points changed. We read the table once and send
  // it to everybody, instead of every fan asking for it.
  if (ball.ended) {
    getLeaderboard(pool, ball.matchId)
      .then((leaderboard) => hub.broadcast(ball.matchId, { type: 'leaderboard', leaderboard }))
      .catch((error) => console.error('Could not send the leaderboard:', error.message));
  }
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
