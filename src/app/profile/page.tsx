'use client';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/ui/api';
import { Nav } from '@/ui/Nav';
import { Questions, type Answers } from '@/ui/Questions';

type Token = { id: string; label: string };
type Me = Answers & { addressText: string };

export default function Profile() {
  const router = useRouter();
  const [me, setMe] = useState<Me>();
  const [tokens, setTokens] = useState<Token[]>([]);
  const [fresh, setFresh] = useState('');
  const [note, setNote] = useState('');
  const loadTokens = useCallback(() => api<{ tokens: Token[] }>('/api/tokens').then((r) => setTokens(r.tokens)), []);

  useEffect(() => {
    api<Me>('/api/me').then(setMe).catch(() => {});
    loadTokens().catch(() => {});
  }, [loadTokens]);

  const fail = (e: Error) => setNote(e.message);
  const save = (patch: object) => api('/api/me', 'PATCH', patch).then(() => setNote('Saved')).catch(fail);

  async function logout() {
    await api('/api/auth/logout', 'POST');
    sessionStorage.clear();
    router.push('/');
  }

  return (
    <>
      <Nav on="/profile" />
      <main className="wrap">
        {me && (
          <>
            <Questions initial={me} action="Save changes" onDone={({ diet, allergens, city, budget }) => save({ diet, allergens, city, budget })} />
            <form className="row" style={{ marginTop: 32 }} onSubmit={(e) => { e.preventDefault(); save({ addressText: new FormData(e.currentTarget).get('address') }); }}>
              <input className="field" name="address" defaultValue={me.addressText} aria-label="Delivery address" placeholder="Delivery address" />
              <button className="b g">Save address</button>
            </form>
          </>
        )}
        <p role="status">{note}</p>
        <h2 style={{ marginTop: 40 }}>Order from your own assistant</h2>
        <p className="muted">Server address: <code>/mcp</code> on this site. It follows the same safety rules.</p>
        <div className="row">
          <button className="b" onClick={() => api<{ token: string }>('/api/tokens', 'POST', { label: 'MCP client' }).then((r) => { setFresh(r.token); return loadTokens(); }).catch(fail)}>Create token</button>
          {fresh && <button className="b g" onClick={() => navigator.clipboard.writeText(fresh)}>Copy token</button>}
          <button className="b g" onClick={logout}>Log out</button>
        </div>
        {fresh && <p style={{ wordBreak: 'break-all' }}><code>{fresh}</code> (shown only once)</p>}
        {tokens.map((t, i) => (
          <div key={t.id} className="row" style={{ marginTop: 8 }}>
            <span>{t.label} {tokens.length - i}</span>
            <button className="b g" onClick={() => api('/api/tokens', 'DELETE', { id: t.id }).then(() => { setFresh(''); return loadTokens(); }).catch(fail)}>Revoke</button>
          </div>
        ))}
      </main>
    </>
  );
}
