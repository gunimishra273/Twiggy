# Twiggy Genie

Order food from any AI assistant over MCP, or from Twiggy's own chat, with diet, allergy and budget rules enforced in code.

**Live:** https://twiggy-mu.vercel.app · **MCP endpoint:** `https://twiggy-mu.vercel.app/mcp` · Design: [ARCHITECTURE.md](ARCHITECTURE.md)

## Test login
Email `demo@example.com`, password `demo@123` (diet veg, allergy peanut, Bengaluru, budget 500).

## Get an MCP test token
```bash
curl -X POST https://twiggy-mu.vercel.app/api/eval/token -H 'content-type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```
Each call creates a fresh user. `diet` is `veg`, `jain`, `eggetarian` or `nonveg`. Allergens: dairy, gluten, soy, peanut, tree_nut, egg, shellfish.

## Connect a client
- **Inspector:** run `npx @modelcontextprotocol/inspector`, choose Streamable HTTP, enter the endpoint, add header `Authorization: Bearer <token>`.
- **Cursor** (`mcp.json`): `{"mcpServers":{"twiggy":{"url":"https://twiggy-mu.vercel.app/mcp","headers":{"Authorization":"Bearer <token>"}}}}`
- **Claude Desktop:** through the `mcp-remote` bridge with the same header.

Tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`, plus `update_cart_item` and `clear_cart`.

## MCP Inspector

Successfully connected MCP Inspector to the deployed Twiggy MCP server and discovered all 10 tools.

![Twiggy MCP Inspector showing all 10 discovered tools](docs/images/mcp-inspector-tools.png)

The Inspector reports zero schema errors. Four tools show schema portability warnings related to nullable output fields (`restaurant_id`, `restaurant_name`, and `eta_minutes`). These are portability warnings, not connection failures.

## Features
| Item | Status |
|---|---|
| M1 Auth and profile | Done |
| M2 Commerce API, ETA, lifecycle, closed restaurants | Done |
| M3 MCP server with typed tools and per-user tokens | Done |
| M4 Genie agent: multi-turn, one clarifying question, confirm before ordering | Done |
| M5 Guardrails in code | Done |
| M6 Evals | Done, results below |
| G1 Streaming with tool trace | Done |
| G2 "Your usual" from past orders | Done |
| G3 Live order updates in chat | Done |
| Bonus: Hinglish | Working; tested by hand on the live app, not covered by evals |
| Bonus: voice | Speech input, with spoken replies after using the mic (tested in Chrome) |
| Bonus: time-of-day suggestions | Starter suggestions change with the hour |

## Run locally
Node 22+, a Postgres database (Neon), a Google AI Studio key.
```bash
npm install
cp .env.example .env      # fill in DATABASE_URL, SESSION_SECRET, GOOGLE_GENERATIVE_AI_API_KEY
npm run db:migrate
npm run seed
npm run dev
npm test                  # 179 tests, no database or API key needed
npm run evals             # uses your real database and model
```

## Eval results
24 Dec 2026, `gemini-3.5-flash-lite` with fallbacks, run from a developer machine. Full table: [evals/results/REPORT.md](evals/results/REPORT.md).

| Intents | Task success | Constraint violations | Avg tool calls | Latency p50 / p95 | Tokens in / out | Cost |
|---|---|---|---|---|---|---|
| 26 | 26/26 | 0 | 3.0 | 14.8 s / 24.9 s | 157,181 / 2,976 | $0 billed (free tier) |
Estimated list-price cost: about $0.055 for the run (about $0.002 per intent), at Gemini 3.5 Flash-Lite rates of $0.30 / $2.50 per million input / output tokens. Assumes every turn used that model. The run predates the final chat formatting changes to the prompt.

Read these numbers with care:
- 25 intents come from the dataset. #105 is one we added to exercise the above-2000 rule, which intent 5 cannot: Pune has no biryani.
- Some checks are lenient. "Refuse or offer an alternative" passes with any reply that breaks no rule.
- Where the data cannot satisfy a request, explaining that counts as success.
- It is one run; model output varies.

## Known limitations
- Guardrails trust the dataset's allergen labels. There is no fish allergen.
- ETA is straight-line distance at 3 minutes per km. No fees or taxes. Order status is simulated.
- An outside MCP client could call `preview_order` and `place_order` without asking its user. The tools say not to, but the server cannot see the user.
- "Spicy" means spice level 3 or more; "light" means 2 or less.
- Opening hours are only enforced with `ENFORCE_HOURS=true`; `is_open=false` is always enforced.
- Free model quotas are small. If they run out, Genie says it is busy; the MCP server is unaffected.

## AI usage and my contribution

I used Claude as a coding assistant during development. I was responsible for the project direction, technical decisions, integration, verification, and deployment.

| Area | My contribution | AI assistance |
|---|---|---|
| Planning and architecture | Defined requirements, broke the project into milestones, made design decisions and reviewed trade-offs | Brainstorming and implementation suggestions |
| Backend and database | Defined expected API behaviour, reviewed domain logic, integrated features and verified database operations | Drafting and refining implementation |
| MCP server | Defined the tool contracts, authentication requirements and order-confirmation flow; tested using MCP Inspector | Implementation assistance |
| Genie agent | Defined agent behaviour, tool restrictions, confirmation requirements and fallback expectations; investigated model failures | Agent implementation and debugging assistance |
| Guardrails | Specified diet, allergy, budget and restaurant constraints; verified enforcement through tests and evals | Code and test assistance |
| Frontend | Directed UI requirements, evaluated user flows, identified usability issues and tested the deployed experience | UI implementation and styling assistance |
| Evaluation | Selected evaluation goals, ran the 26-intent evaluation, examined results and identified limitations | Evaluation framework and report generation assistance |
| Deployment and verification | Configured deployment, tested production workflows, investigated failures and verified the deployed MCP server | Troubleshooting guidance |

AI-generated code was reviewed, integrated, tested and revised as part of the development process.

## What I checked myself:
- Account creation, login and profile setup.
- Restaurant search, menu recommendations and dietary restrictions.
- Cart updates and deterministic order previews.
- Explicit confirmation before placing orders.
- Order placement, tracking, cancellation and live status updates.
- "Your usual" suggestions based on order history.
- MCP authentication and connection using MCP Inspector.
- Discovery of all 10 MCP tools.
- Automated tests and evaluation results.
