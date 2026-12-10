"use client";

import type { Dashboard } from "@/lib/types";
import { FOCUS_LABEL, type FocusKey } from "@/lib/focus";
import { ledHex } from "@/lib/led";

export type SimAction = "puff" | "binge" | "ff1" | "ff6" | "charge" | "pod" | "reset";

export interface GattLine {
  id: number;
  hex: string;
}

const ACTIONS: { key: SimAction; label: string; title: string }[] = [
  { key: "puff", label: "PUFF", title: "Stream one puff over simulated GATT" },
  { key: "binge", label: "BINGE", title: "Craving binge: 10–16 long draws" },
  { key: "ff1", label: "+1H", title: "Fast-forward 1 hour of natural puffing" },
  { key: "ff6", label: "+6H", title: "Fast-forward 6 hours of natural puffing" },
  { key: "charge", label: "CHG", title: "Charge battery to 100%" },
  { key: "pod", label: "POD", title: "Insert a fresh 2 mL pod" },
  { key: "reset", label: "RST", title: "Reset demo + retrain models" },
];

const Label = ({ children }: { children: React.ReactNode }) => (
  <span className="text-[9.5px] tracking-[0.16em] text-dim uppercase">{children}</span>
);

export default function StageHud({
  data,
  gatt,
  busy,
  onAction,
  focus,
  onResetView,
  modelReady,
  cravingActive,
}: {
  data: Dashboard;
  gatt: GattLine[];
  busy: SimAction | null;
  onAction: (a: SimAction) => void;
  focus: FocusKey;
  onResetView: () => void;
  modelReady: boolean;
  cravingActive: boolean;
}) {
  const b = data.ble;
  const led = ledHex(b.battery_pct);
  const ledState = b.battery_pct > 50 ? "NOMINAL" : b.battery_pct >= 20 ? "LOW" : "CRITICAL";
  const lastHex = gatt[0]?.hex ?? b.last_packet_hex;

  return (
    <div className="pointer-events-none absolute inset-0 font-mono text-[11px] text-paper/85">
      {/* top-left: device telemetry */}
      <div className="absolute top-4 left-4 space-y-2 sm:top-6 sm:left-6">
        <div>
          <Label>Device</Label>
          <p className="text-paper">{b.device_name.toUpperCase()}</p>
        </div>
        <div className="grid grid-cols-[auto_auto] gap-x-4 gap-y-0.5 tabular-nums">
          <Label>Cell</Label>
          <span>
            {b.battery_voltage_mv ?? "----"} mV · {b.battery_pct.toFixed(0).padStart(3, " ")}%
          </span>
          <Label>Pod</Label>
          <span>{b.e_liquid_pct.toFixed(0)}% · {b.nicotine_strength_pct}% nic</span>
          <Label>Coil</Label>
          <span>{b.coil_wattage.toFixed(1)} W</span>
          <Label>LED</Label>
          <span className="flex items-center gap-1.5">
            <span className={`h-1.5 w-1.5 rounded-full ${b.battery_pct < 20 ? "blink" : ""}`} style={{ background: led, boxShadow: `0 0 8px ${led}` }} />
            {ledState}
          </span>
        </div>
      </div>

      {/* top-right: live puff counter */}
      <div className="absolute top-4 right-4 text-right sm:top-6 sm:right-6">
        <Label>Puffs today</Label>
        <p className="text-[34px] leading-none font-medium tracking-tight text-paper tabular-nums sm:text-[44px]">
          {String(b.puffs_today).padStart(3, "0")}
        </p>
        <p className="mt-1 text-dim tabular-nums">{b.puffs_last_24h} / 24h</p>
        {cravingActive && <p className="mt-2 text-signal"><span className="blink">●</span> CRAVING WINDOW</p>}
        {data.sim_offset_hours > 0 && <p className="mt-1 text-dim">SIM CLOCK +{data.sim_offset_hours}H</p>}
      </div>

      {/* left: current camera view */}
      <div className="absolute top-1/2 left-4 hidden -translate-y-1/2 sm:left-6 lg:block">
        <Label>View</Label>
        <p className="mt-0.5 max-w-[10rem] text-dim">{FOCUS_LABEL[focus]}</p>
        {focus !== "overview" && (
          <button onClick={onResetView} className="pointer-events-auto mt-1.5 text-signal hover:underline">
            ← overview
          </button>
        )}
      </div>

      {!modelReady && (
        <p className="absolute inset-0 grid place-items-center text-dim">
          <span className="blink">LOADING HARDWARE MODEL…</span>
        </p>
      )}

      {/* bottom-left: GATT notify ticker */}
      <div className="absolute bottom-12 left-4 max-w-[58%] sm:bottom-14 sm:left-6">
        <Label>GATT 7a9c0002 · notify</Label>
        <div className="mt-1 space-y-0.5 tabular-nums">
          {(gatt.length ? gatt.slice(0, 4) : lastHex ? [{ id: 0, hex: lastHex }] : []).map((l, i) => (
            <p key={l.id} className={`tick-in truncate ${i === 0 ? "text-paper" : "text-dim"}`} style={{ opacity: 1 - i * 0.22 }}>
              <span className={i === 0 ? "text-signal" : ""}>›</span> {l.hex.match(/.{2}/g)?.join(" ")}
            </p>
          ))}
          {!gatt.length && !lastHex && <p className="text-dim">awaiting packets…</p>}
        </div>
      </div>

      {/* bottom-right: compact simulator triggers */}
      <div className="pointer-events-auto absolute right-4 bottom-12 sm:right-6 sm:bottom-14">
        <div className="mb-1 text-right">
          <Label>Simulator</Label>
        </div>
        <div className="grid grid-cols-4 border-t border-l border-hair bg-ink/70 backdrop-blur-sm">
          {ACTIONS.map((a) => (
            <button
              key={a.key}
              title={a.title}
              disabled={busy !== null}
              onClick={() => onAction(a.key)}
              className={`h-9 min-w-12 border-r border-b border-hair px-2 text-[10.5px] tracking-[0.08em] transition-colors hover:bg-paper hover:text-ink disabled:cursor-wait ${
                busy === a.key ? "bg-signal text-ink" : a.key === "binge" ? "text-signal" : "text-paper/85"
              }`}
            >
              {busy === a.key ? "···" : a.label}
            </button>
          ))}
        </div>
      </div>

      {/* bottom footer: attribution */}
      <div className="pointer-events-auto absolute inset-x-0 bottom-0 flex items-center justify-between gap-4 border-t border-hair px-4 py-2.5 text-[10px] text-dim sm:px-6">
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
        <span className="hidden shrink-0 sm:inline">DRAG TO ORBIT · SCROLL TO ZOOM</span>
      </div>
    </div>
  );
}
