# Preflight: project context

Owner: Eleazar (personal 0xNexuz entry). Event: Netlify Unwrapped Week 2, Track 2, closes Mon Dec 14 2026 11:59 PM PT (Tue Dec 15 08:59 Lagos). Plan: Netlify Free.

## State (as of Dec 8 2026, 14:30 Lagos; two production deploys so far, a third push is queued)
| Area | Status |
|---|---|
| Deadline/timezone math, quote verification, cross-check merge, lint, conflicts, rule diff | IMPLEMENTED, VERIFIED by `npm test` |
| SSRF-safe fetch (static checks, connect-time DNS validation, redirect re-validation, size/time caps) | IMPLEMENTED, VERIFIED by unit tests with injected fetch and mocked DNS. Not tested against a real network. IPv6 transition ranges (6to4, SIIT, NAT64, IPv4-compatible) blocked after the audit |
| HTML to text | IMPLEMENTED as a one-pass linear scanner after the audit found the regex version quadratic (6 to 10 s at 300 KB). VERIFIED on 1.5 MB adversarial inputs |
| Budget guard, rate limits, workspaces, cache (real SQL) | IMPLEMENTED, VERIFIED on in-memory PGlite via `@netlify/database-dev`. NOT yet run on real Netlify Database |
| API handler (`netlify/functions/api.mts`) | IMPLEMENTED, VERIFIED by `tests/api.test.ts` (auth, cross-workspace isolation, SSRF through the API, limits, validation) on PGlite. Per-event notes now persisted (migration 0002) |
| AI extraction via Netlify AI Gateway (Anthropic + OpenAI SDKs) | IMPLEMENTED, VERIFIED live once (owner's run on the Unwrapped microsite, Dec 8): `claude-haiku-5-5` + `gpt-5.4-mini` both worked. Usage page showed Anthropic 5.5K tokens and OpenAI 2.9K tokens, about 1 credit in total. Latency not recorded. n=1: other pages and the 60k-char cap are unmeasured |
| Scheduled rule-watch | IMPLEMENTED, OFF by default (`PREFLIGHT_RULEWATCH=on`). UNVERIFIED (needs a published deploy). Known limits: checks only the newest few events; records a change on one workspace row per shared URL |
| UI | IMPLEMENTED. Original pixel-pilot artwork (`src/art/`): landing sky, scroll-driven exploded five-layer view (labelled illustrative), app map, empty-state Welcome, extraction flight indicator. Checked in headless Chrome at 390x844, 360x640, 1440x900 plus reduced motion: no overflow, no console errors, mocked API. NOT checked on real phones, other browsers, or against the real CSP headers on the live site |
| Deploy to Netlify | DONE. Production `6b17e875` (b3b5550), then `6b17fb8d` (cc629a8, artwork) on Dec 8. Pushes to main build automatically. Migrations 0001, 0002 applied. Live render of the new landing page NOT yet confirmed by anyone |

## Free-plan budget (from Netlify docs, checked Dec 7-8 2026; usage figures from the owner's Usage page)
300 credits a month shared by everything. Production deploy 15 (confirmed). Database compute 10 per unit; a Free database is 1 unit, sleeps after 5 minutes idle, hard cap 48 units per billing period. AI about 180 credits per dollar. A paused Free site cannot buy credits and resumes at the next billing cycle. Site must stay live and free to use through Dec 31 2026 (official rules).
Measured Dec 8: 16 of 300 used after one deploy and one extraction (deploy 15, AI about 1, web requests/compute/bandwidth under 1 each); a second deploy followed, so expect about 269 left.
The budget guard's default prices over-counted a real extraction by about 7x ($0.0375 estimated vs about $0.005 real). Owner set on Dec 8 (names confirmed from a screenshot, values not seen by Claude): `AI_MONTHLY_BUDGET_USD=0.60`, `PRICE_A_IN_PER_MTOK=1`, `PRICE_A_OUT_PER_MTOK=5`, `PRICE_B_IN_PER_MTOK=0.5`, `PRICE_B_OUT_PER_MTOK=2`. They took effect with deploy `6b17fb8d`. Check: the in-app AI usage bar should read about 6%, not 15%. Unknown: whether partial hours of database compute are prorated (so the daily rule-watch stays off).

## Next authorised action
After the queued push (hero framing fix, layer-number fix, shared-budget label, duplicate-rule fix, README with screenshots in `docs/img/`; 168 tests pass locally): Owner confirms in a browser: the new landing renders, no console errors, AI bar about 6%. Then pre-warm the 3 sample pages once, optionally run Preflight on the official rules page (https://www.netlify.com/unwrapped/rules/, it covers rules the microsite lacks), freeze `PROMPT_VERSION`, re-check the Usage page. Submit only after the last deploy. No new production deploy after Dec 14 11:59 PM PT until winners are announced (Dec 18).

## Known defects
- FIXED locally Dec 8 (queued with the next push): the same sentence filed under two categories showed twice. `shared/merge.ts` now collapses same quote plus same instant; attack tests in `tests/merge.test.ts`. Not yet seen live.
- A QUOTED rule can state more than its quote shows (weekly prizes). The quote check proves the quote exists, not that it covers the whole claim.

## Decisions
- Personal 0xNexuz entry, Free plan, no login (workspace by private link).
- Quote-verified extraction; a second source (another model or a pattern scan) must agree for VERIFIED. The two models share a prompt and can share mistakes, so the UI and README do not call them independent.
- Times are computed by code (luxon), never by the model.
- Rule-watch is opt-in to protect Free-plan credits during judging.
- Netlify deploys are scarce: every push to main builds (15 credits). Batch changes; commit locally and hold the push.
- Do not claim the overnight change feed: the rule-watch is off.
- README workspace screenshots use fixture state (real UI and merge code, scripted model output, hard-coded provider labels). They are captioned as such; never present them as live output.
