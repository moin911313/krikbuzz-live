import { useEffect, useState } from 'react';
import { api } from './api';
import { connectToMatch } from './connectToMatch';
import type { Ball, ChatMessage, LeaderboardRow, Match } from './types';

export type MatchStatus = 'loading' | 'live' | 'reconnecting' | 'notFound' | 'error';

const BALLS_ON_OPEN = 30;
const BALLS_TO_KEEP = 200; // so a page left open all day stays fast

// Loads the match, then keeps its balls up to date. Newest ball first.
// "onChat" must stay the same function, or we would connect again.
export function useMatch(matchId: string, onChat: (message: ChatMessage) => void) {
  const [match, setMatch] = useState<Match | null>(null);
  const [balls, setBalls] = useState<Ball[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardRow[] | null>(null);
  const [status, setStatus] = useState<MatchStatus>('loading');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let gone = false; // the page changed while we were loading
    let stop = () => {};
    setStatus('loading');
    setBalls([]);

    api<{ matches: Match[] }>('/matches')
      .then(({ matches }) => {
        if (gone) return;
        const found = matches.find((one) => one.id === matchId);
        if (!found) return setStatus('notFound');
        setMatch(found);
        stop = connectToMatch(matchId, Math.max(0, found.lastSeq - BALLS_ON_OPEN), {
          onStatus: setStatus,
          onLeaderboard: setLeaderboard,
          onChat,
          // A better line for balls we already show.
          onCommentary: (lines) =>
            setBalls((old) =>
              old.map((ball) => {
                const line = lines.find((one) => one.seq === ball.seq);
                return line ? { ...ball, commentary: line.text } : ball;
              }),
            ),
          onBall: (ball) => setBalls((old) => [ball, ...old].slice(0, BALLS_TO_KEEP)),
        });
      })
      .catch(() => {
        if (!gone) setStatus('error');
      });

    // Later changes come through the WebSocket, after every over.
    api<{ leaderboard: LeaderboardRow[] }>(`/matches/${matchId}/leaderboard`)
      .then((data) => {
        if (!gone) setLeaderboard((now) => now ?? data.leaderboard);
      })
      .catch(() => {});

    return () => {
      gone = true;
      stop();
    };
  }, [matchId, attempt, onChat]);

  return { match, balls, leaderboard, status, retry: () => setAttempt((count) => count + 1) };
}
