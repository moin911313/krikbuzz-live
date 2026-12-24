import { useState, type FormEvent } from 'react';
import type { Account } from './useAccount';

export function AccountPanel({ account }: { account: Account }) {
  const [mode, setMode] = useState<'closed' | 'login' | 'signup'>('closed');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (account.user) {
    return (
      <div className="account">
        <span>
          {account.user.name}
          {account.user.role === 'admin' && ' (admin)'}
        </span>
        <button type="button" onClick={account.logOut}>Log out</button>
      </div>
    );
  }

  const open = (next: typeof mode) => {
    setMode(next);
    setError('');
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const field = (name: string) => String(form.get(name) ?? '');
    setBusy(true);
    setError('');
    try {
      if (mode === 'signup') await account.signUp(field('name'), field('email'), field('password'));
      else await account.logIn(field('email'), field('password'));
      setMode('closed');
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (mode === 'closed') {
    return (
      <div className="account">
        <button type="button" onClick={() => open('login')}>Log in</button>
        <button type="button" onClick={() => open('signup')}>Sign up</button>
      </div>
    );
  }

  const isSignup = mode === 'signup';
  return (
    <form className="card form" onSubmit={submit} aria-labelledby="account-title">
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
        <button type="submit" className="main" disabled={busy}>
          {busy ? 'Please wait...' : isSignup ? 'Sign up' : 'Log in'}
        </button>
        <button type="button" onClick={() => open('closed')}>Cancel</button>
      </div>
      <button type="button" className="link" onClick={() => open(isSignup ? 'login' : 'signup')}>
        {isSignup ? 'I already have an account' : 'I am new here'}
      </button>
    </form>
  );
}
