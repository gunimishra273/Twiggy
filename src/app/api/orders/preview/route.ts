import { z } from 'zod';
import { previewOrder } from '@/core/preview';
import { parse } from '@/core/profile';
import { sessionUserId } from '@/auth/session';
import { errorResponse, isJson, notJson, readJson, unauthorized } from '@/http/respond';

export async function POST(req: Request) {
  const userId = await sessionUserId(req);
  if (!userId) return unauthorized();
  if (!isJson(req)) return notJson();
  try {
    const opts = parse(z.object({ maxTotal: z.number().positive().optional() }), await readJson(req));
    return Response.json(await previewOrder(userId, opts));
  } catch (e) {
    return errorResponse(e);
  }
}
