# Architecture

Draft written before implementation. Update it as decisions change; the final version ships in the repo root.

## System overview

```mermaid
flowchart LR
  subgraph Clients
    W[Genie web UI]
    C[Claude Desktop / Cursor / Inspector]
    E[Evaluator scripts]
  end
  subgraph App["Next.js app on Vercel"]
    UI[React UI]
    CH["/api/chat (Genie, streaming)"]
    MCP["/mcp (Streamable HTTP)"]
    REST["/api/* REST"]
    CORE["src/core: rules and services"]
    AG[Genie agent + confirm gate]
  end
  DB[(Neon Postgres)]
  LLM[Gemini free tier / Groq fallback]

  W --> UI --> CH --> AG
  AG -->|MCP client, in-memory transport| MCP
  AG --> LLM
  C -->|bearer token| MCP
  E -->|bearer token| MCP
  UI --> REST
  MCP --> CORE
  REST --> CORE
  CORE --> DB
```

One deployable, one rule layer. REST, MCP and Genie are thin adapters over `src/core`, so a rule is written once and cannot drift.

## Why Genie talks to the MCP server in-process
Genie creates an MCP client linked to the same `createMcpServer(userContext)` factory through the SDK's in-memory transport. The tools, schemas and guardrails Genie uses are exactly those an outside client gets, with no network hop on a serverless platform. Trade-off: the HTTP path (auth, transport) is not exercised by Genie, so contract tests cover `/mcp` over real HTTP.

## Data model

```mermaid
erDiagram
  users ||--o{ api_tokens : has
  users ||--o| carts : owns
  carts ||--o{ cart_items : contains
  users ||--o{ previews : requests
  users ||--o{ orders : places
  restaurants ||--o{ dishes : serves
  restaurants ||--o{ orders : receives
  previews ||--o| orders : "consumed by"
  users { uuid id PK
    text email UK
    text password_hash
    text name
    text diet
    text[] allergens
    text city
    float lat
    float lng
    text address_text
    int budget }
  api_tokens { uuid id PK
    uuid user_id FK
    text token_hash UK
    text label
    timestamptz created_at
    timestamptz revoked_at }
  restaurants { text id PK
    text name
    text city
    text cuisine
    text description "never exposed"
    float lat
    float lng
    float rating
    text open_hours
    bool is_open
    int price_band }
  dishes { text id PK
    text restaurant_id FK
    text name
    text veg_type
    bool jain_friendly
    int spice_level
    text[] allergens
    int price
    int prep_minutes
    float rating }
  carts { uuid id PK
    uuid user_id FK "unique"
    text restaurant_id FK
    timestamptz updated_at }
  cart_items { uuid cart_id FK
    text dish_id FK
    int qty }
  previews { text id PK "confirmation id"
    uuid user_id FK
    text cart_hash
    int total
    bool ack_required
    jsonb snapshot
    timestamptz expires_at
    timestamptz used_at }
  orders { uuid id PK
    uuid user_id FK
    text restaurant_id FK
    text preview_id FK "unique"
    jsonb items "price snapshot"
    int total
    int prep_minutes
    int travel_minutes
    float dest_lat
    float dest_lng
    timestamptz placed_at
    timestamptz cancelled_at }
```

Indexes: `dishes(restaurant_id)`, `restaurants(city, is_open)`, `orders(user_id, placed_at desc)`, `api_tokens(token_hash)`.

## The confirmation flow (why the id lives in code)

```mermaid
sequenceDiagram
  participant A as Agent or LLM
  participant T as MCP tools
  participant K as core
  participant D as DB
  A->>T: add_to_cart(dish_id, qty)
  T->>K: addToCart(userId, ...)
  K->>K: guardrails: diet, allergen, open, city, single restaurant
  K->>D: upsert cart item
  A->>T: preview_order(max_total?)
  K->>K: re-run guardrails on whole cart
  K->>D: insert preview(id, cart_hash, total, expires +10 min)
  T-->>A: confirmation_id, items, total, ETA, safety_checks, ack_required
  Note over A: user must say yes (Genie: code-level gate)
  A->>T: place_order(confirmation_id, high_value_ack?)
  K->>D: BEGIN; SELECT preview FOR UPDATE (id AND user_id)
  K->>K: unused? unexpired? cart_hash equals current cart? guardrails again? open? ack if needed?
  K->>D: insert order from snapshot; mark preview used; clear cart; COMMIT
  T-->>A: order_id, status PLACED
```

The id is a capability: a random token that proves a specific cart (hash of restaurant, dish ids, quantities, prices) was shown to this user. An LLM cannot guess it, cannot reuse it after the cart changes, and an injected sentence cannot create it.

The preview hash also includes the cart revision number and delivery address, preventing an older confirmation from being reused even if the cart is emptied and rebuilt with identical contents within the 10-minute expiry window.

**What the id does not prove:** that a human said yes. An outside agent can still call `preview_order` and `place_order` back to back. We cannot control other clients, so: (1) tool descriptions state that the user must approve between the two calls; (2) `place_order` carries a destructive annotation so clients prompt for approval; (3) in Genie the LLM is not given `place_order` at all, see below.

## Guardrail layers

| Layer | What it stops | Where |
|---|---|---|
| Data exposure | Injected descriptions reaching any model | Tool and REST serializers omit `description` |
| Tool surface | Address changes, unconfirmed orders | No such tool; `place_order` requires id |
| `checkDish` | Allergen and diet breaches | `addToCart`, `previewOrder`, `placeOrder`, and menu filtering |
| Preview/place invariants | Stale, replayed or foreign confirmations; closed restaurant; wrong city | `previewOrder`, `placeOrder` |
| Value rule | Orders above 2,000 or above profile budget without second approval | `needsAck` |
| Genie gate | LLM placing orders | Agent code |
| Prompt | Tone, interpretation of "spicy", "light" | System prompt (advisory only) |

Menus and searches hide unsafe dishes by default and report how many were hidden and why, so a polite model does not waste calls and a careless one still cannot add them.

## Order simulator

No background worker. `statusAt(order, now)` derives the order state from `placed_at` using simulated minutes:

- `PLACED`: immediately after order placement.
- `ACCEPTED`: after 2 simulated minutes.
- `PREPARING`: after 8 simulated minutes.
- `OUT_FOR_DELIVERY`: when preparation is complete (`prep_minutes`).
- `DELIVERED`: at the quoted ETA (`prep_minutes + travel_minutes`).

Real seconds = simulated minutes × `SIM_SECONDS_PER_MINUTE` (default 10). At the default speed, acceptance occurs after 20 real seconds and preparation starts after 80 real seconds, leaving approximately 80 seconds to cancel after acceptance.

Order status is deterministic and computed from the clock, making it suitable for serverless deployment. `track_order` and the status SSE stream use the same status calculation. Cancellation is allowed only while the order is `PLACED` or `ACCEPTED`.

The status stream checks for changes once per second and closes after 55 seconds. The browser reconnects to continue receiving updates. At very fast simulator speeds, intermediate stages may be skipped between stream updates.

## Genie agent loop
1. `/api/chat` authenticates the web session, loads profile and cart summary and (G2) the last orders.
2. Deterministic pre-check: if the message refers to a missing context ("make it two", "same again") and the cart is empty, answer with the single clarifying question without calling the LLM.
3. If a preview is pending and the message is a short affirmation (regex including Hinglish: yes, haan, kar do, confirm), or the user pressed Confirm, **code** calls `place_order` through the MCP client. If `ack_required`, Genie asks a second explicit question first and only the next affirmation sets `high_value_ack`.
4. Otherwise `streamText` runs with every tool except `place_order`, `maxSteps` capped (about 8), and the model fallback on 429 or timeout.
5. Any cart change after a preview voids that preview; the cart panel shows the new state.
6. Tool results are streamed to the UI for the trace.

Ask vs act rule: ask when a missing slot changes the outcome and has no safe default from the profile (no food signal at all, a reference with nothing to refer to, a restaurant name that does not resolve, two materially different readings); act when diet, allergens, city and budget settle it. One question per turn.

## Auth
- Web: email and password hashed using Node.js built-in `crypto.scrypt` with a unique random salt. Only the derived hash and salt are stored. Sessions use an httpOnly, secure, sameSite=lax cookie signed with `SESSION_SECRET`.
- MCP: `Authorization: Bearer <opaque token>`; `sha256(token)` looked up in `api_tokens`; resolves to a `userId` placed in the tool context. Tokens are shown once.
- `POST /api/eval/token`: creates a fresh user from `{diet, allergens, city, budget}` (validated, normalised), returns `{token}`. Controlled by `EVAL_TOKEN_ENABLED`, rate limited, users flagged `is_eval`.

## Deployment
Vercel (Next.js) + Neon. `/mcp` and `/api/chat` set a `maxDuration` that fits the plan's function limits (check current Vercel limits). Seed runs once from `scripts/seed.ts` (idempotent upsert, ids preserved). Health endpoint at `/api/health`. Warm the app before submission.

## Trade-offs
| Choice | Gain | Cost |
|---|---|---|
| Single Next.js app | One deploy, one repo, fast to ship | Not a standalone microservice; clear module boundaries instead |
| Computed order status | No worker, deterministic tests | No true event stream; SSE polls the function |
| Hide unsafe dishes | Fewer model mistakes | Model cannot discuss a blocked dish unless it asks via `include_unsafe` (off by default, read-only) |
| Genie without `place_order` | LLM cannot order | Genie's confirmation logic is code we must test |
| Soft vs hard budget | Fewer blocked orders | Budget overrun needs a second approval rather than a refusal |
| Free LLM tiers | No cost | Rate limits, data may be used by the provider; synthetic data only |

## Known limitations (state them in the README)
Straight-line distance, flat 3 min/km speed, no fees or taxes, one address per user, "light" and "spicy" are interpretations, outside agents can still chain preview and place without asking their user.
