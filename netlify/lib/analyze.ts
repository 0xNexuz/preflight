import type { Analysis } from "../../shared/schema";
import { mergeAnalyses } from "../../shared/merge";
import { normalizeForMatch } from "../../shared/verify";
import { actualMicro, estimateMicro, monthKey, type BudgetStore, type Price } from "./budget";
import { MAX_OUTPUT_TOKENS, MAX_PAGE_CHARS, PROMPT_VERSION, type Extraction, type Extractor } from "./extract";
import { createHash } from "node:crypto";

export interface AnalyzeDeps {
  now: () => Date;
  budget: BudgetStore;
  capMicro: number;
  getCache: (hash: string, pv: string) => Promise<Analysis | null>;
  putCache: (hash: string, pv: string, a: Analysis) => Promise<void>;
  primary?: { run: Extractor; price: Price };
  secondary?: { run: Extractor; price: Price };
  timeoutMs?: number;
}

export interface AnalyzeResult {
  analysis: Analysis;
  hash: string;
  /** Prompt version the analysis is stored under. A regex-only fallback uses a separate key. */
  pv: string;
  cached: boolean;
}

export function contentHash(text: string): string {
  return createHash("sha256").update(normalizeForMatch(text)).digest("hex");
}

async function guarded(
  slot: { run: Extractor; price: Price } | undefined,
  label: string,
  text: string,
  deps: AnalyzeDeps,
  notes: string[],
): Promise<Extraction | null> {
  if (!slot) {
    notes.push(`${label} model is not configured.`);
    return null;
  }
  const month = monthKey(deps.now());
  const reserved = estimateMicro(text.length, MAX_OUTPUT_TOKENS, slot.price);
  if (!(await deps.budget.reserve(month, reserved, deps.capMicro))) {
    notes.push(`${label} model skipped: the monthly AI budget guard refused the call.`);
    return null;
  }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), deps.timeoutMs ?? 22_000);
  try {
    const out = await slot.run(text, ctl.signal);
    await deps.budget.settle(month, reserved, actualMicro(out.usage.in, out.usage.out, slot.price));
    if (out.dropped > 0) notes.push(`${out.provider}: ${out.dropped} malformed rule${out.dropped === 1 ? "" : "s"} were discarded.`);
    return out;
  } catch (e) {
    await deps.budget.settle(month, reserved, 0).catch(() => {});
    notes.push(`${label} model unavailable (${(e as Error).name === "AbortError" ? "timed out" : "request failed"}).`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function analyzeText(rawText: string, deps: AnalyzeDeps): Promise<AnalyzeResult> {
  const hash = contentHash(rawText);
  const hit = await deps.getCache(hash, PROMPT_VERSION);
  if (hit) return { analysis: hit, hash, pv: PROMPT_VERSION, cached: true };

  const notes: string[] = [];
  let text = rawText;
  if (text.length > MAX_PAGE_CHARS) {
    text = text.slice(0, MAX_PAGE_CHARS);
    notes.push(`The page is long; only the first ${MAX_PAGE_CHARS.toLocaleString("en-US")} characters were analysed.`);
  }

  const [a, b] = await Promise.all([guarded(deps.primary, "Primary", text, deps, notes), guarded(deps.secondary, "Verifier", text, deps, notes)]);
  const analysis = mergeAnalyses({
    sourceText: text,
    primary: a ? { provider: a.provider, data: a.data } : null,
    secondary: b ? { provider: b.provider, data: b.data } : null,
    defaultYear: deps.now().getUTCFullYear(),
    notes,
  });
  // A regex-only fallback is stored under its own key so it can never shadow a later real extraction.
  const pv = a || b ? PROMPT_VERSION : `${PROMPT_VERSION}-regex`;
  await deps.putCache(hash, pv, analysis);
  return { analysis, hash, pv, cached: false };
}
