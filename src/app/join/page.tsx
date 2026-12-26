'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/ui/api';
import { Questions, type Answers } from '@/ui/Questions';

export default function Join() {
  const router = useRouter();
  const [answers, setAnswers] = useState<Answers>();
  const [account, setAccount] = useState(false);
  const [error, setError] = useState('');

  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    try {
      await api('/api/auth/signup', 'POST', { ...answers, ...f });
      router.push('/order');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <main className="wrap">
      <Link className="back" href="/">← Home</Link>
      {/* Kept mounted so going back does not lose the answers. */}
      <div hidden={account} style={{ marginTop: 32 }}>
        <Questions action="Continue" onDone={(a) => { setAnswers(a); setAccount(true); }} />
      </div>
      {account && (
        <form className="stack in" onSubmit={create} style={{ marginTop: 32 }}>
          <h1>Save your place</h1>
          <input className="field" name="name" placeholder="Name" aria-label="Name" />
          <input className="field" name="email" type="email" placeholder="Email" aria-label="Email" required />
          <input className="field" name="password" type="password" placeholder="Password, 8 or more characters" aria-label="Password" minLength={8} required />
          <input className="field" name="addressText" placeholder="Delivery address" aria-label="Delivery address" required />
          <p role="alert" style={{ color: 'var(--gold)', margin: 0 }}>{error}</p>
          <div className="row">
            <button className="b">Create account</button>
            <button type="button" className="b g" onClick={() => setAccount(false)}>← Back</button>
          </div>
        </form>
      )}
    </main>
  );
}
