import type { Rule } from "./schema";
import { overlap } from "./verify";

export interface RuleChange {
  type: "added" | "removed" | "deadline_changed";
  rule: Rule;
  before?: Rule;
}

/** What changed between two snapshots of the same event's rules. UNVERIFIED rules are ignored. */
export function diffRules(before: Rule[], after: Rule[]): RuleChange[] {
  const b = before.filter((r) => r.status !== "UNVERIFIED");
  const a = after.filter((r) => r.status !== "UNVERIFIED");
  const beforeIds = new Set(b.map((r) => r.id));
  const afterIds = new Set(a.map((r) => r.id));
  const removed = b.filter((r) => !afterIds.has(r.id));
  const added = a.filter((r) => !beforeIds.has(r.id));
  const out: RuleChange[] = [];

  const added2 = [...added];
  const removed2: Rule[] = [];
  for (const r of removed) {
    const i = r.kind === "deadline" ? added2.findIndex((n) => n.kind === "deadline" && overlap(n.quote, r.quote) >= 0.5) : -1;
    if (i >= 0) {
      const [n] = added2.splice(i, 1);
      if (n && n.instant !== r.instant) out.push({ type: "deadline_changed", rule: n, before: r });
      else if (n) { /* same instant, reworded: not a change worth surfacing */ }
    } else removed2.push(r);
  }
  // an unchanged id whose instant differs (should be rare) is also a deadline change
  for (const n of a) {
    const prev = b.find((r) => r.id === n.id);
    if (prev && prev.instant !== n.instant) out.push({ type: "deadline_changed", rule: n, before: prev });
  }
  for (const r of removed2) out.push({ type: "removed", rule: r });
  for (const r of added2) out.push({ type: "added", rule: r });
  return out;
}
