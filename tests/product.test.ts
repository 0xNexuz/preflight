import { describe, expect, it } from "vitest";
import { findConflicts } from "../shared/conflicts";
import { diffRules } from "../shared/diff";
import { lintHackathon } from "../shared/lint";
import { mergeAnalyses } from "../shared/merge";
import type { Hackathon, RawExtraction } from "../shared/schema";
import { SAMPLE_PAGE, goodExtraction } from "./fixtures/sample";

const NOW = new Date("2026-12-14T12:00:00Z");
const analysis = (text: string, d: RawExtraction) => mergeAnalyses({ sourceText: text, primary: { provider: "a", data: d }, secondary: { provider: "b", data: d }, defaultYear: 2026 });
const hack = (id: string, name: string, project: string | null, text: string, d: RawExtraction): Hackathon => ({ id, name, project, sourceUrl: null, analysis: analysis(text, d), checklist: {} });

const OTHER = `Fictional Hack B rules. Final submissions are due December 15, 2026 at 6:00 AM UTC.
Reusing code written before the event is not allowed for the judged build.`;
const otherExtraction: RawExtraction = {
  event_name: "Fictional Hack B",
  rules: [
    { kind: "deadline", claim: "Due Dec 15 06:00 UTC", quote: "Final submissions are due December 15, 2026 at 6:00 AM UTC.", deadline: { year: 2026, month: 12, day: 15, hour: 6, minute: 0, tz: "UTC" } },
    { kind: "prior_work", claim: "No prior work", quote: "Reusing code written before the event is not allowed for the judged build." },
  ],
};

describe("lint", () => {
  it("blocks when under 12h and requirements are unconfirmed; clears when confirmed", () => {
    const h = hack("1", "Netlify", "preflight", SAMPLE_PAGE, goodExtraction());
    const f = lintHackathon(h, new Date("2026-12-15T00:00:00Z")); // ~8h before close
    expect(f.some((x) => x.code === "DEADLINE_12H" && x.severity === "block")).toBe(true);
    const req = h.analysis.rules.find((r) => r.kind === "requirement")!;
    expect(f.find((x) => x.code === "REQUIREMENT_UNCONFIRMED")?.severity).toBe("block");
    const done = lintHackathon({ ...h, checklist: { [req.id]: true } }, new Date("2026-12-15T00:00:00Z"));
    expect(done.some((x) => x.code === "REQUIREMENT_UNCONFIRMED")).toBe(false);
  });
  it("reports a passed deadline and an explicit freeze", () => {
    const h = hack("1", "Netlify", null, SAMPLE_PAGE, goodExtraction());
    const f = lintHackathon(h, new Date("2026-12-16T00:00:00Z"));
    expect(f.some((x) => x.code === "DEADLINE_PASSED")).toBe(true);
    expect(f.some((x) => x.code === "FREEZE")).toBe(true);
  });
  it("warns when no deadline is verified", () => {
    const h = hack("1", "x", null, "Some page with no dates at all, just words about building cool things for everybody.", { event_name: "x", rules: [] });
    expect(lintHackathon(h, NOW).some((x) => x.code === "NO_DEADLINE")).toBe(true);
  });
});

describe("cross-hackathon conflicts", () => {
  const a = hack("a", "Netlify Unwrapped", "Preflight", SAMPLE_PAGE, goodExtraction());
  const b = hack("b", "Fictional Hack B", "preflight", OTHER, otherExtraction);

  it("detects exclusivity, prior-work and deadline crunch; no freeze clash when the other event closes first", () => {
    const codes = findConflicts([a, b], new Date("2026-12-10T00:00:00Z")).map((c) => c.code);
    expect(codes).toEqual(expect.arrayContaining(["EXCLUSIVITY", "PRIOR_WORK", "DEADLINE_CRUNCH"]));
    expect(codes).not.toContain("FREEZE_CLASH");
  });
  it("detects a freeze clash when the other event closes after the freeze starts", () => {
    const text = OTHER.replace("December 15, 2026 at 6:00 AM UTC", "December 16, 2026 at 6:00 AM UTC");
    const later: RawExtraction = { ...otherExtraction, rules: [...otherExtraction.rules] };
    later.rules[0] = { ...later.rules[0]!, quote: "Final submissions are due December 16, 2026 at 6:00 AM UTC.", deadline: { year: 2026, month: 12, day: 16, hour: 6, minute: 0, tz: "UTC" } };
    const c = hack("c", "Fictional Hack C", "preflight", text, later);
    const clash = findConflicts([a, c], new Date("2026-12-10T00:00:00Z")).find((x) => x.code === "FREEZE_CLASH");
    expect(clash?.hackathonIds).toEqual(["a", "c"]);
  });
  it("different projects: no project-level conflicts, crunch still reported", () => {
    const c = hack("c", "Fictional Hack B", "other-project", OTHER, otherExtraction);
    const codes = findConflicts([a, c], new Date("2026-12-10T00:00:00Z")).map((x) => x.code);
    expect(codes).toEqual(["DEADLINE_CRUNCH"]);
  });
  it("ATTACK: unverified and disputed rules never create conflicts", () => {
    const fake = goodExtraction();
    fake.rules = [{ kind: "exclusivity", claim: "x", quote: "Entries may never appear in any other contest anywhere." }];
    const weak = hack("w", "Weak", "preflight", SAMPLE_PAGE, fake);
    expect(weak.analysis.rules[0]!.status).toBe("UNVERIFIED");
    expect(findConflicts([weak, b], NOW).some((c) => c.code === "EXCLUSIVITY")).toBe(false);
  });
});

describe("rule diff", () => {
  const v1 = analysis(SAMPLE_PAGE, goodExtraction()).rules;
  it("reports a moved deadline", () => {
    const text2 = SAMPLE_PAGE.replace("December 14, 2026 at 11:59 PM PT", "December 17, 2026 at 11:59 PM PT");
    const d2 = goodExtraction();
    d2.rules[0]!.quote = "Submissions close Monday, December 17, 2026 at 11:59 PM PT.";
    d2.rules[0]!.deadline = { year: 2026, month: 12, day: 17, hour: 23, minute: 59, tz: "PT" };
    const v2 = analysis(text2.replace("Monday, December 17", "Monday, December 17"), d2).rules;
    const ch = diffRules(v1, v2);
    expect(ch.filter((c) => c.type === "deadline_changed")).toHaveLength(1);
    expect(ch.find((c) => c.type === "deadline_changed")!.before!.instant).toBe("2026-12-15T07:59:00.000Z");
  });
  it("reports nothing when nothing changed", () => {
    expect(diffRules(v1, analysis(SAMPLE_PAGE, goodExtraction()).rules)).toEqual([]);
  });
});
