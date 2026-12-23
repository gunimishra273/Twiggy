import { z } from 'zod';
import { asc, eq } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { dishes, restaurants } from '@/db/schema';
import { isTakingOrders } from './availability';
import { countHidden, matchesFilter, restaurantColumns, toDishView, type DishView, type Hidden } from './catalog';
import { DomainError } from './errors';
import { distanceKm, travelMinutes } from './geo';
import { getProfile, parse } from './profile';
import type { RestaurantSummary } from './search';

const spice = z.number().int().min(1).max(5);

export const menuSchema = z.object({
  vegOnly: z.boolean().optional(),
  maxPrice: z.number().positive().optional(),
  minSpice: spice.optional(),
  maxSpice: spice.optional(),
  /** Read only: blocked dishes are listed with reasons, but still cannot be added to a cart. */
  includeUnsafe: z.boolean().optional(),
});
export type MenuInput = z.input<typeof menuSchema>;

export async function getMenu(
  userId: string,
  restaurantId: string,
  input: MenuInput = {},
  now: Date = new Date(),
): Promise<{ restaurant: RestaurantSummary; dishes: DishView[]; hiddenUnsafeCount: number; hiddenReasons: Hidden }> {
  const f = parse(menuSchema, input);
  const profile = await getProfile(userId);

  const [r] = await getDb().select(restaurantColumns).from(restaurants).where(eq(restaurants.id, restaurantId));
  if (!r) throw new DomainError('NOT_FOUND', 'No such restaurant', 'Use search_restaurants to find ids');
  if (r.city !== profile.city) {
    throw new DomainError('OUT_OF_CITY', `${r.name} is in ${r.city}; you are in ${profile.city}`);
  }

  const km = distanceKm(r, profile);
  const all = await getDb().select().from(dishes).where(eq(dishes.restaurantId, r.id)).orderBy(asc(dishes.id));
  const matching = all.filter((d) => matchesFilter(d, f));
  const views = matching.map((d) => toDishView(d, profile, km));
  const hidden = f.includeUnsafe ? [] : matching.filter((_, i) => !views[i].safeForYou);
  const shown = f.includeUnsafe ? views : views.filter((v) => v.safeForYou);
  const preps = (shown.length ? shown : all).map((d) => d.prepMinutes);

  return {
    restaurant: {
      id: r.id,
      name: r.name,
      cuisine: r.cuisine,
      rating: r.rating,
      priceBand: r.priceBand,
      isOpen: isTakingOrders(r, now),
      distanceKm: Math.round(km * 10) / 10,
      etaMinutes: travelMinutes(km) + Math.min(...preps),
    },
    dishes: shown,
    hiddenUnsafeCount: hidden.length,
    hiddenReasons: countHidden(profile, hidden),
  };
}
