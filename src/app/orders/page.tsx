'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/ui/api';
import { Nav } from '@/ui/Nav';
import { RiderScene } from '@/ui/RiderScene';

type Order = { id: string; status: string; restaurantName: string; total: number; etaMinutes: number; items: { name: string; qty: number }[] };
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
        <Link href="/order">← Back to ordering</Link>
        {!o ? (
          <h1 style={{ marginTop: 32 }}>{orders ? 'No orders yet' : 'Loading'}</h1>
        ) : (
          <>
            <h1 className="in" key={o.status} style={{ marginTop: 16 }}>{o.status === 'OUT_FOR_DELIVERY' ? 'On the way' : label(o.status)}</h1>
            <p className="muted">{o.restaurantName}: {o.items.map((i) => `${i.qty} × ${i.name}`).join(', ')}, ₹{o.total}. Quoted {o.etaMinutes} minutes.</p>
            {o.status !== 'CANCELLED' && (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5,minmax(0,1fr))', gap: 8 }}>
                  {STAGES.map((s, i) => <div key={s} style={{ borderTop: `4px solid ${i <= stage ? 'var(--gold)' : '#5b4b55'}`, paddingTop: 6, fontSize: 15 }}>{label(s)}</div>)}
                </div>
                <RiderScene progress={[0, 0.05, 0.1, 0.55, 1][stage] ?? 0} moving={o.status !== 'DELIVERED'} />
              </>
            )}
            <p role="alert">{error}</p>
            {(o.status === 'PLACED' || o.status === 'ACCEPTED') && (
              <button className="b g" onClick={() => confirm('Cancel this order?') && api(`/api/orders/${o.id}`, 'DELETE').then(load).catch((e) => setError(e.message))}>Cancel order</button>
            )}
          </>
        )}
        <div className="row" style={{ marginTop: 24 }}>
          {orders && orders.length > 1 && orders.slice(0, 6).map((x) => (
            <button key={x.id} className="card" onClick={() => setPicked(x.id)} aria-pressed={x.id === o?.id}>{x.restaurantName}, ₹{x.total}<br /><span className="muted">{label(x.status)}</span></button>
          ))}
        </div>
      </main>
    </>
  );
}
