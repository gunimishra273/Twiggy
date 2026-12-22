import { sql } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { rateLimits } from '@/db/schema';
import { fail } from './respond';

export function clientIp(req: Request): string {
  return req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown';
}

/** Returns a 429 response once `key` passes `max` hits inside the window, otherwise null. */
export async function rateLimit(key: string, max: number, windowSeconds: number): Promise<Response | null> {
  const now = new Date().toISOString();
  const cutoff = new Date(Date.now() - windowSeconds * 1000).toISOString();
  const expired = sql`${rateLimits.windowStart} < ${cutoff}::timestamptz`;

  const [row] = await getDb()
    .insert(rateLimits)
    .values({ key, windowStart: sql`${now}::timestamptz`, count: 1 })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`CASE WHEN ${expired} THEN 1 ELSE ${rateLimits.count} + 1 END`,
        windowStart: sql`CASE WHEN ${expired} THEN ${now}::timestamptz ELSE ${rateLimits.windowStart} END`,
      },
    })
    .returning({ count: rateLimits.count });

  if (row.count <= max) return null;
  return fail(429, 'RATE_LIMITED', 'Too many requests. Try again later', { 'retry-after': String(windowSeconds) });
}
