"use client";

import { Users } from "lucide-react";
import type { PercentileCard as P } from "@/lib/types";
import { Card, Delta } from "./ui";

export default function PercentileCard({ data, prev }: { data: P; prev?: P }) {
  const heavy = data.top_pct <= 50;
  const n = data.histogram.length;
  return (
    <Card icon={Users} label="Cohort rank" accent="#a08cff" model={data.model} tag="ECDF · 10k" pulseKey={data.top_pct} delay={160}>
      <div className="flex items-baseline">
        <span className="text-[13px] font-medium text-mute mr-2">{heavy ? "Top" : "Bottom"}</span>
        <span className="text-[52px] leading-none font-semibold tracking-tight text-rank tnum">
          {heavy ? data.top_pct.toFixed(1) : (100 - data.top_pct).toFixed(0)}%
        </span>
        <Delta value={data.top_pct} prev={prev?.top_pct} invert />
      </div>
      <p className="mt-1.5 text-[15px] text-zinc-100">
        {heavy ? "of heaviest users" : "of users by puff count"} · <span className="tnum">{Math.round(data.daily_puffs)}</span> puffs/day
      </p>
      <p className={`mt-1 text-sm ${data.in_top_10 ? "text-lung" : "text-mute"}`}>{data.subline}</p>

      {/* Distribution of the 10k reference cohort (log puffs/day) */}
      <div className="relative mt-4 flex h-12 items-end gap-[2px]">
        {data.histogram.map((v, i) => (
          <div
            key={i}
            className="flex-1 rounded-sm"
            style={{
              height: `${Math.max(4, v * 100)}%`,
              background: i === data.user_bin ? "#a08cff" : i > data.user_bin ? "rgb(160 140 255 / 0.28)" : "rgb(255 255 255 / 0.1)",
            }}
          />
        ))}
        <div className="absolute -top-1 text-[10px] font-semibold text-rank" style={{ left: `calc(${((data.user_bin + 0.5) / n) * 100}% - 10px)` }}>
          you
        </div>
      </div>
      <p className="mt-1.5 text-[11px] text-dim tnum">
        {data.cohort_size.toLocaleString()} users · median {Math.round(data.cohort_median)}/day · top-10% line {Math.round(data.p90_threshold)}/day
      </p>
    </Card>
  );
}
