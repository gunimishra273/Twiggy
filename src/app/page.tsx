'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/ui/api';

export default function Welcome() {
  const router = useRouter();
  const video = useRef<HTMLVideoElement>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) video.current?.pause();
  }, []);

  async function login(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      await api('/api/auth/login', 'POST', { email: f.get('email'), password: f.get('password') });
      router.push('/order');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <main className="hero">
      <video ref={video} src="/welcome.mp4" autoPlay muted loop playsInline aria-label="A cook baking naan in a tandoor" />
      <div className="shade" />
      <div className="copy">
        <p className="d" style={{ fontSize: 26 }}>Twiggy <span style={{ color: 'var(--gold)' }}>Genie</span></p>
        <h1 className="in" style={{ marginTop: '6vh' }}>Say it.</h1>
        <h1 className="in" style={{ color: 'var(--gold)', animationDelay: '.18s' }}>We cook.</h1>
        <p className="in" style={{ fontSize: 24, maxWidth: 440, animationDelay: '.45s' }}>
          Tell Genie what you’re craving. It remembers your diet and allergies, and waits for your yes.
        </p>
        {open ? (
          <form className="stack in" onSubmit={login}>
            <input className="field" name="email" type="email" placeholder="Email" aria-label="Email" required />
            <input className="field" name="password" type="password" placeholder="Password" aria-label="Password" required />
            <p role="alert" style={{ color: 'var(--gold)', margin: 0 }}>{error}</p>
            <div className="row">
              <button className="b">Log in</button>
              <button type="button" className="b g" onClick={() => setOpen(false)}>← Back</button>
            </div>
          </form>
        ) : (
          <div className="row in">
            <Link className="b" href="/join">Create account</Link>
            <button className="b g" onClick={() => setOpen(true)}>Log in</button>
          </div>
        )}
      </div>
    </main>
  );
}
