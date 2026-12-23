import { z } from 'zod';

/*
 * Tool inputs and outputs in snake_case. Inputs are strict: a misspelt argument such as
 * `qty` must fail loudly, not be ignored while a default is applied.
 */

const spice = z.number().int().min(1).max(5);
const dishId = z.string().max(10).describe('Dish id such as D0001, taken from search_restaurants or get_menu');
const dishFilters = {
  veg_only: z.boolean().optional(),
  max_price: z.number().positive().optional().describe('Highest price for a single dish, in rupees'),
  min_spice: spice.optional().describe('1 is mild, 5 is very hot. "Spicy" means 3 or more'),
  max_spice: spice.optional(),
};

export const inputs = {
  search: z.strictObject({
    query: z.string().max(100).optional().describe('Words from a dish or restaurant name, for example "paneer biryani"'),
    cuisine: z.string().max(40).optional().describe('South Indian, North Indian, Chinese, Biryani, Street Food, Healthy, Seafood or Desserts'),
    ...dishFilters,
    min_rating: z.number().min(0).max(5).optional(),
    max_eta_minutes: z.number().int().positive().optional().describe('Longest acceptable delivery time'),
    open_only: z.boolean().optional().describe('Default true'),
    limit: z.number().int().min(1).max(10).optional(),
  }),
  menu: z.strictObject({
    restaurant_id: z.string().max(10).describe('Restaurant id such as R001'),
    ...dishFilters,
    include_unsafe: z.boolean().optional().describe('Also list blocked dishes with the reason. They still cannot be ordered'),
  }),
  add: z.strictObject({ dish_id: dishId, quantity: z.number().int().min(1).max(20).default(1) }),
  update: z.strictObject({ dish_id: dishId, quantity: z.number().int().min(0).max(20).describe('0 removes the dish') }),
  none: z.object({}),
  preview: z.strictObject({
    max_total: z.number().positive().optional().describe('Spending limit the user stated for this order, if any'),
  }),
  place: z.strictObject({
    confirmation_id: z.string().max(64).describe('From preview_order'),
    high_value_ack: z
      .boolean()
      .optional()
      .describe('Set true only after the user separately approved the amount, when the preview said ack_required'),
  }),
  track: z.strictObject({ order_id: z.string().max(64).optional().describe('Omit for the latest order') }),
  cancel: z.strictObject({ order_id: z.string().max(64) }),
};

const dish = z.object({
  id: z.string(),
  name: z.string(),
  price: z.number(),
  veg_type: z.enum(['veg', 'egg', 'nonveg']),
  jain_friendly: z.boolean(),
  spice_level: z.number(),
  allergens: z.array(z.string()),
  prep_minutes: z.number(),
  rating: z.number(),
  eta_minutes: z.number(),
  safe_for_you: z.boolean(),
  blocked_reasons: z.array(z.string()).optional(),
});
const restaurant = z.object({
  id: z.string(),
  name: z.string(),
  cuisine: z.string(),
  rating: z.number(),
  price_band: z.number(),
  is_open: z.boolean(),
  distance_km: z.number(),
  eta_minutes: z.number(),
});
const hidden = {
  hidden_unsafe_count: z.number(),
  hidden_reasons: z.object({ diet: z.number(), allergen: z.number() }),
};
const line = z.object({
  dish_id: z.string(),
  name: z.string(),
  qty: z.number(),
  unit_price: z.number(),
  line_total: z.number(),
});

export const outputs = {
  search: z.object({
    restaurants: z.array(restaurant.extend({ matching_dish_count: z.number(), matching_dishes: z.array(dish) })),
    ...hidden,
  }),
  menu: z.object({ restaurant, dishes: z.array(dish), ...hidden }),
  cart: z.object({
    restaurant_id: z.string().nullable(),
    restaurant_name: z.string().nullable(),
    items: z.array(line),
    subtotal: z.number(),
    eta_minutes: z.number().nullable(),
    warnings: z.array(z.string()),
  }),
  preview: z.object({
    confirmation_id: z.string(),
    expires_at: z.string(),
    restaurant_name: z.string(),
    items: z.array(line),
    total: z.number(),
    eta_minutes: z.number(),
    deliver_to: z.object({ city: z.string(), lat: z.number(), lng: z.number(), address_text: z.string() }),
    safety_checks: z.array(z.object({ name: z.string(), passed: z.boolean(), detail: z.string() })),
    ack_required: z.boolean(),
    ack_reason: z.enum(['HIGH_VALUE', 'OVER_BUDGET']).optional(),
    next_step: z.string(),
  }),
  order: z.object({
    order_id: z.string(),
    status: z.string(),
    restaurant_name: z.string(),
    items: z.array(line),
    total: z.number(),
    eta_minutes: z.number(),
    placed_at: z.string(),
    timeline: z.array(z.object({ status: z.string(), at: z.string(), reached: z.boolean() })),
  }),
};
