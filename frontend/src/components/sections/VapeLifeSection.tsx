"use client";

import type { ForecastInsight, TaperStatus } from "@/lib/types";
import { days, plural, shortDate, when } from "@/lib/format";
import { Eyebrow, useFlash } from "../ui";

const SOURCE_NOTE: Record<TaperStatus["usage"]["capacity_source"], string> = {
  box: "Based on the number on the box. Vapict will correct it once it learns how you really vape.",
  your_estimate: "Boxes usually promise more puffs than you really get, so this is adjusted to how fast you actually use it.",
  last_vapes: "Based on how many puffs your last vapes really gave you.",
};

/** 01 Vape life: puffs left, how long it will last, and the 4 → 14 day goal. */
export default function VapeLifeSection({
  taper,
  forecast,
  onStartNew,
}: {
  taper: TaperStatus;
  forecast: ForecastInsight;
  onStartNew: () => void;
}) {
  const { usage, pace, device, ladder, history } = taper;
  const left = Math.max(0, Math.round(usage.remaining_puffs));
  const flash = useFlash(left);
  const over = pace.status === "overusing";
  const empty = left === 0;
  const budget = Math.round(usage.daily_budget);
  const today = Math.round(usage.today_estimated);

  return (
    <div>
      <Eyebrow>Puffs left in this vape</Eyebrow>
      <p className={`mt-1 font-mono text-[68px] leading-none font-medium tracking-[-0.04em] tabular-nums ${flash} ${empty ? "text-signal" : ""}`}>
        {empty ? "0" : `~${left.toLocaleString()}`}
      </p>
      <div className="mt-4 h-3 bg-hair">
        <div className={`h-full transition-[width] duration-700 ${usage.remaining_pct < 20 ? "bg-signal" : "bg-paper/80"}`} style={{ width: `${Math.max(1, usage.remaining_pct)}%` }} />
      </div>
      <p className="mt-2 text-[13px] text-mute">
        {device.label} · out of about {Math.round(usage.capacity_puffs).toLocaleString()} puffs
      </p>

      {/* the goal */}
      <div className={`mt-7 border-l-2 pl-4 ${over ? "border-signal" : "border-[#18e08f]"}`}>
        {empty ? (
          <p className="text-[19px] leading-snug text-paper">
            Looks like this vape is empty. It lasted <span className="text-signal">{days(device.days_elapsed)}</span>.
          </p>
        ) : !pace.has_data ? (
          <p className="text-[17px] leading-snug text-paper">
            Answer a few “Did you puff?” check-ins and Vapict will tell you how long this vape will last.
          </p>
        ) : (
          <>
            <p className="text-[19px] leading-snug text-paper">
              At your pace it will run out <span className={over ? "text-signal" : "text-[#18e08f]"}>{when(forecast.empty_at)}</span>.
            </p>
            <p className="mt-1.5 text-[15px] text-paper/75">
              {forecast.on_track
                ? `That's on track for your goal of ${days(device.target_days)}.`
                : `That's ${days(Math.abs(forecast.days_vs_target))} short of your goal of ${days(device.target_days)} (${shortDate(device.target_end_at)}).`}
            </p>
          </>
        )}
      </div>

      {/* today */}
      {!empty && (
        <div className="mt-7 grid grid-cols-2 border-y border-hair">
          <div className="border-r border-hair py-4 pr-4">
            <Eyebrow>Today so far</Eyebrow>
            <p className={`mt-1 font-mono text-[34px] leading-none font-medium tabular-nums ${today > budget ? "text-signal" : ""}`}>{today}</p>
            <p className="mt-1 text-[13px] text-mute">puffs (some guessed)</p>
          </div>
          <div className="py-4 pl-4">
            <Eyebrow>Daily limit</Eyebrow>
            <p className="mt-1 font-mono text-[34px] leading-none font-medium text-mute tabular-nums">{budget}</p>
            <p className="mt-1 text-[13px] text-mute">puffs a day to last {days(device.target_days)}</p>
          </div>
        </div>
      )}

      {/* ladder */}
      <div className="mt-7">
        <Eyebrow>Your plan: make each vape last longer</Eyebrow>
        <ol className="mt-3 flex items-end gap-1.5">
          {ladder.steps.map((s, i) => {
            const current = s === ladder.current_target_days;
            const done = s < ladder.current_target_days;
            return (
              <li key={`${s}-${i}`} className="flex flex-1 flex-col items-center gap-1.5">
                <span
                  className={`w-full ${current ? "bg-signal" : done ? "bg-paper/60" : "border border-paper/25"}`}
                  style={{ height: `${14 + (s / ladder.goal_days) * 46}px` }}
                />
                <span className={`font-mono text-[11px] tabular-nums ${current ? "text-signal" : "text-mute"}`}>{s}d</span>
              </li>
            );
          })}
        </ol>
        <p className="mt-3 text-[14.5px] leading-relaxed text-paper/85">
          Your vapes used to last about {days(ladder.baseline_days)}. This one should last <span className="text-signal">{days(ladder.current_target_days)}</span>. Hit it and
          the next goal is {days(ladder.next_target_days)}, up to {days(ladder.goal_days)}.
        </p>
      </div>

      {history.length > 0 && (
        <div className="mt-7 border-t border-hair pt-5">
          <Eyebrow>Your last vapes</Eyebrow>
          <ul className="mt-3 space-y-2 text-[14px]">
            {history.slice(0, 4).map((h) => (
              <li key={h.started_at} className="flex justify-between gap-4">
                <span className="text-paper/85">
                  {h.label} · {shortDate(h.started_at)}
                </span>
                <span className={h.reached_target ? "text-[#18e08f]" : "text-mute"}>
                  {days(h.days_lasted)} {h.reached_target ? "✓ goal hit" : `of ${days(h.target_days)}`}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="mt-6 text-[12.5px] leading-relaxed text-dim">
        {SOURCE_NOTE[usage.capacity_source]} {taper.learning.checkins > 0 && `From ${plural(taper.learning.checkins, "check-in")} so far.`}
      </p>

      <button
        onClick={onStartNew}
        className={`mt-6 w-full border px-4 py-3 font-mono text-[12px] font-semibold tracking-[0.12em] uppercase transition-colors ${
          empty ? "border-signal bg-signal text-ink hover:opacity-85" : "border-hair text-paper hover:border-signal hover:text-signal"
        }`}
      >
        Finished this vape? Start a new one
      </button>
    </div>
  );
}
