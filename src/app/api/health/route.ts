import { count } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { restaurants, dishes } from '@/db/schema';

export async function GET() {
  try {
    const db = getDb();
    const [r] = await db.select({ n: count() }).from(restaurants);
    const [d] = await db.select({ n: count() }).from(dishes);
    return Response.json({ ok: true, restaurants: r.n, dishes: d.n });
  } catch {
    // Never leak connection details.
    return Response.json({ ok: false, error: 'database unavailable' }, { status: 503 });
  }
}
