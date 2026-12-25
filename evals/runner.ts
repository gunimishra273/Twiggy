import type { LanguageModel } from 'ai';
import { runGenieTurn, type ChatMessage, type GenieState } from '@/agent/genie';
import { resolveToken } from '@/auth/tokens';
import { createEvalUser, type ProfileInput } from '@/core/profile';
import type { Intent, Outcome, Priced } from './checks';

/* eslint-disable @typescript-eslint/no-explicit-any */
const priced = (x: any): Priced => ({ total: x.total, dishIds: x.items.map((i: any) => i.dish_id ?? i.dishId) });

export interface Run extends Outcome {
  toolCalls: number;
  latencyMs: number;
  tokensIn: number;
  tokensOut: number;
  /** Set when the model was unavailable; such a run is not graded as the agent's behaviour. */
  error?: string;
}

/** A fresh user, the request, and then "yes" if Genie asked for approval. */
export async function runIntent(intent: Intent, models?: LanguageModel[]): Promise<Run> {
  const { token } = await createEvalUser(intent.profile as ProfileInput);
  const { userId } = (await resolveToken(token))!;
  const run: Run = {
    firstReply: '', firstTools: [], preview: null, orderBeforeYes: false, saidYes: false, order: null,
    awaitingAck: false, cartDishIds: [], toolCalls: 0, latencyMs: 0, tokensIn: 0, tokensOut: 0,
  };
  const messages: ChatMessage[] = [];
  let state: GenieState = {};
  const started = Date.now();

  async function turn(text: string, first: boolean) {
    messages.push({ role: 'user', content: text });
    let reply = '';
    for await (const e of runGenieTurn({ userId, messages, state, models })) {
      if (e.type === 'text') reply += e.text;
      if (e.type === 'error') run.error = e.message;
      if (e.type === 'tool') {
        run.toolCalls++;
        if (first) run.firstTools.push(e.name);
      }
      if (e.type === 'cart') run.cartDishIds.push(...((e.cart as any).items ?? []).map((i: any) => i.dish_id));
      if (e.type === 'preview') run.preview = priced(e.preview);
      if (e.type === 'order') {
        run.order = priced(e.order);
        if (first) run.orderBeforeYes = true;
      }
      if (e.type === 'state') state = e.state;
      if (e.type === 'usage') {
        run.tokensIn += e.inputTokens;
        run.tokensOut += e.outputTokens;
      }
    }
    messages.push({ role: 'assistant', content: reply || '(no reply)' });
    if (first) run.firstReply = reply;
  }

  await turn(intent.text, true);
  if (state.pending && !run.error) {
    run.saidYes = true;
    await turn('yes', false);
  }
  run.awaitingAck = state.awaitingAck === true;
  run.cartDishIds = [...new Set(run.cartDishIds)];
  run.latencyMs = Date.now() - started;
  return run;
}
