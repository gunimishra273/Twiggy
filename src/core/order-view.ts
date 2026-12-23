import { eq } from 'drizzle-orm';
import { orders, restaurants } from '@/db/schema';
import type { CartLine } from './cart';
import { secondsPerMinute, stageTimes, statusAt, type OrderStatus } from './status';

export interface OrderView {
  id: string;
  status: OrderStatus;
  restaurantName: string;
  items: CartLine[];
  total: number;
  etaMinutes: number;
  placedAt: string;
  /** Stages with `reached: false` are estimates. */
  timeline: { status: OrderStatus; at: string; reached: boolean }[];
}

export const orderColumns = { order: orders, restaurantName: restaurants.name };
export const orderRestaurant = eq(restaurants.id, orders.restaurantId);

export function toOrderView(
  row: { order: typeof orders.$inferSelect; restaurantName: string },
  now: Date,
): OrderView {
  const o = row.order;
  const sec = secondsPerMinute();
  let timeline = stageTimes(o, sec).map((s) => ({ status: s.status as OrderStatus, at: s.at, reached: s.at <= now }));
  if (o.cancelledAt) {
    const cancelled = o.cancelledAt;
    timeline = [
      ...timeline.filter((s) => s.at <= cancelled).map((s) => ({ ...s, reached: true })),
      { status: 'CANCELLED', at: cancelled, reached: true },
    ];
  }
  return {
    id: o.id,
    status: statusAt(o, now, sec),
    restaurantName: row.restaurantName,
    items: o.items as CartLine[],
    total: o.total,
    etaMinutes: o.prepMinutes + o.travelMinutes,
    placedAt: o.placedAt.toISOString(),
    timeline: timeline.map((s) => ({ ...s, at: s.at.toISOString() })),
  };
}
