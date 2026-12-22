import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { users } from '@/db/schema';
import { hashPassword, verifyPassword } from '@/auth/password';
import { issueToken } from '@/auth/tokens';
import { DomainError } from './errors';
import { normalizeAllergens } from './guardrails';
import { CITY_CENTRES, distanceKm } from './geo';
import { ALLERGENS, CITIES, DIETS, type Allergen, type City, type Profile } from './types';

const MAX_KM_FROM_CENTRE = 50;

const CITY_NAMES = new Map<string, City>([
  ...CITIES.map((c): [string, City] => [c.toLowerCase(), c]),
  ['bangalore', 'Bengaluru'], ['bombay', 'Mumbai'], ['new delhi', 'Delhi'],
  ['madras', 'Chennai'], ['poona', 'Pune'],
]);

const diet = z
  .string()
  .transform((v) => v.toLowerCase().replace(/[\s_-]/g, ''))
  .pipe(z.enum(DIETS));

const city = z.string().transform((v, ctx) => {
  const match = CITY_NAMES.get(v.trim().toLowerCase());
  if (match) return match;
  ctx.addIssue({ code: 'custom', message: `Unsupported city. Supported: ${CITIES.join(', ')}` });
  return z.NEVER;
});

const allergens = z
  .array(z.string().max(40))
  .max(30)
  .transform((input, ctx): Allergen[] => {
    const result = normalizeAllergens(input);
    if (result.unknown.length === 0) return result.allergens;
    ctx.addIssue({
      code: 'custom',
      message: `Unsupported allergen(s): ${result.unknown.join(', ')}. Supported: ${ALLERGENS.join(', ')}`,
    });
    return z.NEVER;
  });

// No `.default()` here: a default would also apply during a partial update and wipe saved allergies.
const fields = {
  diet,
  allergens, // required, so a misspelt key cannot create a user with no allergies
  city,
  budget: z.number().int().positive().max(1_000_000).nullable().optional(),
  addressText: z.string().trim().max(200).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
};

export const profileSchema = z.object(fields);
export const profilePatchSchema = z
  .strictObject({ ...fields, name: z.string().trim().max(80) })
  .partial();

export type ProfileInput = z.input<typeof profileSchema>;
export type FullProfile = Profile & { name: string; addressText: string };

export function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const message = result.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ');
  throw new DomainError('INVALID_INPUT', message);
}

function location(cityName: City, lat?: number, lng?: number) {
  if (lat === undefined && lng === undefined) return CITY_CENTRES[cityName];
  if (lat === undefined || lng === undefined) {
    throw new DomainError('INVALID_INPUT', 'Send both lat and lng, or neither');
  }
  if (distanceKm(CITY_CENTRES[cityName], { lat, lng }) > MAX_KM_FROM_CENTRE) {
    throw new DomainError('INVALID_INPUT', `That location is not in ${cityName}`);
  }
  return { lat, lng };
}

export interface NewUser {
  email?: string;
  password?: string;
  name?: string;
  profile: ProfileInput;
  isEval?: boolean;
}

async function newUserRow(input: NewUser) {
  const p = parse(profileSchema, input.profile);
  return {
    email: input.email?.trim().toLowerCase() ?? null,
    passwordHash: input.password ? await hashPassword(input.password) : null,
    name: input.name ?? '',
    diet: p.diet,
    allergens: p.allergens,
    city: p.city,
    ...location(p.city, p.lat, p.lng),
    addressText: p.addressText ?? '',
    budget: p.budget ?? null,
    isEval: input.isEval ?? false,
  };
}

export async function createUser(input: NewUser): Promise<{ userId: string }> {
  const row = await newUserRow(input);
  const [created] = await getDb()
    .insert(users)
    .values(row)
    .onConflictDoNothing({ target: users.email })
    .returning({ id: users.id });
  if (!created) throw new DomainError('EMAIL_TAKEN', 'An account with this email already exists');
  return { userId: created.id };
}

/** A fresh throwaway user plus its MCP token, created together or not at all. */
export async function createEvalUser(profile: ProfileInput): Promise<{ token: string }> {
  const row = await newUserRow({ profile, isEval: true, name: 'Eval user' });
  return getDb().transaction(async (tx) => {
    const [created] = await tx.insert(users).values(row).returning({ id: users.id });
    return issueToken(created.id, 'eval', tx);
  });
}

// Compared against when the email is unknown, so both failures take about the same time.
const dummyHash = hashPassword('no-such-user');

export async function checkLogin(email: string, password: string): Promise<string | null> {
  const [user] = await getDb()
    .select({ id: users.id, hash: users.passwordHash })
    .from(users)
    .where(eq(users.email, email.trim().toLowerCase()));
  const ok = await verifyPassword(password, user?.hash ?? (await dummyHash));
  return ok && user?.hash ? user.id : null;
}

export async function getProfile(userId: string): Promise<FullProfile> {
  const [u] = await getDb().select().from(users).where(eq(users.id, userId));
  if (!u) throw new DomainError('NOT_FOUND', 'User not found');
  return {
    name: u.name,
    diet: u.diet,
    allergens: u.allergens as Allergen[],
    city: u.city,
    lat: u.lat,
    lng: u.lng,
    addressText: u.addressText,
    budget: u.budget,
  };
}

export async function updateProfile(userId: string, patch: unknown): Promise<FullProfile> {
  const p = parse(profilePatchSchema, patch);
  const current = await getProfile(userId);
  const nextCity = p.city ?? current.city;
  // Moving city without coordinates resets to the new centre.
  const moved = nextCity !== current.city || p.lat !== undefined || p.lng !== undefined;
  const changes = {
    ...p,
    ...(moved ? location(nextCity, p.lat, p.lng) : {}),
  };
  if (Object.keys(changes).length > 0) {
    await getDb().update(users).set(changes).where(eq(users.id, userId));
  }
  return getProfile(userId);
}
