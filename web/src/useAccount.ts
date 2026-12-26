import { useEffect, useState } from 'react';
import { api, ApiError } from './api';
import type { User } from './types';

const TOKEN_KEY = 'krikbuzz-token';
type Session = { token: string; user: User };

// Who is logged in. The token stays in the browser, so a reload keeps the login.
export function useAccount() {
  const [session, setSession] = useState<Session | null>(null);

  useEffect(() => {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) return;
    let retryTimer: number | undefined;
    const check = () =>
      api<{ user: User }>('/auth/me', { token })
        .then(({ user }) => setSession((now) => now ?? { token, user }))
        .catch((error: ApiError) => {
          // Only forget the token if the server refused it. On bad network the
          // fan is still logged in, so ask again a little later.
          if (error.status === 401) localStorage.removeItem(TOKEN_KEY);
          else if (localStorage.getItem(TOKEN_KEY) === token) retryTimer = window.setTimeout(check, 5000);
        });
    void check();
    return () => clearTimeout(retryTimer);
  }, []);

  async function enter(path: '/auth/login' | '/auth/signup', body: object) {
    const next = await api<Session>(path, { body });
    localStorage.setItem(TOKEN_KEY, next.token);
    setSession(next);
  }

  return {
    user: session?.user ?? null,
    token: session?.token ?? null,
    logIn: (email: string, password: string) => enter('/auth/login', { email, password }),
    signUp: (name: string, email: string, password: string) =>
      enter('/auth/signup', { name, email, password }),
    logOut: () => {
      localStorage.removeItem(TOKEN_KEY);
      setSession(null);
    },
  };
}
export type Account = ReturnType<typeof useAccount>;
