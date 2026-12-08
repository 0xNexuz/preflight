import { useState } from "react";

interface Help {
  title: string;
  what: string;
  tryIt: string;
}

const HELP: Record<number, Help> = {
  1: { title: "Top bar", what: "Pick the time zone every deadline is shown in, and copy your private workspace link.", tryIt: "Keep that link private: anyone who holds it can edit your workspace. Save it somewhere safe to return from another device." },
  2: { title: "Your events, soonest first", what: "Each event shows a countdown to its next verified deadline, plus block or warn pills when something needs you.", tryIt: "Click an event to open it on the right." },
  3: { title: "Add an event", what: "Paste a rules URL or the rules text, optionally name the project you are entering, then press Check these rules.", tryIt: "No page handy? Use the sample links at the bottom of the panel. They run through the same pipeline as a real page." },
  4: { title: "Shared AI budget this month", what: "One budget guard caps AI spend for everyone using the site. Repeat pages come from a shared cache and cost nothing. If AI is not available, a deterministic date scan still runs.", tryIt: "It is a gauge only: nothing to click." },
  5: { title: "Clashes across your events", what: "Appears when events collide: bunched deadlines, a project barred from entering twice, prior-work rules, and deploy freezes.", tryIt: "Click an event name inside a clash to jump straight to it." },
  6: { title: "Preflight findings", what: "Block, warn and info items for the open event in plain words: time left, requirements you have not confirmed, deploy freezes, claims that could not be proven.", tryIt: "Work from the top. Block items come first." },
  7: { title: "Rules, with the evidence", what: "Every rule shows a status chip, the exact quote from the page, and the deadline in your time zone.", tryIt: "Tick “I have confirmed my submission meets this” on each requirement as you check it. Always confirm the final deadline on the organiser’s page." },
};

function Card({ n, sel, onPick, className, children }: { n: number; sel: number; onPick: (n: number) => void; className?: string; children: React.ReactNode }) {
  return (
    <button type="button" className={`map-card ${className ?? ""}`} aria-pressed={sel === n} onClick={() => onPick(n)}>
      <span className="map-badge" aria-hidden="true">{n}</span>
      <span className="sr">{HELP[n]!.title}. </span>
      {children}
    </button>
  );
}

const Sk = ({ w = "100%", h = 8 }: { w?: string; h?: number }) => <span className="map-sk" style={{ width: w, height: h }} />;

/** A flat map of the real workspace. The numbered cards match the panels in the app, in the same order. */
export function AppMap() {
  const [sel, setSel] = useState(3);
  const help = HELP[sel]!;
  return (
    <section className="map" id="map" aria-labelledby="map-title">
      <div className="lp-wrap">
        <p className="lp-kicker lp-kicker-dark">Landing</p>
        <h2 id="map-title">Find your way around.</h2>
        <p className="map-sub">This is your workspace, flattened. Tap any panel to see what it is for and what to do there. The numbers follow the order you will meet them on a phone.</p>

        <div className="map-board">
          <Card n={1} sel={sel} onPick={setSel} className="map-top">
            <span className="map-row">
              <b className="map-brand">Preflight</b>
              <span className="map-pill">Show times in: Africa/Lagos</span>
              <span className="map-pill map-pill-ghost">Copy workspace link</span>
            </span>
          </Card>

          <div className="map-cols">
            <div className="map-rail">
              <Card n={2} sel={sel} onPick={setSel}>
                <span className="map-h">Your events, soonest first</span>
                <span className="map-ev"><span className="map-evtop"><b>Event A</b><span className="map-pill map-warn">1 warn</span></span><span className="mono map-count">2d 4h</span><Sk w="70%" h={6} /></span>
                <span className="map-ev"><span className="map-evtop"><b>Event B</b></span><span className="mono map-count">9d 1h</span><Sk w="55%" h={6} /></span>
              </Card>
              <Card n={3} sel={sel} onPick={setSel}>
                <span className="map-h">Add an event</span>
                <span className="map-seg"><span className="on">Rules URL</span><span>Paste text</span></span>
                <span className="map-input">https://example.com/rules</span>
                <span className="map-cta">Check these rules</span>
              </Card>
              <Card n={4} sel={sel} onPick={setSel}>
                <span className="map-h">Shared AI budget</span>
                <span className="map-bar"><i /></span>
              </Card>
            </div>

            <div className="map-main">
              <Card n={5} sel={sel} onPick={setSel}>
                <span className="map-h">Clashes across your events</span>
                <span className="map-clash"><b>FREEZE CLASH</b><Sk w="92%" h={6} /><Sk w="64%" h={6} /></span>
              </Card>
              <Card n={6} sel={sel} onPick={setSel}>
                <span className="map-h">Preflight findings</span>
                <span className="map-find"><i className="d1" /><Sk w="80%" h={6} /></span>
                <span className="map-find"><i className="d2" /><Sk w="66%" h={6} /></span>
                <span className="map-find"><i className="d3" /><Sk w="74%" h={6} /></span>
              </Card>
              <Card n={7} sel={sel} onPick={setSel}>
                <span className="map-h">Rules, with the evidence</span>
                <span className="map-rule">
                  <span className="map-rtop"><span className="chip VERIFIED">VERIFIED</span><span className="kind">deadline</span></span>
                  <Sk w="70%" h={7} />
                  <span className="map-quote"><Sk w="95%" h={6} /><Sk w="60%" h={6} /></span>
                  <span className="mono map-when">Tue 15 Dec, 8:59 AM</span>
                </span>
              </Card>
            </div>
          </div>
        </div>

        <div className="map-call" aria-live="polite">
          <span className="map-callnum" aria-hidden="true">{sel}</span>
          <div>
            <h3>{help.title}</h3>
            <p>{help.what}</p>
            <p className="map-try"><b>Try this:</b> {help.tryIt}</p>
          </div>
        </div>
      </div>
    </section>
  );
}
