"use client";

import type { ComposedCravingAlert } from "@/lib/types";

/** The craving alert drawn like an iPhone lock-screen notification. */
export default function AlertPreview({
  title,
  body,
  warning,
  consequence,
  hasTask,
  overusing,
  compact = false,
}: {
  title: string;
  body: string;
  warning?: string | null;
  consequence?: string | null;
  hasTask: boolean;
  overusing: boolean;
  compact?: boolean;
}) {
  return (
    <div className="overflow-hidden rounded-[18px] border border-white/10 bg-white/[0.07] backdrop-blur-md">
      <div className="px-4 pt-3 pb-3">
        <div className="flex items-center gap-2 text-[12px] text-paper/60">
          <span className="grid h-5 w-5 place-items-center rounded-[6px] bg-signal">
            <span className="h-1.5 w-1.5 bg-ink" />
          </span>
          <span className="font-medium tracking-wide uppercase">Vapict</span>
          <span className="ml-auto">now</span>
        </div>
        <p className="mt-2 text-[15px] font-semibold text-paper">{title}</p>
        <p className={`mt-0.5 text-[14.5px] leading-snug text-paper/90 ${compact ? "line-clamp-4" : ""}`}>
          {highlight(body, warning, consequence, overusing)}
        </p>
      </div>
      {hasTask && <div className="border-t border-white/10 px-2 py-2.5 text-center text-[13px] text-[#5fd3ff]">Task done ✓</div>}
    </div>
  );
}

/** Colour the two parts that do the work: the "don't vape" warning and the consequence. */
function highlight(body: string, warning?: string | null, consequence?: string | null, overusing = false) {
  const parts: React.ReactNode[] = [];
  let rest = body;
  if (warning && rest.startsWith(warning)) {
    parts.push(
      <span key="w" className={overusing ? "text-signal" : "text-[#18e08f]"}>
        {warning}
      </span>,
    );
    rest = rest.slice(warning.length);
  }
  const i = consequence ? rest.lastIndexOf(consequence) : -1;
  if (consequence && i >= 0) {
    parts.push(rest.slice(0, i));
    parts.push(
      <span key="c" className="font-medium text-[#ffb02e]">
        {consequence}
      </span>,
    );
    parts.push(rest.slice(i + consequence.length));
  } else parts.push(rest);
  return parts;
}

export const previewProps = (a: ComposedCravingAlert) => ({
  title: a.title,
  body: a.body,
  warning: a.warning,
  consequence: a.consequence,
  overusing: a.is_overusing,
  hasTask: a.next_todo_id !== null,
});
