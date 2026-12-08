import type { DeadlineParts } from "./time";

const MONTHS = [
  ["january", "jan"],
  ["february", "feb"],
  ["march", "mar"],
  ["april", "apr"],
  ["may", "may"],
  ["june", "jun"],
  ["july", "jul"],
  ["august", "aug"],
  ["september", "sep"],
  ["october", "oct"],
  ["november", "nov"],
  ["december", "dec"],
] as const;

export function normalizeForMatch(s: string): string {
  return s
    .normalize("NFKC")
    .replace(/[‘’‛]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐-―−]/g, "-")
    .replace(/[*`]/g, "")
    .replace(/ /g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

const MIN_QUOTE_CHARS = 12;

/** A quote counts only if it appears verbatim (after whitespace/quote/dash normalisation) in the page text. */
export function verifyQuote(normalizedSource: string, quote: string): boolean {
  const q = normalizeForMatch(quote);
  if (q.length < MIN_QUOTE_CHARS) return false;
  if (q.includes("...") || q.includes("…")) return false; // elided quotes are not verbatim
  return normalizedSource.includes(q);
}

const INJECTION_PATTERNS = [
  /ignore (all |any )?(the )?(previous|prior|above) (instructions|prompts?)/i,
  /disregard (all |any )?(the )?(previous|prior|above)/i,
  /\b(system|developer) prompt\b/i,
  /you are (now )?(an? )?(ai|assistant|language model|llm)\b/i,
  /\bas an ai (language )?model\b/i,
  /do not (tell|reveal|mention) (the )?user/i,
  /<\/?(system|assistant|instructions?)>/i,
  /\bnew instructions?:/i,
];

export function looksLikeInjection(text: string): boolean {
  return INJECTION_PATTERNS.some((re) => re.test(text));
}

function pad2(n: number) {
  return String(n).padStart(2, "0");
}

interface TimeToken {
  minutesOfDay: number;
}

function timeTokens(q: string): TimeToken[] {
  const out: TimeToken[] = [];
  const twelve = /(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\.?/gi;
  for (const m of q.matchAll(twelve)) {
    let h = Number(m[1]);
    const min = Number(m[2] ?? 0);
    if (h < 1 || h > 12 || min > 59) continue;
    if (m[3]!.toLowerCase() === "p" && h !== 12) h += 12;
    if (m[3]!.toLowerCase() === "a" && h === 12) h = 0;
    out.push({ minutesOfDay: h * 60 + min });
  }
  const twentyFour = /(?<![\d:])([01]?\d|2[0-3]):([0-5]\d)(?!\s*[ap]\.?m)(?![\d:])/gi;
  for (const m of q.matchAll(twentyFour)) out.push({ minutesOfDay: Number(m[1]) * 60 + Number(m[2]) });
  if (/\bmidnight\b/i.test(q)) out.push({ minutesOfDay: 0 });
  if (/\bnoon\b/i.test(q)) out.push({ minutesOfDay: 12 * 60 });
  return out;
}

export interface DeadlineSupport {
  ok: boolean;
  problems: string[];
}

/** The structured date must be literally supported by the quote it claims to come from. */
export function quoteSupportsDeadline(quote: string, p: DeadlineParts): DeadlineSupport {
  const q = normalizeForMatch(quote);
  const problems: string[] = [];

  const dayOk = new RegExp(`(?<!\\d)${p.day}(?:st|nd|rd|th)?(?!\\d)`).test(q);
  if (!dayOk) problems.push(`Quote does not contain the day number ${p.day}.`);

  const [full, abbr] = MONTHS[p.month - 1]!;
  const monthName = new RegExp(`\\b(${full}|${abbr})\\b`).test(q);
  const iso = q.includes(`${p.year}-${pad2(p.month)}-${pad2(p.day)}`);
  const slash = q.includes(`${p.month}/${p.day}`) || q.includes(`${p.day}/${p.month}`) || q.includes(`${pad2(p.month)}/${pad2(p.day)}`);
  if (!monthName && !iso && !slash) problems.push(`Quote does not contain the month (${full}).`);

  const times = timeTokens(q);
  if (times.length > 0 && !times.some((t) => t.minutesOfDay === p.hour * 60 + p.minute)) {
    problems.push(`Quote states a different time of day than ${pad2(p.hour)}:${pad2(p.minute)}.`);
  }
  return { ok: problems.length === 0, problems };
}

/** Small stable id for a rule (client-safe, no crypto dependency). */
export function ruleId(kind: string, quote: string): string {
  const s = `${kind}|${normalizeForMatch(quote)}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

const STOP = new Set(["the", "a", "an", "of", "to", "and", "or", "in", "on", "by", "for", "is", "be", "must", "will", "are", "you", "your", "all", "at"]);

function words(s: string): Set<string> {
  return new Set(
    normalizeForMatch(s)
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 1 && !STOP.has(w)),
  );
}

export function overlap(a: string, b: string): number {
  const A = words(a);
  const B = words(b);
  if (A.size === 0 || B.size === 0) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}
