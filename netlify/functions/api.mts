import type { Config, Context } from "@netlify/functions";
import { z } from "zod";
import { PROMPT_VERSION } from "../lib/extract";
import { analyzeText } from "../lib/analyze";
import { dayKey, monthKey, capMicroFromEnv } from "../lib/budget";
import { buildAnalyzeDeps } from "../lib/deps";
import { HttpError, bearer, fail, json, readJson } from "../lib/http";
import { FetchPolicyError, assertSafeUrl, safeFetchText } from "../lib/safe-fetch";
import { isValidZone } from "../../shared/time";
import {
  budgetStore, countHackathons, createWorkspace, deleteHackathon, hitLimit, insertHackathon, listChanges, listHackathons,
  markChangesSeen, newId, setDisplayTz, sha256, updateHackathon, workspaceFromToken,
} from "../lib/store";

const MAX_HACKATHONS = 15;
const ANALYSES_PER_DAY = 20;
const WORKSPACES_PER_IP_PER_DAY = 5;

const AnalyzeBody = z
  .object({
    url: z.string().trim().max(500).optional(),
    text: z.string().max(200_000).optional(),
    name: z.string().trim().max(100).optional(),
    project: z.string().trim().max(80).optional(),
  })
  .refine((b) => !!b.url !== !!b.text, { message: "Provide exactly one of url or text." });

const PatchBody = z.object({
  checklist: z.record(z.string().max(20), z.boolean()).refine((c) => Object.keys(c).length <= 60).optional(),
  project: z.string().trim().max(80).nullable().optional(),
  name: z.string().trim().min(1).max(100).optional(),
});

const SettingsBody = z.object({ displayTz: z.string().max(60) });

async function auth(req: Request) {
  const token = bearer(req);
  if (!token) throw new HttpError(401, "unauthorized", req.headers.get("authorization") ? "Malformed workspace token." : "Missing workspace token.");
  const ws = await workspaceFromToken(token);
  if (!ws) throw new HttpError(401, "unauthorized", "Unknown workspace token.");
  return ws;
}

async function state(ws: { id: string; display_tz: string }) {
  const [hackathons, changes, spent] = await Promise.all([listHackathons(ws.id), listChanges(ws.id), budgetStore.spent(monthKey(new Date()))]);
  const cap = capMicroFromEnv();
  const deps = buildAnalyzeDeps();
  return {
    workspace: { id: ws.id, displayTz: ws.display_tz },
    hackathons,
    changes,
    ai: { configured: !!deps.primary, verifier: !!deps.secondary, budgetUsedPct: Math.min(100, Math.round((spent / cap) * 100)) },
  };
}

export default async (req: Request, context: Context): Promise<Response> => {
  try {
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, "");
    const m = req.method;

    if (m === "POST" && path === "/api/workspace") {
      const ipKey = `ip:${sha256(context.ip ?? "unknown").slice(0, 24)}`;
      if (!(await hitLimit(ipKey, dayKey(new Date()), WORKSPACES_PER_IP_PER_DAY))) return fail(429, "rate_limited", "Too many workspaces created from this network today.");
      const w = await createWorkspace();
      return json({ token: w.token, workspaceId: w.id }, 201);
    }

    const ws = await auth(req);

    if (m === "GET" && path === "/api/state") return json(await state(ws));

    if (m === "PUT" && path === "/api/settings") {
      const body = SettingsBody.parse(await readJson(req));
      if (!isValidZone(body.displayTz)) throw new HttpError(400, "bad_zone", "Unknown timezone.");
      await setDisplayTz(ws.id, body.displayTz);
      return json({ ok: true });
    }

    if (m === "POST" && path === "/api/changes/seen") {
      await markChangesSeen(ws.id);
      return json({ ok: true });
    }

    if (m === "POST" && path === "/api/analyze") {
      const body = AnalyzeBody.parse(await readJson(req, 260_000));
      if ((await countHackathons(ws.id)) >= MAX_HACKATHONS) throw new HttpError(409, "limit", `A workspace can track up to ${MAX_HACKATHONS} events.`);
      if (!(await hitLimit(ws.id, dayKey(new Date()), ANALYSES_PER_DAY))) throw new HttpError(429, "rate_limited", "Daily analysis limit reached for this workspace.");

      let text = body.text ?? "";
      let sourceUrl: string | null = null;
      const notes: string[] = [];
      if (body.url) {
        sourceUrl = assertSafeUrl(body.url).toString();
        const page = await safeFetchText(sourceUrl);
        text = page.text;
        if (page.truncated) notes.push("The page was larger than the size limit and was cut off.");
      }
      if (text.trim().length < 80) throw new HttpError(422, "too_short", "That page has too little text to analyse.");

      const result = await analyzeText(text, buildAnalyzeDeps());
      const id = newId(9);
      await insertHackathon({ id, workspaceId: ws.id, name: body.name || result.analysis.eventName, project: body.project || null, sourceUrl, hash: result.hash, pv: result.pv, notes });
      const hackathon = (await listHackathons(ws.id)).find((h) => h.id === id);
      return json({ hackathon, cached: result.cached, promptVersion: PROMPT_VERSION }, 201);
    }

    const item = /^\/api\/hackathons\/([A-Za-z0-9_-]{6,20})$/.exec(path);
    if (item && m === "PATCH") {
      const ok = await updateHackathon(ws.id, item[1]!, PatchBody.parse(await readJson(req)));
      return ok ? json({ ok: true }) : fail(404, "not_found", "No such event in this workspace.");
    }
    if (item && m === "DELETE") {
      return (await deleteHackathon(ws.id, item[1]!)) ? json({ ok: true }) : fail(404, "not_found", "No such event in this workspace.");
    }

    return fail(404, "not_found", "Unknown endpoint.");
  } catch (e) {
    if (e instanceof HttpError) return fail(e.status, e.code, e.message);
    if (e instanceof FetchPolicyError) return fail(422, e.code, e.message);
    if (e instanceof z.ZodError) return fail(400, "bad_request", e.issues[0]?.message ?? "Invalid request.");
    console.error("api error", (e as Error).name, (e as Error).message);
    return fail(500, "internal", "Something went wrong on our side.");
  }
};

export const config: Config = { path: "/api/*" };
