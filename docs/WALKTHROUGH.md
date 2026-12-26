# Walkthrough notes (say these in your own words)

**Why does the confirmation id live in code?**
The model is not trusted with spending. The id is random, belongs to one user, works once, expires, and is tied to the exact cart and address; rules run again at placement. Code: `src/core/preview.ts`, `src/core/orders.ts`. Limit: it does not prove a human agreed. `src/agent/genie.ts` closes that for Genie by keeping `place_order` away from the model.

**How does the agent decide to ask or act?**
`src/agent/clarify.ts` handles obvious cases. Otherwise the model follows the rules in `src/agent/prompt.ts`; the profile answers diet, allergy, city and budget.

**One eval failure and the change**
Intent 105 failed: the model passed the profile budget (400) as a hard `max_total`, so the preview was refused and the second approval never happened. Fix: code drops `max_total` unless the user typed a limit, plus a unit test. Reran and it passed.
Also: intent 5 "failed" because the expectation was wrong (Pune has no biryani). The data was checked before the check was changed.

**Be able to open and explain**
`src/core/guardrails.ts` (pure rules), `src/core/cart.ts` (row lock), `src/app/mcp/route.ts` (token to user), `src/auth/tokens.ts` (hashing).
