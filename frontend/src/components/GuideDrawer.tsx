"use client";

import { useEffect } from "react";
import type { FocusKey } from "@/lib/focus";

export interface GuideStep {
  title: string;
  text: string;
  open: FocusKey; // which section to open on the vape ("overview" = none)
  hint?: string;
}

/** Plain-English walkthrough of the 4 → 14 day plan and the two notification switches. */
export const GUIDE_STEPS: GuideStep[] = [
  {
    title: "What is Vapict?",
    text: "Vapict helps you quit slowly. If a vape lasts you 4 days today, the goal is to make the next one last 7, then 10, until one lasts 14 days or more. Fewer puffs each day, without going cold turkey.",
    open: "overview",
    hint: "Drag the vape to spin it. Tap its labels to open each section.",
  },
  {
    title: "Phase 1 · Answer “Did you puff?”",
    text: "A few times a day you get a notification: No, Yes a little (1–5) or Yes a lot (6+). One tap, right from your lock screen. Say No and Vapict cheers you on and reminds you of your next task. No device to connect.",
    open: "overview",
    hint: "Choose how often in the bell menu at the top: every few hours, or set times like 2–3 PM. You can switch check-ins off there anytime.",
  },
  {
    title: "01 · Vape life",
    text: "Every answer is taken off your vape, so you always see roughly how many puffs are left, when it will run out at your pace, and your daily limit to hit this vape's goal.",
    open: "runout",
  },
  {
    title: "02 · Craving times → Phase 2",
    text: "Vapict trains on your answers only. After at least 3 days it shows your hardest times of day, but only ones that repeat on most days. Then turn on craving alerts: one arrives as each craving time starts. Your “Did you puff?” check-ins keep running too, so it keeps learning as your habits change.",
    open: "relapse",
  },
  {
    title: "To-do · do this instead",
    text: "Add the things you need to get done: the task, when it's due, and what you lose if you miss it. During a craving time the alert says: “Don't vape. At this rate your vape runs out in 2 days. Focus on Finish problem set 4, due 8:00 PM, or you'll lose 2 hours of sleep.” The urge gets a job to do instead of a vape.",
    open: "overview",
    hint: "Open it from the To-do button at the top. “Task done ✓” works right from the notification.",
  },
  {
    title: "03 · Lung health",
    text: "An estimate of how much your vaping is hurting your lungs compared to someone who doesn't vape, and which of your habits matter most. It improves as your daily puffs go down.",
    open: "lung",
  },
  {
    title: "04 · You vs. others",
    text: "How many days you've stayed under your daily limit, and how many puffs a day you take compared to 10,000 other people who vape.",
    open: "cohort",
    hint: "Need a break? Turn either switch off anytime from the bell (top right). The news card at the bottom of the main screen has a health story picked for your habits.",
  },
];

/** Step-by-step walkthrough in one small card. Each step opens its section on the vape. */
export default function GuideDrawer({ step, onStep, onClose }: { step: number; onStep: (n: number) => void; onClose: () => void }) {
  const s = GUIDE_STEPS[step];
  const last = step === GUIDE_STEPS.length - 1;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight" || e.key === "Enter") (last ? onClose() : onStep(step + 1));
      else if (e.key === "ArrowLeft" && step > 0) onStep(step - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, last, onStep, onClose]);

  return (
    <div
      role="dialog"
      aria-label={`Guide step ${step + 1} of ${GUIDE_STEPS.length}: ${s.title}`}
      className="fixed inset-x-3 bottom-3 z-50 border border-hair bg-ink/95 shadow-2xl shadow-black/70 backdrop-blur-md lg:inset-x-auto lg:bottom-14 lg:left-6 lg:w-[420px]"
    >
      <div className="flex gap-[3px] p-[3px]">
        {GUIDE_STEPS.map((t, i) => (
          <button
            key={t.title}
            onClick={() => onStep(i)}
            aria-label={`Go to step ${i + 1}: ${t.title}`}
            className={`h-[3px] flex-1 transition-colors ${i === step ? "bg-signal" : i < step ? "bg-paper/50" : "bg-white/12 hover:bg-white/30"}`}
          />
        ))}
      </div>

      <div className="px-5 pt-3 pb-4">
        <div className="flex items-center justify-between font-mono text-[10.5px] tracking-[0.14em] uppercase">
          <span className="text-dim">
            Guide · step <span className="text-signal">{step + 1}</span> of {GUIDE_STEPS.length}
          </span>
          <button onClick={onClose} className="text-dim hover:text-paper" aria-label="Close guide">
            Close ✕
          </button>
        </div>

        <div key={step} className="tick-in">
          <h2 className="mt-2.5 text-[21px] leading-tight font-medium tracking-[-0.01em] text-paper">{s.title}</h2>
          <p className="mt-2 text-[15px] leading-relaxed text-paper/85">{s.text}</p>
          {s.hint && <p className="mt-2 text-[13px] text-signal">{s.hint}</p>}
        </div>

        <div className="mt-4 flex items-center justify-between border-t border-hair pt-3 font-mono text-[11px] tracking-[0.12em] uppercase">
          <button onClick={() => onStep(step - 1)} disabled={step === 0} className="px-1 py-1.5 text-mute transition-colors hover:text-paper disabled:opacity-25">
            ← Back
          </button>
          <button onClick={() => (last ? onClose() : onStep(step + 1))} className="bg-signal px-4 py-1.5 font-semibold text-ink transition-opacity hover:opacity-85">
            {last ? "Done ✓" : "Next →"}
          </button>
        </div>
      </div>
    </div>
  );
}
