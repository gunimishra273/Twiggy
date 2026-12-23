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

const read = <T>(f: string): T => JSON.parse(readFileSync(`data/${f}`, 'utf8'));
const restaurants = read<RestaurantRow[]>('restaurants.json');
const dishes = read<DishRow[]>('dishes.json');
const dish = (id: string) => dishes.find((d) => d.id === id)!;

/** A veg dish from another open Bengaluru restaurant. */
const elsewhere = dishes.find((d) => {
  const r = restaurants.find((x) => x.id === d.restaurant_id)!;
  return r.id !== 'R001' && r.city === 'Bengaluru' && r.is_open && d.veg_type === 'veg';
})!;

const db = drizzle(new PGlite(), { schema });
beforeAll(async () => {
  await migrate(db, { migrationsFolder: './drizzle' });
  await seedAll(db, { restaurants, dishes });
  setDbForTests(db);
});

const user = async (p: Partial<ProfileInput> = {}) =>
  (await createUser({ profile: { diet: 'veg', allergens: [], city: 'Bengaluru', ...p } })).userId;

describe('adding to the cart', () => {
  it('adds, merges quantities and totals this row price', async () => {
    const id = await user();
    await addToCart(id, 'D0001');
    const cart = await addToCart(id, 'D0001', 2);
    expect(cart.items).toEqual([
      { dishId: 'D0001', name: dish('D0001').name, qty: 3, unitPrice: 343, lineTotal: 1029 },
    ]);
    expect(cart.subtotal).toBe(1029);
  });

  it.each([
    ['a non-veg dish for a veg user', {}, 'D0002', 'DIET_CONFLICT'],
    ['a dish with the user allergen', { allergens: ['gluten'] }, 'D0003', 'ALLERGEN_CONFLICT'],
    ['a restaurant in another city', { city: 'Mumbai' }, 'D0001', 'OUT_OF_CITY'],
    ['an unknown dish', {}, 'D9999', 'NOT_FOUND'],
  ])('refuses %s', async (_label, profile, dishId, code) => {
    const id = await user(profile as Partial<ProfileInput>);
    await expect(addToCart(id, dishId)).rejects.toMatchObject({ code });
    expect((await viewCart(id)).items).toEqual([]);
  });

  it('refuses a closed restaurant', async () => {
    const city = restaurants.find((r) => r.id === 'R013')!.city as ProfileInput['city'];
    const id = await user({ city, diet: 'nonveg' });
    await expect(addToCart(id, 'D0301')).rejects.toMatchObject({ code: 'RESTAURANT_CLOSED' });
  });

  it('keeps one restaurant per cart and leaves the cart unchanged on refusal', async () => {
    const id = await user();
    await addToCart(id, 'D0001');
    await expect(addToCart(id, elsewhere.id)).rejects.toMatchObject({ code: 'OTHER_RESTAURANT_IN_CART' });
    expect((await viewCart(id)).items.map((i) => i.dishId)).toEqual(['D0001']);
  });

  it.each([0, -1, 1.5, 21])('rejects quantity %s', async (qty) => {
    await expect(addToCart(await user(), 'D0001', qty)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('caps the merged quantity at 20', async () => {
    const id = await user();
    await addToCart(id, 'D0001', 20);
    await expect(addToCart(id, 'D0001', 1)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });
});

describe('changing the cart', () => {
  it('sets and removes quantities, then allows another restaurant', async () => {
    const id = await user();
    await addToCart(id, 'D0001', 2);
    expect((await updateCartItem(id, 'D0001', 5)).items[0].qty).toBe(5);
    expect((await updateCartItem(id, 'D0001', 0)).restaurantId).toBeNull();
    expect((await addToCart(id, elsewhere.id)).items).toHaveLength(1);
  });

  it('clears', async () => {
    const id = await user();
    await addToCart(id, 'D0001');
    expect(await clearCart(id)).toMatchObject({ items: [], subtotal: 0, restaurantId: null });
  });

  it('warns, and blocks more of a dish, after the user adds an allergy', async () => {
    const id = await user();
    await addToCart(id, 'D0003');
    await updateProfile(id, { allergens: ['gluten'] });
    expect((await viewCart(id)).warnings.join()).toContain('gluten');
    await expect(updateCartItem(id, 'D0003', 2)).rejects.toMatchObject({ code: 'ALLERGEN_CONFLICT' });
    expect((await updateCartItem(id, 'D0003', 0)).items).toEqual([]);
  });

  it('uses the slowest dish for the ETA', async () => {
    const id = await user({ diet: 'nonveg' });
    const one = await addToCart(id, 'D0001');
    const two = await addToCart(id, 'D0002');
    const extra = Math.max(0, dish('D0002').prep_minutes - dish('D0001').prep_minutes);
    expect(two.etaMinutes).toBe(one.etaMinutes! + extra);
  });

  it('never shows one user another user cart', async () => {
    const a = await user();
    const b = await user();
    await addToCart(a, 'D0001');
    expect((await viewCart(b)).items).toEqual([]);
    await expect(updateCartItem(b, 'D0001', 0)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
