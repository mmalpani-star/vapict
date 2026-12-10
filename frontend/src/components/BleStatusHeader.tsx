"use client";

import { Bluetooth, BluetoothConnected, Loader2 } from "lucide-react";
import type { BleStatus } from "@/lib/types";

function Rssi({ dbm }: { dbm: number }) {
  const bars = dbm > -60 ? 4 : dbm > -70 ? 3 : dbm > -80 ? 2 : 1;
  return (
    <span className="flex items-end gap-[2px]" title={`${dbm} dBm`}>
      {[1, 2, 3, 4].map((b) => (
        <span key={b} className={`w-[3px] rounded-sm ${b <= bars ? "bg-charge" : "bg-white/15"}`} style={{ height: 3 + b * 2.5 }} />
      ))}
    </span>
  );
}

function age(s: number | null) {
  if (s === null) return "—";
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  return `${Math.floor(s / 3600)}h ago`;
}

export default function BleStatusHeader({
  ble,
  simOffsetHours,
  packetFlash,
  webBle,
  onPair,
}: {
  ble: BleStatus;
  simOffsetHours: number;
  packetFlash: boolean;
  webBle: { supported: boolean; state: "idle" | "pairing" | "linked"; name?: string };
  onPair: () => void;
}) {
  const linked = webBle.state === "linked";
  return (
    <header className="sticky top-0 z-30 -mx-4 mb-4 border-b border-line bg-ink/80 px-4 py-3 backdrop-blur-xl sm:mx-0 sm:rounded-2xl sm:border">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="text-[19px] font-semibold tracking-tight">
            vapi<span className="text-lung">ct</span>
          </span>
          <span className="hidden h-4 w-px bg-line sm:block" />
          <div className="flex items-center gap-2 text-xs">
            <span className="relative flex h-2 w-2">
              <span className={`absolute inset-0 rounded-full bg-charge ${packetFlash ? "ping-soft" : ""}`} />
              <span className="relative h-2 w-2 rounded-full bg-charge" />
            </span>
            <span className="text-zinc-200">{linked ? webBle.name : ble.device_name}</span>
            <Rssi dbm={ble.rssi_dbm} />
            <span className="hidden text-dim sm:inline">
              {linked ? "Web Bluetooth" : "Simulated GATT"} · fw {ble.firmware}
            </span>
          </div>
        </div>

        <button
          onClick={onPair}
          disabled={!webBle.supported || webBle.state === "pairing"}
          title={webBle.supported ? "Pair a real device over Web Bluetooth" : "Web Bluetooth needs Chrome/Edge on desktop or Android"}
          className="flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs text-zinc-200 transition hover:bg-white/5 disabled:opacity-40"
        >
          {webBle.state === "pairing" ? (
            <Loader2 size={13} className="animate-spin" />
          ) : linked ? (
            <BluetoothConnected size={13} className="text-charge" />
          ) : (
            <Bluetooth size={13} />
          )}
          {linked ? "Paired" : "Pair device"}
        </button>
      </div>

      <div className="mt-2 flex items-center gap-4 overflow-x-auto font-mono text-[11px] whitespace-nowrap text-dim">
        <span>
          <span className="text-zinc-300 tnum">{ble.puffs_today}</span> puffs today
        </span>
        <span>
          <span className="text-zinc-300 tnum">{ble.battery_voltage_mv ?? "—"}</span> mV
        </span>
        <span>
          <span className="text-zinc-300 tnum">{ble.coil_wattage}</span> W · {ble.nicotine_strength_pct}% nic
        </span>
        <span className={packetFlash ? "text-charge" : ""}>last packet {age(ble.last_packet_age_s)}</span>
        {simOffsetHours > 0 && <span className="rounded bg-crave/15 px-1.5 text-crave">+{simOffsetHours}h sim</span>}
      </div>
    </header>
  );
}
