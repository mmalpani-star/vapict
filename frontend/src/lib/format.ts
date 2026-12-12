/** Plain-English formatting helpers shared by the screens. */

const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** "today", "tomorrow", "Fri" or "Dec 24" */
export function dayWord(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const diff = Math.round((day(d) - day(now)) / 86_400_000);
  if (diff === 0) return "today";
  if (diff === 1) return "tomorrow";
  if (diff === -1) return "yesterday";
  if (diff > 1 && diff < 7) return d.toLocaleDateString(undefined, { weekday: "short" });
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** "3:05 PM" */
export function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/** "Fri at 3:05 PM" / "today at 3:05 PM" */
export function when(iso: string): string {
  return `${dayWord(iso)} at ${clock(iso)}`;
}

/** "Dec 24" */
export function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** 4 -> "4 days", 1 -> "1 day", 3.5 -> "3½ days" */
export function days(n: number): string {
  const r = Math.round(n * 2) / 2;
  const whole = Math.floor(r);
  const txt = r % 1 ? `${whole || ""}½` : String(whole);
  return `${txt} ${r === 1 ? "day" : "days"}`;
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "2:00 PM – 3:00 PM" for a period */
export function period(startIso?: string | null, endIso?: string | null): string {
  if (!startIso || !endIso) return "since your last check-in";
  return `${clock(startIso)} – ${clock(endIso)}`;
}

/** Local "HH:MM" for an ISO time; used for <input type="time"> */
export function hhmm(d: Date): string {
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** "14:00" -> "2 PM", "14:30" -> "2:30 PM" */
export function hhmmLabel(v: string): string {
  const [h, m] = v.split(":").map(Number);
  const ampm = h < 12 || h === 24 ? "AM" : "PM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m ? `${h12}:${String(m).padStart(2, "0")} ${ampm}` : `${h12} ${ampm}`;
}
