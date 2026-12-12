"use client";

import { useEffect, useMemo, useState } from "react";
import type { Preset, ScheduleInput, StartVapeInput } from "@/lib/types";
import type { PermissionState } from "@/services/nativeNotifications";
import { days } from "@/lib/format";
import { Choice, Eyebrow, Sheet, SheetHeader, ghostBtn, primaryBtn } from "./ui";

const BASELINES = [2, 3, 4, 5, 7];
const YEARS = [
  { value: 0.5, label: "Under 1" },
  { value: 2, label: "1–3" },
  { value: 5, label: "3–7" },
  { value: 9, label: "7+" },
];
const INTERVALS = [1, 2, 3, 4];
const CUSTOM = "custom";

/**
 * First run (and "start a new vape"): which vape, how long one lasts today,
 * then how often Vapict should ask "Did you puff?".
 */
export default function VapeOnboardingModal({
  open,
  presets,
  replacing,
  nextTargetDays,
  goalDays = 14,
  permission,
  onStart,
  onSchedule,
  onRequestPermission,
  onClose,
  onLogin,
}: {
  open: boolean;
  presets: Preset[];
  /** true when a vape is already running (this replaces it). */
  replacing: boolean;
  nextTargetDays?: number;
  goalDays?: number;
  permission: PermissionState;
  onStart: (input: StartVapeInput) => Promise<boolean>;
  onSchedule: (input: ScheduleInput) => Promise<boolean>;
  onRequestPermission: () => Promise<PermissionState>;
  onClose: () => void;
  /** "Already have an account?" on the first screen. */
  onLogin?: () => void;
}) {
  const [step, setStep] = useState(0);
  const [preset, setPreset] = useState("disposable_5000");
  const [customPuffs, setCustomPuffs] = useState(3000);
  const [nicotine, setNicotine] = useState(5);
  const [baseline, setBaseline] = useState(4);
  const [years, setYears] = useState(2);
  const [lastEmpty, setLastEmpty] = useState<"empty" | "not_empty">("empty");
  const [interval, setIntervalHours] = useState(2);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setStep(0);
      setErr(null);
    }
  }, [open]);

  const chosen = presets.find((p) => p.key === preset);
  const target = useMemo(
    () => (replacing && nextTargetDays ? nextTargetDays : Math.min(goalDays, baseline + 3)),
    [replacing, nextTargetDays, goalDays, baseline],
  );
  const steps = replacing ? 2 : 3;

  async function start() {
    setBusy(true);
    setErr(null);
    const ok = await onStart({
      preset,
      rated_puffs: preset === CUSTOM ? customPuffs : undefined,
      nicotine_pct: nicotine,
      baseline_days: baseline,
      years_vaping: replacing ? undefined : years,
      previous_vape: replacing ? lastEmpty : undefined,
    });
    setBusy(false);
    if (!ok) return setErr("Couldn't start. Check your connection and try again.");
    if (replacing) onClose();
    else setStep(2);
  }

  async function finish() {
    setBusy(true);
    await onSchedule({ learning_enabled: true, mode: "interval", interval_hours: interval });
    if (permission === "prompt") await onRequestPermission();
    setBusy(false);
    onClose();
  }

  return (
    <Sheet open={open} onClose={onClose} label="Set up your vape" wide dismissable={replacing}>
      <div className="flex gap-[3px] p-[3px]">
        {Array.from({ length: steps }, (_, i) => (
          <span key={i} className={`h-[3px] flex-1 ${i <= step ? "bg-signal" : "bg-white/12"}`} />
        ))}
      </div>

      {step === 0 && (
        <div className="tick-in">
          <SheetHeader
            kicker={replacing ? "New vape · 1 of 2" : `Welcome to Vapict · 1 of ${steps}`}
            title={replacing ? "What did you get this time?" : "Which vape do you use?"}
            onClose={replacing ? onClose : undefined}
          />
          <div className="space-y-6 px-6 pt-5 pb-6">
            {!replacing && (
              <p className="text-[15px] leading-relaxed text-paper/80">
                Vapict helps you make each vape last a little longer, until one lasts two weeks. No device to connect: just answer “Did you puff?” a few times a
                day.
              </p>
            )}
            <Choice
              cols={2}
              value={preset}
              onChange={setPreset}
              options={[
                ...presets.map((p) => ({ value: p.key, label: `${p.rated_puffs.toLocaleString()} puffs`, sub: p.label })),
                { value: CUSTOM, label: "Other", sub: "Type the number on the box" },
              ]}
            />
            {preset === CUSTOM && (
              <label className="block">
                <Eyebrow>Puffs on the box</Eyebrow>
                <input
                  type="number"
                  inputMode="numeric"
                  min={50}
                  max={100000}
                  value={customPuffs}
                  onChange={(e) => setCustomPuffs(Number(e.target.value))}
                  className="mt-2 w-full border border-hair bg-transparent px-3 py-3 font-mono text-[18px] text-paper outline-none focus:border-signal"
                />
              </label>
            )}
            <div>
              <Eyebrow>Nicotine strength</Eyebrow>
              <div className="mt-2">
                <Choice
                  value={nicotine}
                  onChange={setNicotine}
                  options={[0, 2, 3, 5].map((n) => ({ value: n, label: `${n}%`, sub: n === 5 ? "most common" : n === 0 ? "none" : undefined }))}
                />
              </div>
            </div>
            <button className={primaryBtn} onClick={() => setStep(1)} disabled={preset === CUSTOM && !(customPuffs >= 50)}>
              Next →
            </button>
            {!replacing && onLogin && (
              <button
                onClick={onLogin}
                className="w-full font-mono text-[11.5px] tracking-[0.1em] text-mute uppercase hover:text-paper"
              >
                Already use Vapict? Log in
              </button>
            )}
          </div>
        </div>
      )}

      {step === 1 && (
        <div className="tick-in">
          <SheetHeader
            kicker={replacing ? "New vape · 2 of 2" : `Welcome to Vapict · 2 of ${steps}`}
            title={chosen ? `How long does one ${chosen.label.toLowerCase()} vape last you?` : "How long does one vape usually last you?"}
            onClose={replacing ? onClose : undefined}
          />
          <div className="space-y-6 px-6 pt-5 pb-6">
            <Choice cols={5} value={baseline} onChange={setBaseline} options={BASELINES.map((d) => ({ value: d, label: `${d}`, sub: d === 1 ? "day" : "days" }))} />

            {replacing ? (
              <div>
                <Eyebrow>Did your last vape run out?</Eyebrow>
                <div className="mt-2">
                  <Choice
                    value={lastEmpty}
                    onChange={setLastEmpty}
                    options={[
                      { value: "empty", label: "Yes, it's empty", sub: "Helps Vapict learn real puff counts" },
                      { value: "not_empty", label: "No, switching early" },
                    ]}
                  />
                </div>
              </div>
            ) : (
              <div>
                <Eyebrow>How long have you been vaping? (years)</Eyebrow>
                <div className="mt-2">
                  <Choice value={years} onChange={setYears} options={YEARS} />
                </div>
              </div>
            )}

            <div className="border-l-2 border-signal pl-4">
              <p className="text-[17px] leading-snug text-paper">
                Goal for this vape: make it last <span className="text-signal">{days(Math.max(target, baseline))}</span>.
              </p>
              <p className="mt-1 text-[13.5px] text-mute">Each time you hit a goal, the next one is a few days longer, up to {days(goalDays)}.</p>
            </div>

            {err && <p className="text-[14px] text-signal">{err}</p>}
            <div className="grid grid-cols-[1fr_2fr] gap-2">
              <button className={ghostBtn} onClick={() => setStep(0)}>
                ← Back
              </button>
              <button className={primaryBtn} onClick={start} disabled={busy}>
                {busy ? "Starting…" : "Start this vape"}
              </button>
            </div>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="tick-in">
          <SheetHeader kicker={`Welcome to Vapict · 3 of ${steps}`} title="How often should we ask “Did you puff?”" />
          <div className="space-y-6 px-6 pt-5 pb-6">
            <p className="text-[15px] leading-relaxed text-paper/80">
              You&apos;ll get a notification with three buttons: <span className="text-paper">No</span>, <span className="text-paper">Yes (1–5)</span> or{" "}
              <span className="text-paper">Yes (6+)</span>. One tap, no need to open the app. Only while you&apos;re awake.
            </p>
            <Choice
              value={interval}
              onChange={setIntervalHours}
              options={INTERVALS.map((h) => ({ value: h, label: `Every ${h}h`, sub: h === 2 ? "recommended" : undefined }))}
            />
            <p className="text-[13px] text-mute">You can switch to set times of day (like 2–3 PM) or pause anytime from the bell at the top.</p>
            <button className={primaryBtn} onClick={finish} disabled={busy}>
              {permission === "prompt" ? "Allow notifications & finish" : "Finish"}
            </button>
            {permission === "denied" && (
              <p className="text-[13px] text-signal">Notifications are blocked. Turn them on for Vapict in your settings, or check in from the app.</p>
            )}
          </div>
        </div>
      )}
    </Sheet>
  );
}
