import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import type { ChatMessage } from './types';

const MESSAGES_TO_KEEP = 200;

// Puts old and new messages together: no repeats, oldest first.
function merge(old: ChatMessage[], added: ChatMessage[]): ChatMessage[] {
  const byId = new Map([...old, ...added].map((message) => [message.id, message]));
  return [...byId.values()].sort((a, b) => a.id - b.id).slice(-MESSAGES_TO_KEEP);
}

export function useChat(matchId: string, token: string | null) {
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);

  // One new message, from the WebSocket or from our own send.
  const receive = useCallback(
    (message: ChatMessage) => setMessages((old) => merge(old ?? [], [message])),
    [],
  );

  const load = useCallback(() => {
    api<{ messages: ChatMessage[] }>(`/matches/${matchId}/chat`)
      .then((data) => setMessages((old) => merge(old ?? [], data.messages)))
      .catch(() => {}); // the next reconnect tries again
  }, [matchId]);

  async function send(text: string) {
    const { message } = await api<{ message: ChatMessage }>(`/matches/${matchId}/chat`, {
      token,
      body: { text },
    });
    receive(message);
  }

  return { messages, receive, load, send };
}

// Keeps a list scrolled to the newest message, unless the fan scrolled up to
// read older ones.
export function useStickToBottom(content: unknown) {
  const list = useRef<HTMLUListElement>(null);
  const atBottom = useRef(true);
  useEffect(() => {
    if (atBottom.current && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [content]);
  const onScroll = () => {
    const { scrollHeight, scrollTop, clientHeight } = list.current!;
    atBottom.current = scrollHeight - scrollTop - clientHeight < 40;
  };
  return { ref: list, onScroll };
}
