"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, API_URL } from "@/lib/api";
import { connectVapictDevice, webBluetoothSupported, type BleLink } from "@/lib/ble";
import type { FocusKey } from "@/lib/focus";
import type { Dashboard, IngestResult } from "@/lib/types";
import BleStatusHeader from "@/components/BleStatusHeader";
import StageHud, { type GattLine, type SimAction } from "@/components/StageHud";
import GuideDrawer from "@/components/GuideDrawer";
import LungImpactCard from "@/components/LungImpactCard";
import RelapseWindowsCard from "@/components/RelapseWindowsCard";
import BatteryLifeCard from "@/components/BatteryLifeCard";
import PercentileCard from "@/components/PercentileCard";
import DailyNewsCard from "@/components/DailyNewsCard";
import type { PuffSignal } from "@/components/VapeStage3D";

// WebGL is client-only.
const VapeStage3D = dynamic(() => import("@/components/VapeStage3D"), { ssr: false });

const POLL_MS = 4000;

export default function Home() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [prev, setPrev] = useState<Dashboard | null>(null);
  const [anchor, setAnchor] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  const [focus, setFocus] = useState<FocusKey>("overview");
  const [guideOn, setGuideOn] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [puff, setPuff] = useState<PuffSignal | null>(null);
  const [gatt, setGatt] = useState<GattLine[]>([]);
  const [busy, setBusy] = useState<SimAction | null>(null);
  const [modelReady, setModelReady] = useState(false);
  const [packetFlash, setPacketFlash] = useState(false);
  const [webBle, setWebBle] = useState<{ supported: boolean; state: "idle" | "pairing" | "linked"; name?: string }>({ supported: false, state: "idle" });

  const dataRef = useRef<Dashboard | null>(null);
  const lastSeq = useRef<number | null>(null);
  const expectSeq = useRef<number | null>(null); // seq we already animated locally
  const link = useRef<BleLink | null>(null);
  const puffId = useRef(0);
  const gattId = useRef(0);

  const firePuff = useCallback((durations: number[], binge: boolean) => {
    if (durations.length) setPuff({ id: ++puffId.current, durations, binge });
  }, []);

  const pushGatt = useCallback((hexes: string[]) => {
    const lines = hexes.filter(Boolean).map((hex) => ({ id: ++gattId.current, hex }));
    if (lines.length) setGatt((g) => [...lines.reverse(), ...g].slice(0, 8));
  }, []);

  const refresh = useCallback(async () => {
    try {
      const d = await api.dashboard();
      if (dataRef.current) setPrev(dataRef.current);
      dataRef.current = d;
      setData(d);
      setAnchor(Date.now());
      setError(null);
      const seq = d.ble.packets_total;
      if (lastSeq.current !== null && seq > lastSeq.current) {
        setPacketFlash(true);
        setTimeout(() => setPacketFlash(false), 1600);
        // Packets we didn't send ourselves (e.g. a paired device): animate them too.
        if (expectSeq.current === null || seq > expectSeq.current) {
          firePuff(Array(Math.min(6, seq - lastSeq.current)).fill(2600), false);
          if (d.ble.last_packet_hex) pushGatt([d.ble.last_packet_hex]);
        }
      }
      lastSeq.current = seq;
    } catch (e) {
      setError((e as Error).message);
    }
  }, [firePuff, pushGatt]);

  useEffect(() => {
    setWebBle((w) => ({ ...w, supported: webBluetoothSupported() }));
    // Deep links for presenting: ?focus=lung|relapse|runout|cohort|news  ?guide=1
    const q = new URLSearchParams(window.location.search);
    const f = q.get("focus");
    if (f && ["lung", "relapse", "runout", "cohort", "news"].includes(f)) setFocus(f as FocusKey);
    if (q.get("guide") === "1") {
      setGuideOn(true);
      setGuideOpen(q.get("drawer") !== "0");
    }
    refresh();
    const id = setInterval(refresh, POLL_MS);
    return () => {
      clearInterval(id);
      link.current?.disconnect();
    };
  }, [refresh]);

  async function runAction(a: SimAction) {
    setBusy(a);
    try {
      const calls: Record<SimAction, () => Promise<IngestResult | { status: string }>> = {
        puff: api.puff,
        binge: api.binge,
        ff1: () => api.fastForward(1),
        ff6: () => api.fastForward(6),
        charge: api.charge,
        pod: api.swapPod,
        reset: api.reset,
      };
      const r = await calls[a]();
      if ("packets" in r) {
        expectSeq.current = (lastSeq.current ?? 0) + r.ingested;
        pushGatt(r.packets.slice(-4).map((p) => p.raw_hex ?? ""));
        if (a === "puff" || a === "binge") {
          firePuff(r.packets.filter((p) => p.kind === "puff").map((p) => p.puff_duration_ms), a === "binge");
        }
      } else {
        expectSeq.current = null;
        lastSeq.current = null;
        setGatt([]);
      }
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function pair() {
    setWebBle((w) => ({ ...w, state: "pairing" }));
    try {
      link.current = await connectVapictDevice(
        async (hex) => {
          pushGatt([hex]);
          firePuff([2600], false);
          const r = await api.ingestRaw(hex).catch(() => null);
          if (r) expectSeq.current = (lastSeq.current ?? 0) + r.ingested;
          refresh();
        },
        () => setWebBle((w) => ({ ...w, state: "idle" })),
      );
      setWebBle((w) => ({ ...w, state: "linked", name: link.current?.deviceName }));
    } catch {
      setWebBle((w) => ({ ...w, state: "idle" })); // chooser cancelled / no device
    }
  }

  const focusModule = useCallback((k: FocusKey) => {
    setFocus(k);
    if (k !== "overview") document.getElementById(`module-${k}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, []);

  const toggleGuide = () => {
    setGuideOn((on) => !on);
    setGuideOpen(!guideOn);
  };

  if (!data) {
    return (
      <main className="grid min-h-dvh place-items-center px-6 text-center font-mono text-[12px] tracking-[0.08em] uppercase">
        {error ? (
          <div className="max-w-md space-y-2">
            <p className="text-signal">● API unreachable</p>
            <p className="text-mute normal-case">
              Start the backend at <span className="text-paper">{API_URL}</span>: <span className="text-paper">make backend</span>
            </p>
          </div>
        ) : (
          <p className="blink text-mute">Connecting to device…</p>
        )}
      </main>
    );
  }

  const cravingActive = data.relapse.windows.some((w) => w.status === "active");

  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh lg:overflow-hidden">
      <BleStatusHeader ble={data.ble} packetFlash={packetFlash} webBle={webBle} onPair={pair} guideOn={guideOn} onGuide={toggleGuide} />

      <div className="flex-1 lg:grid lg:min-h-0 lg:grid-cols-[55fr_45fr]">
        {/* Stage */}
        <section className="relative h-[68svh] min-h-[460px] overflow-hidden border-b border-hair lg:h-full lg:border-r lg:border-b-0">
          <div className="stage-grid absolute inset-0" />
          <div className="absolute inset-0">
            <VapeStage3D
              batteryPct={data.ble.battery_pct}
              cravingActive={cravingActive}
              focus={focus}
              puff={puff}
              onReady={() => setModelReady(true)}
            />
          </div>
          <StageHud
            data={data}
            gatt={gatt}
            busy={busy}
            onAction={runAction}
            focus={focus}
            onResetView={() => setFocus("overview")}
            modelReady={modelReady}
            cravingActive={cravingActive}
          />
        </section>

        {/* Editorial rail */}
        <section className="rail-scroll lg:min-h-0 lg:overflow-y-auto">
          {error && <p className="border-b border-hair px-6 py-2 font-mono text-[11px] text-signal sm:px-8">● Link hiccup, retrying ({error})</p>}
          <LungImpactCard data={data.lung} prev={prev?.lung} focus={focus} onFocus={focusModule} guide={guideOn} />
          <RelapseWindowsCard data={data.relapse} anchor={anchor} focus={focus} onFocus={focusModule} guide={guideOn} />
          <BatteryLifeCard data={data.depletion} anchor={anchor} focus={focus} onFocus={focusModule} guide={guideOn} />
          <PercentileCard data={data.percentile} prev={prev?.percentile} focus={focus} onFocus={focusModule} guide={guideOn} />
          <DailyNewsCard data={data.news} focus={focus} onFocus={focusModule} guide={guideOn} />
          <footer className="px-6 py-6 font-mono text-[10.5px] leading-relaxed text-dim sm:px-8">
            Estimates come from models trained on synthetic data calibrated to published population studies. Not medical advice. Free help
            quitting: <span className="text-paper">1-800-QUIT-NOW</span>
          </footer>
        </section>
      </div>

      <GuideDrawer open={guideOpen} onClose={() => setGuideOpen(false)} onJump={focusModule} />
    </div>
  );
}
