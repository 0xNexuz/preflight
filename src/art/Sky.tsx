import { PixelGroup } from "./Pixel";

type Puff = readonly [number, number, number];

function Cloud({ x, y, s = 1, o = 1 }: { x: number; y: number; s?: number; o?: number }) {
  const P: Puff[] = [[0, 0, 30], [34, -16, 38], [78, -8, 34], [112, 4, 26], [-30, 6, 22]];
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`} opacity={o}>
      <g fill="#cfe9f6" transform="translate(0 8)">
        {P.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={p[2]} />)}
        <rect x={-40} y={-2} width={176} height={28} rx={14} />
      </g>
      <g fill="#ffffff">
        {P.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={p[2]} />)}
        <rect x={-40} y={-2} width={176} height={28} rx={14} />
      </g>
    </g>
  );
}

const FAR: { x: number; y: number; s: number; o: number }[] = [
  { x: 90, y: 250, s: 0.9, o: 0.75 },
  { x: 330, y: 170, s: 0.6, o: 0.6 },
  { x: 560, y: 120, s: 0.8, o: 0.7 },
  { x: 880, y: 210, s: 1, o: 0.8 },
  { x: 1080, y: 130, s: 0.7, o: 0.6 },
];

/** Cloud sculptures on the horizon: the three things Preflight protects. Original shapes. */
function Skyline() {
  return (
    <g>
      {/* a stack of rules pages */}
      <g transform="translate(420 480)">
        <g transform="rotate(-8 0 0) translate(-34 -8)" fill="#e6f4fb"><rect x={-70} y={-190} width={140} height={190} rx={22} /></g>
        <rect x={-70} y={-190} width={140} height={190} rx={22} fill="#fff" />
        <g fill="#fff">{[[-70, -8, 30], [70, -8, 30], [0, 8, 34], [-60, -170, 24], [60, -176, 22]].map((c, i) => <circle key={i} cx={c[0]} cy={c[1]} r={c[2]} />)}</g>
        <path d="M30 -190 h18 a22 22 0 0 1 22 22 v18 z" fill="#dcedf7" />
        <g stroke="#9ec6e0" strokeWidth={7} strokeLinecap="round" opacity={0.7}>
          <path d="M-42 -132 h70" /><path d="M-42 -108 h84" /><path d="M-42 -84 h56" />
        </g>
        <path d="M-42 -58 h78" stroke="#f2b632" strokeWidth={9} strokeLinecap="round" opacity={0.85} />
      </g>
      {/* a clock tower: deadlines */}
      <g transform="translate(800 480)">
        <rect x={-34} y={-262} width={68} height={262} rx={14} fill="#fff" />
        <rect x={8} y={-262} width={26} height={262} rx={13} fill="#dcedf7" opacity={0.85} />
        <g fill="#fff">
          {[0, 1, 2, 3, 4, 5].flatMap((i) => [[-34, -20 - i * 44, 22], [34, -42 - i * 44, 22]]).map((c, i) => <circle key={i} cx={c[0]} cy={c[1]} r={c[2]} />)}
          <path d="M-46 -258 L46 -258 L0 -346 Z" />
          {[-34, 0, 34].map((cx, i) => <circle key={i} cx={cx} cy={-262} r={20} />)}
        </g>
        <circle cx={0} cy={-212} r={32} fill="#fff8e6" stroke="#14213d" strokeOpacity={0.5} strokeWidth={3} />
        <g stroke="#14213d" strokeWidth={3.5} strokeLinecap="round" opacity={0.75}><path d="M0 -212 V-236" /><path d="M0 -212 L17 -204" /></g>
      </g>
      {/* a shield: the page is checked before you trust it */}
      <g transform="translate(1050 480)">
        <path d="M-62 -210 H62 V-96 Q62 -26 0 8 Q-62 -26 -62 -96 Z" fill="#fff" />
        <path d="M18 -210 H62 V-96 Q62 -26 0 8 Q40 -30 18 -96 Z" fill="#dcedf7" opacity={0.8} />
        <g fill="#fff">{[-42, 0, 42].map((cx, i) => <circle key={i} cx={cx} cy={-206 - (i === 1 ? 10 : 0)} r={24} />)}</g>
        <path d="M-28 -112 L-6 -88 L32 -142" fill="none" stroke="#2bb3a3" strokeWidth={13} strokeLinecap="round" strokeLinejoin="round" />
      </g>
      <g transform="translate(150 500) scale(0.7)" opacity={0.85}>
        <rect x={-70} y={-190} width={140} height={190} rx={22} fill="#fff" />
        <path d="M-42 -132 h70 M-42 -108 h84" stroke="#9ec6e0" strokeWidth={7} strokeLinecap="round" opacity={0.7} />
      </g>
    </g>
  );
}

const BANK: Puff[] = [
  [40, 555, 90], [170, 535, 70], [300, 560, 100], [440, 537, 76], [570, 563, 96], [700, 535, 74],
  [830, 557, 98], [960, 535, 72], [1090, 561, 96], [1190, 541, 80],
];

/** The hero scene: sun, drifting clouds, cloud-built landmarks, and Pip's plane. */
export function Sky() {
  return (
    <svg className="sky-svg" viewBox="0 0 1200 560" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="skyG" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#a9dcf5" />
          <stop offset="0.55" stopColor="#7cc3ea" />
          <stop offset="1" stopColor="#d4eefb" />
        </linearGradient>
        <radialGradient id="sunG" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#fffbe6" stopOpacity="0.95" />
          <stop offset="0.35" stopColor="#fff3c4" stopOpacity="0.55" />
          <stop offset="1" stopColor="#fff3c4" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="1200" height="560" fill="url(#skyG)" />

      <g className="par par-1">
        <circle className="sun-glow" cx="190" cy="215" r="230" fill="url(#sunG)" />
        <circle cx="190" cy="215" r="58" fill="#fffbe6" />
      </g>

      <g className="par par-2">
        <g className="drift">
          <g>{FAR.map((c, i) => <Cloud key={i} {...c} />)}</g>
          <g transform="translate(1200 0)">{FAR.map((c, i) => <Cloud key={i} {...c} />)}</g>
        </g>
      </g>

      <g className="par par-3"><Skyline /></g>

      <g transform="translate(455 172)">
        <g className="par par-4">
          <g className="plane-move">
            <g className="plane-bob">
              <g transform="scale(3.2)">
                <path className="trail" d="M3 31 H-150" fill="none" stroke="#ffffff" strokeWidth="1.7" strokeDasharray="1.7 5.5" strokeLinecap="square" opacity="0.85" />
                <ellipse className="prop" cx="89.6" cy="31.5" rx="1.7" ry="11.5" fill="#62c48a" />
              </g>
              <PixelGroup name="plane" scale={3.2} />
            </g>
          </g>
        </g>
      </g>

      <g className="par par-5">
        <g fill="#cfe9f6" transform="translate(0 16)">{BANK.map((c, i) => <circle key={i} cx={c[0]} cy={c[1]} r={c[2]} />)}</g>
        <g fill="#ffffff">{BANK.map((c, i) => <circle key={i} cx={c[0]} cy={c[1]} r={c[2]} />)}</g>
      </g>
    </svg>
  );
}
