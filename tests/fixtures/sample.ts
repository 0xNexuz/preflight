import type { RawExtraction } from "../../shared/schema";

// Test-only text. It is NOT the official Netlify page.
export const SAMPLE_PAGE = `Netlify Unwrapped - Week 2 (test fixture)
Theme: Work tools or year in review.
Submissions close Monday, December 14, 2026 at 11:59 PM PT.
Your project must be a live Netlify site, kept live and free to use.
No new production deploys after you submit until winners are announced.
Your entry must use at least one featured primitive: Netlify AI Gateway or Netlify Database.
Projects must not have been submitted to other hackathons.`;

export const DEADLINE_QUOTE = "Submissions close Monday, December 14, 2026 at 11:59 PM PT.";

export const goodExtraction = (overrides: Partial<RawExtraction> = {}): RawExtraction => ({
  event_name: "Netlify Unwrapped Week 2",
  rules: [
    { kind: "deadline", claim: "Submissions close Dec 14", quote: DEADLINE_QUOTE, deadline: { year: 2026, month: 12, day: 14, hour: 23, minute: 59, tz: "PT" } },
    { kind: "requirement", claim: "Must be a live Netlify site", quote: "Your project must be a live Netlify site, kept live and free to use." },
    { kind: "freeze", claim: "No new production deploys after submitting", quote: "No new production deploys after you submit until winners are announced.", deadline: null },
    { kind: "exclusivity", claim: "No double submissions", quote: "Projects must not have been submitted to other hackathons." },
  ],
  ...overrides,
});
