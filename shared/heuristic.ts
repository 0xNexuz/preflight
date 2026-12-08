import type { DeadlineParts } from "./time";
import { resolveTzLabel } from "./time";

const MONTH_RE = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const MONTH_INDEX: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

const KEYWORDS = /(deadline|submit|submission|submissions|due|closes?|closing|ends?|until|by)/i;
const SEP = "(?:\\s*(?:,|@|-|\\u2013|\\bat\\b)\\s*|\\s+)";
const TZ = "(?:\\s*(UTC\\s*[+-]\\d{1,2}(?::?\\d{2})?|GMT\\s*[+-]\\d{1,2}|[A-Za-z]{1,5}))?";

const MONTH_FIRST = new RegExp(
  `\\b(${MONTH_RE})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?${SEP}(\\d{1,2})(?::(\\d{2}))?\\s*([ap])\\.?m\\.?${TZ}`,
  "gi",
);
const MONTH_FIRST_24 = new RegExp(
  `\\b(${MONTH_RE})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?${SEP}([01]?\\d|2[0-3]):([0-5]\\d)()${TZ}`,
  "gi",
);
const DAY_FIRST = new RegExp(
  `\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH_RE})\\.?,?(?:\\s+(\\d{4}))?${SEP}(\\d{1,2})(?::(\\d{2}))?\\s*(?:([ap])\\.?m\\.?)?${TZ}`,
  "gi",
);

export interface HeuristicHit {
  quote: string;
  parts: DeadlineParts;
}

function monthNum(s: string): number {
  return MONTH_INDEX[s.slice(0, 3).toLowerCase()]!;
}

/** Deterministic scan for "<date> <time> <tz>" near deadline words. Independent of any model. */
export function heuristicDeadlines(text: string, defaultYear: number): HeuristicHit[] {
  const hits: HeuristicHit[] = [];
  const seen = new Set<string>();

  const push = (quote: string, idx: number, parts: Omit<DeadlineParts, "tz"> & { tz?: string }) => {
    const before = text.slice(Math.max(0, idx - 140), idx + quote.length);
    if (!KEYWORDS.test(before)) return;
    let tz = parts.tz?.trim() ?? "";
    if (tz && resolveTzLabel(tz).kind !== "ok") tz = ""; // trailing word that is not a timezone
    if (!tz) return; // no timezone stated: cannot compute an instant, leave to the model path
    const key = `${parts.year}-${parts.month}-${parts.day}-${parts.hour}-${parts.minute}-${tz}`;
    if (seen.has(key)) return;
    seen.add(key);
    hits.push({ quote: quote.trim(), parts: { ...parts, tz } });
  };

  for (const m of text.matchAll(MONTH_FIRST)) {
    let h = Number(m[4]);
    if (h < 1 || h > 12) continue;
    const pm = m[6]!.toLowerCase() === "p";
    if (pm && h !== 12) h += 12;
    if (!pm && h === 12) h = 0;
    push(m[0], m.index ?? 0, { year: Number(m[3] ?? defaultYear), month: monthNum(m[1]!), day: Number(m[2]), hour: h, minute: Number(m[5] ?? 0), tz: m[7] });
  }
  for (const m of text.matchAll(MONTH_FIRST_24)) {
    push(m[0], m.index ?? 0, { year: Number(m[3] ?? defaultYear), month: monthNum(m[1]!), day: Number(m[2]), hour: Number(m[4]), minute: Number(m[5]), tz: m[7] });
  }
  for (const m of text.matchAll(DAY_FIRST)) {
    let h = Number(m[4]);
    if (m[6]) {
      if (h < 1 || h > 12) continue;
      const pm = m[6].toLowerCase() === "p";
      if (pm && h !== 12) h += 12;
      if (!pm && h === 12) h = 0;
    } else if (!m[5]) continue; // a bare number is not a time
    push(m[0], m.index ?? 0, { year: Number(m[3] ?? defaultYear), month: monthNum(m[2]!), day: Number(m[1]), hour: h, minute: Number(m[5] ?? 0), tz: m[7] });
  }
  return hits;
}
