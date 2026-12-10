"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { api, API_URL } from "@/lib/api";
import { connectVapictDevice, webBluetoothSupported, type BleLink } from "@/lib/ble";
import type { Dashboard } from "@/lib/types";
import BleStatusHeader from "@/components/BleStatusHeader";
import LungImpactCard from "@/components/LungImpactCard";
import RelapseWindowsCard from "@/components/RelapseWindowsCard";
import BatteryLifeCard from "@/components/BatteryLifeCard";
import PercentileCard from "@/components/PercentileCard";
import DailyNewsCard from "@/components/DailyNewsCard";
import BleSimulatorDrawer from "@/components/BleSimulatorDrawer";

const POLL_MS = 4000;

export default function Home() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [prev, setPrev] = useState<Dashboard | null>(null);
  const [anchor, setAnchor] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  const [packetFlash, setPacketFlash] = useState(false);
  const [webBle, setWebBle] = useState<{ supported: boolean; state: "idle" | "pairing" | "linked"; name?: string }>({
    supported: false,
    state: "idle",
  });
  const lastSeq = useRef<number | null>(null);
  const dataRef = useRef<Dashboard | null>(null);
  const link = useRef<BleLink | null>(null);

  const refresh = useCallback(async () => {
    try {
      const d = await api.dashboard();
      if (dataRef.current) setPrev(dataRef.current);
      dataRef.current = d;
      setData(d);
      setAnchor(Date.now());
      setError(null);
      if (lastSeq.current !== null && d.ble.packets_total !== lastSeq.current) {
        setPacketFlash(true);
        setTimeout(() => setPacketFlash(false), 1800);
      }
      lastSeq.current = d.ble.packets_total;
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    setWebBle((w) => ({ ...w, supported: webBluetoothSupported() }));
    refresh();
    const id = setInterval(refresh, POLL_MS);
    return () => {
      clearInterval(id);
      link.current?.disconnect();
    };
  }, [refresh]);

  async function pair() {
    setWebBle((w) => ({ ...w, state: "pairing" }));
    try {
      link.current = await connectVapictDevice(
        async (hex) => {
          await api.ingestRaw(hex).catch(() => undefined);
          refresh();
        },
        () => setWebBle((w) => ({ ...w, state: "idle" })),
      );
      setWebBle((w) => ({ ...w, state: "linked", name: link.current?.deviceName }));
    } catch {
      setWebBle((w) => ({ ...w, state: "idle" })); // user cancelled the chooser / no device
    }
  }

  if (!data) {
    return (
      <main className="grid min-h-dvh place-items-center px-6 text-center">
        {error ? (
          <div className="max-w-sm">
            <AlertTriangle className="mx-auto mb-3 text-crave" />
            <p className="font-medium">Can&apos;t reach the Vapict API</p>
            <p className="mt-1 text-sm text-mute">
              Start the backend at <code className="font-mono text-zinc-300">{API_URL}</code> —{" "}
              <code className="font-mono text-zinc-300">uvicorn app.main:app --port 8000</code>
            </p>
          </div>
        ) : (
          <Loader2 className="animate-spin text-mute" />
        )}
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-md px-4 pb-28 sm:pt-4 lg:max-w-5xl">
      <BleStatusHeader ble={data.ble} simOffsetHours={data.sim_offset_hours} packetFlash={packetFlash} webBle={webBle} onPair={pair} />

      {error && (
        <p className="mb-3 rounded-xl border border-crave/30 bg-crave/10 px-3 py-2 text-xs text-crave">Connection hiccup — retrying… ({error})</p>
      )}

      <div className="grid gap-3 lg:grid-cols-2 lg:gap-4">
        <LungImpactCard data={data.lung} prev={prev?.lung} />
        <RelapseWindowsCard data={data.relapse} anchor={anchor} />
        <BatteryLifeCard data={data.depletion} anchor={anchor} />
        <PercentileCard data={data.percentile} prev={prev?.percentile} />
        <DailyNewsCard data={data.news} />
      </div>

      <footer className="mt-8 text-center text-[11px] leading-relaxed text-dim">
        Vapict estimates come from models trained on synthetic data calibrated to published population studies. They are not
        medical advice. Free help quitting: <span className="text-zinc-400">1-800-QUIT-NOW</span>
      </footer>

      <BleSimulatorDrawer onDone={refresh} />
    </main>
  );
}
