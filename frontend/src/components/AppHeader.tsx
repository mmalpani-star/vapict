"use client";

import type { NotificationSettings } from "@/lib/types";

/** Bell chip summarising the two independent switches. */
function chipFor(s: NotificationSettings): { label: string; dot: string } {
  if (s.learning_enabled && s.intervention_enabled)
    return { label: "Check-ins + alerts", dot: "#18e08f" };
  if (s.intervention_enabled)
    return { label: "Craving alerts", dot: "#18e08f" };
  if (s.learning_enabled) return { label: "Check-ins on", dot: "#ffb02e" };
  return { label: "Paused", dot: "#56565c" };
}

export default function AppHeader({
  settings,
  isNative,
  guideOn,
  onGuide,
  onBell,
  onTasks,
  openTasks = 0,
  offline,
  account,
  onAccount,
}: {
  settings: NotificationSettings | null;
  isNative: boolean;
  guideOn: boolean;
  onGuide: () => void;
  onBell: () => void;
  onTasks?: () => void;
  openTasks?: number;
  offline: boolean;
  /** Username when logged in; null = progress not saved to an account yet. */
  account?: string | null;
  onAccount?: () => void;
}) {
  const chip = settings ? chipFor(settings) : null;
  return (
    <header className="relative z-30 flex h-14 w-full shrink-0 items-stretch overflow-hidden border-b border-hair bg-ink pt-[env(safe-area-inset-top)] font-mono text-[11px] tracking-[0.08em] uppercase box-content">
      <a
        href="/"
        className="flex shrink-0 items-center gap-2.5 border-r border-hair px-3 sm:px-6"
      >
        <span className="h-2 w-2 bg-signal" />
        <span className="text-[12px] font-semibold tracking-[0.16em] text-paper sm:text-[13px] sm:tracking-[0.22em]">
          VAPICT
        </span>
      </a>

      <div className="flex min-w-0 flex-1 items-center gap-3 overflow-hidden px-2 whitespace-nowrap normal-case sm:px-6">
        {offline ? (
          <span className="text-[12px] tracking-normal text-signal">
            ● Offline, saving answers on this device
          </span>
        ) : (
          <span className="hidden w-full text-center font-sans text-[13px] tracking-normal text-paper/80 italic lg:block xl:text-[15px]">
            It&apos;s going to be hard, but I believe in you.
          </span>
        )}
      </div>

      {onAccount && (
        <button
          onClick={onAccount}
          title={
            account
              ? `Logged in as ${account}`
              : "Save your progress to an account"
          }
          className={`flex shrink-0 items-center gap-2 border-l border-hair px-3 transition-colors hover:bg-white/[0.05] sm:px-5 ${account ? "text-paper" : "text-[#ffb02e]"}`}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden
          >
            <path d="M20 21a8 8 0 0 0-16 0M12 13a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" />
          </svg>
          <span className="hidden max-w-[10rem] truncate tracking-[0.1em] sm:inline">
            {account ?? "Save progress"}
          </span>
          {!account && (
            <span className="h-1.5 w-1.5 rounded-full bg-[#ffb02e] sm:hidden" />
          )}
        </button>
      )}
      {onTasks && (
        <button
          onClick={onTasks}
          title="To-do list that craving alerts point you to"
          className="flex shrink-0 items-center gap-2 border-l border-hair px-3 text-paper transition-colors hover:bg-white/[0.05] sm:px-5"
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden
          >
            <path d="M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9" />
          </svg>
          <span className="hidden tracking-[0.1em] sm:inline">To-do</span>
          {openTasks > 0 && (
            <span className="grid h-4 min-w-4 place-items-center rounded-full bg-signal px-1 text-[10px] font-semibold text-ink">
              {openTasks}
            </span>
          )}
        </button>
      )}
      {chip && (
        <button
          onClick={onBell}
          title="Notifications: check-ins and craving alerts"
          className="flex shrink-0 items-center gap-2 border-l border-hair px-3 text-paper transition-colors hover:bg-white/[0.05] sm:px-5"
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden
          >
            <path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0" />
          </svg>
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{ background: chip.dot }}
          />
          <span className="hidden tracking-[0.1em] sm:inline">
            {chip.label}
          </span>
        </button>
      )}
      <button
        onClick={onGuide}
        aria-pressed={guideOn}
        className={`flex shrink-0 items-center gap-2 border-l border-hair px-3 font-semibold tracking-[0.14em] transition-colors sm:px-7 ${
          guideOn
            ? "bg-signal text-ink"
            : "text-signal hover:bg-signal hover:text-ink"
        }`}
      >
        <span className="grid h-4 w-4 place-items-center rounded-full border border-current text-[10px]">
          ?
        </span>
        <span className="hidden sm:inline">Guide</span>
      </button>
    </header>
  );
}
