import { resolve } from "node:path";
import { NetlifyDB } from "@netlify/database-dev";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mergeAnalyses } from "../shared/merge";
import { SAMPLE_PAGE, goodExtraction } from "./fixtures/sample";

// Real SQL against an in-memory Postgres (PGlite) with the real migration file applied.
let dev: NetlifyDB;
let store: typeof import("../netlify/lib/store");

beforeAll(async () => {
  dev = new NetlifyDB({ logger: () => {} });
  const url = await dev.start();
  await dev.applyMigrations(resolve("netlify/database/migrations"));
  process.env.NETLIFY_DB_URL = url;
  store = await import("../netlify/lib/store");
}, 60_000);

afterAll(async () => {
  await store?.closeDb();
  await dev?.stop();
});

const analysis = () => mergeAnalyses({ sourceText: SAMPLE_PAGE, primary: { provider: "a", data: goodExtraction() }, secondary: { provider: "b", data: goodExtraction() }, defaultYear: 2026 });

describe("migration + budget guard (real SQL)", () => {
  it("created every table", async () => {
    const r = await dev.query<{ table_name: string }>("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'");
    const names = r.rows.map((x) => x.table_name);
    for (const t of ["workspaces", "extractions", "hackathons", "snapshots", "changes", "ai_budget", "rate_limits"]) expect(names).toContain(t);
  });

  it("ATTACK: 12 concurrent reservations against a cap that fits 4 -> exactly 4 succeed", async () => {
    const results = await Promise.all(Array.from({ length: 12 }, () => store.budgetStore.reserve("2026-12", 100, 450)));
    expect(results.filter(Boolean)).toHaveLength(4);
    expect(await store.budgetStore.spent("2026-12")).toBe(400);
  });

  it("refuses a first reservation larger than the cap, and settles down to real spend", async () => {
    expect(await store.budgetStore.reserve("2027-01", 999, 500)).toBe(false);
    expect(await store.budgetStore.spent("2027-01")).toBe(0);
    expect(await store.budgetStore.reserve("2027-02", 400, 500)).toBe(true);
    await store.budgetStore.settle("2027-02", 400, 120);
    expect(await store.budgetStore.spent("2027-02")).toBe(120);
    await store.budgetStore.settle("2027-02", 400, 0); // over-release never goes negative
    expect(await store.budgetStore.spent("2027-02")).toBe(0);
  });

  it("rate limiter allows exactly `limit` hits per key per day", async () => {
    const hits = [];
    for (let i = 0; i < 5; i++) hits.push(await store.hitLimit("ws-x", "2026-12-09", 3));
    expect(hits).toEqual([true, true, true, false, false]);
    expect(await store.hitLimit("ws-y", "2026-12-09", 3)).toBe(true);
  });
});

describe("workspaces and isolation (real SQL)", () => {
  it("stores only a hash of the token and resolves it back", async () => {
    const w = await store.createWorkspace();
    const rows = await dev.query<{ token_hash: string }>("SELECT token_hash FROM workspaces WHERE id = $1", [w.id]);
    expect(rows.rows[0]!.token_hash).toBe(store.sha256(w.token));
    expect(JSON.stringify((await dev.query("SELECT * FROM workspaces")).rows)).not.toContain(w.token);
    expect((await store.workspaceFromToken(w.token))?.id).toBe(w.id);
    expect(await store.workspaceFromToken("x".repeat(43))).toBeNull();
    expect(await store.workspaceFromToken("short")).toBeNull();
  });

  it("ATTACK: one workspace cannot read, edit or delete another's events", async () => {
    const a = await store.createWorkspace();
    const b = await store.createWorkspace();
    const an = analysis();
    await store.putCachedAnalysis("h1", "p1", null, an);
    await store.insertHackathon({ id: "hack-a-0001", workspaceId: a.id, name: "Mine", project: "preflight", sourceUrl: null, hash: "h1", pv: "p1" });

    expect((await store.listHackathons(a.id)).map((h) => h.id)).toEqual(["hack-a-0001"]);
    expect(await store.listHackathons(b.id)).toEqual([]);
    expect(await store.updateHackathon(b.id, "hack-a-0001", { name: "pwned" })).toBe(false);
    expect(await store.deleteHackathon(b.id, "hack-a-0001")).toBe(false);
    expect((await store.listHackathons(a.id))[0]!.name).toBe("Mine");

    expect(await store.updateHackathon(a.id, "hack-a-0001", { checklist: { abc: true }, project: null })).toBe(true);
    const mine = (await store.listHackathons(a.id))[0]!;
    expect(mine.checklist).toEqual({ abc: true });
    expect(mine.project).toBeNull();
    expect(mine.analysis.rules.find((r) => r.kind === "deadline")?.instant).toBe("2026-12-15T07:59:00.000Z");
    expect(await store.deleteHackathon(a.id, "hack-a-0001")).toBe(true);
  });

  it("cache round-trips JSONB and ignores duplicate inserts", async () => {
    const an = analysis();
    await store.putCachedAnalysis("h2", "p1", null, an);
    await store.putCachedAnalysis("h2", "p1", null, { ...an, eventName: "changed" });
    expect((await store.getCachedAnalysis("h2", "p1"))?.eventName).toBe("Netlify Unwrapped Week 2");
    expect(await store.getCachedAnalysis("h2", "p9")).toBeNull();
  });
});
