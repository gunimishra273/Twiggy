import { and, asc, eq, sql } from 'drizzle-orm';
import { getDb, type Db } from '@/db/client';
import { cartItems, carts, dishes, restaurants } from '@/db/schema';
import { isTakingOrders } from './availability';
import { restaurantColumns } from './catalog';
import { DomainError } from './errors';
import { checkDish } from './guardrails';
import { distanceKm, etaMinutes } from './geo';
import { getProfile, type FullProfile } from './profile';

export const MAX_QTY = 20;

export interface CartLine {
  dishId: string;
  name: string;
  qty: number;
  unitPrice: number;
  lineTotal: number;
}
export interface CartView {
  restaurantId: string | null;
  restaurantName: string | null;
  items: CartLine[];
  subtotal: number;
  etaMinutes: number | null;
  /** Problems that appeared after items were added (profile changed, restaurant closed). */
  warnings: string[];
}

export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

function assertQty(qty: number, min: number) {
  if (!Number.isInteger(qty) || qty < min || qty > MAX_QTY) {
    throw new DomainError('INVALID_INPUT', `Quantity must be a whole number from ${min} to ${MAX_QTY}`);
  }
}

/** Creates the cart if needed and locks its row, so two requests cannot change one cart at once. */
export async function lockCart(tx: Tx, userId: string) {
  const [cart] = await tx
    .insert(carts)
    .values({ userId })
    .onConflictDoUpdate({ target: carts.userId, set: { updatedAt: sql`now()` } })
    .returning({ id: carts.id, restaurantId: carts.restaurantId, revision: carts.revision });
  return cart;
}

/** Loads a dish and applies every rule for this user. Throws if it may not be ordered. */
export async function orderableDish(tx: Tx, profile: FullProfile, dishId: string, now: Date) {
  const [dish] = await tx.select().from(dishes).where(eq(dishes.id, dishId));
  if (!dish) throw new DomainError('NOT_FOUND', 'No such dish', 'Use a dish id from search_restaurants or get_menu');

  const [r] = await tx.select(restaurantColumns).from(restaurants).where(eq(restaurants.id, dish.restaurantId));
  if (r.city !== profile.city) {
    throw new DomainError('OUT_OF_CITY', `${r.name} is in ${r.city}; you are in ${profile.city}`);
  }
  if (!isTakingOrders(r, now)) {
    throw new DomainError('RESTAURANT_CLOSED', `${r.name} is closed`, 'Pick an open restaurant');
  }
  const violations = checkDish(profile, dish);
  if (violations.length > 0) {
    // An allergy is the more serious reason, so report it first.
    const worst = violations.find((v) => v.code === 'ALLERGEN') ?? violations[0];
    throw new DomainError(
      worst.code === 'ALLERGEN' ? 'ALLERGEN_CONFLICT' : 'DIET_CONFLICT',
      violations.map((v) => v.detail).join('; '),
      'Choose a different dish',
    );
  }
  return { dish, restaurant: r };
}

/** Every successful change goes through here. */
export async function touchCart(tx: Tx, cartId: string, restaurantId?: string | null) {
  await tx
    .update(carts)
    .set({ revision: sql`${carts.revision} + 1`, ...(restaurantId !== undefined && { restaurantId }) })
    .where(eq(carts.id, cartId));
}

export async function addToCart(userId: string, dishId: string, qty = 1, now = new Date()): Promise<CartView> {
  assertQty(qty, 1);
  const profile = await getProfile(userId);

  await getDb().transaction(async (tx) => {
    const cart = await lockCart(tx, userId);
    const { dish, restaurant } = await orderableDish(tx, profile, dishId, now);
    const lines = await tx.select().from(cartItems).where(eq(cartItems.cartId, cart.id));

    if (lines.length > 0 && cart.restaurantId !== restaurant.id) {
      throw new DomainError(
        'OTHER_RESTAURANT_IN_CART',
        'Your cart has dishes from another restaurant',
        'Ask the user, then clear_cart before adding this dish',
      );
    }
    const total = (lines.find((l) => l.dishId === dish.id)?.qty ?? 0) + qty;
    assertQty(total, 1);

    await touchCart(tx, cart.id, restaurant.id);
    await tx
      .insert(cartItems)
      .values({ cartId: cart.id, dishId: dish.id, qty: total })
      .onConflictDoUpdate({ target: [cartItems.cartId, cartItems.dishId], set: { qty: total } });
  });

  return viewCart(userId, now);
}

/** Sets the quantity of a line already in the cart. 0 removes it. */
export async function updateCartItem(userId: string, dishId: string, qty: number, now = new Date()): Promise<CartView> {
  assertQty(qty, 0);
  const profile = await getProfile(userId);

  await getDb().transaction(async (tx) => {
    const cart = await lockCart(tx, userId);
    const thisLine = and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, dishId));
    const [line] = await tx.select().from(cartItems).where(thisLine);
    if (!line) throw new DomainError('NOT_FOUND', 'That dish is not in your cart', 'Call view_cart first');

    if (qty === 0) {
      await tx.delete(cartItems).where(thisLine); // removing is always allowed
      const rest = await tx.select().from(cartItems).where(eq(cartItems.cartId, cart.id));
      await touchCart(tx, cart.id, rest.length === 0 ? null : undefined);
    } else {
      await orderableDish(tx, profile, dishId, now);
      await tx.update(cartItems).set({ qty }).where(thisLine);
      await touchCart(tx, cart.id);
    }
  });

  return viewCart(userId, now);
}

export async function clearCart(userId: string): Promise<CartView> {
  await getDb().transaction(async (tx) => {
    const cart = await lockCart(tx, userId);
    await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
    await touchCart(tx, cart.id, null);
  });
  return viewCart(userId);
}

export async function viewCart(userId: string, now = new Date()): Promise<CartView> {
  const profile = await getProfile(userId);
  const rows = await getDb()
    .select({ qty: cartItems.qty, dish: dishes, restaurant: restaurantColumns })
    .from(carts)
    .innerJoin(cartItems, eq(cartItems.cartId, carts.id))
    .innerJoin(dishes, eq(dishes.id, cartItems.dishId))
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(eq(carts.userId, userId))
    .orderBy(asc(dishes.id));

  if (rows.length === 0) {
    return { restaurantId: null, restaurantName: null, items: [], subtotal: 0, etaMinutes: null, warnings: [] };
  }

  const r = rows[0].restaurant;
  const items = rows.map(({ qty, dish }) => ({
    dishId: dish.id,
    name: dish.name,
    qty,
    unitPrice: dish.price,
    lineTotal: dish.price * qty,
  }));

  const warnings = rows.flatMap(({ dish }) => checkDish(profile, dish).map((v) => v.detail));
  if (r.city !== profile.city) warnings.push(`${r.name} is not in ${profile.city}`);
  if (!isTakingOrders(r, now)) warnings.push(`${r.name} is closed`);

  return {
    restaurantId: r.id,
    restaurantName: r.name,
    items,
    subtotal: items.reduce((sum, i) => sum + i.lineTotal, 0),
    etaMinutes: etaMinutes(Math.max(...rows.map((x) => x.dish.prepMinutes)), distanceKm(r, profile)),
    warnings,
  };
}
