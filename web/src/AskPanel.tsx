import { useState, type FormEvent } from 'react';
import { api } from './api';
import { useVoice } from './useVoice';

type Answer = { question: string; answer: string; basedOn: string[] };

const examples = ['Who is the top scorer?', 'Who has the most wickets?', 'How was the last wicket?'];

export function AskPanel({ matchId }: { matchId: string }) {
  const [text, setText] = useState('');
  const [result, setResult] = useState<Answer | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const voice = useVoice({
    onWords: setText,
    onQuestion: (question) => void ask(question, true),
    onProblem: setError,
  });

  // Who asks by voice also hears the answer. A typed question stays silent.
  async function ask(question: string, byVoice = false) {
    if (!question.trim() || busy) return;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const data = await api<Omit<Answer, 'question'>>(`/matches/${matchId}/ask`, { body: { question } });
      setResult({ question, ...data });
      setText('');
      if (byVoice) voice.speak(data.answer);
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
          placeholder={voice.listening ? 'Listening...' : 'Ask about this match'}
          value={text}
          maxLength={200}
          autoComplete="off"
          onChange={(event) => setText(event.target.value)}
        />
        {voice.supported && (
          <button
            type="button"
            className="mic"
            aria-label="Ask by voice"
            aria-pressed={voice.listening}
            aria-disabled={busy}
            onClick={() => !busy && voice.listen()}
          >
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
              <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" />
              <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        )}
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
