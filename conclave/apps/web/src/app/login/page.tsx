'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { signIn, registerAccount } from '@/lib/api';

export default function LoginPage() {
  const router = useRouter();
  const [register, setRegister] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (register) await registerAccount(email, password, name || undefined);
      else await signIn(email, password);
      router.replace('/');
      router.refresh();
    } catch (value) {
      setError(value instanceof Error ? value.message : 'Sign-in failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <form onSubmit={submit} className="auth-card">
        <div className="auth-brand"><span className="auth-brand-symbol">c</span><span>conclave</span></div>
        <div className="auth-heading">
          <h1>{register ? 'Create your account' : 'Welcome back'}</h1>
          <p>{register ? 'Set up your private workspace.' : 'Sign in to your account'}</p>
        </div>
        {register && (
          <label className="auth-field">
            <span>Name <span className="auth-optional">(optional)</span></span>
            <input autoComplete="name" placeholder="Your name" value={name} onChange={e => setName(e.target.value)} />
          </label>
        )}
        <label className="auth-field">
          <span>Email</span>
          <input type="email" autoComplete="email" required placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} />
        </label>
        <label className="auth-field">
          <span>Password</span>
          <input type="password" autoComplete={register ? 'new-password' : 'current-password'} required minLength={12} maxLength={128} placeholder="At least 12 characters" value={password} onChange={e => setPassword(e.target.value)} />
        </label>
        {error && <p role="alert" className="auth-error">{error}</p>}
        <button disabled={busy} className="auth-submit">
          {busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'}
        </button>
        <p className="auth-switch">
          {register ? 'Already have an account?' : 'New to Conclave?'}
          <button type="button" onClick={() => { setRegister(!register); setError(''); }}>
            {register ? 'Sign in' : 'Create an account'}
          </button>
        </p>
        <p className="auth-footnote">A private space to think together.</p>
      </form>
    </main>
  );
}
