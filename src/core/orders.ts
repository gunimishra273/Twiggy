import { and, desc, eq } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { cartItems, orders, previews, restaurants } from '@/db/schema';
import { lockCart, touchCart } from './cart';
import { DomainError } from './errors';
import { needsAck } from './guardrails';
import { buildSnapshot, cartHash, type Snapshot } from './preview';
import { getProfile } from './profile';
import { orderColumns, orderRestaurant, toOrderView, type OrderView } from './order-view';
import { isCancellable, secondsPerMinute, statusAt } from './status';

export type { OrderView };

/**
 * The only way an order is created. It needs a confirmation id that this user received from
 * previewOrder, that is unused and unexpired, and whose cart has not changed since.
 */
export async function placeOrder(
  userId: string,
  confirmationId: string,
  opts: { highValueAck?: boolean } = {},
  now: Date = new Date(),
): Promise<OrderView> {
  const profile = await getProfile(userId);

  return getDb().transaction(async (tx) => {
    // Lock order is always cart first. A second call waits here, then sees the preview as used.
    const cart = await lockCart(tx, userId);
    const [preview] = await tx
      .select()
      .from(previews)
      .where(and(eq(previews.id, confirmationId), eq(previews.userId, userId)))
      .for('update');

    if (!preview) {
      throw new DomainError('CONFIRMATION_INVALID', 'Unknown confirmation id', 'Call preview_order first');
    }
    if (preview.usedAt) {
      throw new DomainError('CONFIRMATION_USED', 'This confirmation was already used', 'Call track_order to see the order');
    }
    if (preview.expiresAt <= now) {
      throw new DomainError('CONFIRMATION_EXPIRED', 'This confirmation has expired', 'Call preview_order again');
    }

    const shown = preview.snapshot as Snapshot;
    const changed = () =>
      new DomainError('CART_CHANGED', 'The cart or delivery details changed since the preview', 'Call preview_order again');

    // An emptied cart is a change, not just "empty".
    const [anyLine] = await tx.select().from(cartItems).where(eq(cartItems.cartId, cart.id)).limit(1);
    if (!anyLine) throw changed();
    const current = await buildSnapshot(tx, cart.id, profile, now); // every guardrail runs again
    if (cartHash(cart.revision, current) !== preview.cartHash) throw changed();

    // The budget may have been lowered since the preview, so check both.
    const needsApproval = preview.ackRequired || needsAck(current.total, profile.budget).required;
    if (needsApproval && opts.highValueAck !== true) {
      throw new DomainError(
        'ACK_REQUIRED',
        `A total of ${current.total} needs a second, explicit approval`,
        'Tell the user the amount. Only if they agree, call place_order with high_value_ack true',
      );
    }

    const [order] = await tx
      .insert(orders)
      .values({
        userId,
        restaurantId: shown.restaurantId,
        previewId: preview.id,
        items: shown.items,
        total: shown.total,
        prepMinutes: shown.prepMinutes,
        travelMinutes: shown.travelMinutes,
        destLat: shown.deliverTo.lat,
        destLng: shown.deliverTo.lng,
        addressText: shown.deliverTo.addressText,
        placedAt: now,
      })
      .returning();

    await tx.update(previews).set({ usedAt: now }).where(eq(previews.id, preview.id));
    await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
    await touchCart(tx, cart.id, null);

    return toOrderView({ order, restaurantName: shown.restaurantName }, now);
  });
}

// Postgres raises an error on a malformed uuid, and agents do send junk ids.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const notFound = () => new DomainError('NOT_FOUND', 'No such order', 'Call track_order without an id for the latest one');

/** One of this user's orders, or their latest when no id is given. */
export async function trackOrder(userId: string, orderId?: string, now: Date = new Date()): Promise<OrderView> {
  if (orderId !== undefined && !UUID.test(orderId)) throw notFound();
  const mine = eq(orders.userId, userId);
  const [row] = await getDb()
    .select(orderColumns)
    .from(orders)
    .innerJoin(restaurants, orderRestaurant)
    .where(orderId ? and(mine, eq(orders.id, orderId)) : mine)
    .orderBy(desc(orders.placedAt))
    .limit(1);
  if (!row) throw notFound();
  return toOrderView(row, now);
}

export async function listOrders(userId: string, now: Date = new Date()): Promise<OrderView[]> {
  const rows = await getDb()
    .select(orderColumns)
    .from(orders)
    .innerJoin(restaurants, orderRestaurant)
    .where(eq(orders.userId, userId))
    .orderBy(desc(orders.placedAt))
    .limit(20);
  return rows.map((row) => toOrderView(row, now));
}

export async function cancelOrder(userId: string, orderId: string, now: Date = new Date()): Promise<OrderView> {
  if (!UUID.test(orderId)) throw notFound();
  await getDb().transaction(async (tx) => {
    const [order] = await tx
      .select()
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.userId, userId)))
      .for('update');
    if (!order) throw notFound();
    const status = statusAt(order, now, secondsPerMinute());
    if (!isCancellable(status)) {
      throw new DomainError('NOT_CANCELLABLE', `This order is ${status} and can no longer be cancelled`);
    }
    await tx.update(orders).set({ cancelledAt: now }).where(eq(orders.id, order.id));
  });
  return trackOrder(userId, orderId, now);
}
