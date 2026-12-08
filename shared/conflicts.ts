import { countdownLabel } from "./time";
import type { Conflict, Hackathon, Rule } from "./schema";
import { usable } from "./lint";

function proj(h: Hackathon): string {
  return (h.project ?? "").trim().toLowerCase();
}

function earliestUpcoming(h: Hackathon, now: Date): Rule | undefined {
  return h.analysis.rules
    .filter((r) => r.kind === "deadline" && usable(r) && r.instant && new Date(r.instant) > now)
    .sort((a, b) => a.instant!.localeCompare(b.instant!))[0];
}

/** Cross-hackathon checks. Only VERIFIED/QUOTED rules take part; UNVERIFIED and DISPUTED never create a conflict. */
export function findConflicts(hs: Hackathon[], now: Date, crunchHours = 6): Conflict[] {
  const out: Conflict[] = [];

  // 1. deadline crunch: several events closing close together
  const upcoming = hs
    .map((h) => ({ h, r: earliestUpcoming(h, now) }))
    .filter((x): x is { h: Hackathon; r: Rule } => !!x.r)
    .sort((a, b) => a.r.instant!.localeCompare(b.r.instant!));
  let cluster: typeof upcoming = [];
  const flush = () => {
    if (cluster.length >= 2) {
      const span = new Date(cluster.at(-1)!.r.instant!).getTime() - new Date(cluster[0]!.r.instant!).getTime();
      out.push({
        severity: "warn",
        code: "DEADLINE_CRUNCH",
        hackathonIds: cluster.map((c) => c.h.id),
        message: `${cluster.map((c) => c.h.name).join(", ")} all close within ${countdownLabel(Math.max(span, 60000))} of each other.`,
      });
    }
  };
  for (const item of upcoming) {
    const last = cluster.at(-1);
    if (last && new Date(item.r.instant!).getTime() - new Date(last.r.instant!).getTime() > crunchHours * 3600e3) {
      flush();
      cluster = [];
    }
    cluster.push(item);
  }
  flush();

  // 2-4. shared project rules
  for (const x of hs) {
    const p = proj(x);
    if (!p) continue;
    const others = hs.filter((y) => y.id !== x.id && proj(y) === p);
    if (others.length === 0) continue;
    const names = others.map((o) => o.name).join(", ");

    for (const r of x.analysis.rules.filter((r) => r.kind === "exclusivity" && usable(r))) {
      out.push({ severity: "block", code: "EXCLUSIVITY", hackathonIds: [x.id, ...others.map((o) => o.id)], message: `${x.name} restricts entering the same project elsewhere ("${r.quote}"), but "${x.project}" is also tracked for ${names}.` });
    }
    for (const r of x.analysis.rules.filter((r) => r.kind === "prior_work" && usable(r))) {
      out.push({ severity: "warn", code: "PRIOR_WORK", hackathonIds: [x.id, ...others.map((o) => o.id)], message: `${x.name} has a rule about prior or new work ("${r.quote}"). "${x.project}" is reused for ${names}; check it does not break that rule.` });
    }
    for (const r of x.analysis.rules.filter((r) => r.kind === "freeze" && usable(r))) {
      const freezeAt = r.instant ?? earliestDeadlineInstant(x);
      if (!freezeAt) continue;
      for (const y of others) {
        const later = y.analysis.rules.find((d) => d.kind === "deadline" && usable(d) && d.instant && d.instant > freezeAt);
        if (later) {
          out.push({ severity: "warn", code: "FREEZE_CLASH", hackathonIds: [x.id, y.id], message: `${x.name} freezes production deploys for "${x.project}" after its deadline, but ${y.name} closes later. You will not be able to redeploy for ${y.name} without breaking the freeze.` });
        }
      }
    }
  }
  return out;
}

function earliestDeadlineInstant(h: Hackathon): string | undefined {
  return h.analysis.rules.filter((r) => r.kind === "deadline" && usable(r) && r.instant).map((r) => r.instant!).sort()[0];
}
