import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import type { Bucket, LeaderboardRow, Prediction } from './types';

// The fan's own guesses. "leaderboard" changes after every over, which is
// also the moment when our guesses get their points.
export function usePredictions(matchId: string, token: string | null, leaderboard: LeaderboardRow[] | null) {
  const [mine, setMine] = useState<Prediction[]>([]);

  const load = useCallback(async () => {
    if (!token) return [];
    const path = `/matches/${matchId}/predictions/me`;
    return (await api<{ predictions: Prediction[] }>(path, { token })).predictions;
  }, [matchId, token]);

  useEffect(() => {
    let gone = false;
    load()
      .then((predictions) => {
        if (!gone) setMine(predictions);
      })
      .catch(() => {}); // keep the old list, the next over tries again
    return () => {
      gone = true;
    };
  }, [load, leaderboard]);

  async function predict(innings: number, over: number, bucket: Bucket) {
    await api(`/matches/${matchId}/predictions`, { token, body: { innings, over, bucket } });
    setMine(await load());
  }

  return { mine, predict };
}
