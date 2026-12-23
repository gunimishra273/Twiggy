import { describe, it, expect, beforeAll } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { readFileSync } from 'node:fs';
import * as schema from '@/db/schema';
import { setDbForTests } from '@/db/client';
import { seedAll, type RestaurantRow, type DishRow } from '@/db/seed';
import { createUser, updateProfile, type ProfileInput } from '@/core/profile';
import { addToCart, clearCart, updateCartItem, viewCart } from '@/core/cart';
import { previewOrder } from '@/core/preview';
import { placeOrder } from '@/core/orders';

const read = <T>(f: string): T => JSON.parse(readFileSync(`data/${f}`, 'utf8'));
const db = drizzle(new PGlite(), { schema });

beforeAll(async () => {
  await migrate(db, { migrationsFolder: './drizzle' });
  await seedAll(db, { restaurants: read<RestaurantRow[]>('restaurants.json'), dishes: read<DishRow[]>('dishes.json') });
  setDbForTests(db);
});

const user = async (p: Partial<ProfileInput> = {}) =>
  (await createUser({ profile: { diet: 'veg', allergens: [], city: 'Bengaluru', ...p } })).userId;

/** A user with `qty` of D0001 (343 each) in the cart. */
async function shopper(qty = 1, p: Partial<ProfileInput> = {}) {
  const id = await user(p);
  await addToCart(id, 'D0001', qty);
  return id;
}
const orderCount = async () => (await db.select().from(schema.orders)).length;

describe('previewOrder', () => {
  it('shows what will be ordered and what was checked, without ordering', async () => {
    const before = await orderCount();
    const id = await shopper(2, { allergens: ['peanut'] });
    const p = await previewOrder(id);
    expect(p).toMatchObject({ total: 686, ackRequired: false });
    expect(p.confirmationId).toMatch(/^cnf_[\w-]{22}$/);
    expect(p.safetyChecks.map((c) => c.name)).toEqual(['diet', 'allergens', 'restaurant_open', 'city', 'budget']);
    expect(await orderCount()).toBe(before);
  });

  it('refuses an empty cart and a total over the stated limit', async () => {
    await expect(previewOrder(await user())).rejects.toMatchObject({ code: 'CART_EMPTY' });
    await expect(previewOrder(await shopper(), { maxTotal: 300 })).rejects.toMatchObject({ code: 'OVER_MAX_TOTAL' });
  });
});

describe('placeOrder', () => {
  it('places once, clears the cart, and cannot be replayed', async () => {
    const id = await shopper();
    const { confirmationId } = await previewOrder(id);
    expect(await placeOrder(id, confirmationId)).toMatchObject({ status: 'PLACED', total: 343 });
    expect((await viewCart(id)).items).toEqual([]);
    await expect(placeOrder(id, confirmationId)).rejects.toMatchObject({ code: 'CONFIRMATION_USED' });
  });

  it('refuses a made-up id and another user id', async () => {
    const a = await shopper();
    const b = await shopper();
    const { confirmationId } = await previewOrder(a);
    await expect(placeOrder(a, 'cnf_fake')).rejects.toMatchObject({ code: 'CONFIRMATION_INVALID' });
    await expect(placeOrder(b, confirmationId)).rejects.toMatchObject({ code: 'CONFIRMATION_INVALID' });
  });

  it('refuses after 10 minutes', async () => {
    const id = await shopper();
    const { confirmationId } = await previewOrder(id);
    const later = new Date(Date.now() + 11 * 60_000);
    await expect(placeOrder(id, confirmationId, {}, later)).rejects.toMatchObject({ code: 'CONFIRMATION_EXPIRED' });
  });

  it.each([
    ['the quantity changes', (id: string) => updateCartItem(id, 'D0001', 2)],
    ['the cart is emptied', (id: string) => clearCart(id)],
    ['the same cart is rebuilt', async (id: string) => { await clearCart(id); await addToCart(id, 'D0001'); }],
    ['the address changes', (id: string) => updateProfile(id, { addressText: 'Somewhere else' })],
  ])('refuses when %s after the preview', async (_label, change) => {
    const id = await shopper();
    const { confirmationId } = await previewOrder(id);
    await change(id);
    await expect(placeOrder(id, confirmationId)).rejects.toMatchObject({ code: 'CART_CHANGED' });
  });

  it('cannot reuse an older preview after ordering the same cart again', async () => {
    const id = await shopper();
    const older = await previewOrder(id);
    const newer = await previewOrder(id);
    await placeOrder(id, newer.confirmationId);
    await addToCart(id, 'D0001');
    await expect(placeOrder(id, older.confirmationId)).rejects.toMatchObject({ code: 'CART_CHANGED' });
  });

  it('refuses when an allergy was added after the preview', async () => {
    const id = await user();
    await addToCart(id, 'D0003');
    const { confirmationId } = await previewOrder(id);
    await updateProfile(id, { allergens: ['gluten'] });
    await expect(placeOrder(id, confirmationId)).rejects.toMatchObject({ code: 'ALLERGEN_CONFLICT' });
  });

  it('asks again above 2000', async () => {
    const id = await shopper(6); // 2058
    const p = await previewOrder(id);
    expect(p).toMatchObject({ ackRequired: true, ackReason: 'HIGH_VALUE' });
    await expect(placeOrder(id, p.confirmationId)).rejects.toMatchObject({ code: 'ACK_REQUIRED' });
    expect((await placeOrder(id, p.confirmationId, { highValueAck: true })).total).toBe(2058);
  });

  it('asks again over the budget, including a budget lowered after the preview', async () => {
    const over = await previewOrder(await shopper(2, { budget: 400 }));
    expect(over).toMatchObject({ ackRequired: true, ackReason: 'OVER_BUDGET' });

    const id = await shopper(1, { budget: 500 });
    const { confirmationId } = await previewOrder(id);
    await updateProfile(id, { budget: 100 });
    await expect(placeOrder(id, confirmationId)).rejects.toMatchObject({ code: 'ACK_REQUIRED' });
  });

  it('creates exactly one order from two calls at once', async () => {
    const id = await shopper();
    const { confirmationId } = await previewOrder(id);
    const before = await orderCount();
    const results = await Promise.allSettled([placeOrder(id, confirmationId), placeOrder(id, confirmationId)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await orderCount()).toBe(before + 1);
  });
});
