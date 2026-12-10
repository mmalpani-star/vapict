"use client";

import { BatteryCharging, Droplet, Zap } from "lucide-react";
import type { DepletionCard } from "@/lib/types";
import { Card, fmtHM, useCountdown } from "./ui";

function Meter({ icon: Icon, label, pct, puffs, limiting }: { icon: typeof Zap; label: string; pct: number; puffs: number | null; limiting: boolean }) {
  const color = pct < 15 ? "#ff5c72" : limiting ? "#3ee6c1" : "#6b6b76";
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-xs">
        <span className={`flex items-center gap-1.5 ${limiting ? "text-zinc-200" : "text-mute"}`}>
          <Icon size={12} /> {label}
          {limiting && <span className="rounded bg-charge/15 px-1 text-[10px] font-semibold text-charge uppercase">limits</span>}
        </span>
        <span className="text-mute tnum">
          {pct.toFixed(0)}% · {puffs ?? "—"} puffs
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-panel-2">
        <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${Math.max(1, pct)}%`, background: color }} />
      </div>
    </div>
  );
}

export default function BatteryLifeCard({ data, anchor }: { data: DepletionCard; anchor: number }) {
  const left = useCountdown(data.remaining_seconds, anchor);
  const depleted = data.remaining_seconds === 0;
  const curve = data.forecast_next_24h;
  const max = Math.max(1, ...curve);
  const pts = curve.map((v, i) => `${(i / (curve.length - 1)) * 100},${30 - (v / max) * 28}`).join(" ");
  const diffMin = Math.round((data.naive_remaining_seconds - data.remaining_seconds) / 60);

  return (
    <Card icon={BatteryCharging} label="Run-out forecast" accent="#3ee6c1" model={data.model} tag="Poisson GBM" pulseKey={data.depletion_at} delay={120}>
      <div className="flex items-baseline gap-2">
        <span className={`text-[44px] leading-none font-semibold tracking-tight tnum ${depleted ? "text-lung" : "text-charge"}`}>
          {depleted ? "Empty" : `~${fmtHM(left)}`}
        </span>
        {!depleted && <span className="text-sm text-mute">remaining</span>}
      </div>
      <p className="mt-1.5 text-[15px] text-zinc-100">
        {depleted ? data.depletion_label : (
          <>
            {data.limiting_factor === "battery" ? "Battery dies" : "Pod runs dry"} <span className="font-semibold tnum">{data.depletion_label}</span>
          </>
        )}
      </p>

      <div className="mt-4 space-y-3">
        <Meter icon={Zap} label="Battery" pct={data.battery.pct} puffs={data.battery.puffs_left} limiting={data.limiting_factor === "battery"} />
        <Meter icon={Droplet} label="E-liquid" pct={data.e_liquid.pct} puffs={data.e_liquid.puffs_left} limiting={data.limiting_factor === "e_liquid"} />
      </div>

      {/* Predicted puffs over the next 24h — spikes are upcoming craving windows */}
      <div className="mt-4">
        <svg viewBox="0 0 100 32" preserveAspectRatio="none" className="h-10 w-full">
          <defs>
            <linearGradient id="fc" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#3ee6c1" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#3ee6c1" stopOpacity="0" />
            </linearGradient>
          </defs>
          <polygon points={`0,32 ${pts} 100,32`} fill="url(#fc)" />
          <polyline points={pts} fill="none" stroke="#3ee6c1" strokeWidth="1.2" vectorEffect="non-scaling-stroke" />
        </svg>
        <p className="mt-1 flex justify-between text-[11px] text-dim">
          <span>predicted puffs · next 24h</span>
          {!depleted && Math.abs(diffMin) >= 5 && (
            <span>
              naive constant-rate: {data.naive_label} ({diffMin > 0 ? "+" : "−"}
              {Math.abs(diffMin) >= 60 ? `${Math.floor(Math.abs(diffMin) / 60)}h ${Math.abs(diffMin) % 60}m` : `${Math.abs(diffMin)}m`})
            </span>
          )}
        </p>
      </div>
    </Card>
  );
}
