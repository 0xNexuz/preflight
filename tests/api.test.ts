import { resolve } from "node:path";
import { NetlifyDB } from "@netlify/database-dev";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { SAMPLE_PAGE } from "./fixtures/sample";

// The real API handler (netlify/functions/api.mts) driven with real Request objects against a real SQL
// database (PGlite with the real migration). No AI keys are set, so analysis runs the deterministic
// fallback; model orchestration is covered in analyze.test.ts. Only the network fetch is replaced.
vi.mock("../netlify/lib/safe-fetch", async (importOriginal) => {
  const real = await importOriginal<typeof import("../netlify/lib/safe-fetch")>();
  return {
    ...real,
    safeFetchText: vi.fn(async (url: string) => {
      if (url.startsWith("https://rules.example.test/")) return { url, contentType: "text/html", text: pageFor(url), truncated: url.endsWith("/big") };
      throw new real.FetchPolicyError("network", "The page could not be fetched.");
    }),
  };
});
const pageFor = (_url: string) => SAMPLE_PAGE;

let dev: NetlifyDB;
let api: (req: Request, ctx: { ip?: string }) => Promise<Response>;
let store: typeof import("../netlify/lib/store");
let ipCounter = 0;
const freshIp = () => `203.0.113.${(ipCounter++ % 250) + 1}`; // each test gets its own per-IP rate-limit bucket

beforeAll(async () => {
  dev = new NetlifyDB({ logger: () => {} });
  process.env.NETLIFY_DB_URL = await dev.start();
  await dev.applyMigrations(resolve("netlify/database/migrations"));
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.OPENAI_API_KEY;
  api = (await import("../netlify/functions/api.mjs")).default as never;
  store = await import("../netlify/lib/store");
}, 60_000);

afterAll(async () => {
  await store?.closeDb();
  await dev?.stop();
});

type Opts = { token?: string; body?: unknown; raw?: string; ip?: string; authorization?: string };
async function call(method: string, path: string, o: Opts = {}) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (o.authorization) headers.authorization = o.authorization;
  else if (o.token) headers.authorization = `Bearer ${o.token}`;
  const res = await api(new Request(`https://preflight.test${path}`, { method, headers, body: o.raw ?? (o.body === undefined ? undefined : JSON.stringify(o.body)) }), { ip: o.ip ?? freshIp() });
  const j = (await res.json().catch(() => null)) as any;
  return { status: res.status, j, headers: res.headers };
}
const newWorkspace = async () => (await call("POST", "/api/workspace")).j.token as string;

describe("auth", () => {
  it("rejects a missing token, a malformed token and an unknown well-formed token with 401", async () => {
    const none = await call("GET", "/api/state");
    expect([none.status, none.j.error.code, none.j.error.message]).toEqual([401, "unauthorized", "Missing workspace token."]);
    const malformed = await call("GET", "/api/state", { authorization: "Bearer nope" });
    expect([malformed.status, malformed.j.error.message]).toEqual([401, "Malformed workspace token."]);
    const unknown = await call("GET", "/api/state", { token: "A".repeat(43) });
    expect([unknown.status, unknown.j.error.message]).toEqual([401, "Unknown workspace token."]);
  });

  it("creates a workspace whose token is never stored in plaintext", async () => {
    const created = await call("POST", "/api/workspace");
    expect(created.status).toBe(201);
    const token: string = created.j.token;
    expect(token.length).toBeGreaterThanOrEqual(43);
    const rows = await dev.query("SELECT * FROM workspaces");
    expect(JSON.stringify(rows.rows)).not.toContain(token);
    expect((await call("GET", "/api/state", { token })).status).toBe(200);
  });

  it("every response is no-store JSON", async () => {
    const r = await call("GET", "/api/state");
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("content-type")).toMatch(/application\/json/);
  });
});

describe("workspace isolation (IDOR)", () => {
  it("workspace B can neither read, change nor delete workspace A's event", async () => {
    const A = await newWorkspace();
    const B = await newWorkspace();
    const made = await call("POST", "/api/analyze", { token: A, body: { text: SAMPLE_PAGE, name: "Mine" } });
    expect(made.status).toBe(201);
    const id: string = made.j.hackathon.id;
    expect((await call("PATCH", `/api/hackathons/${id}`, { token: B, body: { name: "pwned" } })).status).toBe(404);
    expect((await call("DELETE", `/api/hackathons/${id}`, { token: B })).status).toBe(404);
    expect((await call("GET", "/api/state", { token: B })).j.hackathons).toHaveLength(0);
    const mine = (await call("GET", "/api/state", { token: A })).j.hackathons;
    expect(mine).toHaveLength(1);
    expect(mine[0].name).toBe("Mine");
    expect((await call("DELETE", `/api/hackathons/${id}`, { token: A })).status).toBe(200);
  });
});

describe("analyze", () => {
  it("text input with no AI keys degrades honestly: rules come from the pattern scan and the response says so", async () => {
    const A = await newWorkspace();
    const r = await call("POST", "/api/analyze", { token: A, body: { text: SAMPLE_PAGE } });
    expect(r.status).toBe(201);
    const a = r.j.hackathon.analysis;
    expect(a.degraded).toBe(true);
    expect(a.providers).toEqual(["pattern-scan"]); // no model ran; the UI labels this "pattern scan only"
    expect(a.notes.join(" ")).toMatch(/not configured/i);
    expect(a.rules.length).toBeGreaterThan(0);
    for (const rule of a.rules) expect(rule.status).not.toBe("VERIFIED"); // nothing may be VERIFIED without an independent source
    const state = (await call("GET", "/api/state", { token: A })).j;
    expect(state.ai).toMatchObject({ configured: false, verifier: false });
  });

  it("url input goes through the fetcher, records the source and carries the truncation note", async () => {
    const A = await newWorkspace();
    const r = await call("POST", "/api/analyze", { token: A, body: { url: "https://rules.example.test/big" } });
    expect(r.status).toBe(201);
    expect(r.j.hackathon.sourceUrl).toBe("https://rules.example.test/big");
    expect(r.j.hackathon.analysis.notes.join(" ")).toMatch(/size limit/);
    // the note belongs to the event and survives a reload; it must not leak into the shared cache or into other events
    const again = (await call("GET", "/api/state", { token: A })).j.hackathons[0];
    expect(again.analysis.notes.join(" ")).toMatch(/size limit/);
    const B = await newWorkspace();
    const plain = await call("POST", "/api/analyze", { token: B, body: { url: "https://rules.example.test/small" } });
    expect(plain.j.hackathon.analysis.notes.join(" ")).not.toMatch(/size limit/);
  });

  it("an unfetchable page is a clean 422, not a 500", async () => {
    const A = await newWorkspace();
    const r = await call("POST", "/api/analyze", { token: A, body: { url: "https://nowhere.example.test/x" } });
    expect([r.status, r.j.error.code]).toEqual([422, "network"]);
  });

  it.each([
    ["localhost", "http://localhost:8080/x", "bad_port"],
    ["cloud metadata", "http://169.254.169.254/latest/meta-data", "blocked_ip"],
    ["private range", "http://10.0.0.5/", "blocked_ip"],
    ["file scheme", "file:///etc/passwd", "bad_scheme"],
    ["credentials in URL", "https://user:pw@example.com/", "credentials"],
    ["6to4 loopback (audit finding)", "http://[2002:7f00:1::1]/", "blocked_ip"],
    ["SIIT loopback (audit finding)", "http://[::ffff:0:7f00:1]/", "blocked_ip"],
  ])("SSRF through the API is refused before any fetch: %s", async (_label, url, code) => {
    const A = await newWorkspace();
    const r = await call("POST", "/api/analyze", { token: A, body: { url } });
    expect(r.status).toBe(422);
    expect(r.j.error.code).toBe(code);
  });

  it.each([
    ["both url and text", { url: "https://rules.example.test/a", text: "x".repeat(100) }],
    ["neither", {}],
  ])("rejects %s with 400", async (_label, body) => {
    const A = await newWorkspace();
    const r = await call("POST", "/api/analyze", { token: A, body });
    expect([r.status, r.j.error.code]).toEqual([400, "bad_request"]);
  });

  it("rejects malformed JSON (400), an oversized body (413) and a too-short page (422)", async () => {
    const A = await newWorkspace();
    expect((await call("POST", "/api/analyze", { token: A, raw: "{not json" })).j.error.code).toBe("bad_json");
    const big = await call("POST", "/api/analyze", { token: A, raw: JSON.stringify({ text: "a".repeat(300_000) }) });
    expect([big.status, big.j.error.code]).toEqual([413, "too_large"]);
    const tiny = await call("POST", "/api/analyze", { token: A, body: { text: "tiny" } });
    expect([tiny.status, tiny.j.error.code]).toEqual([422, "too_short"]);
  });

  it("a workspace holds at most 15 events", { timeout: 60_000 }, async () => {
    const A = await newWorkspace();
    for (let i = 0; i < 15; i++) {
      const r = await call("POST", "/api/analyze", { token: A, body: { text: `${SAMPLE_PAGE}\n(${i})`, name: `E${i}` } });
      expect(r.status).toBe(201);
    }
    const over = await call("POST", "/api/analyze", { token: A, body: { text: SAMPLE_PAGE } });
    expect([over.status, over.j.error.code]).toEqual([409, "limit"]);
  });
});

describe("limits and input validation", () => {
  it("the 6th workspace from one IP in a day gets 429", async () => {
    const ip = "198.51.100.77";
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) codes.push((await call("POST", "/api/workspace", { ip })).status);
    expect(codes).toEqual([201, 201, 201, 201, 201, 429]);
  });

  it("settings: rejects an unknown timezone, accepts a real one", async () => {
    const A = await newWorkspace();
    expect((await call("PUT", "/api/settings", { token: A, body: { displayTz: "Mars/Olympus" } })).j.error.code).toBe("bad_zone");
    expect((await call("PUT", "/api/settings", { token: A, body: { displayTz: "Africa/Lagos" } })).status).toBe(200);
    expect((await call("GET", "/api/state", { token: A })).j.workspace.displayTz).toBe("Africa/Lagos");
  });

  it("patch validates its body and only touches allowed fields", async () => {
    const A = await newWorkspace();
    const id = (await call("POST", "/api/analyze", { token: A, body: { text: SAMPLE_PAGE } })).j.hackathon.id as string;
    expect((await call("PATCH", `/api/hackathons/${id}`, { token: A, body: { name: "" } })).status).toBe(400);
    expect((await call("PATCH", `/api/hackathons/${id}`, { token: A, body: { checklist: { abc: "yes" } } })).status).toBe(400);
    expect((await call("PATCH", `/api/hackathons/${id}`, { token: A, body: { project: "Preflight", checklist: { r1: true } } })).status).toBe(200);
    const h = (await call("GET", "/api/state", { token: A })).j.hackathons[0];
    expect(h.project).toBe("Preflight");
  });

  it("unknown routes and malformed ids are 404", async () => {
    const A = await newWorkspace();
    expect((await call("GET", "/api/nope", { token: A })).status).toBe(404);
    expect((await call("PATCH", "/api/hackathons/..%2F..%2Fx", { token: A, body: {} })).status).toBe(404);
    expect((await call("DELETE", "/api/hackathons/short", { token: A })).status).toBe(404);
  });
});
