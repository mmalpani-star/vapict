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

/** Bottom sheet on phones, centred card on desktop. Esc / backdrop closes it. */
export function Sheet({
  open,
  onClose,
  label,
  children,
  wide = false,
  dismissable = true,
}: {
  open: boolean;
  onClose: () => void;
  label: string;
  children: React.ReactNode;
  wide?: boolean;
  dismissable?: boolean;
}) {
  useEffect(() => {
    if (!open || !dismissable) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, dismissable]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={label}>
      <button aria-label="Close" tabIndex={-1} onClick={dismissable ? onClose : undefined} className="absolute inset-0 cursor-default bg-black/60 backdrop-blur-[2px]" />
      <div
        className={`tick-in rail-scroll relative max-h-[92dvh] w-full overflow-y-auto border-t border-hair bg-ink shadow-2xl shadow-black/70 sm:border ${
          wide ? "sm:max-w-[560px]" : "sm:max-w-[440px]"
        } pb-[env(safe-area-inset-bottom)]`}
      >
        {children}
      </div>
    </div>
  );
}

/** Header row used inside sheets. */
export function SheetHeader({ kicker, title, onClose }: { kicker: string; title: string; onClose?: () => void }) {
  return (
    <div className="flex items-start justify-between gap-4 px-6 pt-6">
      <div>
        <p className="font-mono text-[11px] tracking-[0.14em] text-signal uppercase">{kicker}</p>
        <h2 className="mt-1.5 text-[24px] leading-tight font-medium tracking-[-0.02em] text-paper">{title}</h2>
      </div>
      {onClose && (
        <button onClick={onClose} aria-label="Close" className="-mr-2 p-2 font-mono text-[12px] text-mute hover:text-paper">
          ✕
        </button>
      )}
    </div>
  );
}

/** Segmented choice buttons. */
export function Choice<T extends string | number>({
  value,
  options,
  onChange,
  cols,
}: {
  value: T;
  options: { value: T; label: React.ReactNode; sub?: React.ReactNode }[];
  onChange: (v: T) => void;
  cols?: number;
}) {
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${cols ?? options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          onClick={() => onChange(o.value)}
          aria-pressed={o.value === value}
          className={`border px-3 py-3 text-left transition-colors ${
            o.value === value ? "border-signal bg-signal/10 text-paper" : "border-hair text-paper/80 hover:border-paper/40"
          }`}
        >
          <span className="block text-[15px] font-medium">{o.label}</span>
          {o.sub && <span className="mt-0.5 block text-[12px] text-mute">{o.sub}</span>}
        </button>
      ))}
    </div>
  );
}

export const primaryBtn =
  "w-full bg-signal px-4 py-3.5 font-mono text-[12px] font-semibold tracking-[0.12em] text-ink uppercase transition-opacity hover:opacity-85 disabled:opacity-40";
export const ghostBtn =
  "w-full border border-hair px-4 py-3 font-mono text-[12px] font-semibold tracking-[0.12em] text-paper uppercase transition-colors hover:border-paper/50 disabled:opacity-40";
