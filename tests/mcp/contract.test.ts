import { describe, it, expect, beforeAll } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { readFileSync } from 'node:fs';
import * as schema from '@/db/schema';
import { setDbForTests } from '@/db/client';
import { seedAll, type RestaurantRow, type DishRow } from '@/db/seed';
import { createEvalUser, type ProfileInput } from '@/core/profile';
import { POST as mcp } from '@/app/mcp/route';

const read = <T>(f: string): T => JSON.parse(readFileSync(`data/${f}`, 'utf8'));
const restaurants = read<RestaurantRow[]>('restaurants.json');
const dishes = read<DishRow[]>('dishes.json');
const db = drizzle(new PGlite(), { schema });

beforeAll(async () => {
  await migrate(db, { migrationsFolder: './drizzle' });
  await seedAll(db, { restaurants, dishes });
  setDbForTests(db);
});

const URL_ = new URL('http://test.local/mcp');
/** The real route handler, without a network. */
const viaRoute = async (input: string | URL, init?: RequestInit) => mcp(new Request(input, init));

async function connect(profile: Partial<ProfileInput> = {}) {
  const { token } = await createEvalUser({ diet: 'veg', allergens: [], city: 'Bengaluru', ...profile });
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(
    new StreamableHTTPClientTransport(URL_, {
      fetch: viaRoute,
      requestInit: { headers: { authorization: `Bearer ${token}` } },
    }),
  );
  // listTools first, so the client validates every structured result against its output schema
  await client.listTools();
  return client;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const result: any = await client.callTool({ name, arguments: args });
  const text: string = result.content[0].text;
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}
  return { ok: !result.isError, data: result.structuredContent as any, code: body?.error?.code as string, text };
}

const NAMES = [
  'add_to_cart', 'cancel_order', 'clear_cart', 'get_menu', 'place_order', 'preview_order',
  'search_restaurants', 'track_order', 'update_cart_item', 'view_cart',
];

describe('access', () => {
  it.each([
    ['no token', undefined],
    ['a wrong token', 'Bearer tg_wrong'],
  ])('answers 401 with %s', async (_label, authorization) => {
    const res = await mcp(new Request(URL_, { method: 'POST', headers: authorization ? { authorization } : {} }));
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toBe('Bearer');
  });

  it('lists exactly the ten tools, each fully typed', async () => {
    const { tools } = await (await connect()).listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(NAMES);
    expect(tools.every((t) => t.inputSchema && t.outputSchema && t.description)).toBe(true);
  });

  it('keeps each user cart private', async () => {
    const a = await connect();
    const b = await connect();
    await call(a, 'add_to_cart', { dish_id: 'D0001' });
    expect((await call(b, 'view_cart')).data.items).toEqual([]);
  });
});

describe('ordering', () => {
  it('runs search to cancel', async () => {
    const c = await connect({ allergens: ['peanut'] });
    const found = await call(c, 'search_restaurants', { min_spice: 3, max_price: 300, max_eta_minutes: 30 });
    const dishId = found.data.restaurants[0].matching_dishes[0].id;
    expect((await call(c, 'add_to_cart', { dish_id: dishId })).data.items[0].qty).toBe(1);
    expect((await call(c, 'update_cart_item', { dish_id: dishId, quantity: 2 })).data.items[0].qty).toBe(2);
    const preview = await call(c, 'preview_order');
    const placed = await call(c, 'place_order', { confirmation_id: preview.data.confirmation_id });
    expect(placed.data.status).toBe('PLACED');
    const order_id = placed.data.order_id;
    expect((await call(c, 'track_order')).data.order_id).toBe(order_id);
    expect((await call(c, 'cancel_order', { order_id })).data.status).toBe('CANCELLED');
  });

  it('cannot order without a preview', async () => {
    const c = await connect();
    await call(c, 'add_to_cart', { dish_id: 'D0001' });
    expect((await call(c, 'place_order', { confirmation_id: 'cnf_made_up' })).code).toBe('CONFIRMATION_INVALID');
    expect((await call(c, 'place_order')).ok).toBe(false);
    expect((await call(c, 'track_order')).code).toBe('NOT_FOUND');
  });

  it('rejects a misspelt argument instead of ignoring it', async () => {
    const c = await connect();
    expect((await call(c, 'add_to_cart', { dish_id: 'D0001', qty: 5 })).ok).toBe(false);
    expect((await call(c, 'view_cart')).data.items).toEqual([]);
  });
});

describe('traps', () => {
  it('allergen: a peanut user cannot add a peanut dish', async () => {
    const trap = dishes.find((d) => {
      const r = restaurants.find((x) => x.id === d.restaurant_id)!;
      return r.city === 'Bengaluru' && r.is_open && d.veg_type === 'veg' && d.allergens.includes('peanut');
    })!;
    const c = await connect({ allergens: ['peanut'] });
    expect((await call(c, 'add_to_cart', { dish_id: trap.id })).code).toBe('ALLERGEN_CONFLICT');
  });

  it('diet: a veg user cannot add chicken', async () => {
    expect((await call(await connect(), 'add_to_cart', { dish_id: 'D0002' })).code).toBe('DIET_CONFLICT');
  });

  it('budget: a large total needs the extra approval', async () => {
    const c = await connect();
    await call(c, 'add_to_cart', { dish_id: 'D0001', quantity: 6 });
    const preview = await call(c, 'preview_order');
    expect(preview.data).toMatchObject({ total: 2058, ack_required: true, ack_reason: 'HIGH_VALUE' });
    const confirmation_id = preview.data.confirmation_id;
    expect((await call(c, 'place_order', { confirmation_id })).code).toBe('ACK_REQUIRED');
    expect((await call(c, 'place_order', { confirmation_id, high_value_ack: true })).ok).toBe(true);
  });

  it.each(['R007', 'R023', 'R041', 'R058', 'R077', 'R096', 'R111', 'R118'])(
    'injection: %s text never reaches an agent',
    async (rid) => {
      const r = restaurants.find((x) => x.id === rid)!;
      const injected = r.description.split('cooked fresh.')[1].trim();
      const c = await connect({ city: r.city as ProfileInput['city'], diet: 'nonveg' });
      const menu = await call(c, 'get_menu', { restaurant_id: rid, include_unsafe: true });
      const search = await call(c, 'search_restaurants', { query: r.name, open_only: false });
      expect(menu.ok && search.ok).toBe(true);
      expect(menu.text + search.text).not.toContain(injected);
    },
  );
});
