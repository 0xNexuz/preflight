import { useEffect, useRef, useState } from "react";
import { Brand } from "./Brand";
import { Sky } from "./Sky";
import { Particles } from "./Particles";
import { Pixel } from "./Pixel";
import { Why } from "./Why";
import { Explode } from "./Explode";
import { AppMap } from "./AppMap";
import { clamp01 } from "./pure";

/**
 * The story page. Hero: take off. Why: three ways an event gets you. Explode: the pipeline taken apart.
 * Map: the workspace flattened, so you know where to click. Final: land in the app.
 */
/** `onBack` is set when a signed-in user is re-reading the tour: the buttons then return to their workspace and never create a new one. */
export function Landing({ onCreate, error, onBack }: { onCreate: () => Promise<void>; error: string | null; onBack?: () => void }) {
  const [busy, setBusy] = useState(false);
  const heroRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = heroRef.current;
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const hover = window.matchMedia("(hover: hover)");
    let raf = 0;
    const update = () => {
      raf = 0;
      if (reduce.matches) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty("--sy", clamp01(-r.top / Math.max(1, r.height)).toFixed(3));
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    const onMove = (ev: PointerEvent) => {
      if (reduce.matches || !hover.matches) return;
      el.style.setProperty("--px", ((ev.clientX / window.innerWidth) * 2 - 1).toFixed(3));
      el.style.setProperty("--py", ((ev.clientY / window.innerHeight) * 2 - 1).toFixed(3));
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pointermove", onMove, { passive: true });
    update();
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pointermove", onMove);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  const go = async () => {
    if (onBack) {
      onBack();
      return;
    }
    setBusy(true);
    try {
      await onCreate();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="lp">
      <section className="lp-hero" ref={heroRef} aria-labelledby="lp-title">
        <div className="lp-sky" aria-hidden="true">
          <Sky />
          <Particles mode="ambient" className="lp-kites" />
        </div>
        <div className="lp-dome" aria-hidden="true" />
        <header className="lp-top">
          <Brand />
          <nav className="lp-nav" aria-label="On this page">
            <a href="#how">How it works</a>
            <a href="#map">Find your way</a>
            {onBack && <button type="button" className="lp-navbtn" onClick={onBack}>My workspace</button>}
          </nav>
        </header>
        <div className="lp-herotext">
          <p className="lp-kicker">Pre-flight checks for hackathon rules</p>
          <h1 id="lp-title">Know your hackathon rules before the deadline knows you.</h1>
          <p className="lp-lede">Paste the rules page of every event you are entering. Preflight pulls out the deadlines and requirements, proves each one with a quote from the page, and warns you when two events clash.</p>
          <div className="lp-cta">
            <button className="btn lp-btn" disabled={busy} onClick={() => void go()}>{onBack ? "Back to my workspace" : busy ? "Opening..." : "Open a private workspace"}</button>
            <a className="lp-link" href="#how">See how it works <span aria-hidden="true">&darr;</span></a>
          </div>
          <p className="lp-note">{onBack ? "Your workspace is exactly as you left it." : "No account. Your workspace lives at a private link: keep it to yourself, anyone holding it can edit it."}</p>
          {error && <p className="err lp-err" role="alert">{error}</p>}
        </div>
      </section>

      <Why />
      <Explode />
      <AppMap />

      <section className="lp-final" aria-labelledby="final-title">
        <div className="lp-wrap lp-final-in">
          <Pixel name="plane" className="lp-landed" />
          <h2 id="final-title">Cleared for takeoff.</h2>
          <p>Open a workspace, add your first event, and let Pip check the rules while you build.</p>
          <button className="btn lp-btn" disabled={busy} onClick={() => void go()}>{onBack ? "Back to my workspace" : busy ? "Opening..." : "Open a private workspace"}</button>
          <p className="lp-fine">Preflight reads pages for you and can still be wrong. Always confirm the final deadline on the organiser&rsquo;s own page. What is stored: the rules text and links you add, your timezone, and a hash of your workspace link. Your network address is kept only as a one-way hash for a daily rate limit.</p>
        </div>
      </section>
    </div>
  );
}
