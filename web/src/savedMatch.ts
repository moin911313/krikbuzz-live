import type { Ball, Match } from './types';

// The last scorecard, kept on the phone. It is shown only without internet, and
// always with its time, so nobody takes it for the live score.
export type SavedMatch = { match: Match; balls: Ball[] }; // newest ball first

const BALLS_TO_SAVE = 60;
const key = (matchId: string) => `krikbuzz-saved-${matchId}`;

export function saveMatch({ match, balls }: SavedMatch) {
  try {
    localStorage.setItem(key(match.id), JSON.stringify({ match, balls: balls.slice(0, BALLS_TO_SAVE) }));
  } catch {
    // The phone is full or does not allow saving. The live page still works.
  }
}

export function readSavedMatch(matchId: string): SavedMatch | null {
  try {
    const saved = JSON.parse(localStorage.getItem(key(matchId)) ?? 'null');
    // "createdAt" is what we show as the time, so a copy without it is no use.
    return saved?.match?.id === matchId && saved.balls?.[0]?.createdAt ? saved : null;
  } catch {
    return null;
  }
}
