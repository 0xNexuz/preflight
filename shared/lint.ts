import { countdownLabel, msUntil } from "./time";
import type { Finding, Hackathon, Rule, Severity } from "./schema";

const USABLE = new Set(["VERIFIED", "QUOTED"]);

export function usable(r: Rule): boolean {
  return USABLE.has(r.status);
}

export function lintHackathon(h: Hackathon, now: Date): Finding[] {
  const out: Finding[] = [];
  const rules = h.analysis.rules;

  const deadlines = rules.filter((r) => r.kind === "deadline");
  const usableDeadlines = deadlines.filter((r) => usable(r) && r.instant);

  for (const r of deadlines.filter((r) => r.status === "DISPUTED")) {
    out.push({ severity: "warn", code: "DEADLINE_DISPUTED", ruleId: r.id, message: `Deadline is disputed between sources. Do not rely on the computed time until you confirm it on the official page. "${r.quote}"` });
  }
  for (const r of deadlines.filter((r) => usable(r) && !r.instant)) {
    out.push({ severity: "warn", code: "DEADLINE_NO_INSTANT", ruleId: r.id, message: `A deadline was quoted but its timezone could not be resolved, so no countdown is shown. "${r.quote}"` });
  }
  if (usableDeadlines.length === 0) {
    out.push({ severity: "warn", code: "NO_DEADLINE", message: "No verified deadline was found. Open the official page and confirm it manually." });
  }

  let nearestMs = Number.POSITIVE_INFINITY;
  for (const r of usableDeadlines) {
    const ms = msUntil(r.instant!, now);
    if (ms > 0) nearestMs = Math.min(nearestMs, ms);
    let severity: Severity = "info";
    let code = "DEADLINE_OK";
    if (ms <= 0) code = "DEADLINE_PASSED";
    else if (ms <= 12 * 3600e3) { severity = "block"; code = "DEADLINE_12H"; }
    else if (ms <= 24 * 3600e3) { severity = "warn"; code = "DEADLINE_24H"; }
    else if (ms <= 72 * 3600e3) { severity = "info"; code = "DEADLINE_72H"; }
    out.push({ severity, code, ruleId: r.id, message: ms <= 0 ? "A deadline in this event has passed." : `Closes in ${countdownLabel(ms)}.` });
    for (const w of r.warnings) out.push({ severity: "warn", code: "DEADLINE_WARNING", ruleId: r.id, message: w });
  }

  for (const r of rules.filter((r) => r.kind === "requirement" && usable(r))) {
    if (h.checklist[r.id] === true) continue;
    const severity: Severity = nearestMs <= 12 * 3600e3 ? "block" : nearestMs <= 72 * 3600e3 ? "warn" : "info";
    out.push({ severity, code: "REQUIREMENT_UNCONFIRMED", ruleId: r.id, message: `Not yet confirmed: ${r.claim}` });
  }

  for (const r of rules.filter((r) => r.kind === "freeze" && usable(r))) {
    out.push({ severity: "info", code: "FREEZE", ruleId: r.id, message: `Deploy freeze: ${r.claim}. Ship your final version before it starts.` });
  }

  const unverified = rules.filter((r) => r.status === "UNVERIFIED").length;
  if (unverified > 0) {
    out.push({ severity: "info", code: "UNVERIFIED_CLAIMS", message: `${unverified} extracted claim${unverified === 1 ? "" : "s"} could not be found in the page and ${unverified === 1 ? "is" : "are"} excluded from checks.` });
  }
  const order: Record<Severity, number> = { block: 0, warn: 1, info: 2 };
  return out.sort((a, b) => order[a.severity] - order[b.severity]);
}
