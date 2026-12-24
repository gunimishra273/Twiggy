/*
 * "Yes" is decided by code, never by the model. Only short, exact phrases count, so
 * "yes but make it two" is treated as a change request, not an approval.
 */
const YES = new Set([
  'yes', 'y', 'yeah', 'yep', 'yes please', 'confirm', 'confirmed', 'yes confirm', 'go ahead', 'yes go ahead',
  'place it', 'yes place it', 'ok place it', 'place order', 'place the order', 'yes place the order', 'order it',
  'haan', 'han', 'ha', 'haan ji', 'ji haan', 'haan kar do', 'kar do', 'order kar do', 'haan order kar do',
]);

const NO = new Set(['no', 'nope', 'no thanks', 'cancel', 'not now', 'not yet', 'stop', 'dont', 'do not', 'nahi', 'nahin', 'mat karo']);

const normalize = (text: string) =>
  text.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

export const isAffirmation = (text: string) => YES.has(normalize(text));
export const isDecline = (text: string) => NO.has(normalize(text));

/** Asking to see the bill, or for the same as before, needs no model, so nothing else can change. */
const PREVIEW = new Set(['preview', 'preview my cart', 'preview order', 'preview my order', 'show preview', 'checkout', 'check out']);
const USUAL = /^(order |get me )?(my usual|the usual|same as last time)( please)?$/;

export const isPreviewRequest = (text: string) => PREVIEW.has(normalize(text));
export const isUsualRequest = (text: string) => USUAL.test(normalize(text));
