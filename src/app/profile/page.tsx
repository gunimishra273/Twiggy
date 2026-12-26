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
      <main className="wrap profile">
        <section>
          {me && <Questions initial={me} action="Save changes" onDone={({ diet, allergens, city, budget }) => save({ diet, allergens, city, budget })}
            below={(
              <form className="card side" style={{ transform: 'none' }} onSubmit={(e) => { e.preventDefault(); save({ addressText: new FormData(e.currentTarget).get('address') }); }}>
                <h2>Delivery address</h2>
                <input className="field" name="address" defaultValue={me.addressText} aria-label="Delivery address" placeholder="Delivery address" />
                <button className="b g">Save address</button>
              </form>
            )} />}
          <p role="status">{note}</p>
        </section>
        <aside className="side">
          <button className="b logout" onClick={logout}>Log out</button>
          <div className="card side" style={{ transform: 'none' }}>
            <h2>Your own assistant</h2>
            <p className="muted" style={{ margin: 0 }}>Server address: <code>/mcp</code> on this site, with the same safety rules.</p>
            <button className="b" onClick={() => api<{ token: string }>('/api/tokens', 'POST', { label: 'MCP client' }).then((r) => { setFresh(r.token); return loadTokens(); }).catch(fail)}>Create token</button>
            {fresh && (
              <>
                <code style={{ wordBreak: 'break-all' }}>{fresh}</code>
                <button className="b g" onClick={() => navigator.clipboard.writeText(fresh)}>Copy (shown only once)</button>
              </>
            )}
            <div style={{ maxHeight: 140, overflow: 'auto' }}>
              {tokens.map((t, i) => (
                <div key={t.id} className="row" style={{ justifyContent: 'space-between', marginTop: 6 }}>
                  <span>{t.label} {tokens.length - i}</span>
                  <button className="back" onClick={() => api('/api/tokens', 'DELETE', { id: t.id }).then(() => { setFresh(''); return loadTokens(); }).catch(fail)}>Revoke</button>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </main>
    </>
  );
}
