import { z } from 'zod';
import { checkLogin, parse } from '@/core/profile';
import { sessionCookie } from '@/auth/session';
import { errorResponse, fail, isJson, notJson, readJson } from '@/http/respond';
import { clientIp, rateLimit } from '@/http/rate-limit';

const credentials = z.object({ email: z.string().max(200), password: z.string().max(128) });

export async function POST(req: Request) {
  if (!isJson(req)) return notJson();
  try {
    const { email, password } = parse(credentials, await readJson(req));
    const limited = await rateLimit(`login:${clientIp(req)}:${email.trim().toLowerCase()}`, 10, 900);
    if (limited) return limited;
    const userId = await checkLogin(email, password);
    if (!userId) return fail(401, 'BAD_CREDENTIALS', 'Wrong email or password');
    return Response.json({ userId }, { headers: { 'set-cookie': await sessionCookie(userId) } });
  } catch (e) {
    return errorResponse(e);
  }
}
