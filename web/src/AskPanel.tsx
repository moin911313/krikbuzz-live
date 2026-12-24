import { useState, type FormEvent } from 'react';
import { api } from './api';

type Answer = { question: string; answer: string; basedOn: string[] };

const examples = ['Who is the top scorer?', 'Who has the most wickets?', 'How was the last wicket?'];

export function AskPanel({ matchId }: { matchId: string }) {
  const [text, setText] = useState('');
  const [result, setResult] = useState<Answer | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function ask(question: string) {
    if (!question.trim() || busy) return;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const data = await api<Omit<Answer, 'question'>>(`/matches/${matchId}/ask`, { body: { question } });
      setResult({ question, ...data });
      setText('');
    } catch (problem) {
      setError((problem as Error).message); // the question stays, so the fan can try again
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void ask(text);
  }

  return (
    <section aria-labelledby="ask-title">
      <h2 id="ask-title">Ask the match</h2>
      <div className="examples">
        {examples.map((example) => (
          <button type="button" key={example} aria-disabled={busy} onClick={() => void ask(example)}>{example}</button>
        ))}
      </div>
      <form className="line-form" onSubmit={submit}>
        <input
          aria-label="Your question"
          placeholder="Ask about this match"
          value={text}
          maxLength={200}
          autoComplete="off"
          onChange={(event) => setText(event.target.value)}
        />
        <button type="submit" className="main" aria-disabled={busy || !text.trim()}>Ask</button>
      </form>
      {/* Always on the page, so a screen reader notices when the answer arrives. */}
      <div aria-live="polite">
        {busy && <p className="answer">Looking at the match data...</p>}
        {result && (
          <div className="answer">
            <p className="hint">{result.question}</p>
            <p className="reply">{result.answer}</p>
          </div>
        )}
      </div>
      {result && result.basedOn.length > 0 && (
        <details>
          <summary>Match data used</summary>
          <ul>{result.basedOn.map((fact) => <li key={fact}>{fact}</li>)}</ul>
        </details>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
