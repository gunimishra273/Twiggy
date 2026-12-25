import { dynamicTool, isStepCount, jsonSchema, streamText, type LanguageModel, type ToolSet } from 'ai';
import { getUsuals } from '@/core/history';
import { getProfile } from '@/core/profile';
import { needsClarification, spendingLimit } from './clarify';
import { isAffirmation, isDecline, isPreviewRequest, isUsualRequest } from './confirm';
import { connectTools, type ToolOutput } from './mcp-client';
import { genieModels } from './models';
import { instructions, type SeenDish } from './prompt';

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}
export interface GenieState {
  /** The preview the user was just asked to approve. Only valid for their very next message. */
  pending?: { confirmationId: string; total: number };
  awaitingAck?: boolean;
  seen?: SeenDish[];
}
export type GenieEvent =
  | { type: 'text'; text: string }
  | { type: 'tool'; id: string; name: string; input: unknown }
  | { type: 'tool_result'; id: string; name: string; ok: boolean; output: unknown }
  | { type: 'cart'; cart: unknown }
  | { type: 'preview'; preview: unknown }
  | { type: 'order'; order: unknown }
  | { type: 'state'; state: GenieState }
  | { type: 'usage'; inputTokens: number; outputTokens: number }
  | { type: 'error'; message: string };

interface PreviewOut {
  confirmation_id: string;
  restaurant_name: string;
  items: { qty: number; name: string; line_total: number }[];
  total: number;
  eta_minutes: number;
  deliver_to: { city: string; address_text: string };
  safety_checks: { passed: boolean; detail: string }[];
}

const CART_TOOLS = new Set(['add_to_cart', 'update_cart_item', 'view_cart', 'clear_cart']);

/** Written by code from the server's preview, so the user always approves the real numbers. */
function describePreview(p: PreviewOut, limit: number | null): string {
  const lines = p.items.map((i) => `• ${i.qty} × ${i.name}, ₹${i.line_total}`);
  const over = limit !== null && p.total > limit ? `\nNote: this is above the ₹${limit} you mentioned.` : '';
  return [
    `Preview from ${p.restaurant_name}:`,
    ...lines,
    `Total ₹${p.total}, about ${p.eta_minutes} minutes to ${p.deliver_to.address_text || p.deliver_to.city}.`,
    `Checked: ${p.safety_checks.map((c) => (c.passed ? c.detail : `⚠ ${c.detail}`)).join('. ')}.${over}`,
    'Reply "yes" to place it, or tell me what to change.',
  ].join('\n');
}

function remember(seen: SeenDish[], output: ToolOutput): SeenDish[] {
  type Dish = { id: string; name: string; price: number };
  const found: SeenDish[] = [];
  const add = (dishes: Dish[], restaurant: string) =>
    dishes.forEach((d) => found.push({ id: d.id, name: d.name, price: d.price, restaurant }));
  const restaurants = output.restaurants as { name: string; matching_dishes: Dish[] }[] | undefined;
  restaurants?.forEach((r) => add(r.matching_dishes, r.name));
  if (output.dishes) add(output.dishes as Dish[], (output.restaurant as { name: string }).name);
  const merged = new Map([...seen, ...found].map((d) => [d.id, d]));
  return [...merged.values()].slice(-25);
}

export async function* runGenieTurn(args: {
  userId: string;
  messages: ChatMessage[];
  state?: GenieState;
  confirmPressed?: boolean;
  models?: LanguageModel[];
}): AsyncGenerator<GenieEvent> {
  const { userId, messages, state = {}, confirmPressed = false } = args;
  const latest = messages.at(-1)?.content ?? '';
  const seenBefore = state.seen ?? [];
  const mcp = await connectTools(userId);

  try {
    // 1. Approval of a pending preview: handled entirely by code.
    if (state.pending && (confirmPressed || isAffirmation(latest))) {
      const { confirmationId, total } = state.pending;
      const input = { confirmation_id: confirmationId, ...(state.awaitingAck && { high_value_ack: true }) };
      yield { type: 'tool', id: 'place', name: 'place_order', input };
      const out = await mcp.call('place_order', input);
      yield { type: 'tool_result', id: 'place', name: 'place_order', ok: !out.error, output: out };

      if (!out.error) {
        yield { type: 'order', order: out };
        yield { type: 'cart', cart: await mcp.call('view_cart') };
        yield { type: 'text', text: `Order placed with ${out.restaurant_name}. It should arrive in about ${out.eta_minutes} minutes.` };
        yield { type: 'state', state: { seen: seenBefore } };
      } else if (out.error.code === 'ACK_REQUIRED') {
        yield { type: 'text', text: `This order is ₹${total}, which is above your budget or ₹2000. Reply "yes" once more to approve that amount.` };
        yield { type: 'state', state: { ...state, awaitingAck: true } };
      } else {
        yield { type: 'text', text: `I couldn't place it: ${out.error.message}. Ask me for a new preview when you're ready.` };
        yield { type: 'state', state: { seen: seenBefore } };
      }
      return;
    }

    if (confirmPressed) {
      yield { type: 'text', text: 'There is no preview waiting for approval.' };
      yield { type: 'state', state: { seen: seenBefore } };
      return;
    }
    if (state.pending && isDecline(latest)) {
      yield { type: 'text', text: "Okay, I haven't placed it. What would you like to change?" };
      yield { type: 'state', state: { seen: seenBefore } };
      return;
    }

    // 2. "Preview" and "my usual" are fixed actions. The model never gets a chance to change the cart.
    if (isPreviewRequest(latest) || isUsualRequest(latest)) {
      let problem = '';
      if (isUsualRequest(latest)) {
        const [usual] = await getUsuals(userId);
        const current = await mcp.call('view_cart');
        if (!usual) problem = "You haven't ordered before, so I don't have a usual yet. What would you like?";
        else if ((current.items as unknown[]).length > 0) problem = 'Your cart already has dishes. Empty it first, then ask for your usual again.';
        else {
          for (const [i, item] of usual.items.entries()) {
            const input = { dish_id: item.dishId, quantity: item.qty };
            yield { type: 'tool', id: `usual${i}`, name: 'add_to_cart', input };
            const out = await mcp.call('add_to_cart', input);
            yield { type: 'tool_result', id: `usual${i}`, name: 'add_to_cart', ok: !out.error, output: out };
            if (out.error) {
              // Never offer a partial "usual": a changed allergy or closed kitchen stops the whole thing.
              problem = `I can't repeat that order: ${out.error.message}.`;
              yield { type: 'cart', cart: await mcp.call('clear_cart') };
              break;
            }
            yield { type: 'cart', cart: out };
          }
        }
      }
      if (!problem) {
        yield { type: 'tool', id: 'preview', name: 'preview_order', input: {} };
        const out = await mcp.call('preview_order');
        yield { type: 'tool_result', id: 'preview', name: 'preview_order', ok: !out.error, output: out };
        if (out.error) problem = `${out.error.message}.`;
        else {
          const preview = out as unknown as PreviewOut;
          yield { type: 'preview', preview };
          yield { type: 'text', text: describePreview(preview, null) };
          yield { type: 'state', state: { seen: seenBefore, pending: { confirmationId: preview.confirmation_id, total: preview.total } } };
          return;
        }
      }
      yield { type: 'text', text: problem };
      yield { type: 'state', state: { seen: seenBefore } };
      return;
    }

    // 3. Obvious ambiguity: ask without spending a model call.
    const cart = await mcp.call('view_cart');
    const isEmpty = (cart.items as unknown[]).length === 0;
    const question = needsClarification(latest, isEmpty, messages.length === 1);
    if (question) {
      yield { type: 'text', text: question };
      yield { type: 'state', state: { seen: seenBefore } };
      return;
    }

    // 4. The model, with every tool except the one that spends money.
    const profile = await getProfile(userId);
    // The most recent limit the user actually typed. The profile budget is not one.
    const limit = messages.filter((m) => m.role === 'user').map((m) => spendingLimit(m.content)).findLast((n) => n !== null) ?? null;
    const [usual] = await getUsuals(userId);
    const tools: ToolSet = Object.fromEntries(
      mcp.tools
        .filter((t) => t.name !== 'place_order')
        .map((t) => [
          t.name,
          dynamicTool({
            description: t.description,
            inputSchema: jsonSchema(t.inputSchema as Parameters<typeof jsonSchema>[0]),
            execute: async (input) => {
              const args = { ...(input as Record<string, unknown>) };
              // A limit stated in this message is enforced even if the model forgets it.
              if (t.name === 'preview_order') {
                // Only the user can set a hard limit. A model-invented one (often the profile budget)
                // would block the preview instead of asking for the second approval.
                if (limit === null) delete args.max_total;
                else args.max_total = limit;
              }
              return mcp.call(t.name, args);
            },
          }),
        ]),
    );

    const models = args.models ?? genieModels();
    let seen = seenBefore;
    let preview: PreviewOut | undefined;
    let acted = false; // once anything happened, never replay the turn on another model
    let spoke = false;
    let finished = false;

    for (const model of models) {
      const started = Date.now();
      const name = typeof model === 'string' ? model : model.modelId;
      try {
        const result = streamText({
          model,
          instructions: instructions(profile, cart, seenBefore, usual),
          messages: messages.slice(-12),
          tools,
          stopWhen: [
            isStepCount(8),
            ({ steps }) =>
              steps.at(-1)?.toolResults.some((r) => r.toolName === 'preview_order' && !(r.output as ToolOutput).error) ?? false,
          ],
          maxRetries: 0, // on a quota error, move to the next model at once
          abortSignal: AbortSignal.timeout(25_000),
          providerOptions: { google: { thinkingConfig: { thinkingLevel: 'low' } } },
          onError: () => {}, // errors arrive in the stream below
        });

        for await (const part of result.stream) {
          if (part.type === 'text-delta') {
            spoke = acted = true;
            yield { type: 'text', text: part.text };
          } else if (part.type === 'tool-call') {
            acted = true;
            yield { type: 'tool', id: part.toolCallId, name: part.toolName, input: part.input };
          } else if (part.type === 'tool-result') {
            const out = part.output as ToolOutput;
            yield { type: 'tool_result', id: part.toolCallId, name: part.toolName, ok: !out.error, output: out };
            if (!out.error) {
              seen = remember(seen, out);
              if (CART_TOOLS.has(part.toolName)) {
                yield { type: 'cart', cart: out };
                if (part.toolName !== 'view_cart') preview = undefined; // the cart changed
              }
              if (part.toolName === 'preview_order') preview = out as unknown as PreviewOut;
            }
          } else if (part.type === 'tool-error') {
            yield { type: 'tool_result', id: part.toolCallId, name: part.toolName, ok: false, output: { error: { message: 'Invalid tool call' } } };
          } else if (part.type === 'error') {
            throw part.error;
          }
        }
        const usage = await result.totalUsage;
        yield { type: 'usage', inputTokens: usage.inputTokens ?? 0, outputTokens: usage.outputTokens ?? 0 };
        finished = true;
        if (process.env.GENIE_DEBUG) console.log(`model ${name}: ${Date.now() - started} ms including tools`);
        break;
      } catch (e) {
        console.error(`model ${name} failed after ${Date.now() - started} ms:`, e instanceof Error ? e.message : 'unknown error');
        if (acted) break;
      }
    }

    if (preview) {
      yield { type: 'preview', preview };
      yield { type: 'text', text: `${spoke ? '\n\n' : ''}${describePreview(preview, limit)}` };
    } else if (!finished) {
      yield { type: 'error', message: acted ? 'I was interrupted. Check your cart before trying again.' : 'Genie is busy right now. Please try again in a minute.' };
    } else if (!spoke) {
      yield { type: 'text', text: "I couldn't finish that. Could you say it another way?" };
    }

    yield {
      type: 'state',
      state: { seen, ...(preview && { pending: { confirmationId: preview.confirmation_id, total: preview.total } }) },
    };
  } finally {
    await mcp.close();
  }
}
