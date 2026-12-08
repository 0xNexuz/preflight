import { anthropicExtractor, openaiExtractor } from "./extract";
import { DEFAULT_PRICE_A, DEFAULT_PRICE_B, capMicroFromEnv, type Price } from "./budget";
import type { AnalyzeDeps } from "./analyze";
import { budgetStore, getCachedAnalysis, putCachedAnalysis } from "./store";

function price(prefix: string, fallback: Price): Price {
  const i = Number(process.env[`${prefix}_IN_PER_MTOK`]);
  const o = Number(process.env[`${prefix}_OUT_PER_MTOK`]);
  return { in: Number.isFinite(i) && i > 0 ? i : fallback.in, out: Number.isFinite(o) && o > 0 ? o : fallback.out };
}

/** Real dependencies. A model slot exists only if the Gateway injected its key, so local runs degrade cleanly. */
export function buildAnalyzeDeps(): AnalyzeDeps {
  return {
    now: () => new Date(),
    budget: budgetStore,
    capMicro: capMicroFromEnv(),
    getCache: getCachedAnalysis,
    putCache: (hash, pv, a) => putCachedAnalysis(hash, pv, null, a),
    primary: process.env.ANTHROPIC_API_KEY ? { run: anthropicExtractor, price: price("PRICE_A", DEFAULT_PRICE_A) } : undefined,
    secondary: process.env.OPENAI_API_KEY ? { run: openaiExtractor, price: price("PRICE_B", DEFAULT_PRICE_B) } : undefined,
  };
}
