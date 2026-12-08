// Pure helpers for the artwork. No DOM here so they can be unit-tested in node.
import { PALETTE } from "./sprites";

export interface PixelPaths {
  w: number;
  h: number;
  paths: { fill: string; d: string }[];
}

/** Turn a sprite (rows of palette characters) into one SVG path per colour, merging horizontal runs. */
export function buildPaths(rows: readonly string[]): PixelPaths {
  const byFill = new Map<string, string>();
  const w = rows.reduce((m, r) => Math.max(m, r.length), 0);
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ch = row[x]!;
      if (ch === ".") {
        x++;
        continue;
      }
      let end = x + 1;
      while (end < row.length && row[end] === ch) end++;
      const fill = PALETTE[ch];
      if (fill) byFill.set(fill, `${byFill.get(fill) ?? ""}M${x} ${y}h${end - x}v1h-${end - x}z`);
      x = end;
    }
  });
  return { w, h: rows.length, paths: [...byFill].map(([fill, d]) => ({ fill, d })) };
}

export const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smoothstep = (a: number, b: number, v: number): number => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export const LAYER_COUNT = 5;
/** Share of the scroll range spent pulling the stack apart before the layers are walked one by one. */
export const EXPLODE_END = 0.14;

export function stageState(progress: number, layers = LAYER_COUNT): { e: number; active: number } {
  const e = smoothstep(0, EXPLODE_END, progress);
  const q = clamp01((progress - EXPLODE_END) / (1 - EXPLODE_END));
  return { e, active: Math.min(layers - 1, Math.floor(q * layers)) };
}

/** Scroll progress (0..1) that lands in the middle of layer `index`. */
export function progressForLayer(index: number, layers = LAYER_COUNT): number {
  return EXPLODE_END + ((index + 0.5) / layers) * (1 - EXPLODE_END);
}

/** Vertical position of plate `i` in the 400x600 stage. e=0 is a tight stack, e=1 fully exploded. */
export function plateY(i: number, e: number, top = 124, collapsed = 24, gap = 96): number {
  return top + i * lerp(collapsed, gap, e);
}

export type Fate = "claim" | "ghost" | "quoted" | "verified" | "disputed";

/**
 * What happens to a claim as it crosses a layer. The odds are illustrative: the animation explains
 * the pipeline, it does not report data. r is a uniform random number in [0, 1).
 */
export function fateAfter(stage: number, fate: Fate, r: number): Fate {
  if (stage === 1 && fate === "claim") return r < 0.28 ? "ghost" : "quoted";
  if (stage === 3 && fate === "quoted") return r < 0.12 ? "disputed" : r < 0.72 ? "verified" : "quoted";
  return fate;
}

export const FATE_COLOR: Record<Fate, string> = {
  claim: "#ffffff",
  ghost: "#8791a5",
  quoted: "#f2b632",
  verified: "#3ddc97",
  disputed: "#ff6b5e",
};

/** Scroll progress of a tall section: 0 when its top reaches the viewport top, 1 when its bottom reaches the viewport bottom. */
export function sectionProgress(rectTop: number, rectHeight: number, viewportHeight: number): number {
  const range = rectHeight - viewportHeight;
  if (range <= 0) return 0;
  return clamp01(-rectTop / range);
}
