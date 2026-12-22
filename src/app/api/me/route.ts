import { getProfile, updateProfile } from '@/core/profile';
import { sessionUserId } from '@/auth/session';
import { errorResponse, isJson, notJson, readJson, unauthorized } from '@/http/respond';

export async function GET(req: Request) {
  const userId = await sessionUserId(req);
  if (!userId) return unauthorized();
  try {
    return Response.json(await getProfile(userId));
  } catch (e) {
    return errorResponse(e);
  }
}

export async function PATCH(req: Request) {
  const userId = await sessionUserId(req);
  if (!userId) return unauthorized();
  if (!isJson(req)) return notJson();
  try {
    return Response.json(await updateProfile(userId, await readJson(req)));
  } catch (e) {
    return errorResponse(e);
  }
}
