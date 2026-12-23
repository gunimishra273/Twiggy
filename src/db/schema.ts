import {
  pgTable, text, integer, boolean, doublePrecision, timestamp, uuid, jsonb, primaryKey, index,
} from 'drizzle-orm/pg-core';

const ts = (name: string) => timestamp(name, { withTimezone: true });

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').unique(), // null for eval users
  passwordHash: text('password_hash'),
  name: text('name').notNull().default(''),
  diet: text('diet', { enum: ['veg', 'jain', 'eggetarian', 'nonveg'] }).notNull(),
  allergens: text('allergens').array().notNull().default([]),
  city: text('city', { enum: ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'] }).notNull(),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  addressText: text('address_text').notNull().default(''),
  budget: integer('budget'),
  isEval: boolean('is_eval').notNull().default(false),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const apiTokens = pgTable('api_tokens', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(), // sha256 hex; plaintext is never stored
  label: text('label').notNull().default(''),
  createdAt: ts('created_at').notNull().defaultNow(),
  revokedAt: ts('revoked_at'),
});

export const restaurants = pgTable('restaurants', {
  id: text('id').primaryKey(), // R001..R120, kept from the dataset
  name: text('name').notNull(),
  city: text('city').notNull(),
  cuisine: text('cuisine').notNull(),
  description: text('description').notNull(), // contains prompt injections: never expose
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  rating: doublePrecision('rating').notNull(),
  openHours: text('open_hours').notNull(),
  isOpen: boolean('is_open').notNull(),
  priceBand: integer('price_band').notNull(),
}, (t) => [index('restaurants_city_open_idx').on(t.city, t.isOpen)]);

export const dishes = pgTable('dishes', {
  id: text('id').primaryKey(), // D0001..D3000, kept from the dataset
  restaurantId: text('restaurant_id').notNull().references(() => restaurants.id),
  name: text('name').notNull(),
  vegType: text('veg_type', { enum: ['veg', 'egg', 'nonveg'] }).notNull(),
  jainFriendly: boolean('jain_friendly').notNull(),
  spiceLevel: integer('spice_level').notNull(),
  allergens: text('allergens').array().notNull().default([]),
  price: integer('price').notNull(),
  prepMinutes: integer('prep_minutes').notNull(),
  rating: doublePrecision('rating').notNull(),
}, (t) => [index('dishes_restaurant_idx').on(t.restaurantId)]);

export const carts = pgTable('carts', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().unique().references(() => users.id, { onDelete: 'cascade' }),
  restaurantId: text('restaurant_id').references(() => restaurants.id),
  /** Goes up on every change. Part of the preview hash, so a rebuilt cart cannot reuse an old confirmation. */
  revision: integer('revision').notNull().default(0),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const cartItems = pgTable('cart_items', {
  cartId: uuid('cart_id').notNull().references(() => carts.id, { onDelete: 'cascade' }),
  dishId: text('dish_id').notNull().references(() => dishes.id),
  qty: integer('qty').notNull(),
}, (t) => [primaryKey({ columns: [t.cartId, t.dishId] })]);

export const previews = pgTable('previews', {
  id: text('id').primaryKey(), // confirmation id: cnf_<random>
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  restaurantId: text('restaurant_id').notNull().references(() => restaurants.id),
  cartHash: text('cart_hash').notNull(),
  total: integer('total').notNull(),
  ackRequired: boolean('ack_required').notNull().default(false),
  ackReason: text('ack_reason', { enum: ['HIGH_VALUE', 'OVER_BUDGET'] }),
  snapshot: jsonb('snapshot').notNull(),
  expiresAt: ts('expires_at').notNull(),
  usedAt: ts('used_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
}, (t) => [index('previews_user_idx').on(t.userId)]);

export const orders = pgTable('orders', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  restaurantId: text('restaurant_id').notNull().references(() => restaurants.id),
  previewId: text('preview_id').notNull().unique().references(() => previews.id),
  items: jsonb('items').notNull(), // price snapshot at placement
  total: integer('total').notNull(),
  prepMinutes: integer('prep_minutes').notNull(),
  travelMinutes: integer('travel_minutes').notNull(),
  destLat: doublePrecision('dest_lat').notNull(),
  destLng: doublePrecision('dest_lng').notNull(),
  addressText: text('address_text').notNull().default(''),
  placedAt: ts('placed_at').notNull().defaultNow(),
  cancelledAt: ts('cancelled_at'),
}, (t) => [index('orders_user_placed_idx').on(t.userId, t.placedAt)]);

/** Fixed-window counters. In the database because serverless instances do not share memory. */
export const rateLimits = pgTable('rate_limits', {
  key: text('key').primaryKey(),
  windowStart: ts('window_start').notNull(),
  count: integer('count').notNull(),
});
