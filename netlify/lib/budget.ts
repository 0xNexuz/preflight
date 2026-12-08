export interface Price {
  /** USD per million tokens. Deliberately conservative; override with env if you verify real prices. */
  in: number;
  out: number;
}

export const DEFAULT_PRICE_A: Price = { in: 3, out: 15 };
export const DEFAULT_PRICE_B: Price = { in: 1.5, out: 6 };

/** micro-USD = tokens x (USD per million tokens). */
export function estimateMicro(inputChars: number, maxOutputTokens: number, p: Price): number {
  const inTokens = Math.ceil(inputChars / 3); // 3 chars/token over-estimates English
  return Math.ceil(inTokens * p.in + maxOutputTokens * p.out);
}

export function actualMicro(inTokens: number, outTokens: number, p: Price): number {
  return Math.ceil(inTokens * p.in + outTokens * p.out);
}

export function monthKey(d: Date): string {
  return d.toISOString().slice(0, 7);
}
export function dayKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export interface BudgetStore {
  /** Atomically add `micro` to the month's spend if it stays within `capMicro`. */
  reserve(month: string, micro: number, capMicro: number): Promise<boolean>;
  settle(month: string, reserved: number, actual: number): Promise<void>;
  spent(month: string): Promise<number>;
}

const DEFAULT_CAP_USD = 0.25;
export function capMicroFromEnv(): number {
  // Default $0.25 (about 45 Netlify credits at 180 credits per $1). The Free plan has 300 credits a month in total, shared
  // with production deploys (15 each) and database compute (10 per unit), and a paused Free site cannot buy credits.
  const usd = Number(process.env.AI_MONTHLY_BUDGET_USD ?? DEFAULT_CAP_USD);
  return Math.round((Number.isFinite(usd) && usd > 0 ? usd : DEFAULT_CAP_USD) * 1_000_000);
}
