import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getDb } from '../src/db/client';
import { seedAll, type RestaurantRow, type DishRow } from '../src/db/seed';

const read = <T>(f: string): T => JSON.parse(readFileSync(join(process.cwd(), 'data', f), 'utf8'));

async function main() {
  const db = getDb();
  const out = await seedAll(db, {
    restaurants: read<RestaurantRow[]>('restaurants.json'),
    dishes: read<DishRow[]>('dishes.json'),
  });
  console.log(`Seeded ${out.restaurants} restaurants and ${out.dishes} dishes.`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
