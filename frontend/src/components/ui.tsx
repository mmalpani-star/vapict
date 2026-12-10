"use client";

import { useEffect, useRef, useState } from "react";

/** Small "▲ 0.3" that appears briefly when a number changes. */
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
      {shown > 0 ? "▲ " : "▼ "}
      {Math.abs(shown).toFixed(digits)}
    </span>
  );
}

/** Flash a number in orange whenever `k` changes. */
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

/** Seconds remaining, ticking locally between updates. */
export function useCountdown(seconds: number, anchor: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return Math.max(0, seconds - Math.floor((now - anchor) / 1000));
}

/** "9h 45m", or "45 min" under an hour. */
export function fmtHM(s: number): string {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}h ${String(m).padStart(2, "0")}m` : `${Math.max(m, 1)} min`;
}

/** Uppercase mini label used above numbers. */
export function Eyebrow({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <p className={`font-mono text-[11px] tracking-[0.12em] text-mute uppercase ${className}`}>{children}</p>;
}
