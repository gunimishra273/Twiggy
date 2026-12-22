import { describe, it, expect, beforeAll } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { eq, count } from 'drizzle-orm';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as schema from '../src/db/schema';
import { seedAll, type RestaurantRow, type DishRow } from '../src/db/seed';

const read = <T>(f: string): T => JSON.parse(readFileSync(join(process.cwd(), 'data', f), 'utf8'));
const data = { restaurants: read<RestaurantRow[]>('restaurants.json'), dishes: read<DishRow[]>('dishes.json') };

describe('schema and seed (in-process Postgres)', () => {
  const db = drizzle(new PGlite(), { schema });

  beforeAll(async () => {
    await migrate(db, { migrationsFolder: './drizzle' });
    await seedAll(db, data);
  });

  it('seeds 120 restaurants and 3000 dishes', async () => {
    const [r] = await db.select({ n: count() }).from(schema.restaurants);
    const [d] = await db.select({ n: count() }).from(schema.dishes);
    expect(r.n).toBe(120);
    expect(d.n).toBe(3000);
  });

  it('is idempotent: seeding twice keeps the same counts', async () => {
    await seedAll(db, data);
    const [r] = await db.select({ n: count() }).from(schema.restaurants);
    const [d] = await db.select({ n: count() }).from(schema.dishes);
    expect([r.n, d.n]).toEqual([120, 3000]);
  });

  it('keeps dataset ids and values (D0001, D0003, R013)', async () => {
    const [d1] = await db.select().from(schema.dishes).where(eq(schema.dishes.id, 'D0001'));
    expect(d1).toMatchObject({ restaurantId: 'R001', name: 'Mysore Masala Dosa', price: 343, prepMinutes: 10, vegType: 'veg' });
    const [d3] = await db.select().from(schema.dishes).where(eq(schema.dishes.id, 'D0003'));
    expect(d3.allergens).toEqual(['gluten', 'tree_nut']);
    expect(d3.jainFriendly).toBe(true);
    const [r13] = await db.select().from(schema.restaurants).where(eq(schema.restaurants.id, 'R013'));
    expect(r13.isOpen).toBe(false);
  });

  it('stores every dish allergen as an array and every dish under a real restaurant', async () => {
    const all = await db.select().from(schema.dishes);
    expect(all.every((x) => Array.isArray(x.allergens))).toBe(true);
    const ids = new Set(data.restaurants.map((r) => r.id));
    expect(all.every((x) => ids.has(x.restaurantId))).toBe(true);
  });
});
