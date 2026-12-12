"use client";

import AlertPreview from "./AlertPreview";
import { Sheet, SheetHeader, ghostBtn } from "./ui";

/**
 * In-app twin of the CRAVING_ALERT notification: shown when the alert is tapped on
 * iPhone, or fires while the laptop web app is open.
 */
export default function CravingAlertSheet({
  open,
  title,
  body,
  todoId,
  alert,
  onCompleteTodo,
  onClose,
}: {
  open: boolean;
  title: string;
  body: string;
  todoId: number | null;
  /** The latest composed alert, for highlighting (same copy when nothing changed since). */
  alert: { warning: string; consequence: string | null; is_overusing: boolean } | null;
  onCompleteTodo: (id: number) => void;
  onClose: () => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} label="Craving alert">
      <SheetHeader kicker="⚡ Your craving time is now" title="Don't vape. Do this instead." onClose={onClose} />
      <div className="space-y-4 px-6 pt-4 pb-6">
        <AlertPreview
          title={title}
          body={body}
          warning={alert?.warning}
          consequence={alert?.consequence}
          overusing={!!alert?.is_overusing}
          hasTask={false}
        />
        <div className="grid gap-2 pt-2">
          {todoId !== null && (
            <button className="w-full bg-[#18e08f] px-4 py-3.5 font-mono text-[12px] font-semibold tracking-[0.12em] text-ink uppercase hover:opacity-85" onClick={() => onCompleteTodo(todoId)}>
              Task done ✓
            </button>
          )}
          <button className={ghostBtn} onClick={onClose}>
            On it
          </button>
        </div>
      </div>
    </Sheet>
  );
}
