"use client";

import type { RelapseCard } from "@/lib/types";
import { Eyebrow, fmtHM, useCountdown } from "../ui";

function partOfDay(minute: number): string {
  const h = Math.floor(minute / 60);
  if (h >= 5 && h < 12) return "Morning";
  if (h >= 12 && h < 17) return "Afternoon";
  if (h >= 17 && h < 21) return "Evening";
  return "Late night";
}

function howMuchMore(lift: number): string {
  const x = Math.round(lift * 2) / 2;
  return x <= 1 ? "a bit more than usual" : `about ${x % 1 ? x.toFixed(1) : x.toFixed(0)}× as much as usual`;
}

/** Window as % segments of a 24h bar (handles windows that pass midnight). */
function segments(start: number, end: number): [number, number][] {
  const s = (start / 1440) * 100;
  const e = (end / 1440) * 100;
  return end > start ? [[s, e - s]] : [[s, 100 - s], [0, e]];
}

export default function CravingSection({ data, anchor }: { data: RelapseCard; anchor: number }) {
  const [a, b] = data.windows;
  const aStart = useCountdown(a.seconds_to_start, anchor);
  const aEnd = useCountdown(a.seconds_to_end, anchor);
  const bStart = useCountdown(b.seconds_to_start, anchor);
  const bEnd = useCountdown(b.seconds_to_end, anchor);
  const rows = [
    { w: a, toStart: aStart, toEnd: aEnd },
    { w: b, toStart: bStart, toEnd: bEnd },
  ].map((r) => ({ ...r, now: r.w.status === "active" || r.toStart === 0 }));
  const active = rows.find((r) => r.now);
  const next = rows.reduce((m, r) => (r.toStart < m.toStart ? r : m));

  return (
    <div>
      {/* Headline: what's happening right now */}
      {active ? (
        <div className="border-l-2 border-signal pl-4">
          <p className="text-[13px] font-semibold tracking-[0.12em] text-signal uppercase">
            <span className="blink">●</span> Craving time right now
          </p>
          <p className="mt-1 text-[19px] leading-snug text-paper">
            This is one of your heaviest times. It ends in <span className="font-mono tabular-nums">{fmtHM(active.toEnd)}</span>.
          </p>
        </div>
      ) : (
        <div>
          <Eyebrow>Next craving time starts in</Eyebrow>
          <p className="mt-1 font-mono text-[60px] leading-none font-medium tracking-[-0.03em] tabular-nums">{fmtHM(next.toStart)}</p>
          <p className="mt-2 text-[17px] text-paper">at {next.w.start_label}</p>
        </div>
      )}

      {/* The two times, in words */}
      <Eyebrow className="mt-8">Your two craving times every day</Eyebrow>
      <ul className="mt-3 space-y-3">
        {rows.map((r) => (
          <li key={r.w.label} className={`border p-4 ${r.now ? "border-signal bg-signal/10" : "border-hair"}`}>
            <p className="font-mono text-[12px] tracking-[0.1em] text-mute uppercase">{partOfDay(r.w.start_minute)}</p>
            <p className="mt-1 text-[22px] font-medium tracking-tight text-paper tabular-nums">
              {r.w.start_label} – {r.w.end_label}
            </p>
            <p className="mt-1 text-[14.5px] text-paper/75">You vape {howMuchMore(r.w.lift)} at this time.</p>
          </li>
        ))}
      </ul>

      {/* Simple day bar */}
      <div className="mt-8">
        <Eyebrow>Your day</Eyebrow>
        <div className="relative mt-6 h-9 bg-white/[0.05]">
          {[25, 50, 75].map((x) => (
            <span key={x} className="absolute top-0 bottom-0 w-px bg-ink" style={{ left: `${x}%` }} />
          ))}
          {rows.flatMap((r) =>
            segments(r.w.start_minute, r.w.end_minute).map(([l, w], j) => (
              <span key={`${r.w.label}${j}`} className="absolute top-0 bottom-0 bg-signal" style={{ left: `${l}%`, width: `${w}%` }} />
            )),
          )}
          <span className="absolute -top-5 -bottom-1 w-[2px] bg-paper" style={{ left: `${(data.now_minute / 1440) * 100}%` }}>
            <span className="absolute -top-0.5 left-1.5 font-mono text-[10px] whitespace-nowrap text-paper uppercase">now</span>
          </span>
        </div>
        <div className="mt-2 grid grid-cols-4 text-center text-[12px] text-mute">
          <span>Night</span>
          <span>Morning</span>
          <span>Afternoon</span>
          <span>Evening</span>
        </div>
        <p className="mt-3 flex items-center gap-2 text-[12.5px] text-dim">
          <span className="inline-block h-2.5 w-4 bg-signal" /> = when you vape the most
        </p>
      </div>

      <p className="mt-7 border-t border-hair pt-4 text-[15px] leading-relaxed text-paper/85">
        <span className="text-signal">Tip:</span> plan something to keep your hands busy just before {next.w.start_label}: a walk, a drink of water, or chewing gum.
      </p>
    </div>
  );
}
