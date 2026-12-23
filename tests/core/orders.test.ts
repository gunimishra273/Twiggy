import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { readFileSync } from 'node:fs';
import * as schema from '@/db/schema';
import { setDbForTests } from '@/db/client';
import { seedAll, type RestaurantRow, type DishRow } from '@/db/seed';
import { createUser } from '@/core/profile';
import { addToCart } from '@/core/cart';
import { previewOrder } from '@/core/preview';
import { cancelOrder, listOrders, placeOrder, trackOrder } from '@/core/orders';
import { sessionCookie } from '@/auth/session';
import { GET as stream } from '@/app/api/orders/[id]/stream/route';

const read = <T>(f: string): T => JSON.parse(readFileSync(`data/${f}`, 'utf8'));
const db = drizzle(new PGlite(), { schema });

beforeAll(async () => {
  process.env.SESSION_SECRET = 'test-secret-that-is-at-least-32-characters';
  await migrate(db, { migrationsFolder: './drizzle' });
  await seedAll(db, { restaurants: read<RestaurantRow[]>('restaurants.json'), dishes: read<DishRow[]>('dishes.json') });
  setDbForTests(db);
});
afterEach(() => {
  delete process.env.SIM_SECONDS_PER_MINUTE;
});

const user = async () => (await createUser({ profile: { diet: 'veg', allergens: [], city: 'Bengaluru' } })).userId;

async function order(userId: string, now = new Date()) {
  await addToCart(userId, 'D0001');
  const { confirmationId } = await previewOrder(userId, {}, now);
  return placeOrder(userId, confirmationId, {}, now);
}
const later = (from: string, seconds: number) => new Date(new Date(from).getTime() + seconds * 1000);

describe('tracking', () => {
  it('returns the latest order when no id is given', async () => {
    const id = await user();
    await order(id, new Date(Date.now() - 60_000));
    const second = await order(id);
    expect((await trackOrder(id)).id).toBe(second.id);
    expect(await listOrders(id)).toHaveLength(2);
  });

  it('hides other users orders and survives junk ids', async () => {
    const a = await user();
    const b = await user();
    const mine = await order(a);
    await expect(trackOrder(b, mine.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(cancelOrder(b, mine.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(trackOrder(a, 'latest')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(trackOrder(b)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('cancelling', () => {
  it('works before cooking starts, once', async () => {
    const id = await user();
    const placed = await order(id);
    const cancelled = await cancelOrder(id, placed.id, later(placed.placedAt, 30));
    expect(cancelled.status).toBe('CANCELLED');
    expect(cancelled.timeline.map((t) => t.status)).toEqual(['PLACED', 'ACCEPTED', 'CANCELLED']);
    await expect(cancelOrder(id, placed.id)).rejects.toMatchObject({ code: 'NOT_CANCELLABLE' });
  });

  it('is refused once the kitchen is preparing', async () => {
    const id = await user();
    const placed = await order(id);
    await expect(cancelOrder(id, placed.id, later(placed.placedAt, 90))).rejects.toMatchObject({
      code: 'NOT_CANCELLABLE',
    });
  });
});

describe('status stream', () => {
  const open = async (userId: string, orderId: string, headers: Record<string, string> = {}) =>
    stream(
      new Request('http://test.local', { headers: { cookie: (await sessionCookie(userId)).split(';')[0], ...headers } }),
      { params: Promise.resolve({ id: orderId }) },
    );

  it('sends the status and ends at delivery', async () => {
    process.env.SIM_SECONDS_PER_MINUTE = '0.001';
    const id = await user();
    const placed = await order(id);
    await new Promise((r) => setTimeout(r, 100));
    const res = await open(id, placed.id);
    expect(res.headers.get('content-type')).toBe('text/event-stream');
    expect(await res.text()).toContain('"status":"DELIVERED"');
    expect((await open(id, placed.id, { 'last-event-id': 'DELIVERED' })).status).toBe(204);
  });

  it('is private', async () => {
    const a = await user();
    const placed = await order(a);
    expect((await open(await user(), placed.id)).status).toBe(404);
  });
});
