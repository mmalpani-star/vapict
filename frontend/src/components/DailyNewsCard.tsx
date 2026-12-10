"use client";

import { ArrowUpRight, Newspaper } from "lucide-react";
import type { NewsCard } from "@/lib/types";
import { Card } from "./ui";

export default function DailyNewsCard({ data }: { data: NewsCard | null }) {
  return (
    <Card icon={Newspaper} label="Today's evidence" accent="#f2f2f5" model="TF-IDF habit-profile matcher over curated studies + live RSS" tag="TF-IDF" pulseKey={data?.title} delay={200} className="lg:col-span-2">
      {!data ? (
        <p className="text-sm text-mute">No article available.</p>
      ) : (
        <>
          <p className="text-[11px] text-dim uppercase tracking-wide">
            {data.source} · {data.published}
            {data.origin === "rss" && <span className="ml-2 rounded bg-white/10 px-1 text-zinc-300">live</span>}
          </p>
          <a href={data.url} target="_blank" rel="noreferrer" className="group mt-1.5 block">
            <h3 className="text-[17px] leading-snug font-semibold tracking-tight text-zinc-50 group-hover:underline decoration-white/30 underline-offset-4">
              {data.title}
              <ArrowUpRight size={15} className="ml-1 inline -translate-y-0.5 text-mute" />
            </h3>
          </a>
          <p className="mt-2 text-sm leading-relaxed text-mute">{data.summary}</p>
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-lung/12 px-2.5 py-1 text-[11px] font-medium text-lung">{data.reason}</span>
            {data.matched_signals.slice(1).map((s) => (
              <span key={s} className="rounded-full border border-line px-2 py-0.5 text-[11px] text-dim">
                {s}
              </span>
            ))}
          </div>
        </>
      )}
    </Card>
  );
}
