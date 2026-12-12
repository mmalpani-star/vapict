"use client";

import { useState } from "react";
import type { ComposedCravingAlert, NewTodoInput, TodoItem } from "@/lib/types";
import AlertPreview, { previewProps } from "./AlertPreview";
import { Eyebrow, Sheet, SheetHeader, primaryBtn } from "./ui";

const CONSEQUENCES = ["lose sleep tonight", "lose marks", "let my team down", "pay a late fee", "fall behind tomorrow"];
const DEADLINES = ["5:00 PM", "8:00 PM", "Tonight before midnight", "Tomorrow 9:00 AM"];

/**
 * To-do list that craving alerts redirect you to. Pure presentation: data and
 * actions come from useVapictSession.
 */
export default function TodoPanel({
  open,
  todos,
  alert,
  alertsOn,
  alertsUnlocked,
  onAdd,
  onToggle,
  onDelete,
  onClose,
}: {
  open: boolean;
  todos: TodoItem[];
  alert: ComposedCravingAlert | null;
  alertsOn: boolean;
  alertsUnlocked: boolean;
  onAdd: (t: NewTodoInput) => Promise<boolean>;
  onToggle: (id: number) => Promise<boolean>;
  onDelete: (id: number) => Promise<boolean>;
  onClose: () => void;
}) {
  const [title, setTitle] = useState("");
  const [deadline, setDeadline] = useState("");
  const [consequence, setConsequence] = useState("");
  const [busy, setBusy] = useState(false);
  const [showDone, setShowDone] = useState(false);

  const ready = !!(title.trim() && deadline.trim() && consequence.trim());
  const openTasks = todos.filter((t) => !t.completed);
  const done = todos.filter((t) => t.completed);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    const ok = await onAdd({ title: title.trim(), deadline: deadline.trim(), consequence: consequence.trim() });
    setBusy(false);
    if (ok) {
      setTitle("");
      setDeadline("");
      setConsequence("");
    }
  }

  return (
    <Sheet open={open} onClose={onClose} label="Your to-do list" wide>
      <SheetHeader kicker="To-do · craving redirect" title="Do this instead of vaping" onClose={onClose} />
      <div className="space-y-7 px-6 pt-2 pb-6">
        <p className="text-[15px] leading-relaxed text-paper/80">
          During your craving times, Vapict tells you not to vape, points you at your most urgent task, and reminds you what you lose if you miss it.
        </p>

        {/* live preview */}
        {alert && (
          <div>
            <div className="mb-2 flex items-center justify-between gap-3">
              <Eyebrow>Your next craving alert</Eyebrow>
              <span className={`font-mono text-[10.5px] tracking-[0.1em] uppercase ${alert.is_overusing ? "text-signal" : "text-[#18e08f]"}`}>
                {alert.is_overusing ? "● going too fast" : "● on pace"}
              </span>
            </div>
            <AlertPreview {...previewProps(alert)} />
            {!alertsOn && (
              <p className="mt-2 text-[13px] text-mute">
                {alertsUnlocked
                  ? "Preview only: craving alerts are off. Turn them on from the bell at the top."
                  : "Preview only: craving alerts unlock once Vapict has learned your craving times."}
              </p>
            )}
          </div>
        )}

        {/* list */}
        <div>
          <Eyebrow>Up next {openTasks.length > 0 && <span className="text-dim">· {openTasks.length}</span>}</Eyebrow>
          {openTasks.length === 0 ? (
            <p className="mt-3 text-[14px] text-mute">Nothing on your list. Add a task so craving alerts have something to point you at.</p>
          ) : (
            <ul className="mt-3 divide-y divide-hair border-y border-hair">
              {openTasks.map((t, i) => (
                <TaskRow key={t.id} t={t} first={i === 0} onToggle={onToggle} onDelete={onDelete} />
              ))}
            </ul>
          )}
          {done.length > 0 && (
            <>
              <button onClick={() => setShowDone((v) => !v)} className="mt-3 font-mono text-[11px] tracking-[0.1em] text-mute uppercase hover:text-paper">
                {showDone ? "Hide" : "Show"} done ({done.length})
              </button>
              {showDone && (
                <ul className="mt-2 divide-y divide-hair border-y border-hair opacity-60">
                  {done.map((t) => (
                    <TaskRow key={t.id} t={t} first={false} onToggle={onToggle} onDelete={onDelete} />
                  ))}
                </ul>
              )}
            </>
          )}
        </div>

        {/* add */}
        <form onSubmit={add} className="space-y-3 border-t border-hair pt-6">
          <Eyebrow>Add a task</Eyebrow>
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required placeholder="Task, e.g. Finish problem set 4" className="field" aria-label="Task" />
          <div>
            <input value={deadline} onChange={(e) => setDeadline(e.target.value)} maxLength={60} required placeholder="Due when? e.g. 8:00 PM" className="field" aria-label="Deadline" />
            <Chips items={DEADLINES} value={deadline} onPick={setDeadline} />
          </div>
          <div>
            <input
              value={consequence}
              onChange={(e) => setConsequence(e.target.value)}
              maxLength={160}
              required
              placeholder="If I miss it, I'll… e.g. lose 2 hours of sleep"
              className="field"
              aria-label="Consequence if missed"
            />
            <Chips items={CONSEQUENCES} value={consequence} onPick={setConsequence} />
          </div>
          <button type="submit" disabled={busy || !ready} className={primaryBtn}>
            {busy ? "Adding…" : "Add task"}
          </button>
          {!ready && !!(title || deadline || consequence) && (
            <p className="text-[13px] text-mute">Fill in all three: the task, when it&apos;s due, and what you lose if you miss it.</p>
          )}
        </form>
      </div>
    </Sheet>
  );
}

function TaskRow({ t, first, onToggle, onDelete }: { t: TodoItem; first: boolean; onToggle: (id: number) => Promise<boolean>; onDelete: (id: number) => Promise<boolean> }) {
  return (
    <li className="flex items-start gap-3 py-3">
      <button
        role="checkbox"
        aria-checked={t.completed}
        aria-label={t.completed ? `Mark "${t.title}" not done` : `Mark "${t.title}" done`}
        onClick={() => onToggle(t.id)}
        className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center border transition-colors ${
          t.completed ? "border-[#18e08f] bg-[#18e08f] text-ink" : "border-paper/40 hover:border-[#18e08f]"
        }`}
      >
        {t.completed && <span className="text-[13px] leading-none">✓</span>}
      </button>
      <div className="min-w-0 flex-1">
        <p className={`text-[16px] leading-snug ${t.completed ? "text-mute line-through" : "text-paper"}`}>
          {t.title}
          {first && !t.completed && <span className="ml-2 align-middle font-mono text-[10px] tracking-[0.1em] text-signal uppercase">in alerts</span>}
        </p>
        {(t.deadline || t.consequence) && (
          <p className="mt-0.5 text-[13px] text-mute">
            {t.deadline && <span>Due {t.deadline}</span>}
            {t.deadline && t.consequence && " · "}
            {t.consequence && <span className="text-[#ffb02e]/90">or you&apos;ll {t.consequence.replace(/^(i'll|i will|i)\s+/i, "")}</span>}
          </p>
        )}
      </div>
      <button onClick={() => onDelete(t.id)} aria-label={`Delete "${t.title}"`} className="px-1.5 py-1 text-mute hover:text-signal">
        ✕
      </button>
    </li>
  );
}

function Chips({ items, value, onPick }: { items: string[]; value: string; onPick: (v: string) => void }) {
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {items.map((c) => (
        <button
          key={c}
          type="button"
          onClick={() => onPick(value === c ? "" : c)}
          className={`rounded-full border px-2.5 py-1 text-[12.5px] transition-colors ${
            value === c ? "border-signal bg-signal/15 text-paper" : "border-hair text-mute hover:border-paper/40 hover:text-paper"
          }`}
        >
          {c}
        </button>
      ))}
    </div>
  );
}
