"use client";

import { useState } from "react";
import type { Dashboard } from "@/lib/types";
import { ledHex } from "@/lib/led";

export type SimAction = "puff" | "binge" | "ff1" | "ff6" | "charge" | "pod" | "reset";

const ACTIONS: { key: SimAction; label: string; title: string; help: string }[] = [
  { key: "puff", label: "Puff", title: "Take one puff", help: "Sends a single puff from the vape, just like you took one drag. Watch the vapor and see your puff count go up." },
  { key: "binge", label: "Binge", title: "Take 10–16 puffs in a row", help: "Takes 10–16 puffs back to back, like during a strong craving. Your lung score, battery and ranking all update." },
  { key: "ff1", label: "+1 hour", title: "Skip ahead 1 hour", help: "Fast-forwards the demo by 1 hour. The vape keeps puffing at your usual pace for that time of day." },
  { key: "ff6", label: "+6 hours", title: "Skip ahead 6 hours", help: "Fast-forwards the demo by 6 hours, so you can watch the battery drain and a craving time arrive." },
  { key: "charge", label: "Charge", title: "Charge the battery to full", help: "Plugs the vape in and charges the battery to 100%. The light on the vape turns green." },
  { key: "pod", label: "New pod", title: "Put in a new, full pod", help: "Swaps in a fresh pod full of liquid, so the pod countdown starts over." },
  { key: "reset", label: "Reset", title: "Start the demo over", help: "Starts the demo over with a fresh 30 days of vaping history." },
];

const Label = ({ children }: { children: React.ReactNode }) => (
  <span className="font-mono text-[10px] tracking-[0.14em] text-dim uppercase">{children}</span>
);

export default function StageHud({
  data,
  busy,
  onAction,
  modelReady,
  cravingActive,
  showHint,
  highlightSim = false,
  panelOpen = false,
}: {
  data: Dashboard;
  busy: SimAction | null;
  onAction: (a: SimAction) => void;
  modelReady: boolean;
  cravingActive: boolean;
  showHint: boolean;
  highlightSim?: boolean;
  panelOpen?: boolean;
}) {
  const b = data.ble;
  const [hover, setHover] = useState<SimAction | null>(null);
  const tip = ACTIONS.find((a) => a.key === hover);
  const led = ledHex(b.battery_pct);
  const state = b.battery_pct > 50 ? "Good" : b.battery_pct >= 20 ? "Getting low" : "Very low";

  return (
    <div
      className={`pointer-events-none absolute inset-y-0 left-0 text-[13px] text-paper/90 transition-[right] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${panelOpen ? "right-[460px]" : "right-0"}`}
    >
      {/* top-left: device status */}
      <div className="absolute top-4 left-4 sm:top-6 sm:left-6">
        <Label>Your vape</Label>
        <dl className="mt-1.5 grid grid-cols-[auto_auto] gap-x-4 gap-y-1">
          <dt className="text-mute">Battery</dt>
          <dd className="flex items-center gap-2 tabular-nums">
            {b.battery_pct.toFixed(0)}%
            <span className={`h-2 w-2 rounded-full ${b.battery_pct < 20 ? "blink" : ""}`} style={{ background: led, boxShadow: `0 0 8px ${led}` }} />
            <span className="text-mute">{state}</span>
          </dd>
          <dt className="text-mute">Pod</dt>
          <dd className="tabular-nums">{b.e_liquid_pct.toFixed(0)}% full</dd>
          <dt className="text-mute">Nicotine</dt>
          <dd className="tabular-nums">{b.nicotine_strength_pct}%</dd>
        </dl>
      </div>

      {/* top-right: puffs today */}
      <div className="absolute top-4 right-4 text-right sm:top-6 sm:right-6">
        <Label>Puffs today</Label>
        <p className="font-mono text-[40px] leading-none font-medium tracking-tight text-paper tabular-nums sm:text-[48px]">{b.puffs_today}</p>
        {cravingActive && (
          <p className="mt-2 text-[12px] font-semibold text-signal uppercase">
            <span className="blink">●</span> Craving time now
          </p>
        )}
        {data.sim_offset_hours > 0 && <p className="mt-1 text-[12px] text-dim">Demo skipped ahead {Math.round(data.sim_offset_hours)}h</p>}
      </div>

      {!modelReady && (
        <p className="absolute inset-0 grid place-items-center font-mono text-[12px] text-dim uppercase">
          <span className="blink">Loading your vape…</span>
        </p>
      )}

      {/* bottom-centre: how to use */}
      {modelReady && showHint && (
        <p className="tick-in absolute bottom-40 left-1/2 sm:bottom-16 -translate-x-1/2 border border-hair bg-ink/80 px-4 py-2 text-[13px] whitespace-nowrap text-paper backdrop-blur-sm">
          <span className="text-signal">●</span> Tap a label on the vape to see more
        </p>
      )}

      {/* bottom-right: try-it buttons */}
      <div className="pointer-events-auto absolute right-4 bottom-12 left-4 sm:left-auto sm:right-6 sm:bottom-14">
        {tip && (
          <div
            role="tooltip"
            id="try-it-tip"
            className="tick-in absolute right-0 bottom-full left-0 mb-2 border border-signal/60 bg-ink/95 px-3.5 py-3 shadow-xl shadow-black/60 backdrop-blur-md"
          >
            <p className="text-[13px] font-semibold text-paper">{tip.title}</p>
            <p className="mt-1 text-[12.5px] leading-snug text-mute">{tip.help}</p>
          </div>
        )}
        <div className="mb-1 text-right">
          <Label>Try it</Label>
        </div>
        <div
          onMouseLeave={() => setHover(null)}
          className={`grid grid-cols-4 border-t border-l border-hair bg-ink/75 backdrop-blur-sm transition-shadow ${
            highlightSim ? "shadow-[0_0_0_2px_#ff4d2d,0_0_28px_rgb(255_77_45/0.45)]" : ""
          }`}
        >
          {ACTIONS.map((a) => (
            <button
              key={a.key}
              aria-describedby={hover === a.key ? "try-it-tip" : undefined}
              onMouseEnter={() => setHover(a.key)}
              onMouseLeave={() => setHover((h) => (h === a.key ? null : h))}
              onFocus={() => setHover(a.key)}
              onBlur={() => setHover((h) => (h === a.key ? null : h))}
              disabled={busy !== null}
              onClick={() => onAction(a.key)}
              className={`h-9 min-w-0 border-r sm:min-w-16 border-b border-hair px-2 text-[12px] transition-colors hover:bg-paper hover:text-ink disabled:cursor-wait ${
                busy === a.key ? "bg-signal text-ink" : a.key === "binge" ? "text-signal" : "text-paper/90"
              }`}
            >
              {busy === a.key ? "···" : a.label}
            </button>
          ))}
        </div>
      </div>

      {/* bottom footer: attribution */}
      <div className="pointer-events-auto absolute inset-x-0 bottom-0 flex items-center justify-between gap-4 border-t border-hair px-4 py-2.5 font-mono text-[10px] text-dim sm:px-6">
        <span className="truncate">
          3D model:{" "}
          <a
            className="text-mute hover:text-paper"
            href="https://sketchfab.com/3d-models/vape-berrycloud-conzept-6bd202815aeb49b982e0ae3d89269b4e"
            target="_blank"
            rel="noreferrer"
          >
            &quot;Vape BerryCloud Conzept&quot;
          </a>{" "}
          by Fabio Rinaldo Roloff,{" "}
          <a className="text-mute hover:text-paper" href="http://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">
            CC BY
          </a>
        </span>
        <span className="hidden shrink-0 sm:inline">DRAG TO SPIN · SCROLL TO ZOOM</span>
      </div>
    </div>
  );
}
