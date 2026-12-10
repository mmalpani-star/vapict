"use client";

import { useEffect } from "react";
import { GUIDE, type FocusKey } from "@/lib/focus";

export interface TourStep {
  title: string;
  text: string;
  open: FocusKey; // which section to open ("overview" = none)
  highlightSim?: boolean;
  hint?: string;
}

export const TOUR: TourStep[] = [
  { title: "What is Vapict?", text: GUIDE.overview, open: "overview", hint: "Drag the vape to spin it around." },
  { title: "01 · Lung health", text: GUIDE.lung, open: "lung" },
  { title: "02 · Craving times", text: GUIDE.relapse, open: "relapse" },
  { title: "03 · You vs. others", text: GUIDE.cohort, open: "cohort" },
  { title: "04 · Battery & pod", text: GUIDE.runout, open: "runout" },
  {
    title: "Try it yourself",
    text: GUIDE.demo,
    open: "overview",
    highlightSim: true,
    hint: "Tip: the NEWS button (top left) shows health news picked for your habits.",
  },
];

/** Step-by-step walkthrough in one small card. Each step opens its section on the vape. */
export default function GuideTour({ step, onStep, onClose }: { step: number; onStep: (n: number) => void; onClose: () => void }) {
  const s = TOUR[step];
  const last = step === TOUR.length - 1;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight" || e.key === "Enter") last ? onClose() : onStep(step + 1);
      else if (e.key === "ArrowLeft" && step > 0) onStep(step - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, last, onStep, onClose]);

  return (
    <div
      role="dialog"
      aria-label={`Guide step ${step + 1} of ${TOUR.length}: ${s.title}`}
      className="fixed inset-x-3 bottom-3 z-50 border border-hair bg-ink/95 shadow-2xl shadow-black/70 backdrop-blur-md lg:inset-x-auto lg:bottom-14 lg:left-6 lg:w-[400px]"
    >
      <div className="flex gap-[3px] p-[3px]">
        {TOUR.map((t, i) => (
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
            Guide · step <span className="text-signal">{step + 1}</span> of {TOUR.length}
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
          <button
            onClick={() => (last ? onClose() : onStep(step + 1))}
            className="bg-signal px-4 py-1.5 font-semibold text-ink transition-opacity hover:opacity-85"
          >
            {last ? "Done ✓" : "Next →"}
          </button>
        </div>
      </div>
    </div>
  );
}
