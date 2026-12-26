import { Router } from 'express';
import { isTrueTo } from './ask.js';
import { toBall, type Ball } from './balls.js';
import type { Db } from './db.js';
import { matchFacts, type Fact } from './facts.js';
import { askGemini, createFallback } from './gemini.js';
import { getLastSeq, listMatches, type Match } from './matches.js';

// The report after an innings: a short text and 3 highlights.
//   1. Our code counts the facts and writes a simple report. Fans get it at once.
//   2. The AI writes a livelier one. For each sentence it must say which facts
//      it used, and we check the sentence against exactly those facts.
//   3. A part that fails the check keeps our simple version.

export type Summary = {
  gameNo: number;
  innings: number;
  battingTeam: string;
  score: string;
  text: string;
  highlights: string[];
  writtenBy: 'ai' | 'template';
};
export type Part = { text: string; used: string[] };
export type AskForSummary = (model: string, facts: Fact[]) => Promise<{ summary: Part; highlights: Part[] }>;

const MODELS = ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'];
const AI_TIMEOUT_MS = 15_000; // nobody waits for it: the simple report is already there
const GAMES_TO_KEEP = 5;

const rules = `You write a short report after an innings of a cricket match, in lively, simple English.
- "summary": 1 or 2 sentences, at most 40 words: the score and what it means for the match.
- "highlights": exactly 3, each one sentence of at most 15 words, each about a different thing.
- For every part, "used" lists the ids of the facts it is based on. Use only these facts.
- Write numbers as digits, exactly as in the facts. Never calculate, estimate or compare numbers.
- If the match has a result, use the words of that fact: "<team> won by ...".
- Do not say how the runs or wickets came, and do not predict who will win.`;

const part = {
  type: 'OBJECT',
  properties: { text: { type: 'STRING' }, used: { type: 'ARRAY', items: { type: 'STRING' } } },
  required: ['text', 'used'],
};
const shape = {
  type: 'OBJECT',
  properties: { summary: part, highlights: { type: 'ARRAY', items: part, minItems: 3, maxItems: 3 } },
  required: ['summary', 'highlights'],
};

export function createGeminiSummary(apiKey: string): AskForSummary {
  return async (model, facts) => {
    const input = facts.map((fact) => `[${fact.id}] ${fact.text}`).join('\n');
    const data = await askGemini(apiKey, { model, rules, input, shape, timeoutMs: AI_TIMEOUT_MS });
    const isPart = (one: any) => typeof one?.text === 'string' && Array.isArray(one.used);
    if (!isPart(data?.summary) || !Array.isArray(data.highlights) || !data.highlights.every(isPart)) {
      throw new Error('AI sent a wrong shape');
    }
    return data;
  };
}

// The facts worth a report. "balls" are all balls of the game so far, and the
// last one has just ended the innings.
export function summaryFacts(match: Match, balls: Ball[]): Fact[] {
  const last = balls.at(-1)!;
  const wanted = ['score', 'boundaries', 'top-scorer', 'top-bowler', 'best-economy', 'best-over', 'most-sixes', 'most-fours', 'extras'];
  const facts = matchFacts(match, balls, null)
    .filter(({ id }) => id === 'result' || wanted.some((name) => id === `${name}-${last.innings}`))
    .map(({ id, text }) => ({
      id: id.replace(/-\d$/, ''),
      // The report is about one innings, so "in innings 1 (India batting)" is noise.
      text: text.replace('Score now', 'Final score').replace(/ in innings \d \([^)]*\)/, ''),
    }));
  if (last.ended === 'innings') {
    const chasing = last.battingTeam === match.teamA ? match.teamB : match.teamA;
    facts.push({ id: 'target', text: `${chasing} need ${last.score.runs + 1} runs to win.` });
  }
  return facts;
}

export function simpleSummary(match: Match, balls: Ball[]): Summary {
  const { gameNo, innings, battingTeam, score, result } = balls.at(-1)!;
  const facts = summaryFacts(match, balls);
  const text = (id: string) => facts.find((fact) => fact.id === id)!.text;
  return {
    gameNo, innings, battingTeam,
    score: `${score.runs}/${score.wickets}`,
    text: `${battingTeam} made ${score.runs}/${score.wickets} in ${score.overs} overs. ${result ? `${result}.` : text('target')}`,
    highlights: [text('top-scorer'), text('top-bowler'), text('best-over')],
    writtenBy: 'template',
  };
}

// Is this part true to the facts it names? On top of the numbers and names, we
// check who won, because a report is mostly about that.
export function partIsTrue({ text, used }: Part, facts: Fact[], maxLength: number): boolean {
  const own = facts.filter((fact) => used.includes(fact.id));
  if (own.length === 0 || text.length > maxLength || !isTrueTo(text, own)) return false;

  // "need 165 to win" and "lost 7 wickets" say nothing about the winner.
  const rest = text.replace(/\bto win\b/gi, '').replace(/\blost \d+ wickets?\b/gi, '');
  if (!/\b(won|wins?|winn\w+|beat\w*|victor\w*|triumph\w*|los[et]\w*|defeat\w*)\b/i.test(rest)) return true;
  const winner = own.find((fact) => fact.id === 'result')?.text.match(/Result: (.+?) won/)?.[1];
  return winner !== undefined && new RegExp(`\\b${winner}\\b[^.]{0,20}\\b(won|wins?)\\b`).test(rest);
}

type Options = {
  db: Db;
  askAi: AskForSummary | null;
  isWatched: (matchId: string) => boolean;
  onSummary: (matchId: string, summary: Summary) => void;
};

export function createSummarizer({ db, askAi, isWatched, onSummary }: Options) {
  const tryModels = createFallback(MODELS);

  async function publish(matchId: string, summary: Summary) {
    const { gameNo, innings, battingTeam, score, text, highlights, writtenBy } = summary;
    await db.query(
      `insert into innings_summaries (match_id, game_no, innings, batting_team, score, text, highlights, written_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8)
       on conflict (match_id, game_no, innings) do update
       set text = excluded.text, highlights = excluded.highlights, written_by = excluded.written_by`,
      [matchId, gameNo, innings, battingTeam, score, text, highlights, writtenBy],
    );
    onSummary(matchId, summary); // save first, then send, like everything else
  }

  // Called for every ball. Never throws, so a missing report cannot stop a match.
  return async function add(ball: Ball): Promise<void> {
    if (ball.ended !== 'innings' && ball.ended !== 'game') return;
    const { matchId } = ball;
    try {
      const match = (await listMatches(db)).find((one) => one.id === matchId)!;
      const { rows } = await db.query(
        'select * from balls where match_id = $1 and game_no = $2 and seq <= $3 order by seq',
        [matchId, ball.gameNo, ball.seq],
      );
      const balls = rows.map(toBall);
      const simple = simpleSummary(match, balls);
      await publish(matchId, simple);
      await db.query('delete from innings_summaries where match_id = $1 and game_no <= $2', [matchId, ball.gameNo - GAMES_TO_KEEP]);

      if (!askAi || !isWatched(matchId)) return; // nobody would read it, so save the AI call
      const facts = summaryFacts(match, balls);
      const answer = await tryModels((model) => askAi(model, facts));
      if (!answer) return;
      const { summary, highlights } = answer;
      const goodText = partIsTrue(summary, facts, 300);
      const goodHighlights =
        highlights.length === 3 &&
        new Set(highlights.map((one) => one.text)).size === 3 &&
        highlights.every((one) => partIsTrue(one, facts, 140));
      if (!goodText) console.log(`Summary refused: ${summary.text}`);
      if (!goodHighlights) console.log(`Highlights refused: ${highlights.map((one) => one.text).join(' | ')}`);
      if (!goodText && !goodHighlights) return;
      await publish(matchId, {
        ...simple,
        text: goodText ? summary.text : simple.text,
        highlights: goodHighlights ? highlights.map((one) => one.text) : simple.highlights,
        writtenBy: 'ai',
      });
    } catch (error) {
      console.error('Could not write the innings summary:', (error as Error).message);
    }
  };
}

export function summaryRoutes(db: Db): Router {
  const router = Router();
  // The last two innings, newest first.
  router.get('/:id/summaries', async (req, res) => {
    if ((await getLastSeq(db, req.params.id)) === null) {
      return void res.status(404).json({ error: 'Match not found' });
    }
    const { rows } = await db.query<Summary>(
      `select game_no as "gameNo", innings, batting_team as "battingTeam", score, text, highlights, written_by as "writtenBy"
       from innings_summaries where match_id = $1 order by game_no desc, innings desc limit 2`,
      [req.params.id],
    );
    res.json({ summaries: rows });
  });
  return router;
}
