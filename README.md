# Preflight

**Hackathon rules, checked against the page.**

Live: https://preflightss.netlify.app

Paste the rules page of every event you are entering. Preflight extracts the deadlines and requirements, proves each one with a quote that really appears on the page, converts times with code instead of trusting a model, and warns you when two of your events clash.

Built for **Netlify Unwrapped Week 2, Track 2 (work tools)**: the board you open each morning to see what closes first and what you have not yet done.

![Landing page: Pip the pixel pilot flies a plane past a clock tower and a checkmark](docs/img/landing.png)

## What it does

1. **Read.** You give it a rules URL or paste the text. Page text is treated as untrusted data.
2. **Prove.** Two AI models extract rules. A rule only counts if its quote is found verbatim in the page.
3. **Compute.** The models copy the date parts and the timezone label. Code computes the instant.
4. **Cross-check.** A second model or a plain pattern scan has to find the same date before a rule is called `VERIFIED`.
5. **Watch.** A board sorts your events by what closes first, flags clashes between events, and keeps a checklist per event.

![Workspace board: events sorted by time left, clashes across events, and rules with their evidence](docs/img/board.png)

> **About the workspace screenshots.** They show the real interface and the real merge and verification code, run on three fictional sample events plus one Netlify-style sample page, with **scripted model output**. The provider names in them are labels in that fixture, not live model calls, and the budget percentage is set for the picture. Live AI Gateway behaviour is listed under "Not verified" below.

## Status chips

| Chip | Meaning |
|---|---|
| `VERIFIED` | The quote is on the page and a second source (another model, or the pattern scan) agrees. It proves where the date came from, not that it is right: two models can share a mistake. |
| `QUOTED` | The quote is on the page, with one source only. |
| `DISPUTED` | The sources disagree, or the date contradicts its own quote. |
| `UNVERIFIED` | The quote is not on the page. Ignored by every check. |

## Which Netlify primitives carry it

- **Netlify AI Gateway.** Two extractions through the Anthropic and OpenAI SDKs (`claude-haiku-5-5` and `gpt-5.4-mini`), with no API keys in code. They share one prompt and one page, so they can share mistakes. Without the gateway there is no extraction, only a date-pattern scan.
- **Netlify Database.** Workspaces, a shared content-hash cache, rule snapshots and diffs, an atomic monthly AI budget, and rate limits.
- **Functions.** One routed API function.
- **Scheduled Functions (off by default).** An opt-in daily rule-watch that records when a rules page changes. It is off unless `PREFLIGHT_RULEWATCH=on`, because it wakes the database and costs credits on the Free plan. Nothing in the live product relies on it.

## How it stays honest

| Problem | Mechanism |
|---|---|
| Models invent rules | Every rule needs a quote found verbatim in the page text. Otherwise it is `UNVERIFIED`. |
| Models get time math wrong | The model copies only date parts and the timezone label. Luxon computes the instant. `PT` follows daylight saving, `PST` is read literally and flagged if the region is on another offset, `IST` is refused as ambiguous. |
| One model can be wrong | `VERIFIED` needs a second source to agree. Disagreement becomes `DISPUTED`. |
| Pages attack the AI | Page text is data. Extraction calls have no tools. Output is schema-validated. Instruction-like text is flagged and rules quoting it are untrusted. |
| One sentence listed twice | The same quote filed under two categories is shown once, with the strongest status. A deadline and a freeze with different instants are never merged. |
| Events clash | Cross-event checks for deadline crunch, exclusivity, reused-work rules and deploy-freeze clashes. Only trusted rules take part. |

## Finding your way around

The landing page doubles as a tour. An exploded five-layer view pulls the product apart (read, prove, compute, check, watch), and an app map labels each panel of the workspace. Both are illustrative animations, not live data.

![Exploded five-layer view of Preflight, layer 4: cross-check the date](docs/img/exploded.png)

![App map: every workspace panel numbered, with the shared AI budget at number 4](docs/img/app-map.png)

It works on phones too. On small or short screens and with reduced motion on, the exploded view becomes tappable numbered layers instead of scroll-pinned.

<img src="docs/img/board-mobile.png" alt="Workspace board on a phone" width="320">

## The AI budget is shared

The usage bar is **one budget for everyone using the site**, not a personal allowance. A single database row per month holds the spend. When it is used up, extraction pauses and the deterministic date scan keeps working. Repeat pages are served from a shared cache and cost nothing.

- Cap: `AI_MONTHLY_BUDGET_USD` (code default 0.25; the live site overrides it to 0.60).
- Cost is estimated before each call and settled to real token usage afterwards. `PRICE_A_*` and `PRICE_B_*` env vars scale the estimate to Netlify's actual rates.
- Per workspace: 20 analyses a day. Per network address: 5 new workspaces a day (stored only as a truncated one-way hash).

## Run locally

```bash
npm install
npx netlify database init --yes     # applies netlify/database/migrations locally
npx netlify dev                      # AI Gateway works locally once the site has had one production deploy
npm test                             # 168 tests, no network or AI needed
```

## Deploy (Netlify Free plan)

The Free plan has 300 credits a month in total, and everything draws from the same pool: a production deploy costs 15, database compute costs 10 per compute unit, and AI inference costs about 180 credits per dollar. A Free database is fixed at 1 compute unit, sleeps after 5 minutes idle, and is capped at 48 compute units per billing period. A paused Free site shows "Site not available" and cannot buy more credits. Plan for about five production deploys in total. The docs do not say whether partial hours of database compute are prorated.

1. Push this folder to your GitHub repo and create a Netlify site from it. Build command and publish directory come from `netlify.toml`.
2. First production deploy. This activates the AI Gateway and provisions the database. Migrations run before publish.
3. Open the live site, create a workspace, click "two fictional events", and confirm output appears (providers are named under each event).
4. Optional env vars: `AI_MONTHLY_BUDGET_USD`, `PREFLIGHT_RULEWATCH` (default off), `PREFLIGHT_MODEL_A` (default `claude-haiku-5-5`), `PREFLIGHT_MODEL_B` (default `gpt-5.4-mini`), `PRICE_A_IN_PER_MTOK`, `PRICE_A_OUT_PER_MTOK`, `PRICE_B_IN_PER_MTOK`, `PRICE_B_OUT_PER_MTOK`.
5. Before a deadline: do your final deploy, then **lock production auto-publishing** so nothing deploys until winners are announced.

## Threat model

| Threat | Defence | Test |
|---|---|---|
| SSRF through a rules URL | http(s) only, ports 80/443, no credentials, internal hostnames and private or reserved IPs refused (including IPv4-mapped, 6to4, SIIT, NAT64 and IPv4-compatible forms); every connection re-validates all DNS answers; every redirect hop re-validated; size, time and content-type caps | `tests/ssrf.test.ts` |
| Prompt injection | See the table above | `tests/merge.test.ts` |
| Hostile HTML that stalls the parser | A one-pass tag stripper with linear run time, tested on 1.5 MB of unclosed tags (the earlier regex version took 6 to 10 seconds at 300 KB) | `tests/ssrf.test.ts` |
| Cross-workspace access | Every event query and write is scoped to the caller's workspace; another workspace gets 404 | `tests/api.test.ts` |
| Credit burn on a 300-credit plan | Reservation against a monthly budget before each call, atomic in SQL, settled to real token usage; per-workspace and per-IP daily limits; shared cache; 60k-character input cap | `tests/analyze.test.ts`, `tests/db.test.ts` |
| Workspace link leaks | The token is 256 bits, lives in the URL fragment (never sent to the server or logged), is stored only as a SHA-256 hash, and is sent as a bearer header | `tests/db.test.ts` |
| Wrong deadline | Computed by code; the quote must support the date parts; a second source must agree; midnight and DST-gap warnings | `tests/time.test.ts`, `tests/verify.test.ts` |
| Duplicate rules | One sentence under two categories is shown once | `tests/merge.test.ts` |

Security headers, including a strict Content-Security-Policy, are set in `netlify.toml`.

## Evidence ledger

**Run in this build:** `npm test` (168 tests passing across 9 files), `tsc --noEmit` (clean), `vite build` (succeeds), `npm audit --omit=dev` (0 vulnerabilities), and a headless-browser pass of the landing page under the real CSP header (no console errors or violations). `tests/api.test.ts` drives the real API handler with real requests against PGlite; only the network fetch is replaced. The database tests run against an in-memory PGlite through `@netlify/database-dev`, **not** a real Netlify Database.

**Not verified:** live AI Gateway output quality across many pages; real Netlify Database behaviour (cold-start latency, how database compute is billed in practice); the synchronous function timeout (not stated in the docs); scheduled function in production; the signed-in workspace under the CSP header; real phones and browsers other than headless Chrome.

## Known limits

- Text hidden with CSS (for example `display:none`) is still read as page text. It cannot create a trusted rule unless it is quoted verbatim and agreed by a second source, but it can show up as a rule.
- A `QUOTED` or `VERIFIED` rule can state more than its quote shows (a prize list, for example). Read the quote, not only the claim.
- Pages that need JavaScript to render are not supported; paste the text instead.
- The shared AI budget can run out. Then only the deterministic date scan runs.
- Only `VERIFIED` and `QUOTED` rules are used. Always confirm the final deadline on the organiser's own page.

## Beyond the hackathon

Email or calendar reminders per event, a shared team workspace with logins, a browser extension to add a page in one click, ICS export of verified deadlines, and per-organiser rule history.
