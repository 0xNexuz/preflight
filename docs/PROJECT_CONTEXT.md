# Preflight: project context

Owner: Eleazar (personal 0xNexuz entry). Event: Netlify Unwrapped Week 2, Track 2, closes Mon Dec 14 2026 11:59 PM PT (Tue Dec 15 08:59 Lagos). Plan: Netlify Free.

## State (as of Dec 8 2026, after the first audit and fix batch)
| Area | Status |
|---|---|
| Deadline/timezone math, quote verification, cross-check merge, lint, conflicts, rule diff | IMPLEMENTED, VERIFIED by `npm test` |
| SSRF-safe fetch (static checks, connect-time DNS validation, redirect re-validation, size/time caps) | IMPLEMENTED, VERIFIED by unit tests with injected fetch and mocked DNS. Not tested against a real network. IPv6 transition ranges (6to4, SIIT, NAT64, IPv4-compatible) blocked after the audit |
| HTML to text | IMPLEMENTED as a one-pass linear scanner after the audit found the regex version quadratic (6 to 10 s at 300 KB). VERIFIED on 1.5 MB adversarial inputs |
| Budget guard, rate limits, workspaces, cache (real SQL) | IMPLEMENTED, VERIFIED on in-memory PGlite via `@netlify/database-dev`. NOT yet run on real Netlify Database |
| API handler (`netlify/functions/api.mts`) | IMPLEMENTED, VERIFIED by `tests/api.test.ts` (auth, cross-workspace isolation, SSRF through the API, limits, validation) on PGlite. Per-event notes now persisted (migration 0002) |
| AI extraction via Netlify AI Gateway (Anthropic + OpenAI SDKs) | IMPLEMENTED, UNVERIFIED live. Orchestration tested only with fake extractors. Model ids, forced tool use, `json_object` on the OpenAI model and price constants are unproven |
| Scheduled rule-watch | IMPLEMENTED, OFF by default (`PREFLIGHT_RULEWATCH=on`). UNVERIFIED (needs a published deploy). Known limits: checks only the newest few events; records a change on one workspace row per shared URL |
| UI | IMPLEMENTED. Layout checked with screenshots against a mocked API. CSP verified in headless Chrome (no violations, mocked API) |
| Deploy to Netlify | BLOCKED on owner |

## Free-plan budget (from Netlify docs, checked Dec 7-8 2026)
300 credits a month shared by everything. Production deploy 15. Database compute 10 per unit; a Free database is 1 unit, sleeps after 5 minutes idle, hard cap 48 units per billing period. AI about 180 credits per dollar; default cap is now $0.25 (about 45 credits). A paused Free site cannot buy credits and resumes at the next billing cycle. Unknown: whether partial hours of database compute are prorated; the synchronous function timeout.

## Next authorised action
Owner creates the repo, connects it to Netlify (Free), runs the first production deploy, then verifies one real extraction and records latency, which model ids worked, and the credit and database-unit change on the Usage page. See README "Deploy". Then pre-warm the 3 sample pages once and freeze `PROMPT_VERSION`.

## Decisions
- Personal 0xNexuz entry, Free plan, no login (workspace by private link).
- Quote-verified extraction; a second source (another model or a pattern scan) must agree for VERIFIED. The two models share a prompt and can share mistakes, so the UI and README do not call them independent.
- Times are computed by code (luxon), never by the model.
- Rule-watch is opt-in to protect Free-plan credits during judging.
- Netlify deploys are scarce (about five): fixes are batched before the first production deploy.
