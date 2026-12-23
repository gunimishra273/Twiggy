import { z } from 'zod';
import { runGenieTurn } from '@/agent/genie';
import { parse } from '@/core/profile';
import { sessionUserId } from '@/auth/session';
import { errorResponse, isJson, notJson, readJson, unauthorized } from '@/http/respond';
import { rateLimit } from '@/http/rate-limit';

export const maxDuration = 60;

const body = z.object({
  messages: z
    .array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(4000) }))
    .min(1)
    .max(60),
  state: z
    .object({
      pending: z.object({ confirmationId: z.string().max(64), total: z.number() }).optional(),
      awaitingAck: z.boolean().optional(),
      seen: z
        .array(z.object({ id: z.string().max(10), name: z.string().max(100), price: z.number(), restaurant: z.string().max(100) }))
        .max(25)
        .optional(),
    })
    .optional(),
  confirm: z.boolean().optional(),
});

/** Server-sent events, one GenieEvent per message, ending with {"type":"done"}. */
export async function POST(req: Request) {
  const userId = await sessionUserId(req);
  if (!userId) return unauthorized();
  if (!isJson(req)) return notJson();
  try {
    const limited = await rateLimit(`chat:${userId}`, 20, 60);
    if (limited) return limited;
    const { messages, state, confirm } = parse(body, await readJson(req));

    const events = runGenieTurn({ userId, messages, state, confirmPressed: confirm });
    const encoder = new TextEncoder();
    const send = (data: unknown) => encoder.encode(`data: ${JSON.stringify(data)}\n\n`);
    const stream = new ReadableStream({
      async pull(controller) {
        try {
          const next = await events.next();
          if (!next.done) return controller.enqueue(send(next.value));
        } catch (e) {
          console.error(e instanceof Error ? e.message : 'unknown error');
          controller.enqueue(send({ type: 'error', message: 'Something went wrong' }));
        }
        controller.enqueue(send({ type: 'done' }));
        controller.close();
      },
      async cancel() {
        await events.return(undefined);
      },
    });
    return new Response(stream, {
      headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform' },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
