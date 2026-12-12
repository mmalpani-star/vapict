"use client";

import type { Dashboard, DuePrompt } from "@/lib/types";
import { ledHex } from "@/lib/led";
import { period } from "@/lib/format";

const Label = ({ children }: { children: React.ReactNode }) => <span className="font-mono text-[10px] tracking-[0.14em] text-dim uppercase">{children}</span>;

/** Numbers and the two main buttons, floating over the 3D vape. */
export default function TaperHud({
  data,
  panelOpen,
  showHint,
  onLog,
  onDue,
}: {
  data: Dashboard;
  panelOpen: boolean;
  showHint: boolean;
  onLog: () => void;
  onDue: (d: DuePrompt) => void;
}) {
  const { usage, pace, device } = data.taper;
  const led = ledHex(usage.remaining_pct);
  const today = Math.round(usage.today_estimated);
  const budget = Math.round(usage.daily_budget);
  const over = pace.status === "overusing";
  const due = data.notifications.due[0];
  const craving = data.insights.craving.windows.find((w) => w.status === "active");

  return (
    <div
      className={`pointer-events-none absolute inset-y-0 left-0 text-[13px] text-paper/90 transition-[right,opacity] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        panelOpen ? "right-[460px]" : "right-0"
      }`}
    >
      {/* top-left: this vape */}
      <div className="absolute top-4 left-4 sm:top-6 sm:left-6">
        <Label>Puffs left</Label>
        <p className="mt-0.5 flex items-center gap-2.5 font-mono text-[30px] leading-none font-medium tabular-nums sm:text-[36px]">
          ~{Math.max(0, Math.round(usage.remaining_puffs)).toLocaleString()}
          <span className={`h-2.5 w-2.5 rounded-full ${usage.remaining_pct < 20 ? "blink" : ""}`} style={{ background: led, boxShadow: `0 0 10px ${led}` }} />
        </p>
        <p className="mt-1.5 text-mute">
          Day <span className="text-paper tabular-nums">{device.day_number}</span> of {Math.round(device.target_days)} · {device.label}
        </p>
      </div>

      {/* top-right: today vs limit */}
      <div className="absolute top-4 right-4 text-right sm:top-6 sm:right-6">
        <Label>Today</Label>
        <p className="font-mono text-[30px] leading-none font-medium tracking-tight tabular-nums sm:text-[36px]">
          <span className={today > budget ? "text-signal" : "text-paper"}>{today}</span>
          <span className="text-[0.55em] text-mute"> / {budget}</span>
        </p>
        <p className="mt-1.5 text-mute">puffs · daily limit</p>
        {pace.has_data && (
          <p className={`mt-2 inline-flex items-center gap-1.5 border px-2 py-0.5 font-mono text-[10.5px] tracking-[0.1em] uppercase ${over ? "border-signal/60 text-signal" : "border-[#18e08f]/50 text-[#18e08f]"}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${over ? "blink bg-signal" : "bg-[#18e08f]"}`} />
            {over ? "Going too fast" : "On pace"}
          </p>
        )}
        {craving && (
          <p className="mt-2 text-[12px] font-semibold text-signal uppercase">
            <span className="blink">●</span> Craving time now
          </p>
        )}
      </div>

      {/* bottom: due check-in + actions */}
      <div className="absolute inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] flex flex-col items-center gap-3 sm:bottom-6">
        {due && (
          <button
            onClick={() => onDue(due)}
            className="pointer-events-auto tick-in flex max-w-full items-center gap-3 border border-signal/60 bg-ink/85 px-4 py-2.5 text-left backdrop-blur-sm transition-colors hover:bg-signal/15"
          >
            <span className="blink h-2 w-2 shrink-0 rounded-full bg-signal" />
            <span className="min-w-0">
              <span className="block text-[14px] text-paper">{due.kind === "slip_checkin" ? "How did your craving time go?" : "Did you puff?"}</span>
              <span className="block truncate text-[12px] text-mute">
                {period(due.period_start, due.period_end)}
                {data.notifications.due.length > 1 && ` · +${data.notifications.due.length - 1} more`}
              </span>
            </span>
            <span className="ml-1 font-mono text-[11px] tracking-[0.1em] text-signal uppercase">Answer →</span>
          </button>
        )}
        <div className="pointer-events-auto flex w-full max-w-[460px] gap-2">
          <button
            onClick={onLog}
            className="flex-1 bg-signal px-4 py-3.5 font-mono text-[12px] font-semibold tracking-[0.12em] text-ink uppercase shadow-lg shadow-black/40 transition-opacity hover:opacity-85"
          >
            Did you puff? Answer now
          </button>
        </div>
        {showHint && <p className="hidden font-mono text-[10.5px] tracking-[0.1em] text-dim uppercase sm:block">Tap a label on the vape to open it</p>}
      </div>
    </div>
  );
}
