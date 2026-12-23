import { createHash, randomBytes } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { cartItems, previews } from '@/db/schema';
import { lockCart, orderableDish, type CartLine, type Tx } from './cart';
import { DomainError } from './errors';
import { needsAck } from './guardrails';
import { distanceKm, travelMinutes } from './geo';
import { getProfile, type FullProfile } from './profile';
import type { City } from './types';

export const CONFIRMATION_TTL_MINUTES = 10;

export interface SafetyCheck {
  name: 'diet' | 'allergens' | 'restaurant_open' | 'city' | 'budget';
  passed: boolean;
  detail: string;
}
export interface Destination {
  city: City;
  lat: number;
  lng: number;
  addressText: string;
}
/** Everything the user is shown. The order is later built from exactly this. */
export interface Snapshot {
  restaurantId: string;
  restaurantName: string;
  items: CartLine[];
  total: number;
  prepMinutes: number;
  travelMinutes: number;
  deliverTo: Destination;
}
export interface Preview {
  confirmationId: string;
  expiresAt: string;
  restaurantName: string;
  items: CartLine[];
  total: number;
  etaMinutes: number;
  deliverTo: Destination;
  safetyChecks: SafetyCheck[];
  ackRequired: boolean;
  ackReason?: 'HIGH_VALUE' | 'OVER_BUDGET';
}

export function cartHash(
  revision: number,
  s: Pick<Snapshot, 'restaurantId' | 'items' | 'deliverTo'>,
): string {
  const lines = s.items.map((i) => [i.dishId, i.qty, i.unitPrice]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const { city, lat, lng, addressText } = s.deliverTo;
  return createHash('sha256')
    .update(JSON.stringify([revision, s.restaurantId, lines, city, lat, lng, addressText]))
    .digest('hex');
}

/** Reads the locked cart and re-applies every rule to every line. Throws if anything is no longer allowed. */
export async function buildSnapshot(tx: Tx, cartId: string, profile: FullProfile, now: Date): Promise<Snapshot> {
  const lines = await tx.select().from(cartItems).where(eq(cartItems.cartId, cartId)).orderBy(asc(cartItems.dishId));
  if (lines.length === 0) throw new DomainError('CART_EMPTY', 'Your cart is empty', 'Add a dish first');

  const items: CartLine[] = [];
  const found = [];
  for (const line of lines) {
    const { dish, restaurant } = await orderableDish(tx, profile, line.dishId, now);
    found.push({ dish, restaurant });
    items.push({ dishId: dish.id, name: dish.name, qty: line.qty, unitPrice: dish.price, lineTotal: dish.price * line.qty });
  }

  const { restaurant } = found[0];
  const { city, lat, lng, addressText } = profile;
  return {
    restaurantId: restaurant.id,
    restaurantName: restaurant.name,
    items,
    total: items.reduce((sum, i) => sum + i.lineTotal, 0),
    prepMinutes: Math.max(...found.map((f) => f.dish.prepMinutes)),
    travelMinutes: travelMinutes(distanceKm(restaurant, profile)),
    deliverTo: { city, lat, lng, addressText },
  };
}

function safetyChecks(profile: FullProfile, s: Snapshot): SafetyCheck[] {
  const count = `${s.items.length} dish${s.items.length === 1 ? '' : 'es'}`;
  return [
    { name: 'diet', passed: true, detail: `${count} checked against your ${profile.diet} diet` },
    {
      name: 'allergens',
      passed: true,
      detail: profile.allergens.length
        ? `None list ${profile.allergens.join(', ')}`
        : 'No allergies on your profile',
    },
    { name: 'restaurant_open', passed: true, detail: `${s.restaurantName} is taking orders` },
    { name: 'city', passed: true, detail: `Delivering in ${profile.city}` },
    {
      name: 'budget',
      passed: profile.budget === null || s.total <= profile.budget,
      detail: profile.budget === null ? 'No budget set' : `Total ${s.total}, budget ${profile.budget}`,
    },
  ];
}

export async function previewOrder(
  userId: string,
  opts: { maxTotal?: number } = {},
  now: Date = new Date(),
): Promise<Preview> {
  const profile = await getProfile(userId);

  return getDb().transaction(async (tx) => {
    const cart = await lockCart(tx, userId);
    const snapshot = await buildSnapshot(tx, cart.id, profile, now);

    if (opts.maxTotal !== undefined && snapshot.total > opts.maxTotal) {
      throw new DomainError(
        'OVER_MAX_TOTAL',
        `Total ${snapshot.total} is over the limit of ${opts.maxTotal}`,
        'Change the cart or ask the user for a new limit',
      );
    }

    const ack = needsAck(snapshot.total, profile.budget);
    const confirmationId = `cnf_${randomBytes(16).toString('base64url')}`;
    const expiresAt = new Date(now.getTime() + CONFIRMATION_TTL_MINUTES * 60_000);

    await tx.insert(previews).values({
      id: confirmationId,
      userId,
      restaurantId: snapshot.restaurantId,
      cartHash: cartHash(cart.revision, snapshot),
      total: snapshot.total,
      ackRequired: ack.required,
      ackReason: ack.reason,
      snapshot,
      expiresAt,
    });

    return {
      confirmationId,
      expiresAt: expiresAt.toISOString(),
      restaurantName: snapshot.restaurantName,
      items: snapshot.items,
      total: snapshot.total,
      etaMinutes: snapshot.prepMinutes + snapshot.travelMinutes,
      deliverTo: snapshot.deliverTo,
      safetyChecks: safetyChecks(profile, snapshot),
      ackRequired: ack.required,
      ...(ack.reason && { ackReason: ack.reason }),
    };
  });
}
