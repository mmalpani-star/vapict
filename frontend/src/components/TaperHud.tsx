"use client";

import type { CravingFeedbackPrompt, Dashboard, DuePrompt, NewsCard, TodoItem } from "@/lib/types";
import { ledHex } from "@/lib/led";
import { period } from "@/lib/format";
import type { SectionKey } from "@/lib/focus";
import RightRail from "./RightRail";

const Label = ({ children }: { children: React.ReactNode }) => (
  <span className="font-mono text-[10px] tracking-[0.14em] text-dim uppercase">
    {children}
  </span>
);

function daysText(days: number): string {
  if (days < 1) return "less than a day";
  const d = Math.round(days);
  return `${d} day${d === 1 ? "" : "s"}`;
}

/**
 * What floats over the 3D vape. The point of Vapict is to get you doing your most
 * urgent task instead of vaping, so that task leads. How soon the vape runs out is
 * there only as the reason not to take a puff right now.
 */
export default function TaperHud({
  data,
  todos,
  isNative,
  panelOpen,
  showHint,
  onLog,
  onDue,
  onDoneTask,
  onOpenTasks,
  anchor,
  onOpenSection,
  onCravingFeedback,
}: {
  data: Dashboard;
  todos: TodoItem[];
  isNative: boolean;
  panelOpen: boolean;
  showHint: boolean;
  onLog: () => void;
  onDue: (d: DuePrompt) => void;
  onDoneTask: (id: number) => void;
  onOpenTasks: () => void;
  anchor: number;
  onOpenSection: (k: SectionKey) => void;
  onCravingFeedback: (p: CravingFeedbackPrompt, accurate: boolean) => Promise<boolean>;
}) {
  const { usage, pace, device } = data.taper;
  const led = ledHex(usage.remaining_pct);
  const over = pace.has_data && pace.status === "overusing";
  const due = data.notifications.due[0];
  const craving = data.insights.craving.windows.some(
    (w) => w.status === "active",
  );
  const open = todos.filter((t) => !t.completed);
  const task = open[0];
  const news = data.insights.news;

  return (
    <div
      className={`pointer-events-none absolute inset-y-0 left-0 text-[13px] text-paper/90 transition-[right,opacity] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        panelOpen ? "right-[460px]" : "right-0"
      }`}
    >
      {/* top: the task to do instead of vaping, then the reason not to puff */}
      <div className="absolute inset-x-4 top-4 sm:inset-x-auto sm:top-6 sm:left-6 sm:w-[420px]">
        <div
          className={`pointer-events-auto border px-3.5 py-2.5 backdrop-blur-sm sm:px-4 sm:py-3.5 ${
            craving
              ? "border-signal bg-signal/15 shadow-[0_0_32px_rgb(255_77_46/0.25)]"
              : "border-hair bg-ink/80"
          }`}
        >
          <div className="flex items-baseline justify-between gap-3">
            <Label>
              {craving ? (
                <span className="text-signal">
                  <span className="blink">●</span> Craving time · Don&apos;t
                  vape, do this
                </span>
              ) : (
                "Do this instead of vaping"
              )}
            </Label>
            {open.length > 1 && (
              <button
                onClick={onOpenTasks}
                className="hidden shrink-0 font-mono text-[10.5px] tracking-[0.1em] text-mute uppercase hover:text-paper sm:block"
              >
                {open.length - 1} more →
              </button>
            )}
          </div>
          {task ? (
            <>
              <p className="mt-1 text-[18px] leading-snug font-medium tracking-tight text-paper sm:mt-1.5 sm:text-[22px]">
                {task.title}
              </p>
              <p className="mt-0.5 text-[13px] leading-snug text-mute sm:mt-1 sm:text-[13.5px]">
                {task.deadline && <>Due {task.deadline}</>}
                {task.consequence && (
                  <span className="text-[#ffb02e]">
                    {" "}
                    · or you&apos;ll {task.consequence}
                  </span>
                )}
              </p>
              <div className="mt-2 flex gap-2 sm:mt-3">
                <button
                  onClick={() => onDoneTask(task.id)}
                  className="border border-[#18e08f]/60 px-3 py-1.5 font-mono text-[11px] tracking-[0.1em] text-[#18e08f] uppercase transition-colors hover:bg-[#18e08f]/15"
                >
                  Done ✓
                </button>
                <button
                  onClick={onOpenTasks}
                  className="hidden px-2 py-1.5 font-mono text-[11px] tracking-[0.1em] text-mute uppercase hover:text-paper sm:block"
                >
                  To-do list
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="mt-1.5 text-[17px] leading-snug text-paper">
                What should you be doing instead of vaping?
              </p>
              <button
                onClick={onOpenTasks}
                className="mt-3 bg-signal px-3 py-2 font-mono text-[11px] font-semibold tracking-[0.1em] text-ink uppercase transition-opacity hover:opacity-85"
              >
                Add a task
              </button>
            </>
          )}
        </div>

        {/* the reason not to puff */}
        <p
          className={`mt-2 text-[13.5px] leading-snug sm:mt-3 sm:text-[14px] ${over ? "text-signal" : pace.has_data ? "text-[#18e08f]" : "text-paper/80"}`}
        >
          {over
            ? `At this rate your vape runs out in ${daysText(data.insights.forecast.days_left)}.`
            : pace.has_data
              ? `You're on pace for your ${Math.round(device.target_days)}-day goal.`
              : `Make this vape last ${Math.round(device.target_days)} days.`}
        </p>
        <p className="mt-1 flex items-center gap-2 text-[12px] text-mute sm:text-[12.5px]">
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${usage.remaining_pct < 20 ? "blink" : ""}`}
            style={{ background: led, boxShadow: `0 0 8px ${led}` }}
          />
          <span className="truncate tabular-nums">
            ~{Math.max(0, Math.round(usage.remaining_puffs)).toLocaleString()}{" "}
            puffs left · day {device.day_number} of{" "}
            {Math.round(device.target_days)} · today{" "}
            {Math.round(usage.today_estimated)} /{" "}
            {Math.round(usage.daily_budget)}
          </span>
        </p>
      </div>

      {/* laptop: craving times and days under the limit on the right (hidden while a section panel covers it) */}
      {!panelOpen && (
        <RightRail data={data} anchor={anchor} onOpen={onOpenSection} onFeedback={onCravingFeedback} />
      )}

      {/* desktop: news sits in the bottom-left corner, clear of the vape */}
      {news && !panelOpen && (
        <div className="absolute bottom-6 left-6 hidden w-[360px] xl:block">
          <NewsCardView news={news} isNative={isNative} />
        </div>
      )}

      {/* bottom: due check-in, news (phones), and the check-in button */}
      <div className="absolute inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] flex flex-col items-center gap-3 sm:bottom-6">
        {due && (
          <button
            onClick={() => onDue(due)}
            className="pointer-events-auto tick-in flex max-w-full items-center gap-3 border border-signal/60 bg-ink/85 px-4 py-2.5 text-left backdrop-blur-sm transition-colors hover:bg-signal/15"
          >
            <span className="blink h-2 w-2 shrink-0 rounded-full bg-signal" />
            <span className="min-w-0">
              <span className="block text-[14px] text-paper">
                {due.kind === "slip_checkin"
                  ? "How did your craving time go?"
                  : "Did you puff?"}
              </span>
              <span className="block truncate text-[12px] text-mute">
                {period(due.period_start, due.period_end)}
                {data.notifications.due.length > 1 &&
                  ` · +${data.notifications.due.length - 1} more`}
              </span>
            </span>
            <span className="ml-1 font-mono text-[11px] tracking-[0.1em] text-signal uppercase">
              Answer →
            </span>
          </button>
        )}
        {news && (
          <NewsCardView
            news={news}
            isNative={isNative}
            className="w-full max-w-[460px] xl:hidden"
          />
        )}
        <div className="pointer-events-auto flex w-full max-w-[460px] gap-2">
          <button
            onClick={onLog}
            className="flex-1 bg-signal px-4 py-3.5 font-mono text-[12px] font-semibold tracking-[0.12em] text-ink uppercase shadow-lg shadow-black/40 transition-opacity hover:opacity-85"
          >
            Did you puff? Answer now
          </button>
        </div>
        {showHint && (
          <p className="hidden font-mono text-[10.5px] tracking-[0.1em] text-dim uppercase sm:block">
            Tap a label on the vape to open it
          </p>
        )}
      </div>
    </div>
  );
}

/** Today's health article picked for this user's habits; opens the article, or the full feed. */
function NewsCardView({
  news,
  isNative,
  className = "",
}: {
  news: NewsCard;
  isNative: boolean;
  className?: string;
}) {
  return (
    <div
      className={`pointer-events-auto border border-hair bg-ink/85 backdrop-blur-sm ${className}`}
    >
      <a
        href={news.url}
        target="_blank"
        rel="noopener noreferrer"
        className="group block px-3.5 pt-2.5 pb-1.5 sm:px-4 sm:pt-3 sm:pb-2"
      >
        <span className="flex items-center gap-2 font-mono text-[10px] tracking-[0.14em] text-signal uppercase">
          <span className="relative flex h-1.5 w-1.5">
            <span className="absolute inset-0 animate-ping rounded-full bg-signal opacity-60" />
            <span className="relative h-1.5 w-1.5 rounded-full bg-signal" />
          </span>
          Health news · picked for you
        </span>
        <span className="mt-1 line-clamp-1 text-[14px] leading-snug text-paper group-hover:underline sm:line-clamp-2 sm:text-[14.5px]">
          {news.title}
        </span>
      </a>
      <div className="flex items-baseline justify-between gap-3 px-3.5 pb-2 sm:px-4 sm:pb-2.5 [@media(max-height:720px)]:hidden">
        <span className="min-w-0 truncate text-[12px] text-mute">
          {news.source}
          {news.reason && (
            <span className="hidden sm:inline"> · {news.reason}</span>
          )}
        </span>
        <a
          href="/news/"
          target={isNative ? undefined : "_blank"}
          rel="noopener noreferrer"
          className="shrink-0 font-mono text-[10.5px] tracking-[0.1em] text-mute uppercase hover:text-paper"
        >
          All news →
        </a>
      </div>
    </div>
  );
}
