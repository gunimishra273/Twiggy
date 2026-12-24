import { and, desc, eq, isNull } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { orders, restaurants } from '@/db/schema';

export interface Usual {
  restaurantName: string;
  /** The dishes of the most recent order from this restaurant. */
  items: { dishId: string; name: string; qty: number }[];
  times: number;
}

/** This user's most ordered restaurants, from their own orders that were not cancelled. Read only. */
export async function getUsuals(userId: string): Promise<Usual[]> {
  const rows = await getDb()
    .select({ restaurantId: orders.restaurantId, restaurantName: restaurants.name, items: orders.items })
    .from(orders)
    .innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
    .where(and(eq(orders.userId, userId), isNull(orders.cancelledAt)))
    .orderBy(desc(orders.placedAt))
    .limit(50);

  const found = new Map<string, Usual>();
  for (const row of rows) {
    const existing = found.get(row.restaurantId);
    if (existing) existing.times += 1;
    else {
      const items = (row.items as Usual['items']).map(({ dishId, name, qty }) => ({ dishId, name, qty }));
      found.set(row.restaurantId, { restaurantName: row.restaurantName, items, times: 1 });
    }
  }
  // Map keeps newest first, so ties go to the more recent restaurant.
  return [...found.values()].sort((a, b) => b.times - a.times).slice(0, 3);
}
