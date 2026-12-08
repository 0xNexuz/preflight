import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { DateTime } from "luxon";
import { PixelGroup, spriteInfo } from "./Pixel";
import { Particles } from "./Particles";
import { LAYER_COUNT, lerp, plateY, progressForLayer, sectionProgress, stageState } from "./pure";
import type { SpriteName } from "./sprites";

interface Layer {
  key: string;
  label: string;
  title: string;
  sprite: SpriteName;
  top: string;
  left: string;
  right: string;
  where: string;
  what: string;
}

const LAYERS: Layer[] = [
  { key: "read", label: "READ", title: "Read the page", sprite: "page", top: "#8fd0f0", left: "#5aa9dc", right: "#4a93c4", where: "Add an event", what: "Paste a rules URL, or paste the text itself. A URL is fetched through a guarded fetcher that refuses private addresses and redirects into them." },
  { key: "prove", label: "PROVE", title: "Prove every rule", sprite: "quote", top: "#f6c04a", left: "#d09a2a", right: "#b8861f", where: "Rules, with the evidence", what: "Each rule must carry a quote that appears on the page word for word. If it does not, the rule is marked UNVERIFIED, struck through, and ignored by every check." },
  { key: "compute", label: "COMPUTE", title: "Compute the time", sprite: "clock", top: "#4a5470", left: "#2f3850", right: "#262d42", where: "Show times in (top bar)", what: "Times are converted by code, not by the model, with daylight saving handled. Unclear labels such as IST are refused instead of guessed." },
  { key: "check", label: "CHECK", title: "Cross-check the date", sprite: "shield", top: "#f0527f", left: "#c23962", right: "#a82e53", where: "The status chip on each rule", what: "A second model, or a plain pattern scan, has to find the same date before a rule is called VERIFIED. Models can share mistakes, so VERIFIED is evidence, not a guarantee." },
  { key: "watch", label: "WATCH", title: "Watch for clashes", sprite: "flag", top: "#fff1dc", left: "#e3cfae", right: "#cdb78f", where: "Clashes across your events", what: "Across all your events Preflight flags bunched deadlines, a project barred from entering twice, prior-work rules, and deploy freezes that would trap you." },
];

function ComputeWidget() {
  const text = useMemo(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    const src = DateTime.fromObject({ year: 2026, month: 12, day: 14, hour: 23, minute: 59 }, { zone: "America/Los_Angeles" });
    return { zone, local: src.setZone(zone).toFormat("ccc d LLL, h:mm a") };
  }, []);
  return (
    <div className="xv-card mono">
      <div><span className="muted">deadline written as</span> 11:59 PM PT, Mon 14 Dec 2026</div>
      <div className="xv-eq">= <b>{text.local}</b> <span className="muted">in {text.zone}</span></div>
    </div>
  );
}

const WIDGETS: Record<string, ReactNode> = {
  prove: (
    <div className="xv-card">
      <p><span className="chip QUOTED">QUOTED</span> <span className="xv-q">&ldquo;Submissions close Sunday, January 31, 2027 at 11:59 PM PT.&rdquo;</span></p>
      <p className="xv-bad"><span className="chip UNVERIFIED">UNVERIFIED</span> <s>Submissions close March 30, 2027.</s> <span className="muted">Not on the page, so ignored.</span></p>
    </div>
  ),
  compute: <ComputeWidget />,
  check: (
    <div className="xv-card xv-chips">
      <span><span className="chip VERIFIED">VERIFIED</span> quote found, second source agrees</span>
      <span><span className="chip QUOTED">QUOTED</span> quote found, one source</span>
      <span><span className="chip DISPUTED">DISPUTED</span> sources disagree</span>
    </div>
  ),
};

const PLATE_TOP = "M0 -52 L104 0 L0 52 L-104 0 Z";
const PLATE_LEFT = "M-104 0 L0 52 L0 68 L-104 16 Z";
const PLATE_RIGHT = "M0 52 L104 0 L104 16 L0 68 Z";
const PLATE_EDGE = "M0 -52 L104 0 L104 16 L0 68 L-104 16 L-104 0 Z";
const STATIC_MQ = "(prefers-reduced-motion: reduce), (max-height: 600px)";

export function Explode() {
  const secRef = useRef<HTMLElement>(null);
  const plateRefs = useRef<(SVGGElement | null)[]>([]);
  const lineRefs = useRef<(SVGLineElement | null)[]>([]);
  const pipRef = useRef<SVGGElement>(null);
  const st = useRef({ e: 0, eT: 0, activeT: 0, act: Array.from({ length: LAYER_COUNT }, (_, i) => (i === 0 ? 1 : 0) as number), pipY: 0, pipInit: false });
  const [active, setActive] = useState(0);
  const activeRef = useRef(0);

  useEffect(() => {
    const sec = secRef.current;
    if (!sec) return;
    const staticMq = window.matchMedia(STATIC_MQ);
    const reduceMq = window.matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0;
    let visible = false;
    const s = st.current;

    const measure = () => {
      if (staticMq.matches) {
        s.eT = 1;
        return;
      }
      const r = sec.getBoundingClientRect();
      const { e, active: a } = stageState(sectionProgress(r.top, r.height, window.innerHeight));
      s.eT = e;
      s.activeT = a;
      if (a !== activeRef.current) {
        activeRef.current = a;
        setActive(a);
      }
    };

    const draw = (snap: boolean) => {
      const k = snap ? 1 : 0.14;
      s.e = Math.abs(s.eT - s.e) < 0.0006 ? s.eT : s.e + (s.eT - s.e) * k;
      const ys: number[] = [];
      for (let i = 0; i < LAYER_COUNT; i++) {
        const goal = i === s.activeT ? 1 : 0;
        s.act[i] = Math.abs(goal - s.act[i]!) < 0.002 ? goal : s.act[i]! + (goal - s.act[i]!) * (snap ? 1 : 0.16);
        const y = plateY(i, s.e);
        ys.push(y);
        const g = plateRefs.current[i];
        if (g) {
          g.setAttribute("transform", `translate(200 ${(y - 10 * s.act[i]!).toFixed(2)})`);
          g.setAttribute("opacity", String(lerp(1, lerp(0.58, 1, s.act[i]!), s.e).toFixed(3)));
        }
      }
      for (let i = 0; i < LAYER_COUNT - 1; i++) {
        const ln = lineRefs.current[i];
        if (!ln) continue;
        const y1 = ys[i]! + 70, y2 = ys[i + 1]! - 54;
        ln.setAttribute("y1", y1.toFixed(1));
        ln.setAttribute("y2", Math.max(y1, y2).toFixed(1));
        ln.setAttribute("opacity", String((s.e * 0.55).toFixed(3)));
      }
      const targetPip = ys[s.activeT]! - 10 - 62;
      s.pipY = !s.pipInit || snap ? targetPip : s.pipY + (targetPip - s.pipY) * 0.12;
      s.pipInit = true;
      pipRef.current?.setAttribute("transform", `translate(232 ${s.pipY.toFixed(2)})`);
    };

    const loop = () => {
      raf = 0;
      if (!visible) return;
      measure();
      draw(reduceMq.matches);
      raf = requestAnimationFrame(loop);
    };
    const kick = () => {
      if (!raf && visible) raf = requestAnimationFrame(loop);
    };

    const io = new IntersectionObserver(([en]) => {
      visible = !!en?.isIntersecting;
      if (visible) kick();
    }, { rootMargin: "100px 0px" });
    io.observe(sec);
    const onStatic = () => {
      measure();
      draw(true);
    };
    staticMq.addEventListener("change", onStatic);
    measure();
    draw(true);
    return () => {
      visible = false;
      if (raf) cancelAnimationFrame(raf);
      io.disconnect();
      staticMq.removeEventListener("change", onStatic);
    };
  }, []);

  const jump = (i: number) => {
    const sec = secRef.current;
    if (!sec) return;
    if (window.matchMedia(STATIC_MQ).matches) {
      st.current.activeT = i;
      activeRef.current = i;
      setActive(i);
      return;
    }
    const top = sec.getBoundingClientRect().top + window.scrollY;
    const range = sec.offsetHeight - window.innerHeight;
    window.scrollTo({ top: top + progressForLayer(i) * range, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };

  return (
    <section className="xv" id="how" ref={secRef} aria-labelledby="xv-title">
      <div className="xv-sticky">
        <div className="xv-head">
          <p className="lp-kicker">How it works</p>
          <h2 id="xv-title">Take it apart.</h2>
          <p className="xv-sub"><span className="xv-sub-scroll">Scroll to pull Preflight into five layers. </span><span className="xv-sub-tap">Tap a number to pull Preflight into five layers. </span>Pip rides down the stack; the dots are claims from a rules page falling through it.</p>
        </div>

        <div className="xv-body">
          <div className="xv-stagewrap">
            <div className="xv-stage">
              <svg className="xv-svg" viewBox="0 0 400 600" role="img" aria-label="Exploded view of Preflight's five layers: Read, Prove, Compute, Check, Watch">
                {Array.from({ length: LAYER_COUNT - 1 }, (_, i) => (
                  <line key={i} ref={(el) => { lineRefs.current[i] = el; }} x1="200" x2="200" y1="0" y2="0" stroke="#ffffff" strokeWidth="2" strokeDasharray="3 6" strokeLinecap="round" opacity="0" />
                ))}
                {LAYERS.map((l, i) => {
                  const info = spriteInfo(l.sprite);
                  const sc = l.sprite === "quote" ? 3.2 : 3;
                  return (
                    <g key={l.key} ref={(el) => { plateRefs.current[i] = el; }} className="xv-plate">
                      <path d={PLATE_LEFT} fill={l.left} />
                      <path d={PLATE_RIGHT} fill={l.right} />
                      <path d={PLATE_TOP} fill={l.top} />
                      <path d="M-86 0 L0 43 L86 0" fill="none" stroke="#ffffff" strokeOpacity="0.35" strokeWidth="2" strokeDasharray="2 6" strokeLinecap="round" />
                      <path d={PLATE_EDGE} fill="none" stroke="#f2622a" strokeWidth="5" strokeLinejoin="round" />
                      <text className="xv-plate-label" x="-114" y="5" textAnchor="end">{`0${i + 1} ${l.label}`}</text>
                      <g transform={`translate(${(-info.w * sc) / 2} ${-info.h * sc + 14})`}>
                        <g className="xv-prop"><PixelGroup name={l.sprite} scale={sc} /></g>
                      </g>
                    </g>
                  );
                })}
                <g ref={pipRef}>
                  <g className="pip-bob"><PixelGroup name="pip" scale={2.3} /></g>
                </g>
              </svg>
              <Particles mode="flow" className="xv-canvas" getExplode={() => st.current.e} />
            </div>
            <div className="xv-dots" role="group" aria-label="Jump to a layer">
              {LAYERS.map((l, i) => (
                <button key={l.key} type="button" className="xv-dot" aria-current={active === i} aria-label={`Layer ${i + 1}: ${l.title}`} onClick={() => jump(i)}>
                  <span>{i + 1}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="xv-right">
            <ol className="xv-notes">
              {LAYERS.map((l, i) => (
                <li key={l.key} className={active === i ? "on" : ""}>
                  <p className="xv-kicker">Layer {i + 1} of {LAYER_COUNT} &middot; in the app: <b>{l.where}</b></p>
                  <h3>{l.title}</h3>
                  <p className="xv-what">{l.what}</p>
                  {WIDGETS[l.key]}
                </li>
              ))}
            </ol>
            <p className="xv-legend" aria-hidden="true">
              <i style={{ background: "#fff" }} />claim <i style={{ background: "#8791a5" }} />unverified <i style={{ background: "#f2b632" }} />quoted <i style={{ background: "#3ddc97" }} />verified <i style={{ background: "#ff6b5e" }} />disputed
            </p>
            <p className="xv-disclaimer">Illustrative animation, not live data.</p>
          </div>
        </div>
      </div>
    </section>
  );
}
