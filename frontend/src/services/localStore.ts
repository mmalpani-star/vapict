/**
 * Small persistent store on the device: the profile id, the login token (if the
 * profile is saved to an account), and an outbox of check-ins that couldn't be
 * sent yet (offline, or answered from a notification while the server was unreachable).
 */
import type { CheckinInput } from "@/lib/types";

const USER_KEY = "vapict.userId";
const OUTBOX_KEY = "vapict.outbox";
const TOKEN_KEY = "vapict.token";
const USERNAME_KEY = "vapict.username";

export interface QueuedCheckin {
  ref: string;
  input: CheckinInput;
  queuedAt: string;
}

const hasStorage = () => typeof window !== "undefined" && !!window.localStorage;

export function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID().replace(/-/g, "");
  return Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
}

export const localStore = {
  userId(): string | null {
    return hasStorage() ? window.localStorage.getItem(USER_KEY) : null;
  },
  ensureUserId(): string {
    const existing = this.userId();
    if (existing) return existing;
    const id = newId();
    if (hasStorage()) window.localStorage.setItem(USER_KEY, id);
    return id;
  },
  /** Switch this device to another profile (after logging in, or a fresh one after logging out). */
  setUserId(id: string): void {
    if (!hasStorage()) return;
    window.localStorage.setItem(USER_KEY, id);
    window.localStorage.removeItem(OUTBOX_KEY); // queued answers belong to the previous profile
  },
  token(): string | null {
    return hasStorage() ? window.localStorage.getItem(TOKEN_KEY) : null;
  },
  username(): string | null {
    return hasStorage() ? window.localStorage.getItem(USERNAME_KEY) : null;
  },
  setLogin(token: string | null, username: string | null): void {
    if (!hasStorage()) return;
    if (token) window.localStorage.setItem(TOKEN_KEY, token);
    else window.localStorage.removeItem(TOKEN_KEY);
    if (username) window.localStorage.setItem(USERNAME_KEY, username);
    else window.localStorage.removeItem(USERNAME_KEY);
  },
  outbox(): QueuedCheckin[] {
    if (!hasStorage()) return [];
    try {
      return JSON.parse(window.localStorage.getItem(OUTBOX_KEY) ?? "[]");
    } catch {
      return [];
    }
  },
  enqueue(item: QueuedCheckin): void {
    if (!hasStorage()) return;
    window.localStorage.setItem(OUTBOX_KEY, JSON.stringify([...this.outbox(), item]));
  },
  remove(ref: string): void {
    if (!hasStorage()) return;
    window.localStorage.setItem(OUTBOX_KEY, JSON.stringify(this.outbox().filter((q) => q.ref !== ref)));
  },
};

export function deviceTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}
