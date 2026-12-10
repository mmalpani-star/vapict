"use client";

import { useEffect } from "react";
import { GUIDE, type FocusKey } from "@/lib/focus";

const STEPS: { id: FocusKey; n: string; title: string; text: string }[] = [
  { id: "lung", n: "01", title: "Lung impact", text: GUIDE.lung },
  { id: "relapse", n: "02", title: "Peak craving windows", text: GUIDE.relapse },
  { id: "runout", n: "03", title: "Run-out forecast", text: GUIDE.runout },
  { id: "cohort", n: "04", title: "Cohort rank", text: GUIDE.cohort },
  { id: "news", n: "05", title: "Today's evidence", text: GUIDE.news },
];

const CONTROLS: [string, string][] = [
  ["PUFF", "one normal puff"],
  ["BINGE", "a craving binge: 10–16 long puffs in a row"],
  ["+1H / +6H", "skip ahead through the day while the user vapes as usual"],
  ["CHG / POD", "charge the battery or put in a fresh pod"],
  ["RST", "start the demo over"],
];

export default function GuideDrawer({ open, onClose, onJump }: { open: boolean; onClose: () => void; onJump: (k: FocusKey) => void }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <>
      <div
        className={`fixed inset-0 z-40 bg-black/55 transition-opacity duration-300 ${open ? "opacity-100" : "pointer-events-none opacity-0"}`}
        onClick={onClose}
      />
      <aside
        role="dialog"
        aria-label="Plain-English guide"
        aria-hidden={!open}
        className={`rail-scroll fixed top-0 right-0 bottom-0 z-50 w-full max-w-[440px] overflow-y-auto border-l border-hair bg-ink transition-transform duration-300 ease-out ${
          open ? "translate-x-0" : "translate-x-full"
        }`}
      >
        <header className="sticky top-0 flex items-center justify-between border-b border-hair bg-ink px-6 py-4 font-mono text-[11px] tracking-[0.14em] uppercase">
          <span>
            <span className="text-signal">?</span> Guide · plain English
          </span>
          <button onClick={onClose} className="text-mute hover:text-paper" aria-label="Close guide">
            ESC ✕
          </button>
        </header>

        <section className="border-b border-hair px-6 py-7">
          <p className="font-mono text-[10.5px] tracking-[0.14em] text-signal uppercase">What is Vapict?</p>
          <p className="mt-3 text-[19px] leading-snug text-paper">{GUIDE.overview}</p>
        </section>

        <ol>
          {STEPS.map((s) => (
            <li key={s.id} className="border-b border-hair">
              <button
                onClick={() => {
                  onJump(s.id);
                  onClose();
                }}
                className="group block w-full px-6 py-5 text-left transition-colors hover:bg-white/[0.03]"
              >
                <p className="flex justify-between font-mono text-[11px] tracking-[0.12em] uppercase">
                  <span>
                    <span className="text-signal">{s.n}</span> <span className="mx-1 text-dim">/</span> {s.title}
                  </span>
                  <span className="text-dim group-hover:text-signal">show me →</span>
                </p>
                <p className="mt-2 text-[15px] leading-relaxed text-paper/85">{s.text}</p>
              </button>
            </li>
          ))}
        </ol>

        <section className="px-6 py-7">
          <p className="font-mono text-[10.5px] tracking-[0.14em] text-signal uppercase">Live demo controls</p>
          <p className="mt-3 text-[15px] leading-relaxed text-paper/85">{GUIDE.demo}</p>
          <dl className="mt-4 divide-y divide-hair border-y border-hair font-mono text-[12px]">
            {CONTROLS.map(([k, v]) => (
              <div key={k} className="grid grid-cols-[6.5rem_1fr] gap-3 py-2">
                <dt className="text-paper">{k}</dt>
                <dd className="text-mute">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-5 text-[13px] leading-relaxed text-dim">
            Tip: click any of the five sections to swing the 3D camera to the part of the device it relates to. All numbers are estimates from
            models trained on synthetic data, not medical advice. Free help quitting: 1-800-QUIT-NOW.
          </p>
        </section>
      </aside>
    </>
  );
}
