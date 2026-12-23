/** Refers to something that must already exist. */
const REFERENCE = /^(please )?(make (it|that) |same (again|as before)|one more$|another one$|swap |replace |remove (it|that|this)|add one more)/i;
/** Names no food, cuisine, price or time at all. */
const VAGUE = /^((i (want|need)( to (eat|order))?|get me|order( me)?|give me) )?(something|anything)( (nice|good|tasty|yummy))?( please)?[.!]*$|^kuch (accha|acha|tasty)( (khilao|de do))?[.!]*$/i;

/**
 * One clarifying question for the two cases that need no model to recognise. Only used at the
 * start of a chat with an empty cart; later, the model has context to decide.
 */
export function needsClarification(text: string, cartIsEmpty: boolean, isFirstMessage: boolean): string | null {
  if (!cartIsEmpty || !isFirstMessage) return null;
  const t = text.trim();
  if (REFERENCE.test(t)) return 'Your cart is empty, so which dish do you mean?';
  if (VAGUE.test(t)) return 'What are you in the mood for, for example biryani, South Indian or something sweet?';
  return null;
}

/** A rupee limit stated in this message, such as "under ₹300". Minutes and distances are not money. */
export function spendingLimit(text: string): number | null {
  const amount = String.raw`(?:₹|rs\.?\s*|inr\s*)?(\d{2,6})\b(?!\s*(?:min|mins|minutes|km))`;
  const before = new RegExp(String.raw`\b(?:under|below|less than|within|max|maximum|budget(?: of| is)?)\s*${amount}`, 'i');
  const after = new RegExp(String.raw`${amount}\s*(?:rupees\s*)?(?:se kam|ke andar|tak)\b`, 'i');
  const match = before.exec(text) ?? after.exec(text);
  return match ? Number(match[1]) : null;
}
