"use client";

import { Flame } from "lucide-react";
import type { RelapseCard, RelapseWindow } from "@/lib/types";
import { Card, fmtCountdown, useCountdown } from "./ui";

function WindowRow({ w, anchor, isNext }: { w: RelapseWindow; anchor: number; isNext: boolean }) {
  const active = w.status === "active";
  const toStart = useCountdown(w.seconds_to_start, anchor);
  const toEnd = useCountdown(w.seconds_to_end, anchor);
  const nowActive = active || toStart === 0;

  return (
    <li
      className={`flex items-center justify-between rounded-2xl border px-4 py-3 transition-colors ${
        nowActive ? "border-crave/50 bg-crave/10" : isNext ? "border-line bg-panel-2" : "border-line/60 bg-transparent"
      }`}
    >
      <div>
        <p className="text-[17px] font-semibold tracking-tight tnum">{w.label}</p>
        <p className="mt-0.5 text-xs text-mute">
          <span className="text-crave tnum">{w.lift.toFixed(1)}×</span> your usual rate · ~{Math.round(w.avg_puffs_in_window)} puffs
        </p>
      </div>
      <div className="text-right">
        {nowActive ? (
          <>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-crave uppercase">
              <span className="relative flex h-2 w-2">
                <span className="ping-soft absolute inset-0 rounded-full bg-crave" />
                <span className="relative h-2 w-2 rounded-full bg-crave" />
              </span>
              Active
            </span>
            <p className="text-sm text-zinc-300 tnum">ends in {fmtCountdown(toEnd)}</p>
          </>
        ) : (
          <>
            <span className="text-[11px] text-dim uppercase">starts in</span>
            <p className={`text-sm tnum ${isNext ? "text-zinc-100" : "text-mute"}`}>{fmtCountdown(toStart)}</p>
          </>
        )}
      </div>
    </li>
  );
}

export default function RelapseWindowsCard({ data, anchor }: { data: RelapseCard; anchor: number }) {
  const max = Math.max(...data.hourly_profile);
  const inWindow = (h: number) =>
    data.windows.some((w) => {
      const len = (w.end_minute - w.start_minute + 1440) % 1440 || 1440;
      return (h * 60 + 30 - w.start_minute + 1440) % 1440 < len;
    });
  const nowH = data.now_minute / 60;

  return (
    <Card icon={Flame} label="Peak craving windows" accent="#ffb547" model={data.model} tag="circular KDE" pulseKey={data.windows.map((w) => w.label).join()} delay={80}>
      <ul className="space-y-2">
        {data.windows.map((w, i) => (
          <WindowRow key={w.label} w={w} anchor={anchor} isNext={i === data.next_window_index} />
        ))}
      </ul>

      {/* 24h craving density strip */}
      <div className="relative mt-4">
        <div className="flex h-10 items-end gap-[2px]">
          {data.hourly_profile.map((v, h) => (
            <div
              key={h}
              className="flex-1 rounded-sm transition-[height] duration-700"
              style={{
                height: `${Math.max(6, (v / max) * 100)}%`,
                background: inWindow(h) ? "#ffb547" : "rgb(255 255 255 / 0.12)",
              }}
            />
          ))}
        </div>
        <div className="pointer-events-none absolute top-0 bottom-0 w-px bg-white/70" style={{ left: `${(nowH / 24) * 100}%` }} />
        <div className="mt-1 flex justify-between font-mono text-[10px] text-dim">
          <span>12a</span>
          <span>6a</span>
          <span>12p</span>
          <span>6p</span>
          <span>12a</span>
        </div>
      </div>
    </Card>
  );
}
