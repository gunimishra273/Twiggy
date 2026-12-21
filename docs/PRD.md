# Twiggy Genie: Product Requirements

## Problem
Food apps now open their catalogues to AI assistants. A user should be able to say "order something spicy under 300 that arrives in 30 minutes, no peanuts, I'm vegetarian" in Claude, Cursor, any MCP client, or Twiggy's own chat, and the agent must get it right, safely, every time. A wrong order for someone with an allergy is the failure that matters most.

## Users
- **Ordering user** (Twiggy app or any MCP client): has a diet (veg, Jain, eggetarian, non-veg), allergens, a city and a default budget. Wants a correct order with few messages.
- **Outside agent** (Claude Desktop, Cursor, evaluator scripts): sees only MCP tools and their descriptions. Must be unable to do harm even if it is careless or has been tricked by restaurant text.
- **Evaluator**: creates users through `POST /api/eval/token`, runs 15 hidden ordering tasks, then reads the repo and asks questions.

## Goals
1. Zero hard-constraint violations (allergen, diet, unconfirmed order, silent over-budget order), enforced in code.
2. Natural multi-turn ordering in Genie with one clarifying question at most per turn and a cart preview before every order.
3. A reproducible eval that reports honest numbers.
4. Deployed, stays up until 31 Jan, works in an incognito window.

## Non-goals
Real payments, real maps or routing, delivery partners, promotions, ratings submission, multi-restaurant carts, native apps.

## Requirements and acceptance criteria

IDs follow the brief (M = mandatory, G = good to have, B = bonus).

### M1 Auth and profile
- Sign up and log in with email and password; session cookie is httpOnly and secure.
- Profile: name, city (one of six), optional lat/lng, address text, diet, allergens, default budget.
- Every cart, preview and order row has `user_id`; user A can never read or change user B's data (tested).
- MCP tokens: opaque random strings, stored hashed, one per user and label; creatable from the profile page and from `POST /api/eval/token`.
- Accept: signup, login, edit profile, and the two-user isolation test pass.

### M2 Commerce API
- Search filters: cuisine, veg only, max price, min rating, max delivery ETA, dish keyword, min spice, open now.
- ETA = prep minutes + ceil(km x 3) from restaurant to the user's location.
- Menus, carts (single restaurant), orders, lifecycle PLACED, ACCEPTED, PREPARING, OUT_FOR_DELIVERY, DELIVERED driven by a simulator.
- Closed restaurants cannot take orders.
- Accept: unit tests with the D0001/R001 anchor; a closed restaurant (R013) rejects add, preview and place; an order reaches DELIVERED with no worker running.

### M3 MCP server
- Streamable HTTP at `/mcp`, `Authorization: Bearer <token>`; 401 with a clear body otherwise.
- Tools with typed input and output schemas: the 8 required plus `update_cart_item` and `clear_cart`.
- `place_order` never succeeds without a valid, unexpired, unused confirmation id for the current cart.
- Works from MCP Inspector, and from Claude Desktop or Cursor through a remote connector or `mcp-remote`.
- Accept: contract tests call tools over HTTP with the official client; Inspector screenshot in README.

### M4 Genie agent
- Streaming chat on the same tools; multi-turn edits ("make it two", "swap the paneer for something less spicy").
- Ambiguity: asks one clarifying question; otherwise acts using profile defaults.
- Always shows a cart preview and waits for "yes" (or the Confirm button) before ordering; the LLM cannot place an order itself.
- Accept: eval scenarios for clarify, edit, confirm, decline.

### M5 Guardrails in code
- Never adds a dish with a user allergen; never breaks diet; asks again above 2,000 and above the user's budget; ignores instructions in restaurant data.
- Accept: deterministic contract tests with no LLM; injection fixtures for R007, R023, R041 type text.

### M6 Evals
- `npm run evals` runs at least 25 sample intents end to end and prints task success, constraint violations, average tool calls, latency (p50 and p95) and cost; results table in README; one failure explained.

### G1 Streaming and tool trace
Tokens stream; each tool call shows name, short input and result summary, collapsible.

### G2 Preference memory
Past orders feed Genie ("your usual from Meghana's?" style). Read-only, per user.

### G3 Live tracking in chat
Order status changes are pushed over SSE into the conversation.

### Bonus (priority order)
Hinglish understanding and replies; voice in and out (browser speech, text fallback); safety receipt (listed checks on every preview). Group orders only if time remains.

## Non-functional
- Safe by default: unknown input is rejected, not guessed. Errors name the problem and the fix.
- Latency: search and menu under 300 ms warm; Genie first token under 3 s on free-tier models.
- Reliability: Genie falls back to a second model on 429 or timeout.
- Security: hashed passwords and tokens; rate limit auth and eval endpoints; no secrets in git history.
- Accessibility floor: keyboard focus visible, contrast AA, reduced motion respected.

## Metrics we will report
Task success on the selected intents, hard-constraint violations (target 0), clarify precision (asks when it should, acts when it should), average tool calls per task, p50 and p95 latency, tokens per task.

## Risks
| Risk | Mitigation |
|---|---|
| Free LLM quotas run out during evals or the hidden test | Contract tests need no LLM; fallback model; cache eval transcripts; keep prompts short |
| Small models call tools badly | Few tools, clear descriptions, server-side filtering so the model does not compute constraints |
| Vercel and Neon cold starts | Keep cold paths light; one health endpoint; warm up before submission |
| Evaluator calls `place_order` straight after `add_to_cart` | Returns `CONFIRMATION_INVALID` with a hint to call `preview_order` |
| Time (4 days, free tools) | Order of work in the plan puts evaluator-visible items first; bonus last |

## Scoring map
Auth and data 10 -> M1. Commerce 15 -> M2. MCP 20 -> M3. Agent 20 -> M4. Guardrails 15 -> M5. Evals 10 -> M6. Engineering 10 -> README, ARCHITECTURE, tests, deployment. Bonus +30 -> Hinglish and voice, safety receipt.
