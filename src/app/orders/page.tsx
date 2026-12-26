'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/ui/api';
import { Nav } from '@/ui/Nav';
import { RiderScene } from '@/ui/RiderScene';

type Order = { id: string; status: string; restaurantName: string; total: number; etaMinutes: number; placedAt: string; items: { name: string; qty: number }[] };
const STAGES = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];
const label = (s: string) => s.replaceAll('_', ' ').toLowerCase();

export default function Orders() {
  const [orders, setOrders] = useState<Order[]>();
  const [picked, setPicked] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(() => api<{ orders: Order[] }>('/api/orders').then((r) => setOrders(r.orders)).catch((e) => setError(e.message)), []);

  useEffect(() => {
    load();
    const timer = setInterval(load, 3000);
    return () => clearInterval(timer);
  }, [load]);

  const o = orders?.find((x) => x.id === picked) ?? orders?.[0];
  const stage = o ? STAGES.indexOf(o.status) : -1;

  return (
    <>
      <Nav on="/orders" />
      <main className="wrap">
        <Link className="back" href="/order">← Back to ordering</Link>
        {!o ? (
          <h1 style={{ marginTop: 32 }}>{orders ? 'No orders yet' : 'Loading'}</h1>
        ) : (
          <div className="orders" style={{ marginTop: 20 }}>
            <aside className="history" aria-label="Your orders, newest first">
              {orders!.map((x) => (
                <button key={x.id} className="card" onClick={() => setPicked(x.id)} aria-pressed={x.id === o.id}>
                  <span className="d" style={{ fontSize: 20 }}>{x.restaurantName}</span>
                  <br />
                  <span className="muted" style={{ fontSize: 15 }}>
                    {new Date(x.placedAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} · ₹{x.total}
                  </span>
                  <br />
                  <span style={{ fontSize: 14, color: x.status === 'CANCELLED' ? '#ff8d7a' : 'var(--gold)' }}>{label(x.status)}</span>
                </button>
              ))}
            </aside>
            <section>
              <div className="head">
                <h1 className="in" key={o.status}>{o.status === 'OUT_FOR_DELIVERY' ? 'On the way' : label(o.status)}</h1>
                {(o.status === 'PLACED' || o.status === 'ACCEPTED') && (
                  <button className="b g" onClick={() => confirm('Cancel this order?') && api(`/api/orders/${o.id}`, 'DELETE').then(load).catch((e) => setError(e.message))}>Cancel order</button>
                )}
              </div>
              <p className="muted">{o.restaurantName}: {o.items.map((i) => `${i.qty} × ${i.name}`).join(', ')}, ₹{o.total}. Quoted {o.etaMinutes} minutes.</p>
              <p role="alert">{error}</p>
              {o.status !== 'CANCELLED' && (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5,minmax(0,1fr))', gap: 8 }}>
                    {STAGES.map((s, i) => <div key={s} style={{ borderTop: `4px solid ${i <= stage ? 'var(--gold)' : '#5b4b55'}`, paddingTop: 6, fontSize: 15 }}>{label(s)}</div>)}
                  </div>
                  <div className="scene">
                    <RiderScene progress={[0, 0.05, 0.1, 0.45, 0.8][stage] ?? 0} moving={o.status !== 'DELIVERED'} />
                  </div>
                </>
              )}
            </section>
          </div>
        )}
      </main>
    </>
  );
}
