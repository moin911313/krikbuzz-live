import type { Ball } from './balls.js';
import { problemWith } from './commentaryCheck.js';
import type { Db } from './db.js';

// AI commentary. The ball is already saved and sent with a simple line before
// this file does anything, so the score never waits for AI.
//
//   ball -> small group -> AI -> our check -> database -> fans
//
// A group, because the free plan allows about 15 calls a minute and we bowl 24
// balls a minute. Any failure just means the simple line stays.

export type Line = { seq: number; text: string };
// Asks one model for lines. Throws if it gives no usable answer.
export type AskAi = (model: string, balls: Ball[]) => Promise<Line[]>;

const BALLS_PER_CALL = 3;
const REST_MS = 60_000; // after "over the limit", leave that model alone
const AI_TIMEOUT_MS = 8000;
// The second one is used when the first fails. Each has its own free limit.
const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];

export class OverLimit extends Error {}

// Only what happened on this ball. No score, no over, no statistics: what the AI
// does not know, it is less likely to write about.
function whatHappened({ runsBat, extraType, wicket }: Ball): string {
  const bat = ['no run', 'a single', 'two runs', 'three runs', 'a four', '', 'a six'][runsBat]!;
  const ways: Record<string, string> = {
    bowled: 'bowled', caught: 'caught', lbw: 'lbw', stumped: 'stumped', runout: 'run out',
  };
  if (wicket) return `WICKET: ${wicket.playerOut} is out, ${ways[wicket.type]}`;
  if (extraType === 'wide') return 'a wide';
  if (extraType === 'noball') return runsBat > 0 ? `a no-ball, and ${bat} off the bat` : 'a no-ball';
  if (extraType) return extraType === 'bye' ? 'one bye' : 'one leg bye';
  return bat;
}

const rules = `You are a lively cricket commentator. Write one line for each ball, in simple English, 6 to 15 words.
- Each line stands alone. Never mention other balls.
- Use only the facts of that ball. "result" is everything that happened.
- Name the batter or the bowler. If a player is out, name that player and say how.
- Never write digits, scores, milestones, records, field positions, places or other people.
- You did not see how it was bowled or played. Never write blocks, defends, beats, edges, drives or similar.
- Put the energy into feeling, not into new facts.`;

const answerShape = {
  type: 'ARRAY',
  items: {
    type: 'OBJECT',
    properties: { seq: { type: 'INTEGER' }, text: { type: 'STRING' } },
    required: ['seq', 'text'],
  },
};

export function createGemini(apiKey: string): AskAi {
  return async (model, balls) => {
    const facts = balls.map((ball) => ({
      seq: ball.seq, bowler: ball.bowler, batter: ball.batter, result: whatHappened(ball),
    }));
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: rules }] },
          contents: [{ role: 'user', parts: [{ text: JSON.stringify(facts) }] }],
          generationConfig: { responseMimeType: 'application/json', responseSchema: answerShape },
        }),
        signal: AbortSignal.timeout(AI_TIMEOUT_MS),
      },
    );
    if (response.status === 429) throw new OverLimit('over the free limit');
    if (!response.ok) throw new Error(`AI answered ${response.status}`);
    const data = (await response.json()) as any;
    const parts: { text?: string }[] = data.candidates?.[0]?.content?.parts ?? [];
    const lines: unknown = JSON.parse(parts.map((part) => part.text ?? '').join(''));
    if (!Array.isArray(lines)) throw new Error('AI did not send a list');
    return lines.filter((line) => Number.isInteger(line?.seq) && typeof line?.text === 'string');
  };
}

type Options = {
  db: Db;
  askAi: AskAi;
  isWatched: (matchId: string) => boolean;
  onLines: (matchId: string, lines: Line[]) => void;
};

export function createCommentator({ db, askAi, isWatched, onLines }: Options) {
  const waiting = new Map<string, Ball[]>(); // match id -> balls without an AI line
  const restUntil = new Map<string, number>(); // model -> when we may use it again

  async function askSomeModel(balls: Ball[]): Promise<Line[]> {
    for (const model of MODELS) {
      if (Date.now() < (restUntil.get(model) ?? 0)) continue;
      try {
        return await askAi(model, balls);
      } catch (error) {
        if (error instanceof OverLimit) restUntil.set(model, Date.now() + REST_MS);
        console.error(`Commentary from ${model} failed:`, (error as Error).message);
      }
    }
    return [];
  }

  async function write(matchId: string, balls: Ball[]) {
    const answers = new Map((await askSomeModel(balls)).map((line) => [line.seq, line.text.trim()]));
    const good: Line[] = [];
    for (const ball of balls) {
      const text = answers.get(ball.seq);
      if (text === undefined) continue;
      const problem = problemWith(text, ball);
      if (problem) console.log(`Commentary refused (${problem}): ${text}`);
      else good.push({ seq: ball.seq, text });
    }
    if (good.length === 0) return;
    // Save first, then send, like the balls: a fan who joins later reads it.
    await db.query(
      `update balls set commentary = new.text, commentary_by = 'ai'
       from unnest($2::int[], $3::text[]) as new (seq, text)
       where balls.match_id = $1 and balls.seq = new.seq`,
      [matchId, good.map((line) => line.seq), good.map((line) => line.text)],
    );
    onLines(matchId, good);
  }

  // Called for every new ball. Returns at once. The promise is only for tests.
  function add(ball: Ball): Promise<void> {
    if (!isWatched(ball.matchId)) {
      waiting.delete(ball.matchId); // nobody would read it, so save the AI call
      return Promise.resolve();
    }
    const group = [...(waiting.get(ball.matchId) ?? []), ball];
    if (group.length < BALLS_PER_CALL && !ball.wicket) {
      waiting.set(ball.matchId, group);
      return Promise.resolve();
    }
    waiting.delete(ball.matchId);
    return write(ball.matchId, group).catch((error) =>
      console.error('Could not save commentary:', error.message),
    );
  }

  return { add };
}
