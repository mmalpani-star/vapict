"use client";

import type { CravingFeedbackPrompt, CravingWindow, Dashboard, DayResult } from "@/lib/types";
import CravingFeedbackAsk from "./CravingFeedbackAsk";
import type { SectionKey } from "@/lib/focus";
import { fmtHM, useCountdown } from "./ui";

const weekday = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, {
    weekday: "narrow",
  });

const Kicker = ({ children }: { children: React.ReactNode }) => (
  <p className="font-mono text-[10px] tracking-[0.14em] text-dim uppercase">
    {children}
  </p>
);

/**
 * Laptop-only right side of the main screen: when your next craving time starts (so the
 * task is ready before it hits), and how many days you've stayed under your limit.
 */
export default function RightRail({
  data,
  anchor,
  onOpen,
  onFeedback,
}: {
  data: Dashboard;
  anchor: number;
  onOpen: (k: SectionKey) => void;
  onFeedback: (p: CravingFeedbackPrompt, accurate: boolean) => Promise<boolean>;
}) {
  const craving = data.insights.craving;
  const next = [...craving.windows].sort((a, b) =>
    a.status === "active"
      ? -1
      : b.status === "active"
        ? 1
        : a.seconds_to_start - b.seconds_to_start,
  );
  const t = data.taper;

  return (
    <>
      {/* top right: craving times, and "was it right?" so the model learns how accurate it is */}
      <div className="pointer-events-auto absolute top-6 right-6 hidden w-[300px] border border-hair bg-ink/80 px-4 py-3.5 backdrop-blur-sm xl:block">
        <div className="flex items-baseline justify-between gap-3">
          <Kicker>Your craving times</Kicker>
          <button
            onClick={() => onOpen("relapse")}
            className="font-mono text-[10px] tracking-[0.1em] text-mute uppercase hover:text-paper"
          >
            Details →
          </button>
        </div>
        {craving.ready && next.length > 0 ? (
          <>
            <ul className="mt-2 space-y-2">
              {next.map((w) => (
                <WindowRow key={w.start_minute} w={w} anchor={anchor} />
              ))}
            </ul>
            <p className="mt-3 text-[13px] leading-snug text-mute">
              {data.notifications.settings.intervention_enabled
                ? "Vapict alerts you as each one starts. Have your task ready."
                : "Turn on craving alerts in the bell menu to get a nudge as each one starts."}
            </p>
            {craving.feedback_prompt && (
              <div className="mt-3">
                <CravingFeedbackAsk prompt={craving.feedback_prompt} onAnswer={onFeedback} />
              </div>
            )}
            {craving.feedback_total > 0 && (
              <p className="mt-2 text-[12px] text-dim">
                Right {craving.feedback_yes} of {craving.feedback_total} times, by your answers.
              </p>
            )}
          </>
        ) : (
          <>
            <p className="mt-1.5 text-[16px] leading-snug text-paper">
              Still learning when you crave
            </p>
            <div className="mt-2.5 h-1 w-full bg-white/10">
              <div
                className="h-1 bg-signal"
                style={{
                  width: `${Math.round(Math.min(1, craving.progress) * 100)}%`,
                }}
              />
            </div>
            <p className="mt-2 text-[13px] leading-snug text-mute">
              Keep answering “Did you puff?”. Your craving times show up here
              after a few days.
            </p>
          </>
        )}
      </div>

      {/* bottom right: days under the limit */}
      <button
        onClick={() => onOpen("cohort")}
        className="pointer-events-auto absolute right-6 bottom-6 hidden w-[300px] border border-hair bg-ink/80 px-4 py-3.5 text-left backdrop-blur-sm transition-colors hover:border-paper/30 xl:block"
      >
        <Kicker>Days under your limit</Kicker>
        <p className="mt-1.5 text-[16px] leading-snug text-paper">
          {t.tracked_days === 0 ? (
            "Your first full day is still in progress."
          ) : (
            <>
              <span className="font-mono text-[#18e08f] tabular-nums">
                {t.successful_days}
              </span>{" "}
              of {t.tracked_days} day{t.tracked_days === 1 ? "" : "s"}
              {t.streak > 1 && (
                <span className="text-[#18e08f]"> · {t.streak} in a row</span>
              )}
            </>
          )}
        </p>
        {t.days.length > 0 && (
          <div className="mt-2.5 flex gap-1" aria-label="Last 7 days">
            {t.days.slice(-7).map((d) => (
              <Day key={d.date} d={d} />
            ))}
          </div>
        )}
      </button>
    </>
  );
}

function WindowRow({ w, anchor }: { w: CravingWindow; anchor: number }) {
  const left = useCountdown(w.seconds_to_start, anchor);
  const now = w.status === "active" || left === 0;
  return (
    <li className="flex items-baseline justify-between gap-3">
      <span
        className={`font-mono text-[14px] tabular-nums ${now ? "text-signal" : "text-paper"}`}
      >
        {w.start_label} – {w.end_label}
      </span>
      <span
        className={`shrink-0 font-mono text-[11px] tracking-[0.08em] uppercase ${now ? "text-signal" : "text-mute"}`}
      >
        {now ? <span className="blink">● now</span> : `in ${fmtHM(left)}`}
      </span>
    </li>
  );
}

function Day({ d }: { d: DayResult }) {
  const cls =
    d.success === null
      ? "border border-paper/40 text-paper"
      : d.success
        ? "bg-[#18e08f] text-ink"
        : "bg-signal text-ink";
  return (
    <span
      title={`${d.date}: about ${Math.round(d.puffs)} of ${Math.round(d.limit)} puffs`}
      className={`grid h-7 w-7 place-items-center font-mono text-[10px] ${cls}`}
    >
      {weekday(d.date)}
    </span>
  );
}
