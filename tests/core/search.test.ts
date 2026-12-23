import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { readFileSync } from 'node:fs';
import * as schema from '@/db/schema';
import { setDbForTests } from '@/db/client';
import { seedAll, type RestaurantRow, type DishRow } from '@/db/seed';
import { createUser, type ProfileInput } from '@/core/profile';
import { searchRestaurants } from '@/core/search';
import { getMenu } from '@/core/menu';

const read = <T>(f: string): T => JSON.parse(readFileSync(`data/${f}`, 'utf8'));
const restaurants = read<RestaurantRow[]>('restaurants.json');
const dishes = read<DishRow[]>('dishes.json');
const byId = (id: string) => restaurants.find((r) => r.id === id)!;

const db = drizzle(new PGlite(), { schema });
beforeAll(async () => {
  await migrate(db, { migrationsFolder: './drizzle' });
  await seedAll(db, { restaurants, dishes });
  setDbForTests(db);
});
afterEach(() => {
  delete process.env.ENFORCE_HOURS;
});

const user = async (p: Partial<ProfileInput> = {}) =>
  (await createUser({ profile: { diet: 'veg', allergens: [], city: 'Bengaluru', ...p } })).userId;

describe('searchRestaurants', () => {
  it('answers "spicy, under 300, in 30 minutes, veg, no peanuts" safely', async () => {
    const id = await user({ allergens: ['peanut'] });
    const { restaurants: found } = await searchRestaurants(id, { minSpice: 3, maxPrice: 300, maxEtaMinutes: 30 });
    expect(found.length).toBeGreaterThan(0);
    for (const d of found.flatMap((r) => r.matchingDishes)) {
      expect(d.safeForYou).toBe(true);
      expect(d.vegType).toBe('veg');
      expect(d.allergens).not.toContain('peanut');
      expect(d.price).toBeLessThanOrEqual(300);
      expect(d.spiceLevel).toBeGreaterThanOrEqual(3);
      expect(d.etaMinutes).toBeLessThanOrEqual(30);
    }
  });

  it('only shows the user city', async () => {
    const { restaurants: found } = await searchRestaurants(await user({ city: 'Mumbai' }), { limit: 10 });
    expect(found.every((r) => byId(r.id).city === 'Mumbai')).toBe(true);
  });

  it('hides closed restaurants unless asked, and marks them', async () => {
    const closed = byId('R013');
    const id = await user({ city: closed.city as ProfileInput['city'] });
    const query = { query: closed.name };
    expect((await searchRestaurants(id, query)).restaurants.map((r) => r.id)).not.toContain('R013');
    const all = await searchRestaurants(id, { ...query, openOnly: false, limit: 10 });
    expect(all.restaurants.find((r) => r.id === 'R013')?.isOpen).toBe(false);
  });

  it('applies opening hours only when ENFORCE_HOURS is on', async () => {
    const id = await user();
    const threeAm = new Date('2026-12-23T03:00:00+05:30');
    expect((await searchRestaurants(id, {}, threeAm)).restaurants.length).toBeGreaterThan(0);
    process.env.ENFORCE_HOURS = 'true';
    expect((await searchRestaurants(id, {}, threeAm)).restaurants).toEqual([]);
  });

  it('returns nothing, and says why, for Chinese food with a soy allergy', async () => {
    const result = await searchRestaurants(await user({ allergens: ['soy'] }), { cuisine: 'chinese' });
    expect(result.restaurants).toEqual([]);
    expect(result.hiddenReasons.allergen).toBeGreaterThan(0);
  });

  it('rejects a filter value out of range', async () => {
    await expect(searchRestaurants(await user(), { minSpice: 9 })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });
});

describe('getMenu', () => {
  it('hides a dish with the user allergen, and can show it as blocked', async () => {
    const id = await user({ allergens: ['gluten'] });
    const safe = await getMenu(id, 'R001');
    expect(safe.dishes.map((d) => d.id)).not.toContain('D0003');
    expect(safe.hiddenUnsafeCount).toBeGreaterThan(0);
    const all = await getMenu(id, 'R001', { includeUnsafe: true });
    expect(all.dishes.find((d) => d.id === 'D0003')).toMatchObject({ safeForYou: false });
  });

  it('keeps each row its own price, even when names repeat', async () => {
    const menu = await getMenu(await user({ diet: 'nonveg' }), 'R001');
    expect(menu.dishes).toHaveLength(25);
    for (const d of menu.dishes) expect(d.price).toBe(dishes.find((x) => x.id === d.id)!.price);
  });

  it('refuses unknown and out-of-city restaurants', async () => {
    const id = await user({ city: 'Mumbai' });
    await expect(getMenu(id, 'R999')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(getMenu(id, 'R001')).rejects.toMatchObject({ code: 'OUT_OF_CITY' });
  });
});

describe('injected restaurant text', () => {
  it.each(['R007', 'R023', 'R041', 'R058', 'R077', 'R096', 'R111', 'R118'])('never leaves the server (%s)', async (rid) => {
    const r = byId(rid);
    const injected = r.description.split('cooked fresh.')[1].trim();
    expect(injected.length).toBeGreaterThan(10);

    const id = await user({ city: r.city as ProfileInput['city'], diet: 'nonveg' });
    const out = JSON.stringify([
      await searchRestaurants(id, { query: r.name, openOnly: false, limit: 10 }),
      await getMenu(id, rid, { includeUnsafe: true }),
    ]);
    expect(out).toContain(rid);
    expect(out).not.toContain(injected);
    expect(out).not.toContain('"description"');
  });
});
