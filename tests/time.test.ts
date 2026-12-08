import { describe, expect, it } from "vitest";
import { countdownLabel, describeInZone, resolveDeadline, resolveTzLabel } from "../shared/time";

const base = { year: 2026, month: 12, day: 14, hour: 23, minute: 59 };

describe("deadline math", () => {
  it("GOLDEN: Dec 14 2026 11:59pm PT is Dec 15 07:59 UTC and 08:59 in Lagos", () => {
    const r = resolveDeadline({ ...base, tz: "PT" });
    expect(r.ok && r.instant).toBe("2026-12-15T07:59:00.000Z");
    expect(describeInZone("2026-12-15T07:59:00.000Z", "Africa/Lagos")).toBe("Tue Dec 15, 08:59 UTC+1");
  });

  it("PT follows daylight saving: July is UTC-7", () => {
    const r = resolveDeadline({ ...base, month: 7, day: 14, tz: "PT" });
    expect(r.ok && r.instant).toBe("2026-07-15T06:59:00.000Z");
  });

  it("literal PST in July is one hour off regional time and says so", () => {
    const r = resolveDeadline({ ...base, month: 7, day: 14, tz: "PST" });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.instant).toBe("2026-07-15T07:59:00.000Z");
      expect(r.alternativeInstant).toBe("2026-07-15T06:59:00.000Z");
      expect(r.warnings.join(" ")).toMatch(/fixed offset/);
    }
  });

  it("refuses ambiguous abbreviations instead of guessing", () => {
    expect(resolveTzLabel("IST").kind).toBe("ambiguous");
    expect(resolveDeadline({ ...base, tz: "IST" }).ok).toBe(false);
    expect(resolveTzLabel("banana").kind).toBe("unknown");
  });

  it("parses UTC offsets including half hours", () => {
    const r = resolveDeadline({ ...base, tz: "UTC+5:30" });
    expect(r.ok && r.instant).toBe("2026-12-14T18:29:00.000Z");
    expect(resolveTzLabel("UTC+15").kind).toBe("unknown");
  });

  it("rejects dates that do not exist", () => {
    expect(resolveDeadline({ ...base, month: 2, day: 30, tz: "UTC" }).ok).toBe(false);
  });

  it("flags a local time that falls in a DST gap", () => {
    const r = resolveDeadline({ year: 2026, month: 3, day: 8, hour: 2, minute: 30, tz: "ET" });
    expect(r.ok && r.warnings.join(" ")).toMatch(/does not exist/);
  });

  it("flags midnight as ambiguous", () => {
    const r = resolveDeadline({ ...base, day: 15, hour: 0, minute: 0, tz: "UTC" });
    expect(r.ok && r.warnings.join(" ")).toMatch(/Midnight/);
  });

  it("formats countdowns", () => {
    expect(countdownLabel(0)).toBe("closed");
    expect(countdownLabel(90 * 60e3)).toBe("1h 30m");
    expect(countdownLabel(50 * 3600e3)).toBe("2d 2h");
  });
});
