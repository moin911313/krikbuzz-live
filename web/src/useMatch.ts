import { useEffect, useState } from 'react';
import { api } from './api';
import { connectToMatch } from './connectToMatch';
import { readSavedMatch, saveMatch } from './savedMatch';
import type { Ball, ChatMessage, LeaderboardRow, Match, Summary } from './types';

export type MatchStatus = 'loading' | 'live' | 'reconnecting' | 'offline' | 'notFound' | 'error';

const BALLS_ON_OPEN = 30;
const BALLS_TO_KEEP = 200; // so a page left open all day stays fast
const TRY_AGAIN_MS = 5000;

// Loads the match, then keeps its balls up to date. Newest ball first.
// "onChat" must stay the same function, or we would connect again.
export function useMatch(matchId: string, onChat: (message: ChatMessage) => void) {
  const [match, setMatch] = useState<Match | null>(null);
  const [balls, setBalls] = useState<Ball[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardRow[] | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null); // of the last finished innings
  const [status, setStatus] = useState<MatchStatus>('loading');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let gone = false; // the page changed while we were loading
    let stop = () => {};
    let retryTimer: number | undefined;
    let shownSeq = 0; // the newest ball of the saved scorecard, if we show it
    setStatus('loading');
    setBalls([]);

    async function load() {
      clearTimeout(retryTimer);
      window.removeEventListener('online', load);
      try {
        const { matches } = await api<{ matches: Match[] }>('/matches', { timeoutMs: 8000 });
        if (gone) return;
        const found = matches.find((one) => one.id === matchId);
        if (!found) return setStatus('notFound');
        setMatch(found);
        // The saved balls can stay if not too many are missing after them.
        const missing = found.lastSeq - shownSeq;
        const canContinue = shownSeq > 0 && missing >= 0 && missing <= BALLS_TO_KEEP;
        if (!canContinue) setBalls([]);
        connect(canContinue ? shownSeq : Math.max(0, found.lastSeq - BALLS_ON_OPEN));
        loadLeaderboard();
        loadSummary();
      } catch {
        if (gone) return;
        const saved = readSavedMatch(matchId);
        if (saved) {
          shownSeq = saved.balls[0]!.seq;
          setMatch(saved.match);
          setBalls(saved.balls);
        }
        setStatus(saved ? 'offline' : 'error');
        retryTimer = window.setTimeout(load, TRY_AGAIN_MS);
        window.addEventListener('online', load);
      }
    }

    function connect(since: number) {
      stop = connectToMatch(matchId, since, {
        onStatus: setStatus,
        onLeaderboard: setLeaderboard,
        onChat,
        onSummary: setSummary,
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
    }

    // Later changes come through the WebSocket, after every over.
    function loadLeaderboard() {
      api<{ leaderboard: LeaderboardRow[] }>(`/matches/${matchId}/leaderboard`)
        .then((data) => {
          if (!gone) setLeaderboard((now) => now ?? data.leaderboard);
        })
        .catch(() => {});
    }

    function loadSummary() {
      api<{ summaries: Summary[] }>(`/matches/${matchId}/summaries`)
        .then((data) => {
          if (!gone) setSummary((now) => now ?? data.summaries[0] ?? null);
        })
        .catch(() => {});
    }

    void load();
    return () => {
      gone = true;
      clearTimeout(retryTimer);
      window.removeEventListener('online', load);
      stop();
    };
  }, [matchId, attempt, onChat]);

  // Every new ball or better line goes into the saved scorecard.
  useEffect(() => {
    if (match && balls.length > 0) saveMatch({ match, balls });
  }, [match, balls]);

  return { match, balls, leaderboard, summary, status, retry: () => setAttempt((count) => count + 1) };
}
