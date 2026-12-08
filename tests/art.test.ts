import { describe, expect, it } from "vitest";
import { SPRITES, PALETTE } from "../src/art/sprites";
import { buildPaths, clamp01, fateAfter, lerp, LAYER_COUNT, plateY, progressForLayer, sectionProgress, smoothstep, stageState } from "../src/art/pure";

describe("sprites", () => {
  it("every sprite is rectangular and uses only palette characters", () => {
    for (const [name, rows] of Object.entries(SPRITES)) {
      const w = rows[0]!.length;
      for (const r of rows) {
        expect(r.length, `${name} row width`).toBe(w);
        for (const ch of r) expect(ch === "." || ch in PALETTE, `${name} char ${ch}`).toBe(true);
      }
    }
  });
  it("buildPaths covers every opaque pixel exactly once", () => {
    for (const rows of Object.values(SPRITES)) {
      const opaque = rows.join("").replace(/\./g, "").length;
      const { paths } = buildPaths(rows);
      let area = 0;
      for (const p of paths) for (const m of p.d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) area += Number(m[3]);
      expect(area).toBe(opaque);
    }
  });
});

describe("math", () => {
  it("clamps, lerps and smoothsteps", () => {
    expect(clamp01(-1)).toBe(0); expect(clamp01(2)).toBe(1);
    expect(lerp(0, 10, 0.5)).toBe(5);
    expect(smoothstep(0, 1, 0)).toBe(0); expect(smoothstep(0, 1, 1)).toBe(1);
  });
  it("stageState is monotonic and bounded", () => {
    let last = -1;
    for (let i = 0; i <= 100; i++) {
      const s = stageState(i / 100);
      expect(s.e).toBeGreaterThanOrEqual(0); expect(s.e).toBeLessThanOrEqual(1);
      expect(s.active).toBeGreaterThanOrEqual(last); last = s.active;
      expect(s.active).toBeLessThan(LAYER_COUNT);
    }
  });
  it("progressForLayer lands inside its own layer", () => {
    for (let i = 0; i < LAYER_COUNT; i++) expect(stageState(progressForLayer(i)).active).toBe(i);
  });
  it("plates are spaced further apart when exploded", () => {
    expect(plateY(1, 1) - plateY(0, 1)).toBeGreaterThan(plateY(1, 0) - plateY(0, 0));
  });
  it("sectionProgress runs 0 to 1 over the scrollable distance", () => {
    expect(sectionProgress(0, 3000, 1000)).toBe(0);
    expect(sectionProgress(-2000, 3000, 1000)).toBe(1);
    expect(sectionProgress(-1000, 3000, 1000)).toBeCloseTo(0.5);
  });
});

describe("fateAfter", () => {
  it("is deterministic per roll and never resurrects a ghost", () => {
    expect(fateAfter(1, "claim", 0.1)).toBe("ghost");
    expect(fateAfter(1, "claim", 0.9)).toBe("quoted");
    expect(fateAfter(3, "ghost", 0.5)).toBe("ghost");
  });
});
