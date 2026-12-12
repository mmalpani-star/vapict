"use client";

import type { LungDriver, LungInsight } from "@/lib/types";
import { Delta, Eyebrow, useFlash } from "../ui";

/** Turn a model driver into a sentence anyone can read. */
function plain(d: LungDriver, lung: LungInsight): string {
  switch (d.feature) {
    case "daily_puffs":
      return `You take about ${Math.round(lung.daily_puffs)} puffs a day`;
    case "tenure_years":
      return `You've been vaping for about ${Number(d.value).toFixed(0)} year${Number(d.value) >= 1.5 ? "s" : ""}`;
    case "nicotine_pct":
      return `Your vape is strong (${d.value} nicotine)`;
    default:
      return d.label;
  }
}

/** 03 Lung health */
export default function LungSection({ data, prev }: { data: LungInsight; prev?: LungInsight }) {
  const flash = useFlash(data.loss_pct);
  const causes = data.drivers.filter((d) => d.share > 0.03).slice(0, 3);
  const maxShare = Math.max(...causes.map((c) => c.share), 0.01);

  return (
    <div>
      <div className="flex items-baseline">
        <span className={`font-mono text-[84px] leading-[0.9] font-medium tracking-[-0.04em] tabular-nums ${flash}`}>
          −{data.loss_pct.toFixed(1)}
          <span className="text-[0.5em] text-mute">%</span>
        </span>
        <Delta value={data.loss_pct} prev={prev?.loss_pct} />
      </div>
      <p className="mt-4 text-[19px] leading-snug text-paper">
        Your lungs work about <span className="text-signal">{data.loss_pct.toFixed(0)}% less well</span> than the lungs of someone who doesn&apos;t vape.
      </p>
      <p className="mt-2 text-[15px] text-mute">For a typical vaper it&apos;s about {data.cohort_median_loss_pct.toFixed(0)}%.</p>

      {causes.length > 0 && (
        <div className="mt-8 border-t border-hair pt-5">
          <Eyebrow>What&apos;s causing it most</Eyebrow>
          <ol className="mt-4 space-y-4">
            {causes.map((c, i) => (
              <li key={c.feature}>
                <p className="text-[16px] text-paper">
                  <span className="mr-2 font-mono text-signal">{i + 1}.</span>
                  {plain(c, data)}
                </p>
                <div className="mt-2 h-[5px] bg-hair">
                  <div className="h-full bg-signal transition-[width] duration-700" style={{ width: `${(c.share / maxShare) * 100}%`, opacity: 1 - i * 0.25 }} />
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}

      <p className="mt-6 text-[15px] leading-relaxed text-paper/85">
        <span className="text-signal">Good news:</span> making each vape last longer means fewer puffs a day, and that&apos;s the biggest thing you can change.
      </p>
      <p className="mt-6 text-[12.5px] text-dim">This is an estimate, not a medical test.</p>
    </div>
  );
}
