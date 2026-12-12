"use client";

import { useEffect, useMemo, useState } from "react";
import { API_URL, apiClient } from "@/services/apiClient";
import { localStore } from "@/services/localStore";
import type { NewsFeed, RankedArticle } from "@/lib/types";

type Filter = "all" | "curated" | "rss";

function Row({ a, rank }: { a: RankedArticle; rank: number }) {
  return (
    <li className="group grid grid-cols-[2.5rem_1fr] gap-x-4 border-b border-hair py-6 sm:grid-cols-[3rem_1fr_9rem] sm:gap-x-6">
      <span className={`font-mono text-[13px] tabular-nums ${a.is_today ? "text-signal" : "text-dim"}`}>{String(rank).padStart(2, "0")}</span>

      <div className="min-w-0">
        <p className="font-mono text-[10.5px] tracking-[0.1em] text-mute uppercase">
          {a.source} · {a.published}
          {a.origin === "rss" && <span className="ml-2 text-signal">news</span>}
          {a.is_today && <span className="ml-2 bg-signal px-1.5 py-px text-ink">today&apos;s pick</span>}
        </p>
        <a href={a.url} target="_blank" rel="noreferrer" className="mt-1.5 block">
          <h3 className="text-[19px] leading-snug font-medium tracking-[-0.01em] text-paper decoration-signal underline-offset-4 group-hover:underline">
            {a.title} <span className="text-mute">↗</span>
          </h3>
        </a>
        <p className="mt-2 line-clamp-2 text-[14.5px] leading-relaxed text-paper/65">{a.summary}</p>
        {a.primary_signal && <p className="mt-2 font-mono text-[11px] text-mute">↳ Related to: {a.primary_signal}</p>}
      </div>

      {/* relevance meter */}
      <div className="col-start-2 mt-3 sm:col-start-3 sm:mt-1">
        <div className="flex justify-between font-mono text-[10px] text-dim uppercase">
          <span>Match</span>
          <span className="text-paper tabular-nums">{Math.round(a.relevance * 100)}%</span>
        </div>
        <div className="mt-1.5 h-[3px] bg-hair">
          <div className={`h-full ${a.is_today ? "bg-signal" : "bg-paper/60"}`} style={{ width: `${Math.max(2, a.relevance * 100)}%` }} />
        </div>
      </div>
    </li>
  );
}

export default function NewsPage() {
  const [feed, setFeed] = useState<NewsFeed | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");

  useEffect(() => {
    document.title = "Vapict · Health news";
    const id = localStore.userId();
    if (!id) {
      setError("Set up your vape first, then come back for news picked for your habits.");
      return;
    }
    apiClient
      .news(id)
      .then(setFeed)
      .catch((e: Error) => setError(e.message));
  }, []);

  const list = useMemo(() => (feed?.articles ?? []).filter((a) => filter === "all" || a.origin === filter), [feed, filter]);
  const liveCount = feed?.articles.filter((a) => a.origin === "rss").length ?? 0;
  const today = feed?.today;

  return (
    <div className="min-h-dvh">
      <header className="flex h-14 items-stretch border-b border-hair font-mono text-[11px] tracking-[0.08em] uppercase">
        <a href="/" className="flex items-center gap-2.5 border-r border-hair px-4 sm:px-6">
          <span className="h-2 w-2 bg-signal" />
          <span className="text-[13px] font-semibold tracking-[0.22em] text-paper">VAPICT</span>
        </a>
        <span className="flex flex-1 items-center px-4 text-mute sm:px-6">
          Health news for you <span className="mx-2 text-dim">/</span> {feed?.date ?? "…"}
        </span>
        <a href="/" className="flex items-center border-l border-hair px-5 text-mute transition-colors hover:bg-white/[0.04] hover:text-paper">
          ← Dashboard
        </a>
      </header>

      {!feed ? (
        <p className="grid h-[60vh] place-items-center font-mono text-[12px] text-mute uppercase">
          {error ? (
            <span className="text-center normal-case">
              <span className="text-signal">● {error}</span>
              <span className="mt-2 block text-dim">Server: {API_URL}</span>
            </span>
          ) : (
            <span className="blink">Loading news…</span>
          )}
        </p>
      ) : (
        <main className="mx-auto max-w-5xl px-6 sm:px-10">
          {/* Today's pick */}
          {today && (
            <section className="border-b border-hair py-12 sm:py-16">
              <p className="font-mono text-[11px] tracking-[0.14em] text-signal uppercase">● Today&apos;s pick · {today.reason}</p>
              <h1 className="mt-5 max-w-4xl text-[34px] leading-[1.08] font-medium tracking-[-0.02em] text-paper sm:text-[48px]">{today.title}</h1>
              <p className="mt-4 font-mono text-[11px] tracking-[0.1em] text-mute uppercase">
                {today.source} · {today.published}
              </p>
              <p className="mt-6 max-w-3xl text-[18px] leading-relaxed text-paper/80">{today.summary}</p>
              <a
                href={today.url}
                target="_blank"
                rel="noreferrer"
                className="mt-8 inline-flex items-center gap-2 bg-signal px-5 py-2.5 font-mono text-[12px] font-semibold tracking-[0.12em] text-ink uppercase transition-opacity hover:opacity-85"
              >
                Read the study ↗
              </a>
            </section>
          )}

          {/* Habit profile that drove the matching */}
          <section className="grid gap-6 border-b border-hair py-8 sm:grid-cols-[12rem_1fr]">
            <div>
              <p className="font-mono text-[11px] tracking-[0.14em] text-mute uppercase">What we looked at in your vaping</p>
              <p className="mt-2 text-[13px] leading-relaxed text-dim">Based on your check-ins over the last 7 days. The bigger the bar, the more we show stories about it.</p>
            </div>
            <ul className="space-y-2.5 font-mono text-[12px]">
              {feed.signals.map((s) => (
                <li key={s.key} className="grid grid-cols-[1fr_8rem_3rem] items-center gap-4 sm:grid-cols-[14rem_1fr_3rem]">
                  <span className="text-paper">{s.label}</span>
                  <span className="h-[3px] bg-hair">
                    <span className="block h-full bg-signal" style={{ width: `${s.weight * 100}%` }} />
                  </span>
                  <span className="text-right text-mute tabular-nums">{Math.round(s.weight * 100)}%</span>
                </li>
              ))}
            </ul>
          </section>

          {/* Ranked library */}
          <section className="py-8">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-hair pb-4">
              <div>
                <p className="font-mono text-[11px] tracking-[0.14em] text-mute uppercase">All stories · best match first</p>
                <p className="mt-1 text-[13px] text-dim">
                  {feed.corpus_size} studies and news stories{liveCount ? `, ${liveCount} from recent news` : ""}
                </p>
              </div>
              <div className="flex border border-hair font-mono text-[10.5px] tracking-[0.1em] uppercase">
                {(["all", "curated", "rss"] as Filter[]).map((f) => (
                  <button
                    key={f}
                    onClick={() => setFilter(f)}
                    disabled={f === "rss" && !liveCount}
                    className={`border-r border-hair px-3 py-1.5 last:border-r-0 disabled:opacity-30 ${filter === f ? "bg-paper text-ink" : "text-mute hover:text-paper"}`}
                  >
                    {f === "rss" ? "News" : f === "curated" ? "Studies" : "All"}
                  </button>
                ))}
              </div>
            </div>
            <ol>
              {list.map((a) => (
                <Row key={a.title} a={a} rank={feed.articles.indexOf(a) + 1} />
              ))}
            </ol>
          </section>

          <footer className="border-t border-hair py-8 font-mono text-[10.5px] leading-relaxed text-dim">
            Sorted by how closely each story matches the way you vape. Links open the study on PubMed, a free library of medical research. Not
            medical advice. Free help quitting: <span className="text-paper">1-800-QUIT-NOW</span>
          </footer>
        </main>
      )}
    </div>
  );
}
