"use client";

import type { PercentileCard as P } from "@/lib/types";
import { GUIDE, type FocusKey } from "@/lib/focus";
import { Delta, RailModule, useFlash } from "./ui";

// Must match the backend histogram edges: geomspace(5, 900, 33)
const LO = 5;
const HI = 900;
const xOf = (puffs: number) => (Math.log(Math.min(Math.max(puffs, LO), HI) / LO) / Math.log(HI / LO)) * 100;

/** Smooth closed area path through bin centres (Catmull-Rom → cubic Bézier). */
function areaPath(h: number[], height: number): string {
  const pts = h.map((v, i) => [((i + 0.5) / h.length) * 100, height - v * (height - 2)] as const);
  let d = `M0,${height} L${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    d += ` C${p1[0] + (p2[0] - p0[0]) / 6},${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6},${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]},${p2[1]}`;
  }
  return `${d} L100,${height} Z`;
}

export default function PercentileCard({
  data,
  prev,
  focus,
  onFocus,
  guide,
}: {
  data: P;
  prev?: P;
  focus: FocusKey;
  onFocus: (k: FocusKey) => void;
  guide: boolean;
}) {
  const flash = useFlash(data.top_pct);
  const heavy = data.top_pct <= 50;
  const H = 40;
  const d = areaPath(data.histogram, H);
  const xp90 = xOf(data.p90_threshold);
  const xu = xOf(data.daily_puffs);

  return (
    <RailModule
      index={4}
      id="cohort"
      title="Cohort rank"
      focus={focus}
      onFocus={onFocus}
      guide={guide}
      guideText={GUIDE.cohort}
      meta={<>Exact percentile among {data.cohort_size.toLocaleString()} reference vapers · your puffs/day = ½ last 24h + ½ weekly average</>}
    >
      <div className="flex items-baseline gap-3">
        <span className="font-mono text-[11px] tracking-[0.12em] text-mute uppercase">{heavy ? "Top" : "Lighter than"}</span>
        <span className={`font-mono text-[76px] leading-[0.9] font-medium tracking-[-0.04em] tabular-nums ${flash}`}>
          {heavy ? data.top_pct.toFixed(1) : Math.round(data.top_pct)}
          <span className="text-[0.5em] text-mute">%</span>
        </span>
        <Delta value={data.top_pct} prev={prev?.top_pct} worseWhenUp={false} />
      </div>
      <p className="mt-3 text-[17px] text-paper">
        <span className="text-signal">→</span> {data.subline}
      </p>

      {/* distribution curve, log puffs/day */}
      <div className="relative mt-6">
        <svg viewBox={`0 0 100 ${H}`} preserveAspectRatio="none" className="h-16 w-full overflow-visible">
          <defs>
            <clipPath id="top10">
              <rect x={xp90} y="0" width={100 - xp90} height={H} />
            </clipPath>
          </defs>
          <path d={d} fill="rgb(244 244 245 / 0.07)" stroke="rgb(244 244 245 / 0.45)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          <path d={d} fill="rgb(255 77 45 / 0.22)" stroke="none" clipPath="url(#top10)" />
          <line x1={xp90} x2={xp90} y1="0" y2={H} stroke="rgb(244 244 245 / 0.5)" strokeDasharray="2 2" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          <line x1={xu} x2={xu} y1="-4" y2={H} stroke="#ff4d2d" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        </svg>
        <span className="absolute -top-5 -translate-x-1/2 font-mono text-[10px] text-signal" style={{ left: `${xu}%` }}>
          YOU · {Math.round(data.daily_puffs)}
        </span>
        <span className="absolute bottom-1 -translate-x-full pr-1.5 font-mono text-[10px] text-mute" style={{ left: `${xp90}%` }}>
          TOP 10% ▸
        </span>
        <div className="mt-1.5 flex justify-between border-t border-hair pt-1.5 font-mono text-[10px] text-dim tabular-nums">
          <span>5</span>
          <span>median {Math.round(data.cohort_median)}</span>
          <span>cut-off {Math.round(data.p90_threshold)}</span>
          <span>900 puffs/day</span>
        </div>
      </div>
    </RailModule>
  );
}
