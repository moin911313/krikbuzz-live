import type { IncomingMessage, Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { ballsAfter, type Ball } from './balls.js';
import type { Db } from './db.js';
import { getLastSeq, sinceInput } from './matches.js';

// The hub keeps one open connection to every fan and sends them each ball.
//
// The one rule that makes it reliable: we remember the last seq each fan got.
//   - The new ball is exactly the next one  -> send it.
//   - Any other case (just joined, ball missing) -> read the missing balls from
//     the database and send them in order.
// So a fan never gets a gap, a repeat or a ball in the wrong order.

const PING_EVERY_MS = 25_000;
const MAX_WAITING_BYTES = 1_000_000;

// Codes from 4000 up are for apps. The website uses them to know that trying
// again will not help.
const BAD_REQUEST = 4400;
const NOT_FOUND = 4404;

type Fan = {
  socket: WebSocket;
  matchId: string;
  lastSeq: number;
  catchingUp: boolean; // reading missed balls from the database right now
  newBallCame: boolean; // a ball arrived while catching up, so look again
  answeredPing: boolean;
};

export function createHub(server: Server, db: Db) {
  // Fans only listen here, so a big incoming message is never needed.
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  const rooms = new Map<string, Set<Fan>>(); // match id -> its fans

  function send(fan: Fan, ball: Ball, text = JSON.stringify(ball)) {
    // A very slow phone would fill our memory with waiting messages. We drop the
    // connection. The website connects again and gets the missed balls.
    if (fan.socket.bufferedAmount > MAX_WAITING_BYTES) return fan.socket.terminate();
    fan.socket.send(text);
    fan.lastSeq = ball.seq;
  }

  async function catchUp(fan: Fan) {
    if (fan.catchingUp) {
      fan.newBallCame = true;
      return;
    }
    fan.catchingUp = true;
    try {
      do {
        fan.newBallCame = false;
        for (const ball of await ballsAfter(db, fan.matchId, fan.lastSeq)) send(fan, ball);
      } while (fan.newBallCame); // one more look, or that ball would be lost
    } catch (error) {
      console.error('Could not read missed balls:', (error as Error).message);
      fan.socket.close(1011, 'Please connect again');
    } finally {
      fan.catchingUp = false;
    }
  }

  // Called for every new ball, after it is saved.
  function publish(ball: Ball) {
    const text = JSON.stringify(ball); // made once, not once per fan
    for (const fan of rooms.get(ball.matchId) ?? []) {
      if (ball.seq === fan.lastSeq + 1 && !fan.catchingUp) send(fan, ball, text);
      else if (ball.seq > fan.lastSeq) void catchUp(fan);
    }
  }

  // For messages that are not balls. They have no seq and are not replayed.
  function broadcast(matchId: string, message: object) {
    const text = JSON.stringify(message);
    for (const fan of rooms.get(matchId) ?? []) fan.socket.send(text);
  }

  const isWatched = (matchId: string) => rooms.has(matchId);

  async function join(socket: WebSocket, request: IncomingMessage) {
    const query = new URL(request.url ?? '', 'http://localhost').searchParams;
    const matchId = query.get('matchId');
    const since = sinceInput.optional().safeParse(query.get('since') ?? undefined);
    if (!matchId || !since.success) return socket.close(BAD_REQUEST, 'matchId or since is wrong');

    const newest = await getLastSeq(db, matchId);
    if (newest === null) return socket.close(NOT_FOUND, 'Match not found');
    if (socket.readyState !== WebSocket.OPEN) return; // left while we were looking

    const fan: Fan = {
      socket,
      matchId,
      // Without "since", start from now. A number from the future would hide all
      // new balls, so it can never be more than the newest ball.
      lastSeq: Math.min(since.data ?? newest, newest),
      catchingUp: false,
      newBallCame: false,
      answeredPing: true,
    };
    const room = rooms.get(matchId) ?? new Set();
    rooms.set(matchId, room.add(fan));
    socket.on('pong', () => {
      fan.answeredPing = true;
    });
    socket.on('close', () => {
      room.delete(fan);
      if (room.size === 0 && rooms.get(matchId) === room) rooms.delete(matchId);
    });

    // Join first, then read. In the other order, a ball bowled in between would
    // be missed.
    await catchUp(fan);
  }

  // A WebSocket starts as a normal HTTP request that asks to "upgrade".
  server.on('upgrade', (request, socket, head) => {
    if (request.url?.split('?')[0] !== '/ws') {
      return socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    }
    sockets.handleUpgrade(request, socket, head, (webSocket) => {
      webSocket.on('error', () => webSocket.terminate());
      join(webSocket, request).catch((error) => {
        console.error('Could not join:', error.message);
        webSocket.close(1011, 'Please connect again');
      });
    });
  });

  // A phone that loses network does not say goodbye. If it did not answer the
  // last ping, it is gone.
  const pings = setInterval(() => {
    for (const room of rooms.values()) {
      for (const fan of room) {
        if (!fan.answeredPing) {
          fan.socket.terminate();
          continue;
        }
        fan.answeredPing = false;
        fan.socket.ping();
      }
    }
  }, PING_EVERY_MS);

  function close() {
    clearInterval(pings);
    // 1001 means "going away". The website then connects to the new server.
    for (const socket of sockets.clients) socket.close(1001, 'Server is restarting');
  }

  return { publish, broadcast, isWatched, close };
}
