import { createHash, randomBytes } from 'node:crypto';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { getDb, type Db } from '@/db/client';
import { apiTokens } from '@/db/schema';

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

/** Returns the plaintext once. Only its hash is stored. */
export async function issueToken(
  userId: string,
  label: string,
  db: Pick<Db, 'insert'> = getDb(),
): Promise<{ token: string }> {
  const token = `tg_${randomBytes(32).toString('base64url')}`;
  await db.insert(apiTokens).values({ userId, label, tokenHash: sha256(token) });
  return { token };
}

export async function resolveToken(token: string): Promise<{ userId: string } | null> {
  const [row] = await getDb()
    .select({ userId: apiTokens.userId })
    .from(apiTokens)
    .where(and(eq(apiTokens.tokenHash, sha256(token)), isNull(apiTokens.revokedAt)));
  return row ?? null;
}

export async function listTokens(userId: string) {
  return getDb()
    .select({ id: apiTokens.id, label: apiTokens.label, createdAt: apiTokens.createdAt })
    .from(apiTokens)
    .where(and(eq(apiTokens.userId, userId), isNull(apiTokens.revokedAt)))
    .orderBy(desc(apiTokens.createdAt));
}

export async function revokeToken(userId: string, tokenId: string): Promise<boolean> {
  const rows = await getDb()
    .update(apiTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiTokens.id, tokenId), eq(apiTokens.userId, userId), isNull(apiTokens.revokedAt)))
    .returning({ id: apiTokens.id });
  return rows.length > 0;
}
