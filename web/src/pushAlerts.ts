import { api } from './api';

// Wicket alerts when the app is closed. The browser gives this phone a private
// address at its push service, and our server sends the wickets there. sw.js
// shows them.

const GAME_KEY = 'krikbuzz-alerts-game';

export const alertsSupported =
  import.meta.env.PROD && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

// iPhones allow this only for an app on the home screen.
export const needsHomeScreen = !alertsSupported && import.meta.env.PROD && /iPhone|iPad/.test(navigator.userAgent);

export function subscribedGame(): number | null {
  const saved = localStorage.getItem(GAME_KEY);
  // The fan can also switch them off in the browser settings.
  return saved && 'Notification' in window && Notification.permission === 'granted' ? Number(saved) : null;
}

export async function startAlerts(matchId: string) {
  // This must come first: browsers show the question only right after a tap.
  if ((await Notification.requestPermission()) !== 'granted') {
    throw new Error('Notifications are blocked. Allow them for this site in the browser settings.');
  }
  const { key } = await api<{ key: string }>(`/matches/${matchId}/push/key`);
  const { pushManager } = await navigator.serviceWorker.ready;
  let subscription: PushSubscription;
  try {
    subscription = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  } catch {
    // An old address made with another key is in the way. Remove it and try once more.
    await (await pushManager.getSubscription())?.unsubscribe();
    subscription = await pushManager
      .subscribe({ userVisibleOnly: true, applicationServerKey: key })
      .catch(() => {
        throw new Error('This browser could not switch on notifications.');
      });
  }
  const { endpoint, keys } = subscription.toJSON();
  const { gameNo } = await api<{ gameNo: number }>(`/matches/${matchId}/push`, { body: { endpoint, keys } });
  localStorage.setItem(GAME_KEY, String(gameNo));
}

export async function stopAlerts(matchId: string) {
  const { pushManager } = await navigator.serviceWorker.ready;
  const subscription = await pushManager.getSubscription();
  if (subscription) await api(`/matches/${matchId}/push/stop`, { body: { endpoint: subscription.endpoint } });
  localStorage.removeItem(GAME_KEY);
}
