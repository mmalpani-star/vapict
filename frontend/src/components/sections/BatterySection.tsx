"use client";

import type { DepletionCard } from "@/lib/types";
import { Eyebrow, fmtHM, useCountdown, useFlash } from "../ui";

/** "Today 10:34 PM" -> "today at 10:34 PM", "Fri 1:05 PM" -> "Fri at 1:05 PM" */
function when(label: string): string {
  const i = label.indexOf(" ");
  if (i < 0) return label;
  const day = label.slice(0, i);
  return `${day === "Today" || day === "Tomorrow" ? day.toLowerCase() : day} at ${label.slice(i + 1)}`;
}

function Gauge({ label, pct, puffs, first }: { label: string; pct: number; puffs: number | null; first: boolean }) {
  const low = pct < 20;
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <span className="text-[15px] text-paper">
          {label}
          {first && <span className="ml-2 text-[12px] text-signal">runs out first</span>}
        </span>
        <span className={`font-mono text-[22px] tabular-nums ${low ? "text-signal" : "text-paper"}`}>{pct.toFixed(0)}%</span>
      </div>
      <div className="mt-2 h-3 bg-hair">
        <div className={`h-full transition-[width] duration-700 ${low ? "bg-signal" : "bg-paper/80"}`} style={{ width: `${Math.max(1, pct)}%` }} />
      </div>
      {puffs !== null && <p className="mt-1.5 text-[13px] text-mute">About {puffs} puffs left</p>}
    </div>
  );
}

export default function BatterySection({ data, anchor }: { data: DepletionCard; anchor: number }) {
  const left = useCountdown(data.remaining_seconds, anchor);
  const flash = useFlash(data.depletion_at);
  const empty = data.remaining_seconds === 0;
  const battery = data.limiting_factor === "battery";
  const diff = data.naive_remaining_seconds - data.remaining_seconds;

  return (
    <div>
      {empty ? (
        <div className="border-l-2 border-signal pl-4">
          <p className="text-[26px] font-medium text-signal">Your vape is empty</p>
          <p className="mt-1 text-[16px] text-paper/80">Charge the battery or put in a new pod.</p>
        </div>
      ) : (
        <>
          <Eyebrow>{battery ? "Your battery will die in" : "Your pod will run out in"}</Eyebrow>
          <p className={`mt-1 font-mono text-[68px] leading-none font-medium tracking-[-0.04em] tabular-nums ${flash}`}>{fmtHM(left)}</p>
          <p className="mt-3 text-[19px] text-paper">
            around <span className="text-signal">{when(data.depletion_label)}</span>
          </p>
        </>
      )}

      <div className="mt-8 space-y-6 border-t border-hair pt-6">
        <Gauge label="Battery" pct={data.battery.pct} puffs={data.battery.puffs_left} first={!empty && battery} />
        <Gauge label="Pod (liquid left)" pct={data.e_liquid.pct} puffs={data.e_liquid.puffs_left} first={!empty && !battery} />
      </div>

      {!empty && Math.abs(diff) >= 300 && (
        <p className="mt-7 border-t border-hair pt-4 text-[15px] leading-relaxed text-paper/85">
          If you vaped at the same pace all day, it would last <span className="font-mono tabular-nums">{fmtHM(data.naive_remaining_seconds)}</span>.{" "}
          {diff > 0
            ? "But you vape more during your craving times, so it will run out sooner."
            : "But you vape less while you sleep, so it will last a bit longer."}
        </p>
      )}
    </div>
  );
}
