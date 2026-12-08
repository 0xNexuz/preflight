import { z } from "zod";

export const RULE_KINDS = [
  "deadline",
  "freeze",
  "eligibility",
  "prior_work",
  "exclusivity",
  "team_size",
  "requirement",
  "prize",
  "other",
] as const;
export type RuleKind = (typeof RULE_KINDS)[number];

export const DeadlinePartsSchema = z.object({
  year: z.number().int().min(2000).max(2100),
  month: z.number().int().min(1).max(12),
  day: z.number().int().min(1).max(31),
  hour: z.number().int().min(0).max(23),
  minute: z.number().int().min(0).max(59),
  tz: z.string().min(1).max(40),
});

export const RawRuleSchema = z.object({
  kind: z.enum(RULE_KINDS),
  claim: z.string().min(3).max(300),
  quote: z.string().min(8).max(500),
  deadline: DeadlinePartsSchema.nullish(),
});
export type RawRule = z.infer<typeof RawRuleSchema>;

export const RawExtractionSchema = z.object({
  event_name: z.string().min(1).max(120),
  rules: z.array(RawRuleSchema).max(40),
});
export type RawExtraction = z.infer<typeof RawExtractionSchema>;

/** VERIFIED: quote found AND an independent source agrees. QUOTED: quote found, single source.
 *  DISPUTED: sources or the quote contradict the structured value. UNVERIFIED: quote not in the page. */
export type Status = "VERIFIED" | "QUOTED" | "DISPUTED" | "UNVERIFIED";

export interface Rule {
  id: string;
  kind: RuleKind;
  claim: string;
  quote: string;
  status: Status;
  instant?: string; // ISO UTC, deadlines/freeze only
  zone?: string;
  alternativeInstant?: string;
  warnings: string[];
  sources: string[];
}

export interface Analysis {
  eventName: string;
  rules: Rule[];
  providers: string[];
  degraded: boolean;
  notes: string[];
}

export interface Hackathon {
  id: string;
  name: string;
  project: string | null;
  sourceUrl: string | null;
  analysis: Analysis;
  checklist: Record<string, boolean>;
}

export type Severity = "block" | "warn" | "info";
export interface Finding {
  severity: Severity;
  code: string;
  message: string;
  ruleId?: string;
}
export interface Conflict {
  severity: Severity;
  code: string;
  message: string;
  hackathonIds: string[];
}
