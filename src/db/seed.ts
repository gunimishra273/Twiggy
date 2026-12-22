import { sql } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { restaurants, dishes } from './schema';

export interface RestaurantRow {
  id: string; name: string; city: string; cuisine: string; description: string;
  lat: number; lng: number; rating: number; open_hours: string; is_open: boolean; price_band: number;
}
export interface DishRow {
  id: string; restaurant_id: string; name: string; veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean; spice_level: number; allergens: string[]; price: number;
  prep_minutes: number; rating: number;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyPgDb = PgDatabase<PgQueryResultHKT, any>;

const BATCH = 500;

/** Idempotent: upserts by id, so running it twice leaves the same rows. Ids are never changed. */
export async function seedAll(db: AnyPgDb, data: { restaurants: RestaurantRow[]; dishes: DishRow[] }) {
  for (let i = 0; i < data.restaurants.length; i += BATCH) {
    const rows = data.restaurants.slice(i, i + BATCH).map((r) => ({
      id: r.id, name: r.name, city: r.city, cuisine: r.cuisine, description: r.description,
      lat: r.lat, lng: r.lng, rating: r.rating, openHours: r.open_hours, isOpen: r.is_open, priceBand: r.price_band,
    }));
    await db.insert(restaurants).values(rows).onConflictDoUpdate({
      target: restaurants.id,
      set: {
        name: sql`excluded.name`, city: sql`excluded.city`, cuisine: sql`excluded.cuisine`,
        description: sql`excluded.description`, lat: sql`excluded.lat`, lng: sql`excluded.lng`,
        rating: sql`excluded.rating`, openHours: sql`excluded.open_hours`,
        isOpen: sql`excluded.is_open`, priceBand: sql`excluded.price_band`,
      },
    });
  }
  for (let i = 0; i < data.dishes.length; i += BATCH) {
    const rows = data.dishes.slice(i, i + BATCH).map((d) => ({
      id: d.id, restaurantId: d.restaurant_id, name: d.name, vegType: d.veg_type,
      jainFriendly: d.jain_friendly, spiceLevel: d.spice_level, allergens: d.allergens,
      price: d.price, prepMinutes: d.prep_minutes, rating: d.rating,
    }));
    await db.insert(dishes).values(rows).onConflictDoUpdate({
      target: dishes.id,
      set: {
        restaurantId: sql`excluded.restaurant_id`, name: sql`excluded.name`, vegType: sql`excluded.veg_type`,
        jainFriendly: sql`excluded.jain_friendly`, spiceLevel: sql`excluded.spice_level`,
        allergens: sql`excluded.allergens`, price: sql`excluded.price`,
        prepMinutes: sql`excluded.prep_minutes`, rating: sql`excluded.rating`,
      },
    });
  }
  return { restaurants: data.restaurants.length, dishes: data.dishes.length };
}
