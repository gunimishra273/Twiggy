import { describe, it, expect } from 'vitest';
import { isAffirmation, isDecline } from '../../src/agent/confirm';
import { needsClarification, spendingLimit } from '../../src/agent/clarify';

describe('what counts as yes', () => {
  it.each(['yes', 'Yes!', 'haan', 'kar do', 'confirm', 'ok place it', 'Yes, place it.'])('accepts %s', (t) => {
    expect(isAffirmation(t)).toBe(true);
  });
  it.each(['yes but make it two', 'no', 'not yet', 'ok', 'yes?? actually add a naan', 'what does yes mean here'])(
    'does not accept %s',
    (t) => expect(isAffirmation(t)).toBe(false),
  );
  it('recognises a plain no', () => {
    expect(isDecline("Don't")).toBe(true);
    expect(isDecline('no onion please')).toBe(false);
  });
});

describe('asking or acting', () => {
  it.each(['make it two', 'something nice', 'I want something tasty', 'swap the paneer'])('asks about "%s"', (t) => {
    const q = needsClarification(t, true, true)!;
    expect(q.match(/\?/g)).toHaveLength(1);
  });
  it.each(['something spicy under 300', 'I want prawn curry', 'a light jain lunch'])('acts on "%s"', (t) => {
    expect(needsClarification(t, true, true)).toBeNull();
  });
  it('leaves follow-ups to the model', () => {
    expect(needsClarification('make it two', false, true)).toBeNull();
    expect(needsClarification('make it two', true, false)).toBeNull();
  });
});

describe('spending limit', () => {
  it.each([
    ['spicy under ₹300 in 30 minutes', 300],
    ['dinner below Rs. 350', 350],
    ['a dessert under 150', 150],
    ['300 se kam me kuch', 300],
  ])('reads %s', (t, n) => expect(spendingLimit(t as string)).toBe(n));
  it.each(['arrives within 30 minutes', 'order 10 paneer biryanis'])('finds none in %s', (t) => {
    expect(spendingLimit(t)).toBeNull();
  });
});
