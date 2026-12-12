"use client";

import { useState } from "react";
import type { CravingFeedbackPrompt } from "@/lib/types";

/** "Was this a craving time for you?" Yes / No. The craving model learns from each answer. */
export default function CravingFeedbackAsk({
  prompt,
  onAnswer,
}: {
  prompt: CravingFeedbackPrompt;
  onAnswer: (p: CravingFeedbackPrompt, accurate: boolean) => Promise<boolean>;
}) {
  const [busy, setBusy] = useState(false);
  const question =
    prompt.when === "now"
      ? "Are you craving right now?"
      : `Was ${prompt.label} a craving time for you ${prompt.when}?`;

  async function answer(accurate: boolean) {
    setBusy(true);
    await onAnswer(prompt, accurate);
    setBusy(false);
  }

  return (
    <div className="border border-[#ffb02e]/50 bg-[#ffb02e]/[0.06] p-3">
      <p className="font-mono text-[10px] tracking-[0.14em] text-[#ffb02e] uppercase">Help Vapict learn</p>
      <p className="mt-1 text-[14px] leading-snug text-paper">{question}</p>
      {prompt.when === "now" && <p className="mt-0.5 text-[12.5px] text-mute">Vapict predicted {prompt.label}.</p>}
      <div className="mt-2.5 flex gap-2">
        <button
          disabled={busy}
          onClick={() => answer(true)}
          className="flex-1 border border-paper/30 px-2 py-1.5 font-mono text-[11px] tracking-[0.08em] text-paper uppercase transition-colors hover:bg-white/[0.06] disabled:opacity-50"
        >
          Yes, I craved
        </button>
        <button
          disabled={busy}
          onClick={() => answer(false)}
          className="flex-1 border border-paper/30 px-2 py-1.5 font-mono text-[11px] tracking-[0.08em] text-paper uppercase transition-colors hover:bg-white/[0.06] disabled:opacity-50"
        >
          No
        </button>
      </div>
    </div>
  );
}
