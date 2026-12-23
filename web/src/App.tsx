import { useEffect, useState } from 'react';

type Status = 'loading' | 'ok' | 'error';

const messages: Record<Status, string> = {
  loading: 'Connecting to the server...',
  ok: 'Server and database are working.',
  error: 'Cannot reach the server. Check that it is running, then reload.',
};

export function App() {
  const [status, setStatus] = useState<Status>('loading');

  useEffect(() => {
    // If the page closes before the answer comes, cancel the request.
    const controller = new AbortController();
    fetch('/api/health', { signal: controller.signal })
      .then((response) => setStatus(response.ok ? 'ok' : 'error'))
      .catch(() => {
        if (!controller.signal.aborted) setStatus('error');
      });
    return () => controller.abort();
  }, []);

  return (
    <main>
      <h1>Krikbuzz Live</h1>
      <p role="status">{messages[status]}</p>
    </main>
  );
}
