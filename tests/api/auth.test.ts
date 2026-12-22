import { describe, it, expect, beforeAll } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import * as schema from '@/db/schema';
import { setDbForTests } from '@/db/client';
import { resolveToken } from '@/auth/tokens';
import { getProfile } from '@/core/profile';
import { POST as signup } from '@/app/api/auth/signup/route';
import { POST as login } from '@/app/api/auth/login/route';
import { GET as me, PATCH as patchMe } from '@/app/api/me/route';
import { POST as createToken, GET as tokens, DELETE as revoke } from '@/app/api/tokens/route';
import { POST as evalToken } from '@/app/api/eval/token/route';

const db = drizzle(new PGlite(), { schema });

beforeAll(async () => {
  process.env.SESSION_SECRET = 'test-secret-that-is-at-least-32-characters';
  await migrate(db, { migrationsFolder: './drizzle' });
  setDbForTests(db);
});

function req(body?: unknown, opts: { cookie?: string; method?: string; ip?: string } = {}) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.ip) headers['x-forwarded-for'] = opts.ip;
  return new Request('http://test.local', {
    method: opts.method ?? (body === undefined ? 'GET' : 'POST'),
    headers,
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const account = (email: string) => ({
  email, password: 'correct-horse-1', name: 'Asha', diet: 'veg', allergens: ['peanut'],
  city: 'Bengaluru', budget: 500, addressText: '12 MG Road',
});

async function register(email: string) {
  const res = await signup(req(account(email)));
  expect(res.status).toBe(201);
  return res.headers.get('set-cookie')!.split(';')[0];
}

describe('signup and login', () => {
  it('creates an account, sets an httpOnly cookie, and never returns the hash', async () => {
    const res = await signup(req(account('a@example.com')));
    expect(res.headers.get('set-cookie')).toContain('HttpOnly');
    const profile = await me(req(undefined, { cookie: res.headers.get('set-cookie')!.split(';')[0] }));
    const text = await profile.text();
    expect(text).toContain('12 MG Road');
    expect(text).not.toContain('password');
    expect(text).not.toContain('scrypt');
  });

  it('refuses a duplicate email, ignoring case', async () => {
    await register('dup@example.com');
    expect((await signup(req(account('DUP@example.com')))).status).toBe(409);
  });

  it('logs in with the right password only', async () => {
    await register('login@example.com');
    expect((await login(req({ email: 'login@example.com', password: 'correct-horse-1' }))).status).toBe(200);
    expect((await login(req({ email: 'login@example.com', password: 'wrong' }))).status).toBe(401);
    expect((await login(req({ email: 'nobody@example.com', password: 'wrong' }))).status).toBe(401);
  });

  it('slows down password guessing', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      statuses.push((await login(req({ email: 'guess@example.com', password: 'x' }, { ip: '9.9.9.9' }))).status);
    }
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses[10]).toBe(429);
  });

  it('rejects a forged cookie and a missing one', async () => {
    expect((await me(req(undefined, { cookie: 'tg_session=abc.def.ghi' }))).status).toBe(401);
    expect((await me(req())).status).toBe(401);
  });
});

describe('profile updates', () => {
  it('keeps allergies when another field changes', async () => {
    const cookie = await register('patch@example.com');
    const res = await patchMe(req({ budget: 900 }, { cookie, method: 'PATCH' }));
    expect(await res.json()).toMatchObject({ budget: 900, allergens: ['peanut'], diet: 'veg' });
  });

  it('moves to the new city centre when only the city changes', async () => {
    const cookie = await register('move@example.com');
    const res = await patchMe(req({ city: 'Mumbai' }, { cookie, method: 'PATCH' }));
    expect(await res.json()).toMatchObject({ city: 'Mumbai', lat: 19.059, lng: 72.8782 });
  });

  it('rejects unknown fields and unknown allergies', async () => {
    const cookie = await register('strict@example.com');
    expect((await patchMe(req({ allergies: ['soy'] }, { cookie, method: 'PATCH' }))).status).toBe(422);
    expect((await patchMe(req({ allergens: ['fish'] }, { cookie, method: 'PATCH' }))).status).toBe(422);
  });
});

describe('POST /api/eval/token', () => {
  const profile = { diet: 'jain', allergens: ['peanut'], city: 'Pune', budget: 500 };
  const tokenFor = async (body: unknown) => (await (await evalToken(req(body))).json()).token as string;

  it('creates a fresh user with exactly that profile', async () => {
    const first = await resolveToken(await tokenFor(profile));
    const second = await resolveToken(await tokenFor(profile));
    expect(first!.userId).not.toBe(second!.userId);
    expect(await getProfile(first!.userId)).toMatchObject({ ...profile, lat: 18.5116, lng: 73.8745 });
  });

  it('stores only a hash of the token', async () => {
    const token = await tokenFor(profile);
    const stored = await db.select().from(schema.apiTokens);
    expect(stored.some((r) => r.tokenHash === token)).toBe(false);
  });

  it('allows no budget', async () => {
    const found = await resolveToken(await tokenFor({ diet: 'veg', allergens: [], city: 'Delhi' }));
    expect((await getProfile(found!.userId)).budget).toBeNull();
  });

  it.each([
    ['an unknown allergen', { ...profile, allergens: ['fish'] }],
    ['a missing allergens list', { diet: 'veg', city: 'Pune' }],
    ['an unknown diet', { ...profile, diet: 'keto' }],
    ['an unknown city', { ...profile, city: 'Jaipur' }],
    ['broken JSON', '{nope'],
  ])('rejects %s', async (_label, body) => {
    expect((await evalToken(req(body))).status).toBe(422);
  });
});

describe('isolation between users', () => {
  it('does not let user B list or revoke user A tokens', async () => {
    const a = await register('owner@example.com');
    const b = await register('other@example.com');
    const { token } = await (await createToken(req({ label: 'cursor' }, { cookie: a }))).json();
    const [{ id }] = (await (await tokens(req(undefined, { cookie: a }))).json()).tokens;

    expect((await (await tokens(req(undefined, { cookie: b }))).json()).tokens).toEqual([]);
    expect((await revoke(req({ id }, { cookie: b, method: 'DELETE' }))).status).toBe(404);
    expect(await resolveToken(token)).not.toBeNull();
    expect((await revoke(req({ id }, { cookie: a, method: 'DELETE' }))).status).toBe(200);
    expect(await resolveToken(token)).toBeNull();
  });
});
