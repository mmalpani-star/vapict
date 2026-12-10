"use client";

import type { BleStatus } from "@/lib/types";

function ago(s: number | null) {
  if (s === null) return "";
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  const h = Math.floor(s / 3600);
  return `${h} hour${h === 1 ? "" : "s"} ago`;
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
    <header className="relative z-30 flex h-14 shrink-0 items-stretch border-b border-hair bg-ink font-mono text-[11px] tracking-[0.08em] uppercase">
      <a href="/" className="flex items-center gap-2.5 border-r border-hair px-4 sm:px-6">
        <span className="h-2 w-2 bg-signal" />
        <span className="text-[13px] font-semibold tracking-[0.22em] text-paper">VAPICT</span>
      </a>

      <a
        href="/news"
        target="_blank"
        rel="noopener noreferrer"
        title="Open health news picked for your habits, in a new tab"
        className="group flex items-center gap-2 border-r border-hair px-4 text-paper transition-colors hover:bg-signal hover:text-ink sm:px-5"
      >
        <span className="relative flex h-1.5 w-1.5">
          <span className="absolute inset-0 animate-ping rounded-full bg-signal opacity-60 group-hover:bg-ink" />
          <span className="relative h-1.5 w-1.5 rounded-full bg-signal group-hover:bg-ink" />
        </span>
        <span className="font-semibold tracking-[0.14em]">News</span>
        <span className="text-mute transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-ink">↗</span>
      </a>

      <div className="flex min-w-0 flex-1 items-center gap-4 overflow-hidden px-4 whitespace-nowrap normal-case sm:px-6">
        <span className="flex items-center gap-2 text-[12.5px] tracking-normal text-paper">
          <span className={`h-1.5 w-1.5 rounded-full ${packetFlash ? "blink" : ""}`} style={{ background: "#18e08f" }} />
          {linked ? webBle.name : ble.device_name}
          <span className="hidden text-mute md:inline">· connected</span>
        </span>
        <span className={`hidden text-[12px] tracking-normal lg:inline ${packetFlash ? "text-signal" : "text-mute"}`}>
          Last puff {ago(ble.last_packet_age_s)}
        </span>
      </div>

      <button
        onClick={onPair}
        disabled={!webBle.supported || webBle.state === "pairing"}
        title={webBle.supported ? "Connect a real vape over Bluetooth" : "Connecting a real vape needs Chrome or Edge"}
        className="hidden border-l border-hair px-5 text-mute transition-colors hover:bg-white/[0.04] hover:text-paper disabled:opacity-40 md:block"
      >
        {webBle.state === "pairing" ? "Connecting…" : linked ? "● Connected" : "Connect a vape"}
      </button>
      <button
        onClick={onGuide}
        aria-pressed={guideOn}
        className={`flex items-center gap-2 border-l border-hair px-5 font-semibold tracking-[0.14em] transition-colors sm:px-7 ${
          guideOn ? "bg-signal text-ink" : "text-signal hover:bg-signal hover:text-ink"
        }`}
      >
        <span className="grid h-4 w-4 place-items-center rounded-full border border-current text-[10px]">?</span>
        Guide
      </button>
    </header>
  );
}
