# Preflight

**Hackathon rules, checked against the page.** Paste the rules page of every event you are entering. Preflight extracts the deadlines and requirements, proves each one with a quote that really appears on the page, converts times to your timezone with code, and warns you when two of your events clash.

Built for Netlify Unwrapped Week 2 (work tools). Netlify primitives that carry the product:

- **Netlify AI Gateway**: two extractions through the Anthropic and OpenAI SDKs (no keys in code) that cross-check each other. They share one prompt and one page, so they can share mistakes.
- **Netlify Database**: workspaces, a shared content-hash cache, rule snapshots and diffs, an atomic monthly AI budget, rate limits.
- **Scheduled Functions**: an opt-in daily rule-watch that records when a rules page changes. It is off unless `PREFLIGHT_RULEWATCH=on`, because it wakes the database and costs credits on the Free plan.
- **Functions**: one routed API function.

## What makes it different from "ask a chatbot"

| Problem | Mechanism |
|---|---|
| Models invent rules | Every rule needs a quote that is found verbatim in the page text. Otherwise it is `UNVERIFIED` and ignored by every check. |
| Models get time math wrong | The model only copies the date parts and the timezone label. Luxon computes the instant. `PT` follows daylight saving, `PST` is read literally and flagged if the region is on another offset, `IST` is refused as ambiguous. |
| One model can be wrong | `VERIFIED` needs a second source to agree: another model, or a deterministic regex scan. This proves where the date came from, not that it is right: the two models can share a mistake. Disagreement becomes `DISPUTED`. |
| Pages attack the AI | Page text is data. Extraction calls have no tools. Output is schema-validated. Instruction-like text is flagged and rules quoting it are untrusted. |
| Events clash | Cross-event checks for deadline crunch, exclusivity, reused-work rules, and deploy-freeze clashes. Only trusted rules take part. |

## Run locally

```bash
npm install
npx netlify database init --yes     # applies netlify/database/migrations locally
npx netlify dev                      # AI Gateway works locally once the site has had one production deploy
npm test                             # 158 tests, no network or AI needed
```

## Deploy (Netlify Free plan)

The Free plan has 300 credits a month in total, and everything draws from the same pool: a production deploy costs 15, database compute costs 10 per compute unit, and AI inference costs about 180 credits per dollar. A Free database is fixed at 1 compute unit, sleeps after 5 minutes idle, and is capped at 48 compute units per billing period. A paused Free site shows "Site not available" and cannot buy more credits; it resumes at the next billing cycle. Plan for about five production deploys in total, and read the Usage page after the first deploy to see what one live extraction and a few minutes of database time really cost. The docs do not say whether partial hours of database compute are prorated.

1. Push this folder to your GitHub repo and create a Netlify site from it. Build command and publish directory come from `netlify.toml`.
2. First production deploy. This activates the AI Gateway and provisions the database. Migrations run before publish.
3. Open the live site, create a workspace, click "two fictional events", and confirm real model output appears (providers named under each event).
4. Optional env vars: `AI_MONTHLY_BUDGET_USD` (default 0.25, about 45 credits), `PREFLIGHT_RULEWATCH` (default off; `on` enables the daily rule-watch), `PREFLIGHT_MODEL_A` (default `claude-haiku-5-5`), `PREFLIGHT_MODEL_B` (default `gpt-5.4-mini`), `PRICE_A_IN_PER_MTOK`, `PRICE_A_OUT_PER_MTOK`, `PRICE_B_IN_PER_MTOK`, `PRICE_B_OUT_PER_MTOK`.
5. Before the deadline: do your final deploy, then **lock production auto-publishing** so nothing deploys until winners are announced.

## Threat model

| Threat | Defence | Test |
|---|---|---|
| SSRF through a rules URL | http(s) only, ports 80/443, no credentials, internal hostnames and private/reserved IPs refused (including IPv4-mapped, 6to4, SIIT, NAT64 and IPv4-compatible forms that embed an IPv4 address); every connection re-validates all DNS answers; every redirect hop re-validated; size, time and content-type caps | `tests/ssrf.test.ts` |
| Prompt injection | see table above | `tests/merge.test.ts` |
| Hostile HTML that stalls the parser | One-pass tag stripper whose run time is linear; tested on 1.5 MB of unclosed tags (the earlier regex version took 6 to 10 seconds at 300 KB) | `tests/ssrf.test.ts` |
| Cross-workspace access | Every event query and write is scoped to the caller's workspace; another workspace gets 404 | `tests/api.test.ts` |
| Credit burn on a 300-credit plan | Reservation against a monthly budget before each call, atomic in SQL, settled to real token usage; per-workspace and per-IP daily limits; shared cache; 60k-character input cap | `tests/analyze.test.ts`, `tests/db.test.ts` |
| Workspace link leaks | Token is 256 bits, lives in the URL fragment (never sent to the server or logged), stored only as a SHA-256 hash, sent as a bearer header; all queries are scoped to the workspace | `tests/db.test.ts` |
| Wrong deadline | Computed by code, quote must support the date parts, second source must agree, midnight and DST-gap warnings | `tests/time.test.ts`, `tests/verify.test.ts` |

## Evidence ledger

Run in this build: `npm test` (158 tests passing across 8 files), `tsc --noEmit` (clean), `vite build` (succeeds). `tests/api.test.ts` drives the real API handler with real requests against PGlite; only the network fetch is replaced.
The database tests run against an in-memory PGlite via `@netlify/database-dev`, **not** a real Netlify Database.

**Not verified:** live AI Gateway calls and model output quality; real Netlify Database behaviour (cold-start latency, how database compute is billed in practice); the synchronous function timeout (not stated in the docs: time the first live extraction); scheduled function in production; whether the AI Gateway is available in deploy previews; the default price constants (conservative estimates, not read from Netlify's pricing page); the default model ids work for your account.

## Known limits

- Text hidden with CSS (for example `display:none`) is still read as page text. It cannot create a trusted rule unless it is quoted verbatim and agreed by a second source, but it can show up as a rule.
- Pages that need JavaScript to render are not supported; paste the text instead.
- Only VERIFIED and QUOTED rules are used. Always confirm the final deadline on the organiser's own page.

## Beyond the hackathon

Email or calendar reminders per event, a shared team workspace with logins, browser extension to add a page in one click, ICS export of verified deadlines, per-organiser rule history.
