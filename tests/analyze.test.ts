import { describe, expect, it, vi } from "vitest";
import type { Analysis } from "../shared/schema";
import { analyzeText, contentHash, type AnalyzeDeps } from "../netlify/lib/analyze";
import { DEFAULT_PRICE_A, DEFAULT_PRICE_B, estimateMicro, monthKey, type BudgetStore } from "../netlify/lib/budget";
import { lenientParse, MAX_OUTPUT_TOKENS, type Extractor } from "../netlify/lib/extract";
import { SAMPLE_PAGE, goodExtraction } from "./fixtures/sample";

class MemBudget implements BudgetStore {
  spentMicro = 0;
  async reserve(_m: string, micro: number, cap: number) {
    if (micro > cap || this.spentMicro + micro > cap) return false;
    this.spentMicro += micro;
    return true;
  }
  async settle(_m: string, reserved: number, actual: number) {
    this.spentMicro = Math.max(0, this.spentMicro - reserved + actual);
  }
  async spent() {
    return this.spentMicro;
  }
}

const ok = (provider: string): Extractor => vi.fn(async () => ({ provider, data: goodExtraction(), usage: { in: 800, out: 400 }, dropped: 0 }));

function setup(over: Partial<AnalyzeDeps> = {}) {
  const budget = new MemBudget();
  const cache = new Map<string, Analysis>();
  const deps: AnalyzeDeps = {
    now: () => new Date("2026-12-09T10:00:00Z"),
    budget,
    capMicro: 800_000,
    getCache: async (h, pv) => cache.get(`${h}:${pv}`) ?? null,
    putCache: async (h, pv, a) => void cache.set(`${h}:${pv}`, a),
    primary: { run: ok("model-a"), price: DEFAULT_PRICE_A },
    secondary: { run: ok("model-b"), price: DEFAULT_PRICE_B },
    ...over,
  };
  return { deps, budget, cache };
}

describe("analyzeText orchestration", () => {
  it("second analysis of the same page is a cache hit and costs nothing", async () => {
    const { deps, budget } = setup();
    const first = await analyzeText(SAMPLE_PAGE, deps);
    const spentAfterFirst = budget.spentMicro;
    const second = await analyzeText(SAMPLE_PAGE + "   \n", deps); // whitespace-only difference
    expect(first.cached).toBe(false);
    expect(second.cached).toBe(true);
    expect(budget.spentMicro).toBe(spentAfterFirst);
    expect(deps.primary!.run).toHaveBeenCalledTimes(1);
  });

  it("settles spend to the real token usage, far below the reservation", async () => {
    const { deps, budget } = setup();
    await analyzeText(SAMPLE_PAGE, deps);
    const real = Math.ceil(800 * DEFAULT_PRICE_A.in + 400 * DEFAULT_PRICE_A.out) + Math.ceil(800 * DEFAULT_PRICE_B.in + 400 * DEFAULT_PRICE_B.out);
    expect(budget.spentMicro).toBe(real);
  });

  it("ATTACK: budget exhausted -> no model is called and the result is the labelled regex fallback", async () => {
    const { deps, cache } = setup({ capMicro: 100 });
    const r = await analyzeText(SAMPLE_PAGE, deps);
    expect(deps.primary!.run).not.toHaveBeenCalled();
    expect(deps.secondary!.run).not.toHaveBeenCalled();
    expect(r.analysis.notes.join(" ")).toMatch(/budget guard/);
    expect(r.pv).toBe("p1-regex");
    expect(r.analysis.rules.every((x) => x.sources.includes("pattern-scan"))).toBe(true);
    expect([...cache.keys()].some((k) => k.endsWith(":p1"))).toBe(false); // must not shadow a later real extraction
  });

  it("ATTACK: concurrent calls can never push spend over the cap", async () => {
    const cap = estimateMicro(SAMPLE_PAGE.length, MAX_OUTPUT_TOKENS, DEFAULT_PRICE_A) + 1000; // room for one reservation only
    const { deps, budget } = setup({ capMicro: cap });
    const r = await analyzeText(SAMPLE_PAGE, deps);
    expect(budget.spentMicro).toBeLessThanOrEqual(cap);
    expect(r.analysis.degraded).toBe(true); // verifier was refused
    expect(r.analysis.notes.join(" ")).toMatch(/Verifier model skipped/);
  });

  it("a failing model releases its reservation and the page still gets a (degraded) answer", async () => {
    const boom: Extractor = async () => {
      throw new Error("429 rate limited");
    };
    const { deps, budget } = setup({ primary: { run: boom, price: DEFAULT_PRICE_A }, secondary: undefined });
    const r = await analyzeText(SAMPLE_PAGE, deps);
    expect(budget.spentMicro).toBe(0);
    expect(r.analysis.notes.join(" ")).toMatch(/unavailable/);
    expect(r.analysis.rules.length).toBeGreaterThan(0);
  });

  it("a hung model is aborted by the timeout", async () => {
    const hang: Extractor = (_t, signal) => new Promise((_res, rej) => signal?.addEventListener("abort", () => rej(Object.assign(new Error("aborted"), { name: "AbortError" }))));
    const { deps } = setup({ primary: { run: hang, price: DEFAULT_PRICE_A }, secondary: undefined, timeoutMs: 20 });
    const r = await analyzeText(SAMPLE_PAGE, deps);
    expect(r.analysis.notes.join(" ")).toMatch(/timed out/);
  });

  it("only the first 60k characters reach a model, and the user is told", async () => {
    const run = vi.fn(async (text: string) => ({ provider: "model-a", data: goodExtraction(), usage: { in: 1, out: 1 }, dropped: 0, len: text.length }));
    const { deps } = setup({ primary: { run: run as Extractor, price: DEFAULT_PRICE_A }, secondary: undefined });
    const r = await analyzeText(SAMPLE_PAGE + "\n" + "filler ".repeat(20_000), deps);
    expect(run.mock.calls[0]![0].length).toBe(60_000);
    expect(r.analysis.notes.join(" ")).toMatch(/only the first 60,000/);
  });
});

describe("helpers", () => {
  it("content hash ignores whitespace and case noise but not content", () => {
    expect(contentHash("Due  Dec 14\n")).toBe(contentHash("due dec 14"));
    expect(contentHash("Due Dec 14")).not.toBe(contentHash("Due Dec 15"));
  });
  it("month keys roll over", () => {
    expect(monthKey(new Date("2026-12-31T23:59:59Z"))).toBe("2026-12");
    expect(monthKey(new Date("2027-01-01T00:00:00Z"))).toBe("2027-01");
  });
  it("lenient parse keeps valid rules and counts malformed ones", () => {
    const { data, dropped } = lenientParse({ event_name: " X ", rules: [goodExtraction().rules[0], { kind: "nonsense", claim: "x", quote: "y" }, "garbage", null] });
    expect(data.rules).toHaveLength(1);
    expect(dropped).toBe(3);
    expect(data.event_name).toBe("X");
    expect(lenientParse(null).data.rules).toEqual([]);
  });
});
