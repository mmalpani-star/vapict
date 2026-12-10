"use client";

import type { LungCard } from "@/lib/types";
import { GUIDE, type FocusKey } from "@/lib/focus";
import { Delta, RailModule, useFlash } from "./ui";

export default function LungImpactCard({
  data,
  prev,
  focus,
  onFocus,
  guide,
}: {
  data: LungCard;
  prev?: LungCard;
  focus: FocusKey;
  onFocus: (k: FocusKey) => void;
  guide: boolean;
}) {
  const flash = useFlash(data.loss_pct);
  const top = data.drivers.filter((d) => d.share > 0.01).slice(0, 3);
  return (
    <RailModule
      index={1}
      id="lung"
      title="Lung impact"
      focus={focus}
      onFocus={onFocus}
      guide={guide}
      guideText={GUIDE.lung}
      meta={
        <>
          Typical vaper −{data.cohort_median_loss_pct.toFixed(1)}% · gradient-boosted model, per-habit ablation · {data.disclaimer}
        </>
      }
    >
      <div className="flex items-baseline">
        <span className={`font-mono text-[76px] leading-[0.9] font-medium tracking-[-0.04em] tabular-nums sm:text-[92px] ${flash}`}>
          −{data.loss_pct.toFixed(1)}
          <span className="text-[0.5em] text-mute">%</span>
        </span>
        <Delta value={data.loss_pct} prev={prev?.loss_pct} />
      </div>
      <p className="mt-2 font-mono text-[11px] tracking-[0.12em] text-mute uppercase">Est. respiratory efficiency</p>

      <p className="mt-5 text-[17px] leading-snug text-paper">
        <span className="text-signal">→</span> {data.reason}
      </p>

      <dl className="mt-5 grid grid-cols-3 border-t border-hair pt-3 font-mono text-[11px]">
        {top.map((d) => (
          <div key={d.feature}>
            <dt className="text-dim uppercase">{d.label}</dt>
            <dd className="mt-0.5 text-paper tabular-nums">
              {d.value} <span className="text-dim">· {(d.share * 100).toFixed(0)}%</span>
            </dd>
          </div>
        ))}
      </dl>
    </RailModule>
  );
}
