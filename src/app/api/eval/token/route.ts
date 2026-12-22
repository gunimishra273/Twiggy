import { createEvalUser, type ProfileInput } from '@/core/profile';
import { errorResponse, fail, readJson } from '@/http/respond';
import { clientIp, rateLimit } from '@/http/rate-limit';

/** Required by the brief: a fresh user with the given profile, returned as an MCP bearer token. */
export async function POST(req: Request) {
  if (process.env.EVAL_TOKEN_ENABLED === 'false') return fail(404, 'NOT_FOUND', 'Not found');
  try {
    const limited = await rateLimit(`eval:${clientIp(req)}`, 120, 600);
    if (limited) return limited;
    return Response.json(await createEvalUser((await readJson(req)) as ProfileInput));
  } catch (e) {
    return errorResponse(e);
  }
}
