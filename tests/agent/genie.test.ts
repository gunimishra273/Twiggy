import { describe, it, expect, beforeAll } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { readFileSync } from 'node:fs';
import * as schema from '@/db/schema';
import { setDbForTests } from '@/db/client';
import { seedAll, type RestaurantRow, type DishRow } from '@/db/seed';
import { createUser, updateProfile } from '@/core/profile';
import { getUsuals } from '@/core/history';
import { addToCart, viewCart } from '@/core/cart';
import { runGenieTurn, type GenieEvent, type GenieState } from '@/agent/genie';

/* eslint-disable @typescript-eslint/no-explicit-any */
const read = <T>(f: string): T => JSON.parse(readFileSync(`data/${f}`, 'utf8'));
const db = drizzle(new PGlite(), { schema });
beforeAll(async () => {
  await migrate(db, { migrationsFolder: './drizzle' });
  await seedAll(db, { restaurants: read<RestaurantRow[]>('restaurants.json'), dishes: read<DishRow[]>('dishes.json') });
  setDbForTests(db);
});

const user = async () => (await createUser({ profile: { diet: 'veg', allergens: [], city: 'Bengaluru' } })).userId;

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};
type Step = { tool: string; input: object } | { say: string };

/** A fake model that follows a script, one step per call. */
function scripted(...steps: Step[]) {
  let i = 0;
  return new MockLanguageModelV4({
    doStream: async () => {
      const step = steps[i++] ?? { say: 'done' };
      const chunks: any[] =
        'say' in step
          ? [
              { type: 'text-start', id: 't' },
              { type: 'text-delta', id: 't', delta: step.say },
              { type: 'text-end', id: 't' },
              { type: 'finish', finishReason: { unified: 'stop', raw: undefined }, usage },
            ]
          : [
              { type: 'tool-call', toolCallId: `c${i}`, toolName: step.tool, input: JSON.stringify(step.input) },
              { type: 'finish', finishReason: { unified: 'tool-calls', raw: undefined }, usage },
            ];
      return { stream: simulateReadableStream({ chunks }) };
    },
  });
}

async function turn(userId: string, text: string, model: MockLanguageModelV4, state?: GenieState, confirmPressed = false) {
  const events: GenieEvent[] = [];
  for await (const e of runGenieTurn({ userId, messages: [{ role: 'user', content: text }], state, confirmPressed, models: [model] })) {
    events.push(e);
  }
  const of = <T extends GenieEvent['type']>(type: T) => events.filter((e) => e.type === type) as any[];
  return {
    text: of('text').map((e) => e.text).join(''),
    tools: of('tool').map((e) => e.name),
    results: of('tool_result'),
    orders: of('order'),
    errors: of('error'),
    state: of('state').at(-1)?.state as GenieState,
  };
}

const order = (quantity = 1) =>
  scripted({ tool: 'add_to_cart', input: { dish_id: 'D0001', quantity } }, { tool: 'preview_order', input: {} });
const orderCount = async () => (await db.select().from(schema.orders)).length;

describe('Genie', () => {
  it('previews, stops, and does not order', async () => {
    const before = await orderCount();
    const model = order();
    const r = await turn(await user(), 'order a dosa', model);
    expect(r.tools).toEqual(['add_to_cart', 'preview_order']);
    expect(r.text).toContain('Total ₹343');
    expect(r.text).toContain('Reply "yes"');
    expect(r.state.pending?.total).toBe(343);
    expect(model.doStreamCalls).toHaveLength(2);
    expect(await orderCount()).toBe(before);
  });

  it('never offers place_order to the model', async () => {
    const model = scripted({ say: 'hi' });
    await turn(await user(), 'hello there', model);
    const names = model.doStreamCalls[0].tools!.map((t) => t.name);
    expect(names).toContain('preview_order');
    expect(names).not.toContain('place_order');
  });

  it('places the order on "yes" without calling the model', async () => {
    const id = await user();
    const first = await turn(id, 'order a dosa', order());
    const model = scripted();
    const second = await turn(id, 'yes', model, first.state);
    expect(second.orders).toHaveLength(1);
    expect(second.tools).toEqual(['place_order']);
    expect(model.doStreamCalls).toHaveLength(0);
    expect(second.state.pending).toBeUndefined();
  });

  it('needs two approvals above 2000', async () => {
    const id = await user();
    const first = await turn(id, 'six dosas', order(6));
    const second = await turn(id, 'yes', scripted(), first.state);
    expect(second.orders).toHaveLength(0);
    expect(second.state.awaitingAck).toBe(true);
    const third = await turn(id, 'yes', scripted(), second.state);
    expect(third.orders).toHaveLength(1);
  });

  it('forgets a preview after any other message, so a later yes cannot place it', async () => {
    const id = await user();
    const first = await turn(id, 'order a dosa', order());
    const other = await turn(id, 'what desserts are there', scripted({ say: 'Shall I list them?' }), first.state);
    expect(other.state.pending).toBeUndefined();
    const before = await orderCount();
    await turn(id, 'yes', scripted({ say: 'Here they are.' }), other.state);
    expect(await orderCount()).toBe(before);
  });

  it('enforces a spoken limit even when the model ignores it', async () => {
    const r = await turn(await user(), 'a dosa under 300', order());
    expect(r.results.at(-1).output.error.code).toBe('OVER_MAX_TOTAL');
    expect(r.state.pending).toBeUndefined();
  });

  it('ignores a spending limit the user never typed, and asks twice instead', async () => {
    const id = (await createUser({ profile: { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 400 } })).userId;
    const model = scripted({ tool: 'add_to_cart', input: { dish_id: 'D0001', quantity: 2 } }, { tool: 'preview_order', input: { max_total: 400 } });
    const first = await turn(id, 'two dosas', model);
    expect(first.state.pending?.total).toBe(686);
    const second = await turn(id, 'yes', scripted(), first.state);
    expect(second.orders).toHaveLength(0);
    expect(second.state.awaitingAck).toBe(true);
  });

  it('asks one question for "make it two" without touching the cart or the model', async () => {
    const id = await user();
    const model = scripted();
    const r = await turn(id, 'make it two', model);
    expect(r.text.match(/\?/g)).toHaveLength(1);
    expect(model.doStreamCalls).toHaveLength(0);
    expect((await viewCart(id)).items).toEqual([]);
  });

  it('falls back to the next model, and reports when all fail', async () => {
    const broken = new MockLanguageModelV4({ doStream: async () => { throw new Error('429'); } });
    const id = await user();
    const events: GenieEvent[] = [];
    for await (const e of runGenieTurn({
      userId: id, messages: [{ role: 'user', content: 'hello there' }], models: [broken, scripted({ say: 'Hi!' })],
    })) events.push(e);
    expect(events).toContainEqual({ type: 'text', text: 'Hi!' });
    expect((await turn(id, 'hello there', broken)).errors[0].message).toContain('busy');
  });
});

describe('fixed actions', () => {
  it('previews the cart without the model and without changing it', async () => {
    const id = await user();
    await addToCart(id, 'D0001');
    const model = scripted({ tool: 'add_to_cart', input: { dish_id: 'D0001' } });
    const r = await turn(id, 'Preview my cart', model);
    expect(model.doStreamCalls).toHaveLength(0);
    expect(r.tools).toEqual(['preview_order']);
    expect(r.state.pending?.total).toBe(343);
    expect((await viewCart(id)).items[0].qty).toBe(1);
  });

  it('builds the usual and still waits for yes', async () => {
    const id = await user();
    for (let i = 0; i < 2; i++) {
      const first = await turn(id, 'order a dosa', order());
      await turn(id, 'yes', scripted(), first.state);
    }
    expect(await getUsuals(id)).toMatchObject([{ times: 2 }]);
    expect(await getUsuals(await user())).toEqual([]);
    const before = await orderCount();
    const r = await turn(id, 'My usual', scripted());
    expect(r.tools).toEqual(['add_to_cart', 'preview_order']);
    expect(r.state.pending?.total).toBe(343);
    expect(await orderCount()).toBe(before);
  });

  it('will not repeat a usual that now breaks an allergy', async () => {
    const id = await user();
    await addToCart(id, 'D0003');
    const first = await turn(id, 'preview', scripted());
    await turn(id, 'yes', scripted(), first.state);
    await updateProfile(id, { allergens: ['gluten'] });
    const r = await turn(id, 'my usual', scripted());
    expect(r.text).toContain('gluten');
    expect(r.state.pending).toBeUndefined();
    expect((await viewCart(id)).items).toEqual([]);
  });
});
