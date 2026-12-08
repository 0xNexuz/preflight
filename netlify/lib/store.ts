import { createHash, randomBytes } from "node:crypto";
import { getDatabase } from "@netlify/database";
import type { Analysis, Hackathon } from "../../shared/schema";
import type { BudgetStore } from "./budget";

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const newToken = () => randomBytes(32).toString("base64url");
export const newId = (bytes = 9) => randomBytes(bytes).toString("base64url");

let client: ReturnType<typeof getDatabase> | undefined;
const db = () => (client ??= getDatabase()); // one client per warm function instance
/** Close the pool (tests, shutdown). */
export async function closeDb(): Promise<void> {
  const c = client;
  client = undefined;
  await c?.pool.end();
}

export const budgetStore: BudgetStore = {
  async reserve(month, micro, cap) {
    if (micro > cap) return false;
    const rows = await db().sql<{ spent_micro: string }>`
      INSERT INTO ai_budget (month_key, spent_micro) VALUES (${month}, ${micro})
      ON CONFLICT (month_key) DO UPDATE SET spent_micro = ai_budget.spent_micro + ${micro}
      WHERE ai_budget.spent_micro + ${micro} <= ${cap}
      RETURNING spent_micro`;
    return rows.length > 0;
  },
  async settle(month, reserved, actual) {
    await db().sql`UPDATE ai_budget SET spent_micro = GREATEST(0, spent_micro - ${reserved} + ${actual}) WHERE month_key = ${month}`;
  },
  async spent(month) {
    const rows = await db().sql<{ spent_micro: string }>`SELECT spent_micro FROM ai_budget WHERE month_key = ${month}`;
    return rows[0] ? Number(rows[0].spent_micro) : 0;
  },
};

/** Returns true if the counter was incremented and is still within `limit`. */
export async function hitLimit(key: string, day: string, limit: number): Promise<boolean> {
  const rows = await db().sql`
    INSERT INTO rate_limits (workspace_id, day_key, analyses) VALUES (${key}, ${day}, 1)
    ON CONFLICT (workspace_id, day_key) DO UPDATE SET analyses = rate_limits.analyses + 1
    WHERE rate_limits.analyses < ${limit}
    RETURNING analyses`;
  return rows.length > 0;
}

export async function createWorkspace(): Promise<{ id: string; token: string }> {
  const id = newId(9);
  const token = newToken();
  await db().sql`INSERT INTO workspaces (id, token_hash) VALUES (${id}, ${sha256(token)})`;
  return { id, token };
}

export async function workspaceFromToken(token: string): Promise<{ id: string; display_tz: string } | null> {
  if (token.length < 20 || token.length > 100) return null;
  const rows = await db().sql<{ id: string; display_tz: string }>`
    UPDATE workspaces SET last_seen_at = NOW() WHERE token_hash = ${sha256(token)} RETURNING id, display_tz`;
  return rows[0] ?? null;
}

export async function getCachedAnalysis(hash: string, pv: string): Promise<Analysis | null> {
  const rows = await db().sql<{ result: Analysis }>`SELECT result FROM extractions WHERE content_hash = ${hash} AND prompt_version = ${pv}`;
  return rows[0]?.result ?? null;
}

export async function putCachedAnalysis(hash: string, pv: string, url: string | null, a: Analysis): Promise<void> {
  await db().sql`
    INSERT INTO extractions (content_hash, prompt_version, source_url, event_name, result, providers)
    VALUES (${hash}, ${pv}, ${url}, ${a.eventName}, ${JSON.stringify(a)}::jsonb, ${a.providers.join(",")})
    ON CONFLICT (content_hash, prompt_version) DO NOTHING`;
}

interface HackRow {
  id: string;
  name: string;
  project: string | null;
  source_url: string | null;
  checklist: Record<string, boolean>;
  notes: string[] | null;
  result: Analysis;
}

export async function listHackathons(workspaceId: string): Promise<Hackathon[]> {
  const rows = await db().sql<HackRow>`
    SELECT h.id, h.name, h.project, h.source_url, h.checklist, h.notes, e.result
    FROM hackathons h JOIN extractions e ON e.content_hash = h.content_hash AND e.prompt_version = h.prompt_version
    WHERE h.workspace_id = ${workspaceId} ORDER BY h.created_at DESC`;
  return rows.map((r) => ({ id: r.id, name: r.name, project: r.project, sourceUrl: r.source_url, analysis: r.notes?.length ? { ...r.result, notes: [...r.result.notes, ...r.notes] } : r.result, checklist: r.checklist ?? {} }));
}

export async function countHackathons(workspaceId: string): Promise<number> {
  const rows = await db().sql<{ n: string }>`SELECT COUNT(*)::text AS n FROM hackathons WHERE workspace_id = ${workspaceId}`;
  return Number(rows[0]?.n ?? 0);
}

export async function insertHackathon(h: { id: string; workspaceId: string; name: string; project: string | null; sourceUrl: string | null; hash: string; pv: string; notes?: string[] }): Promise<void> {
  await db().sql`
    INSERT INTO hackathons (id, workspace_id, name, project, source_url, content_hash, prompt_version, notes)
    VALUES (${h.id}, ${h.workspaceId}, ${h.name}, ${h.project}, ${h.sourceUrl}, ${h.hash}, ${h.pv}, ${JSON.stringify(h.notes ?? [])}::jsonb)`;
  await db().sql`INSERT INTO snapshots (hackathon_id, content_hash) VALUES (${h.id}, ${h.hash})`;
}

export async function updateHackathon(workspaceId: string, id: string, patch: { checklist?: Record<string, boolean>; project?: string | null; name?: string }): Promise<boolean> {
  const rows = await db().sql<{ id: string }>`
    UPDATE hackathons SET
      checklist = COALESCE(${patch.checklist ? JSON.stringify(patch.checklist) : null}::jsonb, checklist),
      project   = CASE WHEN ${patch.project !== undefined} THEN ${patch.project ?? null} ELSE project END,
      name      = COALESCE(${patch.name ?? null}, name)
    WHERE id = ${id} AND workspace_id = ${workspaceId} RETURNING id`;
  return rows.length > 0;
}

export async function deleteHackathon(workspaceId: string, id: string): Promise<boolean> {
  const rows = await db().sql<{ id: string }>`DELETE FROM hackathons WHERE id = ${id} AND workspace_id = ${workspaceId} RETURNING id`;
  return rows.length > 0;
}

export async function setDisplayTz(workspaceId: string, tz: string): Promise<void> {
  await db().sql`UPDATE workspaces SET display_tz = ${tz} WHERE id = ${workspaceId}`;
}

export async function listChanges(workspaceId: string): Promise<{ id: string; hackathonId: string; name: string; summary: unknown; seen: boolean; detectedAt: string }[]> {
  const rows = await db().sql<{ id: string; hackathon_id: string; name: string; summary: unknown; seen: boolean; detected_at: Date }>`
    SELECT c.id::text AS id, c.hackathon_id, h.name, c.summary, c.seen, c.detected_at
    FROM changes c JOIN hackathons h ON h.id = c.hackathon_id
    WHERE h.workspace_id = ${workspaceId} ORDER BY c.detected_at DESC LIMIT 20`;
  return rows.map((r) => ({ id: r.id, hackathonId: r.hackathon_id, name: r.name, summary: r.summary, seen: r.seen, detectedAt: new Date(r.detected_at).toISOString() }));
}

export async function markChangesSeen(workspaceId: string): Promise<void> {
  await db().sql`UPDATE changes SET seen = TRUE WHERE hackathon_id IN (SELECT id FROM hackathons WHERE workspace_id = ${workspaceId})`;
}

export async function watchTargets(limit: number): Promise<{ id: string; source_url: string; content_hash: string; prompt_version: string }[]> {
  return db().sql<{ id: string; source_url: string; content_hash: string; prompt_version: string }>`
    SELECT id, source_url, content_hash, prompt_version FROM hackathons
    WHERE source_url IS NOT NULL ORDER BY created_at DESC LIMIT ${limit}`;
}

export async function applyWatchResult(hackathonId: string, hash: string, pv: string, summary: unknown | null): Promise<void> {
  await db().sql`UPDATE hackathons SET content_hash = ${hash}, prompt_version = ${pv} WHERE id = ${hackathonId}`;
  await db().sql`INSERT INTO snapshots (hackathon_id, content_hash) VALUES (${hackathonId}, ${hash})`;
  if (summary) await db().sql`INSERT INTO changes (hackathon_id, summary) VALUES (${hackathonId}, ${JSON.stringify(summary)}::jsonb)`;
}
