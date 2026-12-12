"use client";

import type { CravingFeedbackPrompt, CravingInsight, NotificationSettings } from "@/lib/types";
import CravingFeedbackAsk from "../CravingFeedbackAsk";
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

function Row({ w, anchor }: { w: CravingInsight["windows"][number]; anchor: number }) {
  const toStart = useCountdown(w.seconds_to_start, anchor);
  const now = w.status === "active" || toStart === 0;
  return (
    <li className={`border p-4 ${now ? "border-signal bg-signal/10" : "border-hair"}`}>
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-mono text-[12px] tracking-[0.1em] text-mute uppercase">{partOfDay(w.start_minute)}</p>
        <p className={`font-mono text-[12px] ${now ? "text-signal" : "text-mute"}`}>{now ? "● now" : `in ${fmtHM(toStart)}`}</p>
      </div>
      <p className="mt-1 text-[22px] font-medium tracking-tight text-paper tabular-nums">
        {w.start_label} – {w.end_label}
      </p>
      <p className="mt-1 text-[14.5px] text-paper/75">You vape {howMuchMore(w.lift)} at this time.</p>
      {w.seen_days > 0 && (
        <p className="mt-0.5 text-[13px] text-mute">
          Happened on {w.hit_days} of the {w.seen_days} days Vapict checked.
        </p>
      )}
    </li>
  );
}

/** 02 Craving times: learned from your check-ins; once ready, unlocks craving alerts. */
export default function CravingSection({
  data,
  settings,
  anchor,
  onStartAlerts,
  onOpenTasks,
  onFeedback,
}: {
  data: CravingInsight;
  settings: NotificationSettings;
  anchor: number;
  onStartAlerts: () => void;
  onOpenTasks: () => void;
  onFeedback: (p: CravingFeedbackPrompt, accurate: boolean) => Promise<boolean>;
}) {
  if (!data.ready) {
    const pct = Math.round(data.progress * 100);
    return (
      <div>
        <Eyebrow>Learning your craving times</Eyebrow>
        <p className="mt-1 font-mono text-[60px] leading-none font-medium tracking-[-0.03em] tabular-nums">{pct}%</p>
        <div className="mt-4 h-3 bg-hair">
          <div className="h-full bg-signal transition-[width] duration-700" style={{ width: `${Math.max(2, pct)}%` }} />
        </div>
        <p className="mt-5 text-[17px] leading-relaxed text-paper">{data.message}</p>
        <p className="mt-3 text-[15px] leading-relaxed text-paper/75">
          Every “Did you puff?” answer trains a model on your own habits only. Vapict needs at least 3 days of answers, then it only
          shows a craving time if it repeats on most days, so the alerts land when you really crave.
        </p>
        {data.checkins_used > 0 && (
          <p className="mt-3 text-[13.5px] text-mute">
            So far: {data.checkins_used} answer{data.checkins_used === 1 ? "" : "s"} over {data.days_used} day{data.days_used === 1 ? "" : "s"}.
          </p>
        )}
      </div>
    );
  }

  const rows = data.windows;
  const alertsOn = settings.intervention_enabled;

  return (
    <div>
      <Eyebrow>Your {rows.length === 1 ? "hardest time" : `${rows.length} hardest times`} every day</Eyebrow>
      <p className="mt-1 text-[13.5px] text-mute">
        Learned from your {data.checkins_used} answers over {data.days_used} days. It keeps updating as you answer.
      </p>
      <ul className="mt-3 space-y-3">
        {rows.map((w) => (
          <Row key={w.label} w={w} anchor={anchor} />
        ))}
      </ul>

      <div className="mt-8">
        <Eyebrow>Your day</Eyebrow>
        <div className="relative mt-6 h-9 bg-white/[0.05]">
          {[25, 50, 75].map((x) => (
            <span key={x} className="absolute top-0 bottom-0 w-px bg-ink" style={{ left: `${x}%` }} />
          ))}
          {rows.flatMap((w) =>
            segments(w.start_minute, w.end_minute).map(([l, wd], j) => (
              <span key={`${w.label}${j}`} className="absolute top-0 bottom-0 bg-signal" style={{ left: `${l}%`, width: `${wd}%` }} />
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
      </div>

      {(data.feedback_prompt || data.feedback_total > 0) && (
        <div className="mt-6">
          {data.feedback_prompt && <CravingFeedbackAsk prompt={data.feedback_prompt} onAnswer={onFeedback} />}
          {data.feedback_total > 0 && (
            <p className="mt-2 text-[13px] text-mute">
              Vapict was right {data.feedback_yes} of {data.feedback_total} times, by your answers. Each answer makes these times more
              accurate.
            </p>
          )}
        </div>
      )}

      <div className="mt-8 border-t border-hair pt-5">
        {alertsOn ? (
          <p className="text-[15px] leading-relaxed text-paper/85">
            <span className="text-[#18e08f]">● Craving alerts are on.</span> As each of these times starts, you&apos;ll get a “Don&apos;t vape”
            alert that points you at your most urgent task.
          </p>
        ) : (
          <>
            <p className="text-[15px] leading-relaxed text-paper/85">
              Vapict has learned your habits. Turn on craving alerts to get a “Don&apos;t vape” alert as each of these times starts. Your
              “Did you puff?” check-ins keep running too, so it keeps learning.
            </p>
            <button
              onClick={onStartAlerts}
              className="mt-4 w-full bg-signal px-4 py-3 font-mono text-[12px] font-semibold tracking-[0.12em] text-ink uppercase transition-opacity hover:opacity-85"
            >
              Turn on craving alerts
            </button>
          </>
        )}
        <button onClick={onOpenTasks} className="mt-4 font-mono text-[11.5px] tracking-[0.1em] text-signal uppercase hover:opacity-80">
          Edit your to-do list →
        </button>
      </div>
    </div>
  );
}
