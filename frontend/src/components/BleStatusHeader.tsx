"use client";

import type { BleStatus } from "@/lib/types";

function Rssi({ dbm }: { dbm: number }) {
  const bars = dbm > -60 ? 4 : dbm > -70 ? 3 : dbm > -80 ? 2 : 1;
  return (
    <span className="inline-flex items-end gap-[2px]" title={`${dbm} dBm`}>
      {[1, 2, 3, 4].map((b) => (
        <span key={b} className={`w-[2px] ${b <= bars ? "bg-paper" : "bg-white/15"}`} style={{ height: 2 + b * 2 }} />
      ))}
    </span>
  );
}

function age(s: number | null) {
  if (s === null) return "—";
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  return `${Math.floor(s / 3600)}h`;
}

export default function BleStatusHeader({
  ble,
  packetFlash,
  webBle,
  onPair,
  guideOn,
  onGuide,
}: {
  ble: BleStatus;
  packetFlash: boolean;
  webBle: { supported: boolean; state: "idle" | "pairing" | "linked"; name?: string };
  onPair: () => void;
  guideOn: boolean;
  onGuide: () => void;
}) {
  const linked = webBle.state === "linked";
  return (
    <header className="relative z-30 flex h-14 items-stretch border-b border-hair bg-ink font-mono text-[11px] tracking-[0.08em] uppercase">
      <div className="flex items-center gap-2.5 border-r border-hair px-4 sm:px-6">
        <span className="h-2 w-2 bg-signal" />
        <span className="text-[13px] font-semibold tracking-[0.22em] text-paper">VAPICT</span>
      </div>

      <div className="flex min-w-0 flex-1 items-center gap-4 overflow-hidden px-4 whitespace-nowrap text-mute sm:px-6">
        <span className="flex items-center gap-2 text-paper">
          <span className={`h-1.5 w-1.5 rounded-full bg-paper ${packetFlash ? "blink" : ""}`} />
          {linked ? webBle.name : ble.device_name}
        </span>
        <span className="hidden items-center gap-2 sm:flex">
          <Rssi dbm={ble.rssi_dbm} /> {ble.rssi_dbm} dBm
        </span>
        <span className="hidden md:inline">{linked ? "Web Bluetooth" : "Sim GATT"} · fw {ble.firmware}</span>
        <span className={`hidden lg:inline ${packetFlash ? "text-signal" : ""}`}>RX {age(ble.last_packet_age_s)} ago</span>
      </div>

      <button
        onClick={onPair}
        disabled={!webBle.supported || webBle.state === "pairing"}
        title={webBle.supported ? "Pair a real device over Web Bluetooth" : "Web Bluetooth needs Chrome or Edge"}
        className="hidden border-l border-hair px-5 text-mute transition-colors hover:bg-white/[0.04] hover:text-paper disabled:opacity-40 sm:block"
      >
        {webBle.state === "pairing" ? "Pairing…" : linked ? "● Paired" : "Pair device"}
      </button>
      <button
        onClick={onGuide}
        aria-pressed={guideOn}
        className={`flex items-center gap-2 border-l border-hair px-5 font-semibold tracking-[0.14em] transition-colors sm:px-7 ${
          guideOn ? "bg-signal text-ink" : "text-signal hover:bg-signal hover:text-ink"
        }`}
      >
        <span className="grid h-4 w-4 place-items-center rounded-full border border-current text-[10px]">?</span>
        Guide{guideOn && " · on"}
      </button>
    </header>
  );
}
