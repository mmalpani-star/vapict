"use client";

import { useEffect, useState } from "react";
import type { NotificationState, ScheduleInput, TimeWindow } from "@/lib/types";
import type { PermissionState, PushState } from "@/services/nativeNotifications";
import { hhmmLabel, when } from "@/lib/format";
import { Choice, Eyebrow, Sheet, SheetHeader, ghostBtn, primaryBtn } from "./ui";

/** An on/off switch row. */
function Toggle({
  title,
  kicker,
  text,
  on,
  disabled,
  note,
  onChange,
}: {
  title: string;
  kicker: string;
  text: string;
  on: boolean;
  disabled?: boolean;
  note?: string | null;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className={`border p-4 transition-colors ${on ? "border-paper/30 bg-white/[0.03]" : "border-hair"}`}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="font-mono text-[10.5px] tracking-[0.14em] text-mute uppercase">{kicker}</p>
          <p className="mt-1 text-[17px] font-medium text-paper">{title}</p>
        </div>
        <button
          role="switch"
          aria-checked={on}
          aria-label={title}
          disabled={disabled}
          onClick={() => onChange(!on)}
          className={`relative mt-1 h-7 w-12 shrink-0 rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${
            on ? "border-[#18e08f] bg-[#18e08f]/25" : "border-paper/25 bg-white/[0.04]"
          }`}
        >
          <span className={`absolute top-[3px] h-5 w-5 rounded-full transition-[left,background-color] duration-200 ${on ? "left-[23px] bg-[#18e08f]" : "left-[3px] bg-paper/60"}`} />
        </button>
      </div>
      <p className="mt-2 text-[14px] leading-relaxed text-paper/70">{text}</p>
      {note && <p className="mt-2 text-[13px] text-signal/90">{note}</p>}
    </div>
  );
}

const toMin = (v: string) => {
  const [h, m] = v.split(":").map(Number);
  return h * 60 + m;
};

/** Bell menu: two independent switches (check-ins, craving alerts) and when to ask. */
export default function ScheduleControlPanel({
  open,
  state,
  permission,
  push,
  isNative,
  onSave,
  onLearning,
  onIntervention,
  onRequestPermission,
  onTest,
  onClose,
}: {
  open: boolean;
  state: NotificationState;
  permission: PermissionState;
  push: PushState;
  isNative: boolean;
  onSave: (input: ScheduleInput) => Promise<boolean>;
  onLearning: (on: boolean) => Promise<boolean>;
  onIntervention: (on: boolean) => Promise<boolean>;
  onRequestPermission: () => Promise<PermissionState>;
  onTest: () => Promise<void>;
  onClose: () => void;
}) {
  const s = state.settings;
  const [mode, setMode] = useState(s.mode);
  const [interval, setIntervalHours] = useState(s.interval_hours);
  const [windows, setWindows] = useState<TimeWindow[]>(s.windows.length ? s.windows : [{ start: "14:00", end: "15:00" }]);
  const [wake, setWake] = useState(s.wake_time);
  const [sleep, setSleep] = useState(s.sleep_time);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setMode(s.mode);
    setIntervalHours(s.interval_hours);
    setWindows(s.windows.length ? s.windows : [{ start: "14:00", end: "15:00" }]);
    setWake(s.wake_time);
    setSleep(s.sleep_time);
    // Reset the form only when the panel opens, not on every background refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const windowError = (() => {
    if (mode !== "windows") return null;
    const sorted = [...windows].sort((a, b) => toMin(a.start) - toMin(b.start));
    for (const w of sorted) {
      const len = toMin(w.end) - toMin(w.start);
      if (len < 15) return "Each time slot needs to end at least 15 minutes after it starts.";
      if (len > 360) return "Keep each time slot to 6 hours or less.";
    }
    for (let i = 1; i < sorted.length; i++) if (toMin(sorted[i].start) < toMin(sorted[i - 1].end)) return "Time slots can't overlap.";
    return null;
  })();

  async function save() {
    setBusy(true);
    const ok = await onSave({ mode, interval_hours: interval, windows: mode === "windows" ? windows : undefined, wake_time: wake, sleep_time: sleep });
    setBusy(false);
    if (ok) onClose();
  }

  async function flip(fn: (on: boolean) => Promise<boolean>, on: boolean) {
    setBusy(true);
    await fn(on);
    setBusy(false);
  }

  const allOff = !s.learning_enabled && !s.intervention_enabled;
  const next = state.upcoming.slice(0, 6);
  const setWin = (i: number, patch: Partial<TimeWindow>) => setWindows((ws) => ws.map((w, j) => (j === i ? { ...w, ...patch } : w)));

  return (
    <Sheet open={open} onClose={onClose} label="Notifications" wide>
      <SheetHeader kicker="Notifications" title={allOff ? "All notifications are off" : "What Vapict sends you"} onClose={onClose} />
      <div className="space-y-7 px-6 pt-2 pb-6">
        <p className="text-[15px] leading-relaxed text-paper/80">Two separate switches. Use either one, or both at once.</p>

        {/* iPhone Safari: Web Push only works in the Home Screen app */}
        {push === "needs_home_screen" && (
          <div className="border border-signal/60 bg-signal/10 p-4">
            <p className="text-[14px] text-paper">To get notifications on your lock screen:</p>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-[14px] text-paper/85">
              <li>Tap the Share button in Safari, then “Add to Home Screen”.</li>
              <li>Open Vapict from your Home Screen and log in.</li>
              <li>Open this bell menu there and tap “Allow notifications”.</li>
            </ol>
          </div>
        )}

        {/* permission */}
        {permission !== "granted" && push !== "needs_home_screen" && (
          <div className="border border-signal/60 bg-signal/10 p-4">
            {permission === "denied" ? (
              <p className="text-[14px] text-paper">
                Notifications are blocked for Vapict. Turn them on in your {isNative ? "phone's Settings" : "browser's site settings"}. Until then, check in from the app.
              </p>
            ) : permission === "unsupported" ? (
              <p className="text-[14px] text-paper">This browser can&apos;t show notifications. Vapict will pop up check-ins while it&apos;s open.</p>
            ) : (
              <>
                <p className="text-[14px] text-paper">Allow notifications so Vapict can ask “Did you puff?” even when the app is closed.</p>
                <button onClick={onRequestPermission} className={`${primaryBtn} mt-3`}>
                  Allow notifications
                </button>
              </>
            )}
          </div>
        )}

        {/* the two independent switches */}
        <div className="grid gap-2.5">
          <Toggle
            kicker="Phase 1"
            title="Habit check-ins · “Did you puff?”"
            text="Asks on your schedule, so Vapict learns how fast you vape and when you crave it most. Keep it on to keep learning as your habits change."
            on={s.learning_enabled}
            disabled={busy}
            onChange={(v) => flip(onLearning, v)}
          />
          <Toggle
            kicker="Phase 2"
            title="Craving alerts · during craving times"
            text={
              s.learning_enabled
                ? "A “Don't vape” alert as each craving time starts, pointing you at your next task."
                : "A “Don't vape” alert as each craving time starts, then a quick “did you vape?” afterwards so Vapict keeps learning."
            }
            on={s.intervention_enabled}
            disabled={busy || (!s.intervention_enabled && !s.can_start_alerts)}
            note={!s.intervention_enabled && !s.can_start_alerts ? s.alerts_blocked_reason : null}
            onChange={(v) => flip(onIntervention, v)}
          />
        </div>

        {/* learning schedule */}
        {s.learning_enabled && (
          <div className="space-y-4 border-t border-hair pt-6">
            <Eyebrow>When should Vapict ask “Did you puff?”</Eyebrow>
            <Choice
              value={mode}
              onChange={setMode}
              options={[
                { value: "interval", label: "Every few hours", sub: "while you're awake" },
                { value: "windows", label: "At set times", sub: "e.g. 2–3 PM" },
              ]}
            />
            {mode === "interval" ? (
              <Choice
                value={interval}
                onChange={setIntervalHours}
                options={[1, 2, 3, 4].map((h) => ({ value: h, label: `${h}h` }))}
              />
            ) : (
              <div className="space-y-2">
                {windows.map((w, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <input type="time" value={w.start} step={900} onChange={(e) => setWin(i, { start: e.target.value })} className="time-in" />
                    <span className="text-mute">to</span>
                    <input type="time" value={w.end} step={900} onChange={(e) => setWin(i, { end: e.target.value })} className="time-in" />
                    <button
                      onClick={() => setWindows((ws) => ws.filter((_, j) => j !== i))}
                      disabled={windows.length === 1}
                      aria-label="Remove time slot"
                      className="ml-auto px-2 py-2 text-mute hover:text-signal disabled:opacity-25"
                    >
                      ✕
                    </button>
                  </div>
                ))}
                {windows.length < 6 && (
                  <button onClick={() => setWindows((ws) => [...ws, { start: "20:00", end: "21:00" }])} className="font-mono text-[12px] tracking-[0.08em] text-signal uppercase">
                    + Add a time
                  </button>
                )}
                <p className="text-[13px] text-mute">You&apos;ll be asked at the end of each slot about the whole slot.</p>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <label>
                <Eyebrow>I wake up</Eyebrow>
                <input type="time" value={wake} step={900} onChange={(e) => setWake(e.target.value)} className="time-in mt-2 w-full" />
              </label>
              <label>
                <Eyebrow>I go to sleep</Eyebrow>
                <input type="time" value={sleep} step={900} onChange={(e) => setSleep(e.target.value)} className="time-in mt-2 w-full" />
              </label>
            </div>
            {windowError && <p className="text-[13px] text-signal">{windowError}</p>}
            <button onClick={save} disabled={busy || !!windowError} className={primaryBtn}>
              {busy ? "Saving…" : "Save schedule"}
            </button>
          </div>
        )}

        {/* upcoming */}
        <div className="border-t border-hair pt-6">
          <Eyebrow>Coming up</Eyebrow>
          {next.length ? (
            <ul className="mt-3 space-y-2 text-[14px]">
              {next.map((n) => (
                <li key={n.id} className="flex justify-between gap-4">
                  <span className="text-paper/85">{n.kind === "craving_alert" ? "⚡ Craving alert" : n.kind === "slip_checkin" ? "After-craving check-in" : "Did you puff?"}</span>
                  <span className="text-mute tabular-nums">{when(n.at)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-[14px] text-mute">{allOff ? "Nothing: both switches are off." : "Nothing scheduled yet."}</p>
          )}
          {s.intervention_enabled && (
            <p className="mt-2 text-[13px] text-mute">Craving alerts are timed from your craving times (see 02 Craving times).</p>
          )}
          <button onClick={onTest} className="mt-4 font-mono text-[12px] tracking-[0.08em] text-mute uppercase hover:text-paper">
            Send me a test notification →
          </button>
          {!isNative && push === "on" && (
            <p className="mt-3 text-[12.5px] text-dim">
              Notifications are on for this device. They arrive even when Vapict is closed ({hhmmLabel(s.wake_time)}–{hhmmLabel(s.sleep_time)}).
            </p>
          )}
          {!isNative && push !== "on" && push !== "needs_home_screen" && (
            <p className="mt-3 text-[12.5px] text-dim">
              Right now Vapict can only remind you while this tab is open. Allow notifications to get them when it&apos;s closed.
            </p>
          )}
        </div>
      </div>
    </Sheet>
  );
}
