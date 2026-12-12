"use client";

import { useEffect, useState } from "react";
import type { CheckinInput, CheckinSource } from "@/lib/types";
import { clock } from "@/lib/format";
import { Eyebrow, Sheet, SheetHeader, ghostBtn, primaryBtn } from "./ui";

type Range = "none" | "light" | "heavy";
type Back = "last" | 1 | 3;

const QUICK: Record<Exclude<Range, "none">, number[]> = { light: [1, 2, 3, 4, 5], heavy: [6, 8, 10, 15, 20] };

/**
 * "Did you puff?" sheet: the in-app twin of the notification, plus an exact count.
 * Used for notification taps, due check-ins, the web fallback and manual logging.
 */
export default function CheckinDrawer({
  open,
  periodStart,
  periodEnd,
  kind,
  source = "in_app",
  lastCheckinAt,
  onSubmit,
  onClose,
}: {
  open: boolean;
  periodStart?: string;
  periodEnd?: string;
  kind?: string;
  source?: CheckinSource;
  lastCheckinAt?: string | null;
  onSubmit: (input: CheckinInput) => Promise<boolean>;
  onClose: () => void;
}) {
  const [range, setRange] = useState<Range | null>(null);
  const [count, setCount] = useState(3);
  const [sure, setSure] = useState(true);
  const [back, setBack] = useState<Back>("last");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setRange(null);
      setSure(true);
      setBack("last");
    }
  }, [open]);

  const fixed = !!(periodStart && periodEnd);
  const resolved = (): Pick<CheckinInput, "period_start" | "period_end"> => {
    if (fixed) return { period_start: periodStart, period_end: periodEnd };
    const end = new Date();
    if (back === "last") return { period_end: end.toISOString() };
    return { period_start: new Date(end.getTime() - back * 3600_000).toISOString(), period_end: end.toISOString() };
  };

  async function submit(puffs: number, estimated: boolean) {
    setBusy(true);
    const ok = await onSubmit({ did_you_puff: puffs > 0 ? "yes" : "no", puffs_taken: puffs, estimated, source, ...resolved() });
    setBusy(false);
    if (ok) onClose();
  }

  const pick = (r: Range) => {
    if (r === "none") return submit(0, false);
    setRange(r);
    setCount(r === "light" ? 3 : 8);
  };

  const slip = kind === "slip_checkin";
  const when = fixed
    ? `${clock(periodStart!)} and ${clock(periodEnd!)}`
    : back === "last"
      ? lastCheckinAt
        ? `since your last check-in (${clock(lastCheckinAt)})`
        : "in the last hour"
      : `in the last ${back} hour${back === 1 ? "" : "s"}`;

  return (
    <Sheet open={open} onClose={onClose} label="Did you puff?">
      <SheetHeader kicker={slip ? "Craving time check-in" : "Check-in"} title={slip ? "Did you vape in your craving time?" : "Did you puff?"} onClose={onClose} />
      <div className="px-6 pt-2 pb-6">
        <p className="text-[15px] text-paper/80">{fixed ? `Between ${when}` : `Puffs ${when}`}</p>

        {!fixed && range === null && (
          <div className="mt-4 flex gap-2 font-mono text-[11px] tracking-[0.08em] uppercase">
            {(["last", 1, 3] as Back[]).map((b) => (
              <button
                key={String(b)}
                onClick={() => setBack(b)}
                className={`border px-2.5 py-1.5 ${back === b ? "border-paper/60 text-paper" : "border-hair text-mute hover:text-paper"}`}
              >
                {b === "last" ? "Since last" : `Last ${b}h`}
              </button>
            ))}
          </div>
        )}

        {range === null ? (
          <div className="mt-6 grid gap-2.5">
            <button onClick={() => pick("none")} disabled={busy} className="border border-[#18e08f]/50 px-4 py-4 text-left transition-colors hover:bg-[#18e08f]/10">
              <span className="text-[18px] font-medium text-[#18e08f]">No</span>
              <span className="ml-2 text-[14px] text-mute">0 puffs</span>
            </button>
            <button onClick={() => pick("light")} disabled={busy} className="border border-hair px-4 py-4 text-left transition-colors hover:border-paper/50">
              <span className="text-[18px] font-medium text-paper">Yes, a little</span>
              <span className="ml-2 text-[14px] text-mute">1–5 puffs</span>
            </button>
            <button onClick={() => pick("heavy")} disabled={busy} className="border border-hair px-4 py-4 text-left transition-colors hover:border-signal">
              <span className="text-[18px] font-medium text-paper">Yes, a lot</span>
              <span className="ml-2 text-[14px] text-mute">6+ puffs</span>
            </button>
          </div>
        ) : (
          <div className="tick-in mt-6">
            <Eyebrow>How many puffs?</Eyebrow>
            <div className="mt-3 flex items-center justify-between border border-hair">
              <button onClick={() => setCount((c) => Math.max(1, c - 1))} className="px-6 py-3 text-[26px] text-mute hover:text-paper" aria-label="One less">
                −
              </button>
              <span className="font-mono text-[44px] font-medium tabular-nums">{count}</span>
              <button onClick={() => setCount((c) => Math.min(500, c + 1))} className="px-6 py-3 text-[26px] text-mute hover:text-paper" aria-label="One more">
                +
              </button>
            </div>
            <div className="mt-2 grid grid-cols-5 gap-1.5">
              {QUICK[range === "heavy" ? "heavy" : "light"].map((n) => (
                <button
                  key={n}
                  onClick={() => setCount(n)}
                  className={`border py-2 font-mono text-[13px] ${count === n ? "border-signal text-signal" : "border-hair text-mute hover:text-paper"}`}
                >
                  {n}
                </button>
              ))}
            </div>
            <label className="mt-4 flex cursor-pointer items-center gap-2.5 text-[14px] text-paper/80">
              <input type="checkbox" checked={!sure} onChange={(e) => setSure(!e.target.checked)} className="h-4 w-4 accent-[#ff4d2d]" />
              I&apos;m not sure, this is a guess
            </label>
            <div className="mt-5 grid grid-cols-[1fr_2fr] gap-2">
              <button className={ghostBtn} onClick={() => setRange(null)}>
                ← Back
              </button>
              <button className={primaryBtn} onClick={() => submit(count, !sure)} disabled={busy}>
                {busy ? "Saving…" : `Log ${count} puff${count === 1 ? "" : "s"}`}
              </button>
            </div>
          </div>
        )}
        <p className="mt-5 text-[12.5px] text-dim">Be honest. Vapict uses this to work out how long your vape will last and when you crave it most.</p>
      </div>
    </Sheet>
  );
}
