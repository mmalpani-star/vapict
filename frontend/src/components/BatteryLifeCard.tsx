"use client";

import type { DepletionCard } from "@/lib/types";
import { GUIDE, type FocusKey } from "@/lib/focus";
import { RailModule, fmtClock, fmtHM, useCountdown, useFlash } from "./ui";

export default function BatteryLifeCard({
  data,
  anchor,
  focus,
  onFocus,
  guide,
}: {
  data: DepletionCard;
  anchor: number;
  focus: FocusKey;
  onFocus: (k: FocusKey) => void;
  guide: boolean;
}) {
  const left = useCountdown(data.remaining_seconds, anchor);
  const naiveLeft = useCountdown(data.naive_remaining_seconds, anchor);
  const flash = useFlash(data.depletion_at);
  const depleted = data.remaining_seconds === 0;
  const what = data.limiting_factor === "battery" ? "Battery" : "Pod";
  const maxS = Math.max(data.remaining_seconds, data.naive_remaining_seconds, 1);
  const diff = data.naive_remaining_seconds - data.remaining_seconds;

  const curve = data.forecast_next_24h;
  const cmax = Math.max(1, ...curve);
  const pts = curve.map((v, i) => `${(i / (curve.length - 1)) * 100},${20 - (v / cmax) * 18}`).join(" ");

  return (
    <RailModule
      index={3}
      id="runout"
      title="Run-out forecast"
      focus={focus}
      onFocus={onFocus}
      guide={guide}
      guideText={GUIDE.runout}
      meta={<>Hourly puff forecast (Poisson gradient boosting) × your device&apos;s learned drain per puff</>}
    >
      <p className="font-mono text-[11px] tracking-[0.12em] text-mute uppercase">
        {depleted ? <span className="text-signal">Device empty</span> : <>{what} empty in</>}
      </p>
      <p className={`mt-1 font-mono text-[64px] leading-none font-medium tracking-[-0.04em] tabular-nums ${depleted ? "text-signal" : ""} ${flash}`}>
        {depleted ? "00:00:00" : fmtClock(left)}
      </p>
      <p className="mt-2 text-[17px] text-paper">
        <span className="text-signal">→</span> {depleted ? "Charge the battery or swap the pod" : <>{what} dies <span className="font-mono tabular-nums">{data.depletion_label}</span></>}
      </p>

      {/* model vs constant-rate baseline */}
      {!depleted && (
        <div className="mt-5 space-y-2 font-mono text-[11px]">
          {[
            { k: "Vapict model", s: left, total: data.remaining_seconds, strong: true },
            { k: "Constant rate", s: naiveLeft, total: data.naive_remaining_seconds, strong: false },
          ].map((r) => (
            <div key={r.k} className="grid grid-cols-[7.5rem_1fr_4.5rem] items-center gap-3">
              <span className={r.strong ? "text-paper uppercase" : "text-dim uppercase"}>{r.k}</span>
              <span className="h-[3px] bg-hair">
                <span className={`block h-full ${r.strong ? "bg-signal" : "bg-mute/50"}`} style={{ width: `${(r.total / maxS) * 100}%` }} />
              </span>
              <span className={`text-right tabular-nums ${r.strong ? "text-paper" : "text-dim"}`}>{fmtHM(r.s)}</span>
            </div>
          ))}
          {Math.abs(diff) >= 300 && (
            <p className="pt-1 text-dim">
              Constant-rate guess is {fmtHM(Math.abs(diff))} {diff > 0 ? "too optimistic" : "too pessimistic"}: it ignores upcoming craving spikes.
            </p>
          )}
        </div>
      )}

      <div className="mt-5 grid grid-cols-2 gap-6 border-t border-hair pt-3 font-mono text-[11px]">
        {[
          { k: "Battery", r: data.battery, lim: data.limiting_factor === "battery" },
          { k: "E-liquid", r: data.e_liquid, lim: data.limiting_factor === "e_liquid" },
        ].map(({ k, r, lim }) => (
          <div key={k}>
            <div className="flex justify-between">
              <span className={lim ? "text-paper uppercase" : "text-dim uppercase"}>{k}{lim && " ◂"}</span>
              <span className="text-mute tabular-nums">{r.pct.toFixed(0)}% · {r.puffs_left ?? "—"} puffs</span>
            </div>
            <div className="mt-1.5 h-[3px] bg-hair">
              <div className={`h-full transition-[width] duration-700 ${r.pct < 20 ? "bg-signal" : "bg-paper/70"}`} style={{ width: `${Math.max(1, r.pct)}%` }} />
            </div>
          </div>
        ))}
      </div>

      <div className="mt-5">
        <svg viewBox="0 0 100 22" preserveAspectRatio="none" className="h-8 w-full">
          <polyline points={pts} fill="none" stroke="rgb(244 244 245 / 0.55)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        </svg>
        <p className="mt-1 font-mono text-[10px] text-dim uppercase">Predicted puffs · next 24h from {String(data.forecast_start_hour).padStart(2, "0")}:00</p>
      </div>
    </RailModule>
  );
}
