import type { Config } from "@netlify/functions";
import { analyzeText } from "../lib/analyze";
import { buildAnalyzeDeps } from "../lib/deps";
import { PROMPT_VERSION } from "../lib/extract";
import { getCachedAnalysis, applyWatchResult, watchTargets } from "../lib/store";
import { safeFetchText } from "../lib/safe-fetch";
import { contentHash } from "../lib/analyze";
import { diffRules } from "../../shared/diff";

// Daily: re-read tracked rule pages, and when one changed record a diff. Capped so it cannot burn credits.
const MAX_PER_RUN = 5;

// Off unless PREFLIGHT_RULEWATCH=on. It wakes the database and re-fetches user-supplied URLs every day, which costs Free-plan
// credits (database compute is 10 credits per unit) while the hackathon demo does not need it. Known limits when enabled:
// it only checks the newest few events and records a change on one workspace row per shared URL.
export default async (): Promise<void> => {
  if (process.env.PREFLIGHT_RULEWATCH !== "on") return;
  const targets = await watchTargets(MAX_PER_RUN);
  const seen = new Set<string>();
  const deps = buildAnalyzeDeps();
  for (const t of targets) {
    if (seen.has(t.source_url)) continue;
    seen.add(t.source_url);
    try {
      const page = await safeFetchText(t.source_url);
      const hash = contentHash(page.text);
      if (hash === t.content_hash) continue;
      const before = await getCachedAnalysis(t.content_hash, t.prompt_version);
      const next = await analyzeText(page.text, deps);
      if (next.analysis.degraded && next.pv !== PROMPT_VERSION) continue; // no real extraction: do not record a misleading diff
      const changes = before ? diffRules(before.rules, next.analysis.rules) : [];
      await applyWatchResult(t.id, next.hash, next.pv, changes.length ? { changes: changes.map((c) => ({ type: c.type, claim: c.rule.claim, before: c.before?.instant, after: c.rule.instant })) } : { changes: [], note: "Page text changed; no rule differences found." });
    } catch (e) {
      console.error("rulewatch failed for one target", (e as Error).name);
    }
  }
};

export const config: Config = { schedule: "@daily" };
