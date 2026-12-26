import { useState, type FormEvent } from 'react';
import type { ChatMessage, User } from './types';
import { useStickToBottom } from './useChat';

type Props = {
  messages: ChatMessage[] | null;
  user: User | null;
  offline: boolean;
  onLogIn: () => void;
  send: (text: string) => Promise<void>;
};

export function ChatPanel({ messages, user, offline, onLogIn, send }: Props) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const stick = useStickToBottom(messages);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      await send(text);
      setText('');
    } catch (problem) {
      setError((problem as Error).message); // the text stays, so the fan can change it
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="chat-title">
      <h2 id="chat-title">Fan chat</h2>
      {!messages && !offline && <p>Loading...</p>}
      {messages?.length === 0 && <p>No messages yet. Say something about the match.</p>}
      {messages && messages.length > 0 && (
        // tabIndex lets keyboard users scroll the list. "log" makes screen
        // readers read new messages when they are not busy.
        <div className="chat" role="log" aria-label="Messages" tabIndex={0} {...stick}>
          <ul>
            {messages.map((message) => (
              <li key={message.id}>
                <b>{message.userId === user?.id ? 'You' : message.name}</b> {message.text}
              </li>
            ))}
          </ul>
        </div>
      )}
      {user ? (
        <form className="line-form" onSubmit={submit}>
          <input
            aria-label="Your message"
            placeholder="Your message"
            value={text}
            maxLength={300}
            autoComplete="off"
            onChange={(event) => setText(event.target.value)}
          />
          <button type="submit" className="main" aria-disabled={busy || !text.trim()}>
            {busy ? 'Sending' : 'Send'}
          </button>
        </form>
      ) : (
        <button type="button" className="main" onClick={onLogIn}>Log in to chat</button>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
