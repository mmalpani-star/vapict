"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, API_URL } from "@/lib/api";
import { connectVapictDevice, webBluetoothSupported, type BleLink } from "@/lib/ble";
import { SECTION_ALIAS, type FocusKey, type SectionKey } from "@/lib/focus";
import type { Dashboard, IngestResult } from "@/lib/types";
import BleStatusHeader from "@/components/BleStatusHeader";
import StageHud, { type SimAction } from "@/components/StageHud";
import GuideTour, { TOUR } from "@/components/GuideTour";
import SectionPanel from "@/components/SectionPanel";
import type { PuffSignal } from "@/components/VapeStage3D";

// WebGL is client-only.
const VapeStage3D = dynamic(() => import("@/components/VapeStage3D"), { ssr: false });

const POLL_MS = 4000;
const PANEL_W = 460; // desktop section panel width (px)

export default function Home() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [prev, setPrev] = useState<Dashboard | null>(null);
  const [anchor, setAnchor] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  // One state drives both the camera and which section is open.
  const [focus, setFocus] = useState<FocusKey>("overview");
  const [tourStep, setTourStep] = useState<number | null>(null);
  const [puff, setPuff] = useState<PuffSignal | null>(null);
  const [busy, setBusy] = useState<SimAction | null>(null);
  const [modelReady, setModelReady] = useState(false);
  const [packetFlash, setPacketFlash] = useState(false);
  const [webBle, setWebBle] = useState<{ supported: boolean; state: "idle" | "pairing" | "linked"; name?: string }>({ supported: false, state: "idle" });

  const dataRef = useRef<Dashboard | null>(null);
  const lastSeq = useRef<number | null>(null);
  const expectSeq = useRef<number | null>(null); // seq we already animated locally
  const link = useRef<BleLink | null>(null);
  const puffId = useRef(0);
  const lastOpen = useRef<SectionKey | null>(null);
  const [isDesktop, setIsDesktop] = useState(false);

  const firePuff = useCallback((durations: number[], binge: boolean) => {
    if (durations.length) setPuff({ id: ++puffId.current, durations, binge });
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
        // Puffs we didn't send ourselves (e.g. a paired device): animate them too.
        if (expectSeq.current === null || seq > expectSeq.current) {
          firePuff(Array(Math.min(6, seq - lastSeq.current)).fill(2600), false);
        }
      }
      lastSeq.current = seq;
    } catch (e) {
      setError((e as Error).message);
    }
  }, [firePuff]);

  useEffect(() => {
    setWebBle((w) => ({ ...w, supported: webBluetoothSupported() }));
    const mq = window.matchMedia("(min-width: 1024px)");
    const onMq = () => setIsDesktop(mq.matches);
    onMq();
    mq.addEventListener("change", onMq);
    // Deep links for presenting: ?section=lungs|cravings|compare|battery  ?guide=1&step=3
    const q = new URLSearchParams(window.location.search);
    const sec = SECTION_ALIAS[q.get("section") ?? q.get("focus") ?? ""];
    if (sec) setFocus(sec);
    if (q.get("guide") === "1") {
      const n = Math.min(Math.max(Number(q.get("step") ?? 1) - 1, 0), TOUR.length - 1) || 0;
      setTourStep(n);
      setFocus(TOUR[n].open);
    }
    refresh();
    const id = setInterval(refresh, POLL_MS);
    return () => {
      clearInterval(id);
      mq.removeEventListener("change", onMq);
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
        if (a === "puff" || a === "binge") {
          firePuff(r.packets.filter((p) => p.kind === "puff").map((p) => p.puff_duration_ms), a === "binge");
        }
      } else {
        expectSeq.current = null;
        lastSeq.current = null;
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

  const openSection = useCallback((k: FocusKey) => {
    setFocus(k);
    // On phones the panel sits under the vape: bring it into view.
    if (k !== "overview" && window.matchMedia("(max-width: 1023px)").matches) {
      requestAnimationFrame(() => document.getElementById("section-panel")?.scrollIntoView({ behavior: "smooth", block: "start" }));
    }
  }, []);
  const selectSection = useCallback((k: SectionKey) => openSection(focus === k ? "overview" : k), [focus, openSection]);

  const goStep = useCallback(
    (n: number) => {
      const i = Math.min(Math.max(n, 0), TOUR.length - 1);
      setTourStep(i);
      openSection(TOUR[i].open);
    },
    [openSection],
  );
  const closeTour = useCallback(() => {
    setTourStep(null);
    setFocus("overview");
  }, []);
  const toggleGuide = () => (tourStep === null ? goStep(0) : closeTour());

  if (!data) {
    return (
      <main className="grid min-h-dvh place-items-center px-6 text-center font-mono text-[12px] tracking-[0.08em] uppercase">
        {error ? (
          <div className="max-w-md space-y-2">
            <p className="text-signal">● Can&apos;t reach the server</p>
            <p className="text-mute normal-case">
              Start the backend at <span className="text-paper">{API_URL}</span>: <span className="text-paper">make backend</span>
            </p>
          </div>
        ) : (
          <p className="blink text-mute">Connecting to your vape…</p>
        )}
      </main>
    );
  }

  const cravingActive = data.relapse.windows.some((w) => w.status === "active");
  const open: SectionKey | null = focus === "overview" ? null : focus;
  if (open) lastOpen.current = open;
  const shown = open ?? lastOpen.current; // keep content while the panel slides out

  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh lg:overflow-hidden">
      <BleStatusHeader ble={data.ble} packetFlash={packetFlash} webBle={webBle} onPair={pair} guideOn={tourStep !== null} onGuide={toggleGuide} />

      {/* The stage keeps a fixed size (no canvas resizing); on desktop the section panel slides over its right edge. */}
      <div className="relative flex-1 lg:min-h-0">
        <section id="stage" className="relative h-[72svh] min-h-[480px] overflow-hidden border-b border-hair lg:absolute lg:inset-0 lg:h-auto lg:border-b-0">
          <div className="stage-grid absolute inset-0" />
          <div className="absolute inset-0">
            <VapeStage3D
              batteryPct={data.ble.battery_pct}
              cravingActive={cravingActive}
              focus={focus}
              puff={puff}
              onReady={() => setModelReady(true)}
              onSelect={selectSection}
              showLabels={modelReady}
              viewShift={open && isDesktop ? PANEL_W : 0}
            />
          </div>
          <StageHud
            data={data}
            busy={busy}
            onAction={runAction}
            modelReady={modelReady}
            cravingActive={cravingActive}
            showHint={!open && tourStep === null}
            highlightSim={tourStep !== null && !!TOUR[tourStep].highlightSim}
            panelOpen={!!open && isDesktop}
          />
          {error && <p className="absolute top-16 left-1/2 -translate-x-1/2 font-mono text-[11px] text-signal">● Connection hiccup, retrying…</p>}
        </section>

        <aside
          id="section-panel"
          aria-hidden={!open}
          className={`min-w-0 border-hair bg-ink lg:absolute lg:inset-y-0 lg:right-0 lg:z-10 lg:w-[460px] lg:border-l lg:shadow-[-24px_0_48px_rgb(0_0_0/0.45)] lg:transition-transform lg:duration-700 lg:ease-[cubic-bezier(0.22,1,0.36,1)] ${
            open ? "lg:translate-x-0" : "hidden lg:block lg:translate-x-full"
          }`}
        >
          {shown && (
            <SectionPanel section={shown} data={data} prev={prev} anchor={anchor} onSelect={(k) => openSection(k)} onClose={() => setFocus("overview")} />
          )}
        </aside>
      </div>

      {tourStep !== null && <GuideTour step={tourStep} onStep={goStep} onClose={closeTour} />}
    </div>
  );
}
