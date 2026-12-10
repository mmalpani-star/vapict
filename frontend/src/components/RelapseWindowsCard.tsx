"use client";

import type { RelapseCard } from "@/lib/types";
import { GUIDE, type FocusKey } from "@/lib/focus";
import { RailModule, fmtClock, useCountdown } from "./ui";

/** Split a (possibly midnight-wrapping) window into % segments on a 24h bar. */
function segments(start: number, end: number): [number, number][] {
  const s = (start / 1440) * 100;
  const e = (end / 1440) * 100;
  return end > start ? [[s, e - s]] : [[s, 100 - s], [0, e]];
}

export default function RelapseWindowsCard({
  data,
  anchor,
  focus,
  onFocus,
  guide,
}: {
  data: RelapseCard;
  anchor: number;
  focus: FocusKey;
  onFocus: (k: FocusKey) => void;
  guide: boolean;
}) {
  const [a, b] = data.windows;
  const aStart = useCountdown(a.seconds_to_start, anchor);
  const aEnd = useCountdown(a.seconds_to_end, anchor);
  const bStart = useCountdown(b.seconds_to_start, anchor);
  const bEnd = useCountdown(b.seconds_to_end, anchor);
  const live = [
    { w: a, toStart: aStart, toEnd: aEnd, tag: "A" },
    { w: b, toStart: bStart, toEnd: bEnd, tag: "B" },
  ].map((x) => ({ ...x, active: x.w.status === "active" || x.toStart === 0 }));
  const active = live.find((x) => x.active);
  const next = active ?? live.reduce((m, x) => (x.toStart < m.toStart ? x : m));

  const max = Math.max(...data.hourly_profile);
  const path = data.hourly_profile
    .map((v, h) => `${h === 0 ? "M" : "L"}${((h + 0.5) / 24) * 100},${22 - (v / max) * 18}`)
    .join(" ");

  return (
    <RailModule
      index={2}
      id="relapse"
      title="Peak craving windows"
      focus={focus}
      onFocus={onFocus}
      guide={guide}
      guideText={GUIDE.relapse}
      meta={<>Circular kernel density on your puff times · last 21 days, recent days weigh more</>}
    >
      {/* countdown readout */}
      <div className="flex items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] tracking-[0.12em] text-mute uppercase">
            {active ? (
              <span className="text-signal">
                <span className="blink">●</span> Window {active.tag} active · ends in
              </span>
            ) : (
              <>Next window {next.tag} in</>
            )}
          </p>
          <p className={`mt-1 font-mono text-[54px] leading-none font-medium tracking-[-0.03em] tabular-nums ${active ? "text-signal" : ""}`}>
            {fmtClock(active ? active.toEnd : next.toStart)}
          </p>
        </div>
      </div>

      {/* 24h timeline */}
      <div className="relative mt-6">
        <svg viewBox="0 0 100 24" preserveAspectRatio="none" className="absolute inset-x-0 -top-6 h-6 w-full">
          <path d={path} fill="none" stroke="rgb(255 255 255 / 0.28)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        </svg>
        <div className="relative h-7 border border-hair bg-white/[0.02]">
          {[...Array(7)].map((_, i) => (
            <span key={i} className="absolute top-0 bottom-0 w-px bg-hair" style={{ left: `${((i + 1) * 3 * 100) / 24}%` }} />
          ))}
          {live.flatMap((x) =>
            segments(x.w.start_minute, x.w.end_minute).map(([l, w], j) => (
              <span
                key={`${x.tag}${j}`}
                className={`absolute top-0 bottom-0 ${x.active ? "bg-signal" : "bg-signal/70"}`}
                style={{ left: `${l}%`, width: `${w}%` }}
              >
                {j === 0 && <span className="absolute top-1/2 left-1.5 -translate-y-1/2 font-mono text-[10px] text-ink">{x.tag}</span>}
              </span>
            )),
          )}
          <span className="absolute -top-1 -bottom-1 w-[2px] bg-paper" style={{ left: `${(data.now_minute / 1440) * 100}%` }} />
        </div>
        <div className="mt-1.5 flex justify-between font-mono text-[10px] text-dim">
          {["00", "03", "06", "09", "12", "15", "18", "21", "24"].map((h) => (
            <span key={h}>{h}</span>
          ))}
        </div>
      </div>

      <ul className="mt-5 divide-y divide-hair border-y border-hair font-mono text-[12.5px]">
        {live.map((x) => (
          <li key={x.tag} className="flex items-center justify-between py-2.5 tabular-nums">
            <span>
              <span className={x.active ? "text-signal" : "text-mute"}>{x.tag}</span>
              <span className="ml-3 text-paper">{x.w.label}</span>
            </span>
            <span className="text-mute">
              {x.w.lift.toFixed(1)}× rate · ~{Math.round(x.w.avg_puffs_in_window)} puffs
            </span>
          </li>
        ))}
      </ul>
    </RailModule>
  );
}
