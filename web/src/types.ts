// The shapes the server sends. They match server/src/balls.ts and auth.ts.
export type Match = {
  id: string;
  title: string;
  teamA: string;
  teamB: string;
  oversPerInnings: number;
  status: 'upcoming' | 'live' | 'finished';
  lastSeq: number;
};

export type Ball = {
  type: 'ball';
  seq: number;
  gameNo: number;
  innings: number;
  battingTeam: string;
  over: number;
  ball: number;
  batter: string;
  nonStriker: string;
  bowler: string;
  runs: number;
  runsBat: number;
  extraType: 'wide' | 'noball' | 'bye' | 'legbye' | null;
  wicket: { type: string; playerOut: string } | null;
  score: { runs: number; wickets: number; overs: string; runRate: number; target: number | null };
  ended: 'over' | 'innings' | 'game' | null;
  result: string | null;
  commentary: string | null;
  createdAt: string;
};

export type CommentaryLine = { seq: number; text: string };

export type Summary = {
  gameNo: number;
  innings: number;
  battingTeam: string;
  score: string;
  text: string;
  highlights: string[];
  writtenBy: 'ai' | 'template';
};

export type User = { id: number; email: string; name: string; role: 'fan' | 'admin' };

export type Bucket = '0-5' | '6-10' | '11+';

export type Prediction = {
  gameNo: number;
  innings: number;
  over: number;
  bucket: Bucket;
  overRuns: number | null;
  points: number | null;
};

export type LeaderboardRow = {
  rank: number;
  userId: number;
  name: string;
  points: number;
  correct: number;
  predictions: number;
};

export type ChatMessage = {
  id: number;
  matchId: string;
  userId: number;
  name: string;
  text: string;
  createdAt: string;
};
