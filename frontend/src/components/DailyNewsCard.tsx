"use client";

import type { NewsCard } from "@/lib/types";
import { GUIDE, type FocusKey } from "@/lib/focus";
import { RailModule } from "./ui";

export default function DailyNewsCard({
  data,
  focus,
  onFocus,
  guide,
}: {
  data: NewsCard | null;
  focus: FocusKey;
  onFocus: (k: FocusKey) => void;
  guide: boolean;
}) {
  return (
    <RailModule
      index={5}
      id="news"
      title="Today's evidence"
      focus={focus}
      onFocus={onFocus}
      guide={guide}
      guideText={GUIDE.news}
      meta={data ? <>Matched by text similarity between your habit profile and {data.origin === "rss" ? "live health news" : "curated peer-reviewed studies"} · one per day</> : undefined}
    >
      {!data ? (
        <p className="text-mute">No article available today.</p>
      ) : (
        <article className="grid grid-cols-[1.5rem_1fr] gap-x-2">
          <span className="font-mono text-[22px] leading-none text-signal">¹</span>
          <div>
            <p className="font-mono text-[10.5px] tracking-[0.1em] text-mute uppercase">
              {data.source} · {data.published}
              {data.origin === "rss" && <span className="ml-2 text-signal">live</span>}
            </p>
            <h3 className="mt-2 text-[21px] leading-[1.2] font-medium tracking-[-0.01em] text-paper">{data.title}</h3>
            <p className="mt-3 text-[14.5px] leading-relaxed text-paper/70">{data.summary}</p>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-hair pt-3 font-mono text-[11px]">
              <span className="text-signal">↳ {data.reason}</span>
              <a
                href={data.url}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="text-paper underline decoration-white/25 underline-offset-4 hover:decoration-signal"
              >
                PubMed ↗
              </a>
            </div>
            {data.matched_signals.length > 1 && (
              <p className="mt-2 font-mono text-[10.5px] text-dim">also matches: {data.matched_signals.slice(1).join(" · ")}</p>
            )}
          </div>
        </article>
      )}
    </RailModule>
  );
}
