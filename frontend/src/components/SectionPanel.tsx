"use client";

import type { Dashboard } from "@/lib/types";
import { SECTIONS, sectionMeta, type SectionKey } from "@/lib/focus";
import LungSection from "./sections/LungSection";
import CravingSection from "./sections/CravingSection";
import CompareSection from "./sections/CompareSection";
import BatterySection from "./sections/BatterySection";

/** Shows exactly one section, opened by tapping its label on the vape. */
export default function SectionPanel({
  section,
  data,
  prev,
  anchor,
  onSelect,
  onClose,
}: {
  section: SectionKey;
  data: Dashboard;
  prev: Dashboard | null;
  anchor: number;
  onSelect: (k: SectionKey) => void;
  onClose: () => void;
}) {
  const meta = sectionMeta(section);
  return (
    <div className="flex h-full flex-col">
      <header className="flex items-start justify-between gap-4 border-b border-hair px-6 pt-6 pb-5 sm:px-8">
        <div key={section} className="tick-in">
          <p className="font-mono text-[11px] tracking-[0.14em] text-signal uppercase">
            {meta.n} <span className="text-dim">/ 04</span>
          </p>
          <h2 className="mt-1.5 text-[28px] leading-tight font-medium tracking-[-0.02em] text-paper">{meta.label}</h2>
          <p className="mt-1 text-[15px] text-mute">{meta.blurb}</p>
        </div>
        <button onClick={onClose} aria-label="Close section" className="-mr-2 p-2 font-mono text-[12px] text-mute hover:text-paper">
          ✕
        </button>
      </header>

      <div key={`${section}-body`} className="tick-in rail-scroll flex-1 overflow-y-auto px-6 py-7 sm:px-8">
        {section === "lung" && <LungSection data={data.lung} prev={prev?.lung} />}
        {section === "relapse" && <CravingSection data={data.relapse} anchor={anchor} />}
        {section === "cohort" && <CompareSection data={data.percentile} />}
        {section === "runout" && <BatterySection data={data.depletion} anchor={anchor} />}
      </div>

      {/* quick switcher, mirrors the labels on the vape */}
      <nav className="grid grid-cols-4 border-t border-hair font-mono text-[10.5px] tracking-[0.08em] uppercase">
        {SECTIONS.map((s) => (
          <button
            key={s.key}
            onClick={() => onSelect(s.key)}
            className={`border-r border-hair px-2 py-3 last:border-r-0 transition-colors ${
              s.key === section ? "bg-paper text-ink" : "text-mute hover:bg-white/[0.04] hover:text-paper"
            }`}
          >
            <span className={s.key === section ? "text-signal" : "text-dim"}>{s.n}</span>
            <span className="ml-1.5 hidden sm:inline">{s.short}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
