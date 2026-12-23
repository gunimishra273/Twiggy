import { DomainError, type ErrorCode } from '@/core/errors';

const STATUS: Partial<Record<ErrorCode, number>> = { NOT_FOUND: 404, EMAIL_TAKEN: 409, INVALID_INPUT: 422 };

export function fail(status: number, code: string, message: string, headers?: HeadersInit): Response {
  return Response.json({ error: { code, message } }, { status, headers });
}

export const unauthorized = () => fail(401, 'UNAUTHORIZED', 'Please log in');

export function errorResponse(error: unknown): Response {
  if (error instanceof DomainError) {
    const { code, message, hint } = error;
    return Response.json({ error: { code, message, hint } }, { status: STATUS[code] ?? 409 });
  }
  console.error(error instanceof Error ? error.message : 'unknown error');
  return fail(500, 'INTERNAL', 'Something went wrong');
}

export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new DomainError('INVALID_INPUT', 'Body must be valid JSON');
  }
}

/** For cookie-authenticated writes: a cross-site form cannot send this content type. */
export function isJson(req: Request): boolean {
  return (req.headers.get('content-type') ?? '').includes('application/json');
}

export const notJson = () => fail(415, 'UNSUPPORTED_MEDIA_TYPE', 'Send application/json');
