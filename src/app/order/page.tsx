'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { api, streamChat } from '@/ui/api';
import { Nav } from '@/ui/Nav';
import { Thali } from '@/ui/Thali';

type Line = { kind: 'me' | 'say' | 'trace'; text: string };
type Cart = { restaurant_name: string | null; items: { name: string; qty: number; line_total: number }[]; subtotal: number; warnings: string[] };
type ApiCart = { restaurantName: string | null; items: { name: string; qty: number; lineTotal: number }[]; subtotal: number; warnings: string[] };
type Preview = { total: number; safety_checks: { passed: boolean; detail: string }[] };
const EMPTY: Cart = { restaurant_name: null, items: [], subtotal: 0, warnings: [] };
const SAVE = 'genie-chat';
const WIDE = { width: '100%', justifyContent: 'center', color: '#fff' } as const;

const DOING: Record<string, string> = {
  search_restaurants: 'Searching restaurants', get_menu: 'Reading the menu', add_to_cart: 'Adding to your cart',
  update_cart_item: 'Changing your cart', clear_cart: 'Emptying your cart', preview_order: 'Checking your order', place_order: 'Placing your order',
};

export default function Order() {
  const [lines, setLines] = useState<Line[]>([]);
  const [cart, setCart] = useState<Cart>(EMPTY);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [placed, setPlaced] = useState(false);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState('');
  const [usual, setUsual] = useState('');
  const state = useRef<{ pending?: unknown }>({});
  const stream = useRef<EventSource | null>(null);
  const end = useRef<HTMLDivElement>(null);

  // The conversation survives moving to another page and back.
  useEffect(() => {
    const restore = async () => {
      const c = await api<ApiCart>('/api/cart');
      setCart({ restaurant_name: c.restaurantName, subtotal: c.subtotal, warnings: c.warnings, items: c.items.map((i) => ({ name: i.name, qty: i.qty, line_total: i.lineTotal })) });
      const saved = sessionStorage.getItem(SAVE);
      if (saved) {
        const s = JSON.parse(saved);
        setLines(s.lines);
        setPreview(s.preview);
        state.current = s.state;
      }
    };
    restore()
      .then(async () => {
        const { usuals } = await api<{ usuals: { restaurantName: string; times: number }[] }>('/api/usuals');
        if (usuals[0]?.times >= 2) setUsual(usuals[0].restaurantName);
        // Pick up live updates again for an order that is still on its way.
        const { orders } = await api<{ orders: { id: string; status: string }[] }>('/api/orders');
        if (orders[0] && !['DELIVERED', 'CANCELLED'].includes(orders[0].status)) follow(orders[0].id);
      })
      .catch(() => {});
    return () => stream.current?.close();
    // Runs once: follow only uses refs and state setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (lines.length) sessionStorage.setItem(SAVE, JSON.stringify({ lines, preview, state: state.current }));
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [lines, preview, busy]);

  const add = (kind: Line['kind'], t: string) =>
    setLines((all) => {
      const last = all.at(-1);
      if (kind === 'say' && last?.kind === 'say') return [...all.slice(0, -1), { kind, text: last.text + t }];
      return [...all, { kind, text: t }];
    });

  function reset() {
    sessionStorage.removeItem(SAVE);
    setLines([]);
    setPreview(null);
    setPlaced(false);
    state.current = {};
  }

  /** Order updates arrive in the chat as they happen. */
  function follow(id: string) {
    stream.current?.close();
    const source = new EventSource(`/api/orders/${id}/stream`);
    stream.current = source;
    source.onmessage = (m) => {
      const o = JSON.parse(m.data);
      const update = `Order #${id.slice(0, 4)}: ${o.status.replaceAll('_', ' ').toLowerCase()}`;
      // The stream reconnects every minute and repeats the current status, so add each one once.
      setLines((all) => (all.some((l) => l.text === update) ? all : [...all, { kind: 'trace', text: update }]));
      if (o.status === 'DELIVERED' || o.status === 'CANCELLED') source.close();
    };
  }

  async function send(message: string, confirm = false) {
    if (!message.trim() || busy) return;
    setBusy(true);
    setText('');
    setPlaced(false);
    setPreview(null);
    add('me', message);
    const history = [...lines, { kind: 'me', text: message }]
      .filter((l) => l.kind !== 'trace')
      .slice(-20)
      .map((l) => ({ role: l.kind === 'me' ? 'user' : 'assistant', content: l.text.slice(0, 4000) }));
    try {
      await streamChat({ messages: history, state: state.current, confirm }, (e) => {
        if (e.type === 'text') add('say', e.text as string);
        if (e.type === 'error') add('say', e.message as string);
        if (e.type === 'tool') add('trace', DOING[e.name as string] ?? 'Working');
        if (e.type === 'tool_result' && !e.ok) add('trace', (e.output as { error: { message: string } }).error.message);
        if (e.type === 'cart') setCart(e.cart as Cart);
        if (e.type === 'preview') setPreview(e.preview as Preview);
        if (e.type === 'order') {
          setPlaced(true);
          follow((e.order as { order_id: string }).order_id);
        }
        if (e.type === 'state') {
          const next = e.state as { pending?: { total: number }; awaitingAck?: boolean };
          state.current = next;
          // A second approval keeps the button on screen.
          if (next.awaitingAck && next.pending) setPreview({ total: next.pending.total, safety_checks: [] });
        }
      });
    } catch (err) {
      add('say', (err as Error).message);
    }
    setBusy(false);
  }

  function speak() {
    /* eslint-disable @typescript-eslint/no-explicit-any */
    const Recognition = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
    if (!Recognition) return add('say', 'Voice input isn’t supported in this browser. Please type.');
    const r = new Recognition();
    r.lang = 'en-IN';
    r.onresult = (e: any) => setText(e.results[0][0].transcript);
    r.start();
  }

  async function empty() {
    await api('/api/cart', 'DELETE');
    setCart(EMPTY);
    setPreview(null);
    state.current = {};
  }

  return (
    <>
      <Nav on="/order" />
      <main className="wrap order">
        <section className="stack">
          {lines.length === 0 ? (
            <div className="in">
              <h1>What are you craving?</h1>
              <div className="row" style={{ marginTop: 24 }}>
                {usual && <button className="b" onClick={() => send('My usual')}>Your usual from {usual}?</button>}
                {['Something spicy under ₹300', 'Kuch meetha', 'A light lunch'].map((s) => (
                  <button key={s} className="b g" onClick={() => send(s)}>{s}</button>
                ))}
              </div>
            </div>
          ) : (
            <div className="log" aria-live="polite">
              {lines.map((l, i) => <div key={i} className={`in ${l.kind}`}>{l.text}</div>)}
              {busy && <div className="muted">Genie is on it…</div>}
              <div ref={end} />
            </div>
          )}
          <form className="row" style={{ flexWrap: 'nowrap' }} onSubmit={(e) => { e.preventDefault(); send(text); }}>
            <input className="field" value={text} onChange={(e) => setText(e.target.value)} maxLength={500} placeholder="Type, or tap the mic…" aria-label="Message Genie" />
            <button type="button" className="b g" onClick={speak} aria-label="Speak your order">Mic</button>
            <button className="b" disabled={busy}>Send</button>
          </form>
          {lines.length > 0 && (
            <button className="b g" style={{ alignSelf: 'start' }} disabled={busy} onClick={reset}>← Start over</button>
          )}
        </section>

        <Thali names={cart.items.map((i) => i.name)} />

        {(cart.items.length > 0 || placed) && (
          <aside className="chit" key={preview ? 'preview' : 'cart'}>
            <b style={{ fontSize: 20 }}>{cart.restaurant_name ?? 'Your order'}</b>
            {cart.items.map((i) => (
              <div className="line" key={i.name + i.line_total}><span>{i.qty} × {i.name}</span><span>₹{i.line_total}</span></div>
            ))}
            {preview?.safety_checks.map((c) => <div key={c.detail} style={{ color: c.passed ? '#2f6b3c' : '#a8321f' }}>{c.passed ? '✓' : '!'} {c.detail}</div>)}
            {cart.warnings.map((w) => <div key={w} style={{ color: '#a8321f' }}>! {w}</div>)}
            {placed ? (
              <>
                <div className="d stamp">Order placed</div>
                <Link href="/orders" style={{ color: 'var(--blue)' }}>Track the rider</Link>
              </>
            ) : (
              <>
                <div className="line" style={{ fontSize: 22, fontWeight: 700 }}><span>Total</span><span>₹{preview?.total ?? cart.subtotal}</span></div>
                {preview ? (
                  <button className="b" style={{ ...WIDE, background: 'var(--blue)' }} disabled={busy} onClick={() => send('yes', true)}>Place order</button>
                ) : (
                  <button className="b" style={{ ...WIDE, background: 'var(--ink)' }} disabled={busy} onClick={() => send('Preview my cart')}>Preview order</button>
                )}
                <button onClick={empty} disabled={busy} style={{ background: 'none', border: 0, color: 'var(--ink)', textDecoration: 'underline', cursor: 'pointer', marginTop: 8 }}>Empty cart</button>
              </>
            )}
          </aside>
        )}
      </main>
    </>
  );
}
