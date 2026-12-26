'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { api, streamChat } from '@/ui/api';
import { Nav } from '@/ui/Nav';
import { Rich } from '@/ui/Rich';

type Line = { kind: 'me' | 'say' | 'trace' | 'status' | 'quote'; text: string; quote?: Preview };
type Cart = { restaurant_name: string | null; items: { name: string; qty: number; line_total: number }[]; subtotal: number; warnings: string[] };
type ApiCart = { restaurantName: string | null; items: { name: string; qty: number; lineTotal: number }[]; subtotal: number; warnings: string[] };
type Preview = {
  total: number;
  restaurant_name?: string;
  eta_minutes?: number;
  items?: { qty: number; name: string; line_total: number }[];
  deliver_to?: { city: string; address_text: string };
  safety_checks: { passed: boolean; detail: string }[];
};
const EMPTY: Cart = { restaurant_name: null, items: [], subtotal: 0, warnings: [] };
const SAVE = 'genie-chat';
const WIDE = { width: '100%', justifyContent: 'center', color: '#fff' } as const;

const toCart = (c: ApiCart): Cart => ({
  restaurant_name: c.restaurantName,
  subtotal: c.subtotal,
  warnings: c.warnings,
  items: c.items.map((i) => ({ name: i.name, qty: i.qty, line_total: i.lineTotal })),
});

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
  const [ack, setAck] = useState(false);
  const [ideas, setIdeas] = useState(['Something spicy under ₹300', 'Kuch meetha', 'A light lunch']);
  const spoken = useRef(false);
  const [listening, setListening] = useState(false);
  const state = useRef<{ pending?: unknown; seen?: { id: string; name: string; price: number; restaurant: string }[] }>({});
  const stream = useRef<EventSource | null>(null);
  const end = useRef<HTMLDivElement>(null);

  // The conversation survives moving to another page and back.
  useEffect(() => {
    const restore = async () => {
      const c = await api<ApiCart>('/api/cart');
      setCart(toCart(c));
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

  // Suggestions follow the time of day.
  useEffect(() => {
    const hour = new Date().getHours();
    const meal = hour < 11 ? 'A quick breakfast' : hour < 16 ? 'A light lunch' : hour < 19 ? 'A chai time snack' : hour < 23 ? 'Dinner under ₹350' : 'A late night dessert';
    Promise.resolve().then(() => setIdeas([meal, 'Something spicy under ₹300', 'Kuch meetha']));
  }, []);

  useEffect(() => {
    if (lines.length) sessionStorage.setItem(SAVE, JSON.stringify({ lines, preview, state: state.current }));
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [lines, preview, busy]);

  const add = (kind: Line['kind'], t: string) =>
    setLines((all) => {
      const last = all.at(-1);
      // The server's written preview follows its card: keep it for the model's history, not on screen.
      if (kind === 'say' && last?.kind === 'quote' && !last.text) return [...all.slice(0, -1), { ...last, text: t }];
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
      setLines((all) => (all.some((l) => l.text === update) ? all : [...all, { kind: 'status', text: update }]));
      if (o.status === 'DELIVERED' || o.status === 'CANCELLED') source.close();
    };
  }

  async function send(message: string, confirm = false, shown = message) {
    if (!message.trim() || busy) return;
    setBusy(true);
    setText('');
    setPlaced(false);
    setPreview(null);
    setAck(false);
    add('me', shown);
    const byVoice = spoken.current;
    spoken.current = false;
    let reply = '';
    const history = [...lines, { kind: 'me', text: message }]
      .filter((l) => l.kind !== 'trace' && l.kind !== 'status' && l.text)
      .slice(-20)
      .map((l) => ({ role: l.kind === 'me' ? 'user' : 'assistant', content: l.text.slice(0, 4000) }));
    try {
      await streamChat({ messages: history, state: state.current, confirm }, (e) => {
        if (e.type === 'text') {
          add('say', e.text as string);
          reply += e.text as string;
        }
        if (e.type === 'error') add('say', e.message as string);
        if (e.type === 'tool') add('trace', DOING[e.name as string] ?? 'Working');
        if (e.type === 'tool_result' && !e.ok) add('trace', (e.output as { error: { message: string } }).error.message);
        if (e.type === 'cart') setCart(e.cart as Cart);
        if (e.type === 'preview') {
          const quote = e.preview as Preview;
          setPreview(quote);
          setLines((all) => [...all, { kind: 'quote', text: '', quote }]);
        }
        if (e.type === 'order') {
          setPlaced(true);
          follow((e.order as { order_id: string }).order_id);
        }
        if (e.type === 'state') {
          const next = e.state as { pending?: { total: number }; awaitingAck?: boolean };
          state.current = next;
          setAck(Boolean(next.awaitingAck));
          // A second approval keeps the button on screen.
          if (next.awaitingAck && next.pending) setPreview({ total: next.pending.total, safety_checks: [] });
        }
      });
    } catch (err) {
      add('say', (err as Error).message);
    }
    setBusy(false);
    // Spoken question, spoken answer.
    if (byVoice && reply && window.speechSynthesis) {
      window.speechSynthesis.speak(new SpeechSynthesisUtterance(reply.replace(/[*•]/g, '')));
    }
  }

  /** A tapped choice is added by code, so it can't pick the wrong dish or use model quota. */
  async function pick(item: string) {
    if (busy) return;
    const text = item.toLowerCase();
    const matches = (state.current.seen ?? []).filter(
      (d) => text.includes(d.name.split(' (')[0].toLowerCase()) && text.includes(`₹${d.price}`),
    );
    const dish = matches.find((d) => text.includes(d.restaurant.toLowerCase())) ?? (matches.length === 1 ? matches[0] : undefined);
    if (!dish) return send(`Add this to my cart and show the preview: ${item}`);
    setBusy(true);
    try {
      setCart(toCart(await api<ApiCart>('/api/cart', 'POST', { dishId: dish.id, qty: 1 })));
    } catch (err) {
      add('me', `I’ll take the ${dish.name}`);
      add('say', (err as Error).message);
      setBusy(false);
      return;
    }
    await send('Preview my cart', false, `I’ll take the ${dish.name}`);
  }

  function speak() {
    /* eslint-disable @typescript-eslint/no-explicit-any */
    const Recognition = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
    if (!Recognition) return add('say', 'Voice input isn’t supported in this browser. Try Chrome, or type.');
    const r = new Recognition();
    r.lang = 'en-IN';
    r.interimResults = true; // show the words while they are being spoken
    let heard = false;
    r.onstart = () => setListening(true);
    // The words go into the box first, so a misheard "yes" can't order anything.
    r.onresult = (e: any) => {
      heard = true;
      spoken.current = true;
      setText(Array.from(e.results as ArrayLike<any>, (x) => x[0].transcript).join(''));
    };
    r.onerror = (e: any) => {
      heard = true;
      const why: Record<string, string> = {
        'not-allowed': 'The microphone is blocked. Allow it from the icon in the address bar.',
        'audio-capture': 'No microphone was found. Check your input device.',
        'no-speech': 'I didn’t hear anything. Tap Mic and try again.',
        network: 'This browser couldn’t reach its speech service. Try Google Chrome.',
      };
      add('say', why[e.error] ?? `Voice input failed (${e.error}).`);
    };
    r.onend = () => {
      setListening(false);
      if (!heard) add('say', 'I didn’t catch that. Check your microphone and try again.');
    };
    r.start();
  }

  async function empty() {
    await api('/api/cart', 'DELETE');
    setCart(EMPTY);
    setPreview(null);
    state.current = {};
  }

  // Consecutive tool steps share one row.
  const rows: (Line | { kind: 'steps'; steps: string[] })[] = [];
  for (const l of lines) {
    const last = rows.at(-1);
    if (l.kind !== 'trace') rows.push(l);
    else if (last?.kind === 'steps') last.steps.push(l.text);
    else rows.push({ kind: 'steps', steps: [l.text] });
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
                {ideas.map((s) => (
                  <button key={s} className="b g" onClick={() => send(s)}>{s}</button>
                ))}
              </div>
            </div>
          ) : (
            <div className="log" aria-live="polite">
              {rows.map((l, i) => {
                if (l.kind === 'steps') return <div key={i} className="steps-done in">{l.steps.map((s, j) => <span key={j}>✓ {s}</span>)}</div>;
                if (l.kind === 'me') return <div key={i} className="in me">{l.text}</div>;
                if (l.kind === 'status') return <div key={i} className="in status">{l.text}</div>;
                if (l.kind === 'quote' && l.quote) {
                  const q = l.quote;
                  return (
                    <div key={i} className="in quote">
                      <header><span className="d">{q.restaurant_name}</span><span className="muted">about {q.eta_minutes} min</span></header>
                      <div>
                        {q.items?.map((it) => <span className="line" key={it.name + it.line_total}><span>{it.qty} × {it.name}</span><span>₹{it.line_total}</span></span>)}
                        <span className="line d" style={{ fontSize: 24, marginTop: 8, color: 'var(--gold)' }}><span>Total</span><span>₹{q.total}</span></span>
                        <p className="muted" style={{ margin: '6px 0 0', fontSize: 15 }}>
                          To {q.deliver_to?.address_text || q.deliver_to?.city}. Say “yes” or press Place order.
                          {l.text.match(/Note: .*/)?.[0] ? ` ${l.text.match(/Note: .*/)![0]}` : ''}
                        </p>
                      </div>
                    </div>
                  );
                }
                return <div key={i} className="in bubble"><div className="who">Genie</div><Rich text={l.text} onPick={pick} disabled={busy} /></div>;
              })}
              {busy && <div className="muted">Genie is on it…</div>}
              <div ref={end} />
            </div>
          )}
          <form className="row" style={{ flexWrap: 'nowrap' }} onSubmit={(e) => { e.preventDefault(); send(text); }}>
            <input className="field" value={text} onChange={(e) => setText(e.target.value)} maxLength={500} placeholder={listening ? 'Speak now…' : 'Type, or tap the mic…'} aria-label="Message Genie" />
            <button type="button" className="b g" onClick={speak} disabled={listening} aria-label="Speak your order">{listening ? 'Listening…' : 'Mic'}</button>
            <button className="b" disabled={busy}>Send</button>
          </form>
          {lines.length > 0 && (
            <button className="back" style={{ alignSelf: 'start', color: 'inherit' }} disabled={busy} onClick={reset}>← Start over</button>
          )}
        </section>

        <picture className="bowlbox">
          <source srcSet="/bowl-still.webp" media="(prefers-reduced-motion: reduce)" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/bowl.webp" width={640} height={490} alt="A stone bowl filling with food, then flames" />
        </picture>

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
                {ack && <div className="ack">This is above your budget or ₹2000. Press Place order again to approve it.</div>}
                {preview ? (
                  <button className="b" style={{ ...WIDE, background: 'var(--blue)' }} disabled={busy} onClick={() => send('yes', true)}>Place order</button>
                ) : (
                  <button className="b" style={{ ...WIDE, background: 'var(--ink)' }} disabled={busy} onClick={() => send('Preview my cart')}>Preview order</button>
                )}
                <button className="ghost" onClick={empty} disabled={busy}>Empty cart</button>
              </>
            )}
          </aside>
        )}
      </main>
    </>
  );
}
