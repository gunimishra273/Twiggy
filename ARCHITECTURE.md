# Architecture

## Overview
```mermaid
flowchart LR
  B[Browser UI] --> API["REST /api/*"]
  B --> CH["/api/chat (Genie)"]
  X[Claude, Cursor, Inspector] -->|bearer token| MCP["/mcp"]
  CH -->|MCP client, in process| MCP
  CH --> LLM[Gemini, optional Groq]
  API --> CORE[src/core: all rules]
  MCP --> CORE
  CORE --> DB[(Neon Postgres)]
```
One Next.js app on Vercel (Singapore) with Neon (Singapore). REST, MCP and Genie are thin adapters; rules exist once, in `src/core`.

## Data model
```mermaid
erDiagram
  users ||--o{ api_tokens : has
  users ||--o| carts : owns
  carts ||--o{ cart_items : contains
  users ||--o{ previews : requests
  previews ||--o| orders : consumed_by
  users ||--o{ orders : places
  restaurants ||--o{ dishes : serves
```
Plus `rate_limits`. Passwords are hashed with scrypt; tokens are stored only as SHA-256 hashes. Every cart, preview and order query is scoped by `user_id`.

## Why the confirmation id lives in code
A model can be talked into anything, so the rule is not left to the prompt. `preview_order` issues a random id for one user, valid 10 minutes, tied to a hash of the cart revision, lines, prices and delivery address. `place_order` runs in one transaction: lock the cart, lock the preview, reject unknown, used or expired ids, rebuild the cart and re-run every rule, compare hashes, require a second approval if needed, create the order, clear the cart. The revision number stops an old preview being reused after the same cart is rebuilt.

It proves a preview was produced, not that a human agreed. In Genie the model never receives `place_order`: code places the order only after an exact "yes" (or the button) on the very next message.

## Guardrails
| Risk | Defence |
|---|---|
| Diet or allergen | `checkDish` in add, preview and place; unsafe dishes hidden and counted in search |
| Unknown allergy word | Rejected, never ignored |
| Total above 2000 or above budget | `high_value_ack` required |
| Injected restaurant text | Descriptions are never returned or prompted; no tool can change the address |
| Model inventing a spending limit | `max_total` is set only from a limit the user typed |
| Concurrent requests | Row locks on cart and preview |

## How Genie decides to ask or act
Code handles fixed cases: a reference with nothing to refer to ("make it two" on an empty cart), a request naming nothing ("something nice"), "yes"/"no", "preview" and "my usual". Otherwise the model acts using the profile and asks one question only when it cannot.

## Order simulator
No worker. Status is computed from `placed_at`: accepted at 2 simulated minutes, preparing at 8, out for delivery when cooked, delivered at prep + travel. One simulated minute is `SIM_SECONDS_PER_MINUTE` seconds (default 10). Cancel is possible until preparing. An SSE route pushes changes.

## Trade-offs
| Choice | Gain | Cost |
|---|---|---|
| One app | One deploy | Boundaries are by folder, not service |
| Computed status | Serverless friendly, testable | The stream polls |
| Genie calls MCP in process | Same tools as outside clients, no network hop | HTTP path is covered by separate contract tests |
| Small free model first | Larger daily quota | Weaker reasoning, so more is enforced in code |
| Over budget asks again instead of refusing | No dead ends | Relies on an explicit second approval |

## What I would do next
Real routing for ETA, idempotent payments, OAuth for MCP clients, richer evals (multi-turn edits, Hinglish) run repeatedly.
