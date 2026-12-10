"use client";

import { Activity } from "lucide-react";
import type { LungCard } from "@/lib/types";
import { Card, Delta } from "./ui";

const DRIVER_COLORS = ["#ff5c72", "#ff8a7a", "#ffb3a0", "#6b6b76", "#45454d"];

export default function LungImpactCard({ data, prev }: { data: LungCard; prev?: LungCard }) {
  const drivers = data.drivers.filter((d) => d.share > 0.01);
  return (
    <Card icon={Activity} label="Lung impact" accent="#ff5c72" model={data.model} tag="GBM · ablation" pulseKey={data.loss_pct} delay={40}>
      <div className="flex items-baseline">
        <span className="text-[52px] leading-none font-semibold tracking-tight text-lung tnum">−{data.loss_pct.toFixed(1)}%</span>
        <Delta value={data.loss_pct} prev={prev?.loss_pct} />
      </div>
      <p className="mt-1 text-sm text-mute">estimated respiratory efficiency</p>

      <p className="mt-4 text-[15px] leading-snug text-zinc-100">{data.reason}</p>

      {/* Attribution bar: share of the modeled loss explained by each habit */}
      <div className="mt-4 flex h-2 w-full overflow-hidden rounded-full bg-panel-2">
        {drivers.map((d, i) => (
          <div
            key={d.feature}
            title={`${d.label}: ${d.contribution_pct.toFixed(2)} pts`}
            className="h-full transition-[width] duration-700"
            style={{ width: `${d.share * 100}%`, background: DRIVER_COLORS[i] }}
          />
        ))}
      </div>
      <ul className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-mute">
        {drivers.slice(0, 4).map((d, i) => (
          <li key={d.feature} className="flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: DRIVER_COLORS[i] }} />
            {d.label} <span className="text-zinc-300 tnum">{d.value}</span>
          </li>
        ))}
      </ul>

      <p className="mt-4 border-t border-line pt-3 text-[11px] text-dim">
        Typical user: −{data.cohort_median_loss_pct.toFixed(1)}% · {data.disclaimer}
      </p>
    </Card>
  );
}
