import { useEffect, useRef } from "react";
import { FATE_COLOR, clamp01, fateAfter, lerp, plateY, type Fate } from "./pure";

type Props =
  | { mode: "ambient"; className?: string }
  | { mode: "flow"; className?: string; getExplode: () => number };

const KITE_COLORS = ["#e8544a", "#62c48a", "#f2b632", "#ffffff", "#f2622a", "#9fd4f2"];

interface Kite { x: number; y: number; s: number; rot: number; vr: number; vx: number; vy: number; ph: number; color: string }
interface Spark { p: number; fate: Fate; ph: number; sp: number; sz: number; drift: number; a: number; rot: number; vr: number; r1: number; r2: number }

/**
 * One canvas, two jobs. "ambient": paper kites drifting past the plane (decoration).
 * "flow": claims falling through the five layers of the exploded view (an explanation, not data).
 * Pauses when off screen or in a hidden tab, and draws one still frame under reduced motion.
 */
export function Particles(props: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const hover = window.matchMedia("(hover: hover)");
    let w = 0, h = 0, raf = 0, running = false, visible = true, last = 0, t = 0, spawnAcc = 0;
    let kites: Kite[] = [];
    let sparks: Spark[] = [];
    const pointer = { x: -999, y: -999 };

    const makeKite = (anywhere: boolean): Kite => ({
      x: anywhere ? Math.random() * w : w + 20,
      y: Math.random() * h * 0.92,
      s: (w < 700 ? 4 : 6) + Math.random() * (w < 700 ? 5 : 8),
      rot: Math.random() * Math.PI * 2,
      vr: (Math.random() - 0.5) * 0.9,
      vx: -(10 + Math.random() * 22),
      vy: -(1 + Math.random() * 6),
      ph: Math.random() * 6.28,
      color: KITE_COLORS[Math.floor(Math.random() * KITE_COLORS.length)]!,
    });

    const drawKites = () => {
      ctx.clearRect(0, 0, w, h);
      for (const k of kites) {
        ctx.save();
        ctx.translate(k.x, k.y);
        ctx.rotate(k.rot);
        ctx.fillStyle = k.color;
        ctx.beginPath();
        ctx.moveTo(0, -k.s * 1.2);
        ctx.lineTo(k.s * 0.7, 0);
        ctx.lineTo(0, k.s * 1.4);
        ctx.lineTo(-k.s * 0.7, 0);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = "rgba(20,33,61,0.28)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, -k.s * 1.2);
        ctx.lineTo(0, k.s * 1.4);
        ctx.stroke();
        ctx.restore();
      }
    };

    const stepKites = (dt: number) => {
      const push = hover.matches;
      for (let i = 0; i < kites.length; i++) {
        const k = kites[i]!;
        k.x += k.vx * dt;
        k.y += k.vy * dt + Math.sin(t * 0.9 + k.ph) * 0.18;
        k.rot += k.vr * dt;
        if (push) {
          const dx = k.x - pointer.x, dy = k.y - pointer.y, d2 = dx * dx + dy * dy;
          if (d2 < 9000 && d2 > 1) {
            const f = (1 - d2 / 9000) * 60 * dt, d = Math.sqrt(d2);
            k.x += (dx / d) * f;
            k.y += (dy / d) * f;
          }
        }
        if (k.x < -24 || k.y < -24) kites[i] = makeKite(false);
      }
    };

    // ---- flow mode -------------------------------------------------------------------------------
    const kScale = () => w / 400;
    const flowY = (p: number, e: number): number => {
      if (p <= 0) return plateY(0, e) + p * 70;
      const i = Math.min(3, Math.floor(p));
      const f = p - i;
      return lerp(plateY(i, e), plateY(i + 1, e), f);
    };

    const spawn = (): Spark => ({
      p: -1.3, fate: "claim", ph: Math.random() * 6.28, sp: 0.26 + Math.random() * 0.1, sz: 4 + Math.random() * 3,
      drift: 0, a: 1, rot: Math.random() * 3, vr: (Math.random() - 0.5) * 2, r1: Math.random(), r2: Math.random(),
    });

    const stepSparks = (dt: number) => {
      const rate = w < 500 ? 3.2 : 4.6;
      spawnAcc += dt * rate;
      while (spawnAcc >= 1 && sparks.length < 46) {
        sparks.push(spawn());
        spawnAcc -= 1;
      }
      if (spawnAcc > 1) spawnAcc = 0;
      for (const s of sparks) {
        const before = Math.floor(s.p);
        s.p += s.sp * dt * (s.fate === "ghost" ? 0.55 : 1);
        s.rot += s.vr * dt;
        const now = Math.floor(s.p);
        if (now > before && now >= 0 && now <= 4) s.fate = fateAfter(now, s.fate, now === 1 ? s.r1 : s.r2);
        if (s.fate === "ghost") {
          s.drift += dt * 34;
          s.a -= dt * 0.55;
        } else if (s.p > 4) s.a = clamp01(1 - (s.p - 4) / 0.2);
      }
      sparks = sparks.filter((s) => s.a > 0.02 && s.p < 4.25);
    };

    const drawSparks = (e: number) => {
      ctx.clearRect(0, 0, w, h);
      const k = kScale();
      for (const s of sparks) {
        const x = (200 + Math.sin(s.ph + s.p * 2.2) * 22 + s.drift) * k;
        const y = (flowY(s.p, e) - 12) * k;
        const size = s.sz * k * 1.25;
        ctx.save();
        ctx.globalAlpha = Math.min(1, s.a) * clamp01((s.p + 1.3) / 0.5);
        ctx.translate(x, y);
        ctx.rotate(s.rot);
        ctx.fillStyle = FATE_COLOR[s.fate];
        ctx.fillRect(-size / 2, -size / 2, size, size);
        if (s.fate === "ghost") {
          ctx.strokeStyle = "rgba(255,255,255,0.55)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(-size / 2 - 1, 0);
          ctx.lineTo(size / 2 + 1, 0);
          ctx.stroke();
        }
        ctx.restore();
      }
    };

    // ---- loop ------------------------------------------------------------------------------------
    const frame = (dt: number) => {
      const p = propsRef.current;
      t += dt;
      if (p.mode === "ambient") {
        stepKites(dt);
        drawKites();
      } else {
        stepSparks(dt);
        drawSparks(p.getExplode());
      }
    };
    const tick = (now: number) => {
      raf = 0;
      if (!running) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      frame(dt);
      raf = requestAnimationFrame(tick);
    };
    const start = () => {
      if (running || reduce.matches || !visible || document.hidden || !w) return;
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(tick);
    };
    const stop = () => {
      running = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    };

    const resize = () => {
      const r = cv.getBoundingClientRect();
      w = r.width;
      h = r.height;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.max(1, Math.round(w * dpr));
      cv.height = Math.max(1, Math.round(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (propsRef.current.mode === "ambient") {
        const n = Math.max(10, Math.min(34, Math.round((w * h) / 34000)));
        kites = Array.from({ length: n }, () => makeKite(true));
        if (reduce.matches) drawKites();
      } else {
        sparks = [];
        ctx.clearRect(0, 0, w, h);
      }
      if (reduce.matches === false) start();
    };

    const onPointer = (ev: PointerEvent) => {
      const r = cv.getBoundingClientRect();
      pointer.x = ev.clientX - r.left;
      pointer.y = ev.clientY - r.top;
    };
    const ro = new ResizeObserver(resize);
    ro.observe(cv);
    const io = new IntersectionObserver(([en]) => {
      visible = !!en?.isIntersecting;
      if (visible) start();
      else stop();
    });
    io.observe(cv);
    const onVis = () => (document.hidden ? stop() : start());
    const onReduce = () => {
      if (reduce.matches) {
        stop();
        if (propsRef.current.mode === "ambient") drawKites();
        else ctx.clearRect(0, 0, w, h);
      } else start();
    };
    document.addEventListener("visibilitychange", onVis);
    reduce.addEventListener("change", onReduce);
    if (propsRef.current.mode === "ambient") window.addEventListener("pointermove", onPointer, { passive: true });
    resize();
    return () => {
      stop();
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      reduce.removeEventListener("change", onReduce);
      window.removeEventListener("pointermove", onPointer);
    };
  }, []);

  return <canvas ref={ref} className={props.className} aria-hidden="true" />;
}
