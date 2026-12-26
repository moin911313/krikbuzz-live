import type { Ball, ChatMessage, CommentaryLine, LeaderboardRow, Summary } from './types';

type Handlers = {
  onBall: (ball: Ball) => void;
  onLeaderboard: (rows: LeaderboardRow[]) => void;
  onChat: (message: ChatMessage) => void;
  onCommentary: (lines: CommentaryLine[]) => void;
  onSummary: (summary: Summary) => void;
  onStatus: (status: 'live' | 'reconnecting' | 'offline' | 'notFound') => void;
};

// A live match has a ball every 2.5 seconds. Silence for this long means the
// connection is dead, even if the phone has not noticed yet.
const SILENCE_MS = 10_000;

// Keeps a WebSocket open for as long as the page needs it. After a lost
// connection it connects again and asks for everything after the last ball.
export function connectToMatch(matchId: string, since: number, { onBall, onLeaderboard, onChat, onCommentary, onSummary, onStatus }: Handlers) {
  let lastSeq = since;
  let failures = 0;
  let stopped = false;
  let socket: WebSocket;
  let retryTimer: number | undefined;
  let silenceTimer: number | undefined;

  function connect() {
    clearTimeout(retryTimer);
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
    const query = new URLSearchParams({ matchId, since: String(lastSeq) });
    const current = new WebSocket(`${scheme}://${location.host}/ws?${query}`);
    socket = current;
    watchForSilence(current);

    current.onmessage = ({ data }) => {
      if (current !== socket) return; // from a connection we already replaced
      watchForSilence(current);
      const message = JSON.parse(data);
      if (message.type === 'leaderboard') return onLeaderboard(message.leaderboard);
      if (message.type === 'commentary') return onCommentary(message.lines);
      if (message.type === 'summary') return onSummary(message.summary);
      if (message.type === 'chat') return onChat(message.message);
      if (message.type !== 'ball' || message.seq <= lastSeq) return;
      lastSeq = message.seq;
      failures = 0;
      onStatus('live');
      onBall(message);
    };
    current.onclose = ({ code }) => {
      if (current === socket) lost(code);
    };
  }

  function watchForSilence(current: WebSocket) {
    clearTimeout(silenceTimer);
    silenceTimer = window.setTimeout(() => {
      // close() can wait a long time for an answer on a dead line, so do not
      // wait for onclose.
      current.onclose = null;
      current.close();
      lost();
    }, SILENCE_MS);
  }

  function lost(code?: number) {
    clearTimeout(silenceTimer);
    if (stopped) return;
    if (code === 4404 || code === 4400) return onStatus('notFound'); // trying again will not help
    // A short break is normal. After a few tries, say that the score is old.
    onStatus(failures >= 3 || !navigator.onLine ? 'offline' : 'reconnecting');
    // Wait 0.5, 1, 2, 4, then at most 8 seconds. The random part stops all
    // fans from coming back in the same moment after a server restart.
    const delay = Math.min(500 * 2 ** failures, 8000) * (0.5 + Math.random() / 2);
    failures += 1;
    retryTimer = window.setTimeout(connect, delay);
  }

  // The phone says the internet is back: do not wait for the timer.
  function backOnline() {
    if (socket.readyState === WebSocket.OPEN) return;
    socket.onclose = null;
    socket.close();
    connect();
  }
  window.addEventListener('online', backOnline);
  connect();

  return function stop() {
    stopped = true;
    clearTimeout(retryTimer);
    clearTimeout(silenceTimer);
    window.removeEventListener('online', backOnline);
    socket.onclose = null;
    socket.close();
  };
}
