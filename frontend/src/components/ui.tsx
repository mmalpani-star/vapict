"use client";

import { useEffect, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";

/** Card shell: icon + eyebrow label, optional model tag, flashes when `pulseKey` changes. */
export function Card({
  icon: Icon,
  label,
  accent,
  model,
  tag,
  pulseKey,
  className = "",
  delay = 0,
  children,
}: {
  icon: LucideIcon;
  label: string;
  accent: string;
  model?: string;
  tag?: string;
  pulseKey?: string | number;
  className?: string;
  delay?: number;
  children: React.ReactNode;
}) {
  const [flash, setFlash] = useState(false);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setFlash(true);
    const t = setTimeout(() => setFlash(false), 900);
    return () => clearTimeout(t);
  }, [pulseKey]);

  return (
    <section
      className={`rise relative rounded-3xl border border-line bg-panel/90 p-5 backdrop-blur ${flash ? "flash" : ""} ${className}`}
      style={{ animationDelay: `${delay}ms` }}
    >
      <header className="mb-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="grid h-7 w-7 place-items-center rounded-full" style={{ background: `${accent}1f`, color: accent }}>
            <Icon size={15} strokeWidth={2.2} />
          </span>
          <h2 className="text-[13px] font-medium tracking-wide text-mute uppercase">{label}</h2>
        </div>
        {tag && (
          <span title={model ?? tag} className="max-w-[45%] truncate rounded-full border border-line px-2 py-0.5 font-mono text-[10px] text-dim">
            {tag}
          </span>
        )}
      </header>
      {children}
    </section>
  );
}

/** Small "+0.3" chip that appears when a metric moves between polls. */
export function Delta({
  value,
  prev,
  digits = 1,
  invert = false,
  suffix = "",
}: {
  value: number;
  prev?: number;
  digits?: number;
  invert?: boolean; // true when a lower number is worse
  suffix?: string;
}) {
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
  const worse = invert ? shown < 0 : shown > 0;
  return (
    <span
      className={`rise ml-2 inline-flex items-center rounded-full px-1.5 py-0.5 text-[11px] font-semibold tnum ${
        worse ? "bg-lung/15 text-lung" : "bg-charge/15 text-charge"
      }`}
    >
      {shown > 0 ? "+" : "−"}
      {Math.abs(shown).toFixed(digits)}
      {suffix}
    </span>
  );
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

export function fmtCountdown(s: number): string {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  return `${m}m ${String(sec).padStart(2, "0")}s`;
}

export function fmtHM(s: number): string {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}h ${String(m).padStart(2, "0")}m`;
}
