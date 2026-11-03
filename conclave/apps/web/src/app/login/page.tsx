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
    <main className="mx-auto flex min-h-screen max-w-md items-center px-5">
      <form onSubmit={submit} className="w-full space-y-4 rounded-xl border bg-white p-8 shadow-sm">
        <h1 className="text-3xl font-bold">Conclave</h1>
        <p className="text-gray-600">{register ? 'Create an account' : 'Sign in to your account'}</p>
        {register && <input className="w-full rounded border p-3" placeholder="Name (optional)" value={name} onChange={e => setName(e.target.value)} />}
        <input className="w-full rounded border p-3" type="email" required placeholder="Email" value={email} onChange={e => setEmail(e.target.value)} />
        <input className="w-full rounded border p-3" type="password" required minLength={12} maxLength={128} placeholder="Password (at least 12 characters)" value={password} onChange={e => setPassword(e.target.value)} />
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <button disabled={busy} className="w-full rounded bg-blue-600 p-3 font-semibold text-white disabled:opacity-50">
          {busy ? 'Please wait...' : register ? 'Create account' : 'Sign in'}
        </button>
        <button type="button" className="w-full text-sm text-blue-700" onClick={() => { setRegister(!register); setError(''); }}>
          {register ? 'Already have an account? Sign in' : 'New to Conclave? Create an account'}
        </button>
      </form>
    </main>
  );
}
