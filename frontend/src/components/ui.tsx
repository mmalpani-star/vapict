"use client";

import { useEffect, useRef, useState } from "react";
import type { FocusKey } from "@/lib/focus";

/**
 * Borderless editorial module for the right rail. Hairline-separated,
 * numbered, and clickable to focus the 3D camera on the related hardware.
 */
export function RailModule({
  index,
  id,
  title,
  focus,
  onFocus,
  guide,
  guideText,
  meta,
  children,
}: {
  index: number;
  id: FocusKey;
  title: string;
  focus: FocusKey;
  onFocus: (k: FocusKey) => void;
  guide: boolean;
  guideText: string;
  meta?: React.ReactNode;
  children: React.ReactNode;
}) {
  const active = focus === id;
  return (
    <section
      id={`module-${id}`}
      onClick={() => onFocus(active ? "overview" : id)}
      className="group relative cursor-pointer border-b border-hair px-6 py-7 transition-colors hover:bg-white/[0.015] sm:px-8"
      aria-pressed={active}
    >
      {/* focus marker */}
      <span className={`absolute top-0 bottom-0 left-0 w-[2px] transition-colors ${active ? "bg-signal" : "bg-transparent"}`} />
      <header className="mb-4 flex items-center justify-between font-mono text-[11px] tracking-[0.14em] uppercase">
        <span className={active ? "text-signal" : "text-mute"}>
          {String(index).padStart(2, "0")} <span className="mx-1.5 text-dim">/</span> {title}
        </span>
        <span className={`text-[10px] transition-opacity ${active ? "text-signal opacity-100" : "text-dim opacity-0 group-hover:opacity-100"}`}>
          {active ? "● in view" : "○ focus"}
        </span>
      </header>

      {children}

      {guide && (
        <aside className="tick-in mt-5 border-l-2 border-signal bg-white/[0.03] py-2.5 pr-3 pl-3.5">
          <p className="mb-1 font-mono text-[10px] tracking-[0.14em] text-signal uppercase">In plain English</p>
          <p className="text-[14px] leading-relaxed text-paper/90">{guideText}</p>
        </aside>
      )}

      {meta && <div className="mt-4 font-mono text-[10.5px] leading-relaxed text-dim">{meta}</div>}
    </section>
  );
}

/** Mono "+0.3" that appears briefly when a readout moves between polls. */
export function Delta({ value, prev, digits = 1, worseWhenUp = true }: { value: number; prev?: number; digits?: number; worseWhenUp?: boolean }) {
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    if (prev === undefined) return;
    const d = value - prev;
    if (Math.abs(d) < Math.pow(10, -digits) / 2) return;
    setShown(d);
    const t = setTimeout(() => setShown(null), 6000);
    return () => clearTimeout(t);
  }, [value, prev, digits]);
  if (shown === null) return null;
  const worse = worseWhenUp ? shown > 0 : shown < 0;
  return (
    <span className={`tick-in ml-3 font-mono text-[13px] tabular-nums ${worse ? "text-signal" : "text-mute"}`}>
      {shown > 0 ? "▲ +" : "▼ −"}
      {Math.abs(shown).toFixed(digits)}
    </span>
  );
}

/** Flash a readout in signal orange whenever `k` changes. */
export function useFlash(k: unknown): string {
  const [on, setOn] = useState(false);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setOn(true);
    const t = setTimeout(() => setOn(false), 1200);
    return () => clearTimeout(t);
  }, [k]);
  return on ? "readout-flash" : "";
}

/** Seconds remaining, ticking locally between API polls. */
export function useCountdown(seconds: number, anchor: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return Math.max(0, seconds - Math.floor((now - anchor) / 1000));
}

const pad = (n: number) => String(n).padStart(2, "0");

/** 17:52:08 */
export function fmtClock(s: number): string {
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

/** 17h 52m */
export function fmtHM(s: number): string {
  return `${Math.floor(s / 3600)}h ${pad(Math.floor((s % 3600) / 60))}m`;
}
