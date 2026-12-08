import { useCallback, useEffect, useMemo, useState } from "react";
import { api, ApiError, tokenStore, type AppState } from "./api";
import { SAMPLES } from "./samples";
import type { Conflict, Finding, Hackathon, Rule } from "../shared/schema";
import { findConflicts } from "../shared/conflicts";
import { lintHackathon, usable } from "../shared/lint";
import { countdownLabel, describeInZone, msUntil } from "../shared/time";

const BROWSER_TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const ZONES = Array.from(new Set([BROWSER_TZ, "UTC", "Africa/Lagos", "America/Los_Angeles", "America/New_York", "Europe/London", "Europe/Berlin", "Asia/Kolkata", "Asia/Singapore", "Asia/Tokyo", "Australia/Sydney"]));

function readTokenFromHash(): void {
  const m = /^#\/w\/([A-Za-z0-9_-]{20,100})$/.exec(location.hash);
  if (m) {
    history.replaceState(null, "", location.pathname); // clear first so a re-render never prompts twice
    const existing = tokenStore.get();
    if (existing && existing !== m[1] && !window.confirm("Open this shared workspace? It replaces the workspace stored on this device. If you have not saved your own workspace link yet, press Cancel and copy it first.")) return;
    tokenStore.set(m[1]!);
  }
}

function useNow(ms = 15000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

function nextDeadline(h: Hackathon, now: Date): Rule | undefined {
  return h.analysis.rules.filter((r) => r.kind === "deadline" && usable(r) && r.instant && new Date(r.instant) > now).sort((a, b) => a.instant!.localeCompare(b.instant!))[0];
}

export default function App() {
  readTokenFromHash();
  const [token, setToken] = useState<string | null>(tokenStore.get());
  const [state, setState] = useState<AppState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [tz, setTz] = useState<string>(() => {
    try {
      return localStorage.getItem("preflight.tz") || BROWSER_TZ;
    } catch {
      return BROWSER_TZ;
    }
  });
  const [toast, setToast] = useState<string | null>(null);
  const now = useNow();

  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(null), 2200);
  };

  const refresh = useCallback(
    async (t: string) => {
      try {
        const s = await api.state(t);
        setState(s);
        setError(null);
        setSelected((cur) => cur && s.hackathons.some((h) => h.id === cur) ? cur : (s.hackathons[0]?.id ?? null));
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          tokenStore.clear();
          setToken(null);
          setState(null);
        } else setError((e as Error).message);
      }
    },
    [],
  );

  useEffect(() => {
    if (token) void refresh(token);
  }, [token, refresh]);

  const create = async () => {
    try {
      const { token: t } = await api.createWorkspace();
      tokenStore.set(t);
      setToken(t);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const changeTz = (z: string) => {
    setTz(z);
    try {
      localStorage.setItem("preflight.tz", z);
    } catch {
      /* ignore */
    }
    if (token) void api.setTz(token, z).catch(() => {});
  };

  const hackathons = state?.hackathons ?? [];
  const conflicts = useMemo(() => findConflicts(hackathons, now), [hackathons, now]);
  const current = hackathons.find((h) => h.id === selected) ?? null;

  if (!token) return <Landing onCreate={create} error={error} />;

  return (
    <div className="shell">
      <header className="top">
        <Brand />
        <span className="tagline">hackathon rules, checked against the page</span>
        <span className="spacer" />
        <label className="sr" htmlFor="tz">Show times in</label>
        <select id="tz" value={tz} onChange={(e) => changeTz(e.target.value)}>
          {ZONES.map((z) => (
            <option key={z} value={z}>{z === BROWSER_TZ ? `${z} (this device)` : z}</option>
          ))}
        </select>
        <button className="btn ghost small" onClick={() => {
          const link = `${location.origin}/#/w/${token}`;
          navigator.clipboard.writeText(link).then(() => flash("Private workspace link copied"), () => window.prompt("Copy your private workspace link:", link));
        }}>
          Copy workspace link
        </button>
      </header>

      {error && <p className="err" role="alert">{error}</p>}

      <div className="grid">
        <aside>
          <Board hackathons={hackathons} now={now} tz={tz} selected={selected} onSelect={setSelected} />
          <AddPanel token={token} existing={hackathons} onDone={async (id) => { await refresh(token); if (id) setSelected(id); }} />
          {state && <AiPanel ai={state.ai} />}
        </aside>
        <main>
          {state && state.changes.some((c) => !c.seen) && <ChangesPanel state={state} onSeen={async () => { await api.seen(token); await refresh(token); }} />}
          {conflicts.length > 0 && <ConflictPanel conflicts={conflicts} hackathons={hackathons} onSelect={setSelected} />}
          {current ? (
            <Detail key={current.id} h={current} now={now} tz={tz} token={token} onChange={() => refresh(token)} onRemoved={async () => { await refresh(token); }} flash={flash} />
          ) : (
            <div className="panel empty">{state ? "Add an event on the left, paste its rules page, and Preflight will check it." : "Loading your workspace..."}</div>
          )}
        </main>
      </div>
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

function Brand() {
  return (
    <div className="brand">
      <svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="7" fill="#15171a" /><path d="M9 17l5 5 9-12" fill="none" stroke="#f3efe6" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      Preflight
    </div>
  );
}

function Landing({ onCreate, error }: { onCreate: () => void; error: string | null }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="shell">
      <header className="top"><Brand /></header>
      <section className="hero">
        <h1>Know your hackathon rules before the deadline knows you.</h1>
        <p>Paste the rules page of every event you are entering. Preflight pulls out the deadlines and requirements, proves each one with a quote from the page, and warns you when two events clash.</p>
        <button className="btn" disabled={busy} onClick={() => { setBusy(true); onCreate(); }}>Open a private workspace</button>
        <p className="note" style={{ marginTop: 12 }}>No account. Your workspace lives at a private link: keep it to yourself, anyone holding it can edit it.</p>
        {error && <p className="err" role="alert">{error}</p>}
      </section>
      <ol className="steps">
        <li><b>1. Read</b>The page is fetched through a guarded fetcher that refuses private addresses and redirects into them.</li>
        <li><b>2. Prove</b>Every rule must carry a quote that appears word for word on the page. Quotes that do not, are marked UNVERIFIED and never used.</li>
        <li><b>3. Compute</b>Times are converted by code, not by the model: 11:59 PM PT becomes your local time, with daylight saving handled.</li>
        <li><b>4. Cross-check</b>A second model, or a plain pattern scan, has to find the same date before a rule is called VERIFIED. Models can share mistakes, so always confirm on the organiser's page.</li>
      </ol>
    </div>
  );
}

function Board({ hackathons, now, tz, selected, onSelect }: { hackathons: Hackathon[]; now: Date; tz: string; selected: string | null; onSelect: (id: string) => void }) {
  const sorted = [...hackathons].sort((a, b) => (nextDeadline(a, now)?.instant ?? "9").localeCompare(nextDeadline(b, now)?.instant ?? "9"));
  return (
    <section className="panel" aria-label="Your events">
      <h2>Your events, soonest first</h2>
      {sorted.length === 0 && <p className="note">Nothing tracked yet.</p>}
      {sorted.map((h) => {
        const d = nextDeadline(h, now);
        const ms = d ? msUntil(d.instant!, now) : null;
        const findings = lintHackathon(h, now);
        const blocks = findings.filter((f) => f.severity === "block").length;
        const warns = findings.filter((f) => f.severity === "warn").length;
        return (
          <button key={h.id} className="event" aria-current={selected === h.id} onClick={() => onSelect(h.id)}>
            <span className="name"><span>{h.name}</span>{blocks > 0 ? <span className="pill block">{blocks} block</span> : warns > 0 ? <span className="pill warn">{warns} warn</span> : null}</span>
            <span className={`count mono ${ms !== null && ms < 24 * 3600e3 ? "hot" : ""}`}>{ms === null ? "no date" : countdownLabel(ms)}</span>
            <span className="sub">{d ? describeInZone(d.instant!, tz) : "No verified upcoming deadline"}{h.project ? ` · ${h.project}` : ""}</span>
          </button>
        );
      })}
    </section>
  );
}

function ConflictPanel({ conflicts, hackathons, onSelect }: { conflicts: Conflict[]; hackathons: Hackathon[]; onSelect: (id: string) => void }) {
  const [all, setAll] = useState(false);
  const order = { block: 0, warn: 1, info: 2 } as const;
  const sorted = [...conflicts].sort((a, b) => order[a.severity] - order[b.severity]);
  const shown = all ? sorted : sorted.slice(0, 3);
  return (
    <section className="panel" aria-label="Conflicts across your events">
      <h2>Clashes across your events ({conflicts.length})</h2>
      {shown.map((c, i) => (
        <div key={i} className={`conflict ${c.severity}`}>
          <b>{c.code.replace(/_/g, " ")}</b>
          {c.message}
          <div className="who">
            {c.hackathonIds.map((id) => {
              const h = hackathons.find((x) => x.id === id);
              return h ? <button key={id} className="pill" onClick={() => onSelect(id)}>{h.name}</button> : null;
            })}
          </div>
        </div>
      ))}
      {conflicts.length > 3 && <button className="link more note" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${conflicts.length}`}</button>}
    </section>
  );
}

function ChangesPanel({ state, onSeen }: { state: AppState; onSeen: () => void }) {
  const fresh = state.changes.filter((c) => !c.seen);
  return (
    <section className="panel" aria-label="Rule changes">
      <h2>Rules changed since you last looked</h2>
      {fresh.map((c) => (
        <div key={c.id} className="conflict warn">
          <b>{c.name}</b>
          {c.summary.changes?.length ? c.summary.changes.map((x, i) => <div key={i}>{x.type.replace(/_/g, " ")}: {x.claim}{x.before || x.after ? ` (${x.before ?? "none"} to ${x.after ?? "none"})` : ""}</div>) : <div>{c.summary.note ?? "Page text changed."}</div>}
        </div>
      ))}
      <button className="btn ghost small" onClick={onSeen}>Mark as seen</button>
    </section>
  );
}

function AddPanel({ token, existing, onDone }: { token: string; existing: Hackathon[]; onDone: (id?: string) => Promise<void> }) {
  const [mode, setMode] = useState<"url" | "text">("url");
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [project, setProject] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const run = async (label: string, job: () => Promise<string | undefined>) => {
    setBusy(label);
    setErr(null);
    try {
      const id = await job();
      await onDone(id);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void run("Reading the page...", async () => {
      const r = await api.analyze(token, { ...(mode === "url" ? { url: url.trim() } : { text }), ...(project.trim() ? { project: project.trim() } : {}) });
      setUrl("");
      setText("");
      return r.hackathon.id;
    });
  };

  const loadSamples = (which: typeof SAMPLES) =>
    void run("Analysing samples...", async () => {
      let last: string | undefined;
      for (const s of which) {
        if (existing.some((h) => h.name === s.name)) continue;
        last = (await api.analyze(token, { text: s.text, name: s.name, project: s.project })).hackathon.id;
      }
      return last;
    });

  return (
    <section className="panel" aria-label="Add an event">
      <h2>Add an event</h2>
      <form className="form" onSubmit={submit}>
        <div className="row" role="group" aria-label="Input type">
          <button type="button" aria-pressed={mode === "url"} className={`btn small ${mode === "url" ? "" : "ghost"}`} onClick={() => setMode("url")}>Rules URL</button>
          <button type="button" aria-pressed={mode === "text"} className={`btn small ${mode === "text" ? "" : "ghost"}`} onClick={() => setMode("text")}>Paste text</button>
        </div>
        {mode === "url" ? (
          <input type="url" required placeholder="https://example.com/rules" aria-label="Rules page URL" value={url} onChange={(e) => setUrl(e.target.value)} />
        ) : (
          <textarea required minLength={80} placeholder="Paste the rules text here" aria-label="Rules text" value={text} onChange={(e) => setText(e.target.value)} />
        )}
        <input type="text" placeholder="Project you are entering (optional)" aria-label="Project name" maxLength={80} value={project} onChange={(e) => setProject(e.target.value)} />
        <button className="btn" disabled={!!busy}>{busy ?? "Check these rules"}</button>
      </form>
      {err && <p className="err" role="alert">{err}</p>}
      <p className="note" style={{ marginTop: 12 }}>
        No page handy? Try{" "}
        <button className="link" disabled={!!busy} onClick={() => loadSamples(SAMPLES.slice(0, 2))}>two fictional events</button> that clash, or{" "}
        <button className="link" disabled={!!busy} onClick={() => loadSamples(SAMPLES.slice(2))}>a page that attacks the AI</button>.
        Samples run through the same pipeline as real pages.
      </p>
    </section>
  );
}

function AiPanel({ ai }: { ai: AppState["ai"] }) {
  return (
    <section className="panel" aria-label="AI usage">
      <h2>AI usage this month</h2>
      <div className="bar" role="progressbar" aria-valuenow={ai.budgetUsedPct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${ai.budgetUsedPct}%` }} /></div>
      <p className="note" style={{ marginTop: 8 }}>
        {ai.budgetUsedPct}% of the monthly budget guard used. Repeat pages are served from a shared cache and cost nothing.{" "}
        {!ai.configured ? "AI is not configured on this deployment, so only the deterministic date scan runs." : !ai.verifier ? "Only one AI model is configured; deadlines are cross-checked by the pattern scan." : ""}
      </p>
    </section>
  );
}

function Detail({ h, now, tz, token, onChange, onRemoved, flash }: { h: Hackathon; now: Date; tz: string; token: string; onChange: () => Promise<void>; onRemoved: () => Promise<void>; flash: (m: string) => void }) {
  const findings = lintHackathon(h, now);
  const [confirm, setConfirm] = useState(false);
  const [project, setProject] = useState(h.project ?? "");

  const toggle = async (r: Rule, v: boolean) => {
    await api.patch(token, h.id, { checklist: { ...h.checklist, [r.id]: v } });
    await onChange();
  };

  return (
    <section className="panel" aria-label={h.name}>
      <div className="detail-head">
        <div style={{ flex: 1, minWidth: 220 }}>
          <h2>{h.name}</h2>
          <p className="provenance">
            Extracted by {h.analysis.providers.join(" + ") || "pattern scan only"}.{h.analysis.degraded ? " No second-model cross-check was available." : " Cross-checked by two models, which can still share mistakes."}
            {h.sourceUrl ? <> Source: <span className="mono">{new URL(h.sourceUrl).hostname}</span></> : " Source: pasted text."}
          </p>
        </div>
        <form onSubmit={async (e) => { e.preventDefault(); await api.patch(token, h.id, { project: project.trim() || null }); await onChange(); flash("Project saved"); }} className="row">
          <input type="text" className="mono" style={{ width: 170, padding: "6px 8px", border: "1px solid var(--line)", borderRadius: 8, background: "var(--paper)" }} aria-label="Project entered in this event" placeholder="Project name" maxLength={80} value={project} onChange={(e) => setProject(e.target.value)} />
          <button className="btn ghost small">Save</button>
        </form>
        <button className="btn ghost small" onClick={async () => { if (!confirm) return setConfirm(true); await api.remove(token, h.id); await onRemoved(); }}>{confirm ? "Click again to remove" : "Remove"}</button>
      </div>

      {h.analysis.notes.map((n, i) => <p key={i} className="warnline">{n}</p>)}

      <h2 style={{ marginTop: 18 }}>Preflight findings</h2>
      {findings.length === 0 && <p className="note">Nothing to flag.</p>}
      {findings.map((f, i) => <FindingRow key={i} f={f} />)}

      <h2 style={{ marginTop: 22 }}>Rules, with the evidence</h2>
      {h.analysis.rules.length === 0 && <p className="note">No rules could be extracted from this page.</p>}
      {h.analysis.rules.map((r) => (
        <article key={r.id} className={`rule ${r.status}`}>
          <div className="rule-top">
            <span className={`chip ${r.status}`}>{r.status}</span>
            <span className="kind">{r.kind.replace(/_/g, " ")}</span>
            <span className="note mono">{r.sources.join(" + ")}</span>
          </div>
          <div className="claim">{r.claim}</div>
          <blockquote className="quote" style={{ marginInline: 0 }}>{r.quote}</blockquote>
          {r.instant && (
            <div className="when">
              <b className="mono">{describeInZone(r.instant, tz)}</b>{" "}
              <span className="muted">· {msUntil(r.instant, now) > 0 ? `in ${countdownLabel(msUntil(r.instant, now))}` : "passed"} · computed from {r.zone}</span>
              {r.alternativeInstant && <div className="warnline">Read as the region's local time instead, it would be {describeInZone(r.alternativeInstant, tz)}.</div>}
            </div>
          )}
          {r.warnings.map((w, i) => <div key={i} className="warnline">{w}</div>)}
          {r.kind === "requirement" && usable(r) && (
            <label className="check"><input type="checkbox" checked={h.checklist[r.id] === true} onChange={(e) => void toggle(r, e.target.checked)} /> I have confirmed my submission meets this</label>
          )}
        </article>
      ))}
      <p className="note" style={{ marginTop: 16 }}>
        VERIFIED: quote found on the page and a second source (another model or a pattern scan) agrees. QUOTED: quote found, one source. DISPUTED: sources or the quote contradict the date. UNVERIFIED: the quote is not on the page, so it is ignored by every check. Always confirm the final deadline on the organiser's own page.
      </p>
    </section>
  );
}

function FindingRow({ f }: { f: Finding }) {
  return (
    <div className="finding">
      <span className={`dot ${f.severity}`} aria-hidden="true" />
      <span><span className="sr">{f.severity}: </span>{f.message}</span>
    </div>
  );
}
