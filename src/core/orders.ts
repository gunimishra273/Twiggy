import { and, eq } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { cartItems, orders, previews } from '@/db/schema';
import { lockCart, touchCart, type CartLine } from './cart';
import { DomainError } from './errors';
import { needsAck } from './guardrails';
import { buildSnapshot, cartHash, type Snapshot } from './preview';
import { getProfile } from './profile';

export interface PlacedOrder {
  id: string;
  status: 'PLACED';
  restaurantName: string;
  items: CartLine[];
  total: number;
  etaMinutes: number;
  placedAt: string;
}

/**
 * The only way an order is created. It needs a confirmation id that this user received from
 * previewOrder, that is unused and unexpired, and whose cart has not changed since.
 */
export async function placeOrder(
  userId: string,
  confirmationId: string,
  opts: { highValueAck?: boolean } = {},
  now: Date = new Date(),
): Promise<PlacedOrder> {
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
      .returning({ id: orders.id });

    await tx.update(previews).set({ usedAt: now }).where(eq(previews.id, preview.id));
    await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
    await touchCart(tx, cart.id, null);

    return {
      id: order.id,
      status: 'PLACED',
      restaurantName: shown.restaurantName,
      items: shown.items,
      total: shown.total,
      etaMinutes: shown.prepMinutes + shown.travelMinutes,
      placedAt: now.toISOString(),
    };
  });
}
