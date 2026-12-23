import { z } from 'zod';
import { eq, inArray } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { dishes, restaurants } from '@/db/schema';
import { isTakingOrders } from './availability';
import { countHidden, matchesFilter, restaurantColumns, toDishView, type DishRecord, type DishView, type Hidden } from './catalog';
import { distanceKm, travelMinutes } from './geo';
import { getProfile, parse } from './profile';

const spice = z.number().int().min(1).max(5);

/** Shared by the REST route and, later, the MCP tool. */
export const searchSchema = z.object({
  query: z.string().trim().max(100).optional(),
  cuisine: z.string().trim().max(40).optional(),
  vegOnly: z.boolean().optional(),
  maxPrice: z.number().positive().optional(),
  minRating: z.number().min(0).max(5).optional(),
  maxEtaMinutes: z.number().int().positive().optional(),
  minSpice: spice.optional(),
  maxSpice: spice.optional(),
  openOnly: z.boolean().optional(),
  limit: z.number().int().min(1).max(10).optional(),
});
export type SearchInput = z.input<typeof searchSchema>;

export interface RestaurantSummary {
  id: string;
  name: string;
  cuisine: string;
  rating: number;
  priceBand: number;
  isOpen: boolean;
  distanceKm: number;
  etaMinutes: number;
}
export interface RestaurantView extends RestaurantSummary {
  matchingDishCount: number;
  matchingDishes: DishView[];
}

export async function searchRestaurants(
  userId: string,
  input: SearchInput,
  now: Date = new Date(),
): Promise<{ restaurants: RestaurantView[]; hiddenUnsafeCount: number; hiddenReasons: Hidden }> {
  const q = parse(searchSchema, input);
  const profile = await getProfile(userId);
  const words = (q.query ?? '').toLowerCase().split(/\s+/).filter(Boolean);

  const inCity = await getDb().select(restaurantColumns).from(restaurants).where(eq(restaurants.city, profile.city));
  const candidates = inCity.filter(
    (r) =>
      (!q.cuisine || r.cuisine.toLowerCase() === q.cuisine.toLowerCase()) &&
      (q.minRating === undefined || r.rating >= q.minRating) &&
      (q.openOnly === false || isTakingOrders(r, now)),
  );
  const menu: DishRecord[] = candidates.length
    ? await getDb().select().from(dishes).where(inArray(dishes.restaurantId, candidates.map((r) => r.id)))
    : [];

  const results: RestaurantView[] = [];
  const hidden: DishRecord[] = [];

  for (const r of candidates) {
    const km = distanceKm(r, profile);
    const travel = travelMinutes(km);
    const matching = menu.filter((d) => {
      if (d.restaurantId !== r.id || !matchesFilter(d, q)) return false;
      if (q.maxEtaMinutes !== undefined && d.prepMinutes + travel > q.maxEtaMinutes) return false;
      const text = `${d.name} ${r.name} ${r.cuisine}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });

    const safe: DishView[] = [];
    for (const d of matching) {
      const view = toDishView(d, profile, km);
      if (view.safeForYou) safe.push(view);
      else hidden.push(d);
    }
    if (safe.length === 0) continue;

    safe.sort((a, b) => b.rating - a.rating || a.price - b.price || a.id.localeCompare(b.id));
    // The same name can appear several times at different prices. Show each name once.
    const distinct = [...new Map([...safe].reverse().map((d) => [d.name, d])).values()].reverse();

    results.push({
      id: r.id,
      name: r.name,
      cuisine: r.cuisine,
      rating: r.rating,
      priceBand: r.priceBand,
      isOpen: isTakingOrders(r, now),
      distanceKm: Math.round(km * 10) / 10,
      etaMinutes: travel + Math.min(...safe.map((d) => d.prepMinutes)),
      matchingDishCount: safe.length,
      matchingDishes: distinct.slice(0, 3),
    });
  }

  results.sort((a, b) => b.rating - a.rating || a.etaMinutes - b.etaMinutes || a.id.localeCompare(b.id));
  return {
    restaurants: results.slice(0, q.limit ?? 5),
    hiddenUnsafeCount: hidden.length,
    hiddenReasons: countHidden(profile, hidden),
  };
}
