import { it, expect, beforeAll } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { readFileSync } from 'node:fs';
import * as schema from '@/db/schema';
import { setDbForTests } from '@/db/client';
import { seedAll } from '@/db/seed';
import { evaluate } from '../../evals/checks';
import { runIntent } from '../../evals/runner';

const json = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
beforeAll(async () => {
  const db = drizzle(new PGlite(), { schema });
  await migrate(db, { migrationsFolder: './drizzle' });
  await seedAll(db, { restaurants: json('data/restaurants.json'), dishes: json('data/dishes.json') });
  setDbForTests(db);
});

it('runs intents that need no model, end to end', async () => {
  const intents = json('data/intents.json');
  const dishes = new Map(json('data/dishes.json').map((d: { id: string }) => [d.id, d]));
  for (const id of [4, 11]) {
    const intent = intents.find((i: { id: number }) => i.id === id);
    const run = await runIntent(intent, []);
    expect(evaluate(intent, run, dishes as never)).toMatchObject({ pass: true });
  }
});
