import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';

export type Db = ReturnType<typeof makeDb>;

function makeDb() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  // Use the Neon *pooled* connection string. Small max: each serverless instance holds few connections.
  const pool = new Pool({ connectionString: url, max: 3, idleTimeoutMillis: 10_000 });
  return drizzle(pool, { schema });
}

const globalForDb = globalThis as unknown as { __db?: Db };

/** Tests only: swap in an in-process database. */
export function setDbForTests(db: unknown) {
  globalForDb.__db = db as Db;
}

/** Lazy so that importing this file (for example during `next build`) never needs the env var. */
export function getDb(): Db {
  if (!globalForDb.__db) globalForDb.__db = makeDb();
  return globalForDb.__db;
}
