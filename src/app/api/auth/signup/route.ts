import { z } from 'zod';
import { createUser, parse, type ProfileInput } from '@/core/profile';
import { sessionCookie } from '@/auth/session';
import { errorResponse, isJson, notJson, readJson } from '@/http/respond';
import { clientIp, rateLimit } from '@/http/rate-limit';

const account = z.object({
  email: z.email().max(200),
  password: z.string().min(8).max(128),
  name: z.string().trim().max(80).optional(),
});

export async function POST(req: Request) {
  if (!isJson(req)) return notJson();
  try {
    const limited = await rateLimit(`signup:${clientIp(req)}`, 20, 3600);
    if (limited) return limited;
    const body = await readJson(req);
    const { email, password, name } = parse(account, body);
    const { userId } = await createUser({ email, password, name, profile: body as ProfileInput });
    return Response.json({ userId }, { status: 201, headers: { 'set-cookie': await sessionCookie(userId) } });
  } catch (e) {
    return errorResponse(e);
  }
}
