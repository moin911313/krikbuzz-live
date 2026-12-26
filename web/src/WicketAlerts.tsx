import { useState } from 'react';
import { alertsSupported, needsHomeScreen, startAlerts, stopAlerts, subscribedGame } from './pushAlerts';

type Props = { matchId: string; gameNo: number; gameOver: boolean };

export function WicketAlerts({ matchId, gameNo, gameOver }: Props) {
  // Alerts are for one game. When the next one starts, this is an old number
  // and the button is off again, the same as on the server.
  const [game, setGame] = useState(subscribedGame);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const on = game !== null && (game > gameNo || (game === gameNo && !gameOver));

  if (needsHomeScreen) {
    return <p className="alerts hint">For wicket alerts on an iPhone or iPad, first add this app to your home screen.</p>;
  }
  if (!alertsSupported) return null;

  async function change() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (on) await stopAlerts(matchId);
      else await startAlerts(matchId);
      setGame(subscribedGame());
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="alerts">
      <button type="button" aria-disabled={busy} onClick={change}>
        {busy ? 'One moment...' : on ? 'Stop wicket alerts' : 'Notify me about wickets'}
      </button>
      <p className="hint" role="status">{on && 'Alerts are on until this game ends, also when the app is closed.'}</p>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
