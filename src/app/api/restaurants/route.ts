import { searchRestaurants, type SearchInput } from '@/core/search';
import { sessionUserId } from '@/auth/session';
import { errorResponse, unauthorized } from '@/http/respond';
import { queryObject } from '@/http/query';

const NUMBERS = ['maxPrice', 'minRating', 'maxEtaMinutes', 'minSpice', 'maxSpice', 'limit'];
const BOOLEANS = ['vegOnly', 'openOnly'];

export async function GET(req: Request) {
  const userId = await sessionUserId(req);
  if (!userId) return unauthorized();
  try {
    const input = queryObject(req, NUMBERS, BOOLEANS) as SearchInput;
    return Response.json(await searchRestaurants(userId, input));
  } catch (e) {
    return errorResponse(e);
  }
}
