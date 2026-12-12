"use client";

import type { CohortInsight, DayResult, TaperStatus } from "@/lib/types";
import { Eyebrow, useFlash } from "../ui";

const weekday = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { weekday: "short" });

/** Your successful days (under the daily limit), then you vs. 100 people who vape. */
export default function CompareSection({ data, taper }: { data: CohortInsight; taper: TaperStatus }) {
  const less = Math.min(99, Math.max(0, Math.round(data.percentile)));
  const flash = useFlash(less);
  const heavy = less >= 50;
  const unit = (n: number) => (n === 1 ? "puff" : "puffs");

  return (
    <div>
      <SuccessDays taper={taper} />
      <div className="mt-9 border-t border-hair pt-7">
      <p className={`text-[26px] leading-tight font-medium tracking-[-0.01em] text-paper ${flash}`}>
        {heavy ? (
          <>
            You vape more than <span className="font-mono text-signal tabular-nums">{less}</span> out of 100 people who vape.
          </>
        ) : (
          <>
            You vape less than <span className="font-mono text-signal tabular-nums">{100 - less}</span> out of 100 people who vape.
          </>
        )}
      </p>

      {/* 10 x 10 people grid */}
      <div className="mt-6 grid w-full max-w-[320px] grid-cols-10 gap-[7px]" aria-label={`${less} of 100 people vape less than you`}>
        {Array.from({ length: 100 }, (_, i) => (
          <span
            key={i}
            className={`aspect-square rounded-full transition-colors duration-500 ${
              i === less ? "bg-signal ring-2 ring-signal/40 ring-offset-2 ring-offset-ink" : i < less ? "bg-paper/55" : "border border-paper/30"
            }`}
          />
        ))}
      </div>
      <div className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-[12.5px] text-mute">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-signal" /> You
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-paper/55" /> Vape less than you
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border border-paper/40" /> Vape more than you
        </span>
      </div>

      <div className="mt-8 grid grid-cols-2 border-y border-hair">
        <div className="border-r border-hair py-4 pr-4">
          <Eyebrow>You</Eyebrow>
          <p className="mt-1 font-mono text-[34px] leading-none font-medium tabular-nums">{Math.round(data.daily_puffs)}</p>
          <p className="mt-1 text-[13px] text-mute">puffs a day</p>
        </div>
        <div className="py-4 pl-4">
          <Eyebrow>Typical vaper</Eyebrow>
          <p className="mt-1 font-mono text-[34px] leading-none font-medium text-mute tabular-nums">{Math.round(data.cohort_median)}</p>
          <p className="mt-1 text-[13px] text-mute">puffs a day</p>
        </div>
      </div>

      <p className="mt-5 text-[16px] leading-relaxed text-paper/90">
        {data.in_top_10 ? (
          <>
            You&apos;re one of the <span className="text-signal">heaviest 10%</span> of vapers. Cutting just {data.puffs_to_exit_top10}{" "}
            {unit(data.puffs_to_exit_top10)} a day would get you out of that group.
          </>
        ) : (
          <>
            You&apos;re {Math.ceil(data.p90_threshold - data.daily_puffs)} {unit(Math.ceil(data.p90_threshold - data.daily_puffs))} a day
            away from the heaviest 10% of vapers.
          </>
        )}
      </p>
      </div>
    </div>
  );
}

/** Days you stayed under your daily limit, worked out from your own answers. */
function SuccessDays({ taper }: { taper: TaperStatus }) {
  const { successful_days: ok, tracked_days: n, streak, days } = taper;
  const shown = days.slice(-14);
  return (
    <div>
      <p className="text-[26px] leading-tight font-medium tracking-[-0.01em] text-paper">
        {n === 0 ? (
          "Your first full day is still in progress."
        ) : (
          <>
            You stayed under your limit on <span className="font-mono text-[#18e08f] tabular-nums">{ok}</span> of {n} day{n === 1 ? "" : "s"}.
          </>
        )}
      </p>
      {streak > 1 && <p className="mt-2 text-[15px] text-[#18e08f]">{streak} days in a row. Keep it going.</p>}
      {shown.length > 0 && (
        <div className="mt-5 flex flex-wrap gap-1.5" aria-label="Day by day">
          {shown.map((d) => (
            <DayDot key={d.date} d={d} />
          ))}
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-[12.5px] text-mute">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 bg-[#18e08f]" /> Under your limit
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 bg-signal" /> Over
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 border border-paper/40" /> Today, so far
        </span>
      </div>
      <p className="mt-4 text-[14px] leading-relaxed text-paper/75">
        Your daily limit is the puffs a day that make this vape last {taper.device.target_days} days
        ({Math.round(taper.usage.daily_budget)} a day). Days with too few answers aren&apos;t counted.
      </p>
    </div>
  );
}

function DayDot({ d }: { d: DayResult }) {
  const cls = d.success === null ? "border border-paper/40 text-paper" : d.success ? "bg-[#18e08f] text-ink" : "bg-signal text-ink";
  return (
    <div
      title={`${d.date}: about ${Math.round(d.puffs)} of ${Math.round(d.limit)} puffs`}
      className={`grid h-12 w-11 place-items-center font-mono text-[10.5px] leading-tight ${cls}`}
    >
      <span className="text-center">
        {weekday(d.date)}
        <br />
        <span className="tabular-nums">{Math.round(d.puffs)}</span>
      </span>
    </div>
  );
}
