import type { Analysis, RawExtraction, RawRule, Rule, Status } from "./schema";
import { heuristicDeadlines } from "./heuristic";
import { resolveDeadline } from "./time";
import { looksLikeInjection, normalizeForMatch, overlap, quoteSupportsDeadline, ruleId, verifyQuote } from "./verify";

export interface ModelOutput {
  provider: string;
  data: RawExtraction;
}

export interface MergeInput {
  sourceText: string;
  primary: ModelOutput | null;
  secondary: ModelOutput | null;
  defaultYear: number;
  notes?: string[];
}

const TIMED = new Set(["deadline", "freeze"]);

interface Resolved {
  instant?: string;
  zone?: string;
  alternativeInstant?: string;
  warnings: string[];
}

function resolveTimed(r: RawRule): Resolved {
  if (!TIMED.has(r.kind)) return { warnings: [] };
  if (!r.deadline) return { warnings: r.kind === "deadline" ? ["No structured date was extracted for this rule."] : [] };
  const res = resolveDeadline(r.deadline);
  if (!res.ok) return { warnings: [`Could not compute an instant: ${res.reason}`] };
  return { instant: res.instant, zone: res.zone, alternativeInstant: res.alternativeInstant, warnings: res.warnings };
}

function agrees(a: RawRule, ra: Resolved, b: RawRule, rb: Resolved): "agree" | "disagree" | "none" {
  if (a.kind !== b.kind) return "none";
  if (TIMED.has(a.kind)) {
    if (ra.instant && rb.instant && ra.instant === rb.instant) return "agree";
    if (overlap(a.quote, b.quote) >= 0.5) {
      return ra.instant && rb.instant && ra.instant !== rb.instant ? "disagree" : "agree";
    }
    return "none";
  }
  const na = normalizeForMatch(a.quote);
  const nb = normalizeForMatch(b.quote);
  if (na.includes(nb) || nb.includes(na) || overlap(a.quote, b.quote) >= 0.5) return "agree";
  return "none";
}

export function mergeAnalyses(input: MergeInput): Analysis {
  const notes = [...(input.notes ?? [])];
  const norm = normalizeForMatch(input.sourceText);
  if (looksLikeInjection(input.sourceText)) {
    notes.push("The page contains text that looks like instructions aimed at an AI. It was treated as data only; rules that quote it are not trusted.");
  }

  let primary = input.primary;
  let secondary = input.secondary;
  if (!primary && secondary) {
    primary = secondary;
    secondary = null;
  }

  const hits = heuristicDeadlines(input.sourceText, input.defaultYear).map((h) => {
    const res = resolveDeadline(h.parts);
    return { quote: h.quote, instant: res.ok ? res.instant : undefined, res };
  });

  const providers: string[] = [];
  if (primary) providers.push(primary.provider);
  if (secondary) providers.push(secondary.provider);

  const rules: Rule[] = [];
  const usedSecondary = new Set<number>();

  const build = (r: RawRule, sourceNames: string[], match: "agree" | "disagree" | "none"): Rule => {
    const timed = resolveTimed(r);
    const warnings = [...timed.warnings];
    let status: Status;
    const quoteFound = verifyQuote(norm, r.quote);
    const injected = looksLikeInjection(r.quote) || looksLikeInjection(r.claim);

    if (injected) {
      status = "UNVERIFIED";
      warnings.push("Quote or claim looks like injected instructions; not trusted.");
    } else if (!quoteFound) {
      status = "UNVERIFIED";
      warnings.push("The quoted text was not found in the page. The model may have invented or paraphrased it.");
    } else {
      status = "QUOTED";
      if (TIMED.has(r.kind) && r.deadline) {
        const support = quoteSupportsDeadline(r.quote, r.deadline);
        if (!support.ok) {
          status = "DISPUTED";
          warnings.push(...support.problems, "The structured date does not match its own quote.");
        }
      }
      if (status === "QUOTED") {
        // independent confirmation: second model first, then the deterministic pattern scan
        if (match === "agree") status = "VERIFIED";
        else if (match === "disagree") {
          status = "DISPUTED";
          warnings.push("The two independent extractions computed different deadlines for this rule.");
        } else if (TIMED.has(r.kind) && timed.instant) {
          const same = hits.find((h) => h.instant === timed.instant);
          const clash = hits.find((h) => h.instant && h.instant !== timed.instant && overlap(h.quote, r.quote) >= 0.5);
          if (same) {
            status = "VERIFIED";
            sourceNames = [...sourceNames, "pattern-scan"];
          } else if (clash) {
            status = "DISPUTED";
            warnings.push(`A deterministic pattern scan read "${clash.quote}" as a different instant.`);
          }
        }
      }
    }
    return {
      id: ruleId(r.kind, r.quote),
      kind: r.kind,
      claim: r.claim,
      quote: r.quote,
      status,
      instant: timed.instant,
      zone: timed.zone,
      alternativeInstant: timed.alternativeInstant,
      warnings,
      sources: sourceNames,
    };
  };

  if (primary) {
    for (const r of primary.data.rules) {
      let match: "agree" | "disagree" | "none" = "none";
      const ra = resolveTimed(r);
      const sources = [primary.provider];
      if (secondary) {
        for (let i = 0; i < secondary.data.rules.length; i++) {
          const b = secondary.data.rules[i]!;
          const m = agrees(r, ra, b, resolveTimed(b));
          if (m !== "none") {
            match = m;
            usedSecondary.add(i);
            if (m === "agree") sources.push(secondary.provider);
            break;
          }
        }
      }
      rules.push(build(r, sources, match));
    }
    if (secondary) {
      secondary.data.rules.forEach((r, i) => {
        if (!usedSecondary.has(i)) rules.push(build(r, [secondary!.provider], "none"));
      });
    }
  } else {
    // No model available: only deterministic pattern hits, labelled as such.
    for (const h of hits) {
      if (!h.instant || !h.res.ok) continue;
      rules.push({
        id: ruleId("deadline", h.quote),
        kind: "deadline",
        claim: "Date and time found by pattern scan near a deadline keyword",
        quote: h.quote,
        status: "QUOTED",
        instant: h.res.instant,
        zone: h.res.zone,
        alternativeInstant: h.res.alternativeInstant,
        warnings: [...h.res.warnings, "Found by regex only (no AI)."],
        sources: ["pattern-scan"],
      });
    }
    notes.push("No AI extraction was available, so only deterministic date patterns are shown.");
  }

  // de-duplicate by id, keeping the strongest status
  const rank: Record<Status, number> = { VERIFIED: 3, DISPUTED: 2, QUOTED: 1, UNVERIFIED: 0 };
  const byId = new Map<string, Rule>();
  for (const r of rules) {
    const prev = byId.get(r.id);
    if (!prev || rank[r.status] > rank[prev.status]) byId.set(r.id, r);
  }
  // The same sentence can come back under two categories. Show it once (strongest status wins)
  // unless the two rules carry different instants, so a deadline and a freeze are never merged.
  const bySentence = new Map<string, Rule>();
  for (const r of byId.values()) {
    const key = `${normalizeForMatch(r.quote)}|${r.instant ?? ""}`;
    const prev = bySentence.get(key);
    if (!prev || rank[r.status] > rank[prev.status]) bySentence.set(key, r);
  }
  const out = [...bySentence.values()].sort((a, b) => {
    if (a.instant && b.instant) return a.instant.localeCompare(b.instant);
    if (a.instant) return -1;
    if (b.instant) return 1;
    return a.kind.localeCompare(b.kind);
  });

  if (hits.length > 0 && out.some((r) => r.sources.includes("pattern-scan"))) providers.push("pattern-scan");

  return {
    eventName: primary?.data.event_name ?? "Untitled event",
    rules: out,
    providers,
    degraded: !(input.primary && input.secondary),
    notes,
  };
}
