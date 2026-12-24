import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Account } from './useAccount';

export type AccountMode = 'closed' | 'login' | 'signup';
type Props = { account: Account; mode: AccountMode; setMode: (mode: AccountMode) => void };

// The browser's own <dialog>: it keeps the keyboard inside, closes with Escape,
// and gives the focus back to the button that opened it.
export function AccountDialog({ account, mode, setMode }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const isOpen = mode !== 'closed';
  const isSignup = mode === 'signup';

  useEffect(() => {
    if (isOpen && !dialog.current!.open) dialog.current!.showModal();
    if (!isOpen) dialog.current!.close();
  }, [isOpen]);
  useEffect(() => setError(''), [mode]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const field = (name: string) => String(form.get(name) ?? '');
    setBusy(true);
    setError('');
    try {
      if (isSignup) await account.signUp(field('name'), field('email'), field('password'));
      else await account.logIn(field('email'), field('password'));
      setMode('closed');
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="account-title" onClose={() => setMode('closed')}>
      {/* Only when open, so an old password never stays in the page. */}
      {isOpen && (
        <form onSubmit={submit}>
          <h2 id="account-title">{isSignup ? 'Create your account' : 'Log in'}</h2>
          {isSignup && (
            <label>
              Name
              <input name="name" autoComplete="name" required maxLength={50} />
            </label>
          )}
          <label>
            Email
            <input name="email" type="email" autoComplete="email" required />
          </label>
          <label>
            Password{isSignup && ' (at least 8 characters)'}
            <input
              name="password"
              type="password"
              autoComplete={isSignup ? 'new-password' : 'current-password'}
              required
              minLength={isSignup ? 8 : undefined}
            />
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="row">
            <button type="submit" className="main">{busy ? 'Please wait...' : isSignup ? 'Sign up' : 'Log in'}</button>
            <button type="button" onClick={() => setMode('closed')}>Cancel</button>
          </div>
          <button type="button" className="link" onClick={() => setMode(isSignup ? 'login' : 'signup')}>
            {isSignup ? 'I already have an account' : 'I am new here'}
          </button>
        </form>
      )}
    </dialog>
  );
}
