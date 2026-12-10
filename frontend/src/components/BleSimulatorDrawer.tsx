"use client";

import { useState } from "react";
import { BatteryFull, Cloud, FastForward, Flame, Loader2, RotateCcw, Droplets, Radio, X } from "lucide-react";
import { api } from "@/lib/api";
import type { IngestResult } from "@/lib/types";

type Action = { key: string; label: string; sub: string; icon: typeof Cloud; run: () => Promise<IngestResult | { status: string }>; tone?: string };

export default function BleSimulatorDrawer({ onDone }: { onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [log, setLog] = useState<{ msg: string; hex: string[] }[]>([]);

  const actions: Action[] = [
    { key: "puff", label: "Single puff", sub: "1 GATT notify", icon: Cloud, run: api.puff },
    { key: "binge", label: "Binge burst", sub: "10–16 long draws", icon: Flame, run: api.binge, tone: "text-crave" },
    { key: "ff1", label: "+1 hour", sub: "natural puffs", icon: FastForward, run: () => api.fastForward(1) },
    { key: "ff6", label: "+6 hours", sub: "natural puffs", icon: FastForward, run: () => api.fastForward(6) },
    { key: "charge", label: "Charge", sub: "battery → 100%", icon: BatteryFull, run: api.charge, tone: "text-charge" },
    { key: "pod", label: "New pod", sub: "2 mL refill", icon: Droplets, run: api.swapPod, tone: "text-charge" },
  ];

  async function run(a: Action) {
    setBusy(a.key);
    try {
      const r = await a.run();
      if ("packets" in r) {
        setLog((l) => [{ msg: r.message, hex: r.packets.slice(-3).map((p) => p.raw_hex ?? "") }, ...l].slice(0, 6));
      } else {
        setLog((l) => [{ msg: "demo reset · models retrained", hex: [] }, ...l].slice(0, 6));
      }
      onDone();
    } catch (e) {
      setLog((l) => [{ msg: `error: ${(e as Error).message}`, hex: [] }, ...l].slice(0, 6));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className={`fixed right-5 bottom-5 z-40 flex items-center gap-2 rounded-full bg-zinc-50 px-4 py-3 text-sm font-semibold text-ink shadow-2xl shadow-black/60 transition hover:scale-[1.03] ${open ? "pointer-events-none opacity-0" : ""}`}
      >
        <Radio size={16} /> BLE simulator
      </button>

      <div className={`fixed inset-0 z-40 bg-black/50 transition-opacity ${open ? "opacity-100" : "pointer-events-none opacity-0"}`} onClick={() => setOpen(false)} />

      <aside
        className={`fixed inset-x-0 bottom-0 z-50 mx-auto max-w-xl rounded-t-3xl border border-line bg-panel p-5 pb-8 shadow-2xl transition-transform duration-300 ${
          open ? "translate-y-0" : "translate-y-full"
        }`}
        aria-hidden={!open}
      >
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/15" />
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold">Demo simulator</h2>
            <p className="text-xs text-mute">Streams real 18-byte GATT packets through the ingest pipeline</p>
          </div>
          <button onClick={() => setOpen(false)} className="rounded-full p-2 text-mute hover:bg-white/5" aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {actions.map((a) => (
            <button
              key={a.key}
              onClick={() => run(a)}
              disabled={busy !== null}
              className="flex flex-col items-start gap-2 rounded-2xl border border-line bg-panel-2 p-3 text-left transition hover:border-white/20 active:scale-[0.98] disabled:opacity-50"
            >
              {busy === a.key ? <Loader2 size={17} className="animate-spin" /> : <a.icon size={17} className={a.tone ?? "text-zinc-200"} />}
              <span>
                <span className="block text-sm font-medium">{a.label}</span>
                <span className="block text-[11px] text-dim">{a.sub}</span>
              </span>
            </button>
          ))}
        </div>

        <div className="mt-4 min-h-24 rounded-2xl border border-line bg-ink p-3 font-mono text-[11px]">
          {log.length === 0 ? (
            <p className="text-dim">GATT notify log — trigger a puff to watch packets arrive.</p>
          ) : (
            log.map((e, i) => (
              <div key={i} className={i === 0 ? "text-zinc-200" : "text-dim"}>
                <p>› {e.msg}</p>
                {e.hex.map((h, j) => (
                  <p key={j} className="truncate pl-3 text-charge/80">
                    {h.match(/.{2}/g)?.join(" ")}
                  </p>
                ))}
              </div>
            ))
          )}
        </div>

        <button
          onClick={() => run({ key: "reset", label: "", sub: "", icon: RotateCcw, run: api.reset })}
          disabled={busy !== null}
          className="mt-3 flex items-center gap-1.5 text-xs text-dim hover:text-zinc-300 disabled:opacity-50"
        >
          {busy === "reset" ? <Loader2 size={12} className="animate-spin" /> : <RotateCcw size={12} />} Reset demo &amp; retrain models
        </button>
      </aside>
    </>
  );
}
