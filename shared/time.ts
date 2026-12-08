import { DateTime } from "luxon";

export interface DeadlineParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  tz: string;
}

interface ZoneInfo {
  /** Zone used when the label is a bare abbreviation such as "PST" (literal offset). */
  fixed?: string;
  /** The region the abbreviation belongs to (follows DST). */
  region?: string;
}

// "PT" means "whatever Pacific time is on that date"; "PST" literally means UTC-8.
const ZONES: Record<string, ZoneInfo> = {
  PT: { region: "America/Los_Angeles" },
  PST: { fixed: "UTC-8", region: "America/Los_Angeles" },
  PDT: { fixed: "UTC-7", region: "America/Los_Angeles" },
  MT: { region: "America/Denver" },
  MST: { fixed: "UTC-7", region: "America/Denver" },
  MDT: { fixed: "UTC-6", region: "America/Denver" },
  CT: { region: "America/Chicago" },
  CST: { fixed: "UTC-6", region: "America/Chicago" },
  CDT: { fixed: "UTC-5", region: "America/Chicago" },
  ET: { region: "America/New_York" },
  EST: { fixed: "UTC-5", region: "America/New_York" },
  EDT: { fixed: "UTC-4", region: "America/New_York" },
  UTC: { fixed: "UTC" },
  GMT: { fixed: "UTC" },
  Z: { fixed: "UTC" },
  CET: { fixed: "UTC+1", region: "Europe/Berlin" },
  CEST: { fixed: "UTC+2", region: "Europe/Berlin" },
  BST: { fixed: "UTC+1", region: "Europe/London" },
  WAT: { fixed: "UTC+1" },
  EAT: { fixed: "UTC+3" },
  SAST: { fixed: "UTC+2" },
  JST: { fixed: "UTC+9" },
  SGT: { fixed: "UTC+8" },
  HKT: { fixed: "UTC+8" },
  AEST: { fixed: "UTC+10", region: "Australia/Sydney" },
  AEDT: { fixed: "UTC+11", region: "Australia/Sydney" },
};

// Labels that could mean several places. We refuse to guess.
const AMBIGUOUS = new Set(["IST", "CST_CN", "BST_BD", "AST", "ECT"]);

export type TzResolution =
  | { kind: "ok"; zone: string; regionZone?: string; literal: boolean }
  | { kind: "ambiguous" | "unknown"; reason: string };

export function resolveTzLabel(raw: string): TzResolution {
  const label = raw.trim();
  if (!label) return { kind: "unknown", reason: "No timezone given." };
  const up = label.toUpperCase();
  if (AMBIGUOUS.has(up)) {
    return { kind: "ambiguous", reason: `"${label}" can mean more than one timezone; refusing to guess.` };
  }
  const known = ZONES[up];
  if (known) {
    if (known.fixed && known.region) return { kind: "ok", zone: known.fixed, regionZone: known.region, literal: true };
    if (known.fixed) return { kind: "ok", zone: known.fixed, literal: true };
    return { kind: "ok", zone: known.region!, literal: false };
  }
  const off = /^(?:UTC|GMT)\s*([+-])\s*(\d{1,2})(?::?(\d{2}))?$/i.exec(label);
  if (off) {
    const sign = off[1]!;
    const h = Number(off[2]);
    const m = Number(off[3] ?? 0);
    if (h > 14 || m > 59) return { kind: "unknown", reason: `Offset "${label}" is out of range.` };
    return { kind: "ok", zone: `UTC${sign}${h}${m ? ":" + String(m).padStart(2, "0") : ""}`, literal: true };
  }
  if (label.includes("/") && DateTime.local().setZone(label).isValid) {
    return { kind: "ok", zone: label, literal: false };
  }
  return { kind: "unknown", reason: `Unrecognised timezone "${label}".` };
}

export type ResolvedDeadline =
  | { ok: true; instant: string; zone: string; warnings: string[]; alternativeInstant?: string }
  | { ok: false; reason: string };

export function resolveDeadline(p: DeadlineParts): ResolvedDeadline {
  const tz = resolveTzLabel(p.tz);
  if (tz.kind !== "ok") return { ok: false, reason: tz.reason };
  const obj = { year: p.year, month: p.month, day: p.day, hour: p.hour, minute: p.minute };
  const dt = DateTime.fromObject(obj, { zone: tz.zone });
  if (!dt.isValid) return { ok: false, reason: `Not a real date/time: ${dt.invalidExplanation ?? "invalid"}.` };

  const warnings: string[] = [];
  if (dt.hour !== p.hour || dt.minute !== p.minute || dt.day !== p.day) {
    warnings.push("That local time does not exist (daylight-saving gap); the instant was shifted.");
  }
  if (p.hour === 0 && p.minute === 0) {
    warnings.push('Midnight is ambiguous ("end of day" vs "start of day"); confirm which side of the date is meant.');
  }

  let alternativeInstant: string | undefined;
  if (tz.literal && tz.regionZone) {
    const regionDt = DateTime.fromObject(obj, { zone: tz.regionZone });
    if (regionDt.isValid && regionDt.toMillis() !== dt.toMillis()) {
      alternativeInstant = regionDt.toUTC().toISO()!;
      warnings.push(
        `"${p.tz}" is a fixed offset, but the region it names is on a different offset on that date. Read literally it is one hour off from regional time.`,
      );
    }
  }
  return { ok: true, instant: dt.toUTC().toISO()!, zone: tz.zone, warnings, alternativeInstant };
}

/** "Tue Dec 15, 08:59 UTC+1" in a viewer zone (IANA name or fixed). */
export function describeInZone(iso: string, zone: string): string {
  const dt = DateTime.fromISO(iso, { zone });
  if (!dt.isValid) return iso;
  return `${dt.toFormat("ccc LLL d, HH:mm")} UTC${dt.toFormat("Z")}`;
}

export function msUntil(iso: string, now: Date): number {
  return DateTime.fromISO(iso).toMillis() - now.getTime();
}

export function countdownLabel(ms: number): string {
  if (ms <= 0) return "closed";
  const mins = Math.floor(ms / 60000);
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export function isValidZone(zone: string): boolean {
  return DateTime.local().setZone(zone).isValid;
}
