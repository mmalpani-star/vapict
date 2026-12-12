/**
 * NativeNotificationBridge: the only module that talks to @capacitor/*.
 *
 * iOS (Capacitor): real OS local notifications with lock-screen actions.
 *   VAPE_CHECKIN   -> NO_PUFF "No", LIGHT_PUFF "Yes, a little (1–5)", HEAVY_PUFF "Yes, a lot (6+)"
 *   CRAVING_ALERT  -> COMPLETE_TODO "Task done" (sent during a craving time; the body is the
 *                     backend-composed "Don't vape. Focus on <task>, due <deadline>, or you'll <consequence>.")
 *   After a "No", notifyNow() shows the "Good! Focus on <task>..." praise straight away.
 *   Tapping the notification itself opens the app to enter an exact count.
 *
 * Web (laptop browsers, and the iPhone Home Screen app): Web Push. The server sends
 * each check-in and craving alert when it comes due, and the service worker
 * (public/sw.js) shows it as a normal system notification (macOS banner, iPhone
 * lock screen) even when Vapict is closed. Without push (no permission, unsupported
 * browser) the open tab shows them itself. Missed ones are also surfaced by the
 * server as "due" prompts.
 *
 * Check-ins (learning switch) and craving alerts (intervention switch) are just
 * two kinds in the same server-planned list. sync() diffs by stable id, so
 * turning one switch on or off never cancels the other's notifications.
 *
 * UI code only sees NotificationIntent values, never plugin objects.
 */
import type { ScheduledNotification } from "@/lib/types";
import { apiClient } from "@/services/apiClient";

export type Platform = "ios" | "web";
export type PermissionState = "granted" | "denied" | "prompt" | "unsupported";
/** Web Push on this browser: on, off, or iPhone Safari that must be opened from the Home Screen first. */
export type PushState = "on" | "off" | "needs_home_screen" | "unsupported";

export type NotificationIntent =
  | { type: "log"; puffs: number; estimated: boolean; periodStart?: string; periodEnd?: string }
  | { type: "open_checkin"; periodStart?: string; periodEnd?: string; kind?: string }
  | { type: "complete_todo"; todoId: number }
  /** Craving alert opened (tapped, or fired while the web app is open): show it in-app with its buttons. */
  | { type: "craving_alert"; title: string; body: string; todoId: number | null };

/** Puffs recorded for the range buttons (midpoint of 1–5; a conservative 8 for "6+"). */
export const RANGE_PUFFS = { LIGHT_PUFF: 3, HEAVY_PUFF: 8 } as const;

const WEB_LOOKAHEAD_MS = 24 * 3600 * 1000;

type Extra = {
  kind?: string;
  period_start?: string | null;
  period_end?: string | null;
  next_todo_id?: number | null;
  title?: string;
  body?: string;
};

class NativeNotificationBridge {
  private handler: ((i: NotificationIntent) => void) | null = null;
  private buffered: NotificationIntent[] = [];
  private initialised = false;
  private lastSignature = "";
  private webTimers = new Map<number, { timer: number; at: string }>();
  private pushUser: string | null = null; // profile this browser's push subscription belongs to

  // ---- platform -----------------------------------------------------------
  platform(): Platform {
    if (typeof window === "undefined") return "web";
    const cap = (window as unknown as { Capacitor?: { getPlatform?: () => string; isNativePlatform?: () => boolean } }).Capacitor;
    // iOS is the only native target; anything else runs the web fallback.
    return cap?.isNativePlatform?.() && cap.getPlatform?.() === "ios" ? "ios" : "web";
  }

  isNative(): boolean {
    return this.platform() !== "web";
  }

  // ---- lifecycle ----------------------------------------------------------
  /** Register action categories and the listener once; intents are delivered to `onIntent`. */
  async init(onIntent: (i: NotificationIntent) => void): Promise<void> {
    this.handler = onIntent;
    this.buffered.splice(0).forEach(onIntent);
    if (this.initialised) return;
    this.initialised = true;
    if (!this.isNative()) {
      this.listenToServiceWorker();
      return;
    }

    const { LocalNotifications } = await import("@capacitor/local-notifications");
    await LocalNotifications.registerActionTypes({
      types: [
        {
          id: "VAPE_CHECKIN",
          actions: [
            { id: "NO_PUFF", title: "No" },
            { id: "LIGHT_PUFF", title: "Yes, a little (1–5)" },
            { id: "HEAVY_PUFF", title: "Yes, a lot (6+)" },
          ],
        },
        {
          id: "CRAVING_ALERT",
          actions: [
            { id: "COMPLETE_TODO", title: "Task done ✓" },
          ],
        },
      ],
    });
    await LocalNotifications.addListener("localNotificationActionPerformed", (event) => {
      const extra = (event.notification.extra ?? {}) as Extra;
      const isAlert = event.notification.actionTypeId === "CRAVING_ALERT";
      this.emit(this.toIntent(event.actionId, extra, isAlert));
    });
  }

  private toIntent(actionId: string, extra: Extra, isAlert: boolean): NotificationIntent {
    const period = { periodStart: extra.period_start ?? undefined, periodEnd: extra.period_end ?? undefined };
    switch (actionId) {
      case "NO_PUFF":
        return { type: "log", puffs: 0, estimated: false, ...period };
      case "LIGHT_PUFF":
        return { type: "log", puffs: RANGE_PUFFS.LIGHT_PUFF, estimated: true, ...period };
      case "HEAVY_PUFF":
        return { type: "log", puffs: RANGE_PUFFS.HEAVY_PUFF, estimated: true, ...period };
      case "COMPLETE_TODO":
        if (extra.next_todo_id) return { type: "complete_todo", todoId: extra.next_todo_id };
      // falls through: no task attached, just open the alert
      default: // "tap": opened the notification itself
        return isAlert
          ? { type: "craving_alert", title: extra.title ?? "Craving time: don't vape", body: extra.body ?? "", todoId: extra.next_todo_id ?? null }
          : { type: "open_checkin", kind: extra.kind, ...period };
    }
  }

  // ---- web push -------------------------------------------------------------
  private listenToServiceWorker() {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    type Msg = { type?: string; action?: string; data?: Extra & { category?: string } };
    const handle = (m: Msg) => {
      if (m?.type !== "vapict-notification" || !m.data) return;
      this.emit(this.toIntent(m.action ?? "tap", m.data, m.data.category === "CRAVING_ALERT"));
    };
    navigator.serviceWorker.addEventListener("message", (e) => handle(e.data as Msg));
    // opened from a notification while Vapict was closed: the worker passes it in the URL
    const url = new URL(window.location.href);
    const raw = url.searchParams.get("n");
    if (raw) {
      url.searchParams.delete("n");
      window.history.replaceState(null, "", url.toString());
      try {
        handle(JSON.parse(raw) as Msg);
      } catch {
        /* ignore a malformed link */
      }
    }
  }

  pushState(): PushState {
    if (this.isNative() || typeof window === "undefined") return "unsupported";
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
    const standalone =
      (navigator as unknown as { standalone?: boolean }).standalone === true || window.matchMedia?.("(display-mode: standalone)").matches;
    if (ios && !standalone) return "needs_home_screen";
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
    return this.pushUser ? "on" : "off";
  }

  /**
   * Subscribe this browser to Web Push for `userId` (needs notification permission).
   * Safe to call repeatedly: it re-registers the same subscription, and moves it to a
   * new profile after logging in.
   */
  async enablePush(userId: string): Promise<boolean> {
    if (this.isNative() || typeof window === "undefined") return false;
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || Notification.permission !== "granted") return false;
    try {
      const cfg = await apiClient.pushConfig();
      if (!cfg.enabled || !cfg.public_key) return false;
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (sub && !sameKey(sub, cfg.public_key)) {
        await sub.unsubscribe();
        sub = null;
      }
      sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(cfg.public_key) });
      await apiClient.pushSubscribe(userId, sub.toJSON());
      this.pushUser = userId;
      return true;
    } catch {
      this.pushUser = null;
      return false;
    }
  }

  /** Stop push on this browser (logging out). */
  async disablePush(): Promise<void> {
    this.pushUser = null;
    if (this.isNative() || typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (!sub) return;
    await apiClient.pushUnsubscribe(sub.endpoint).catch(() => undefined);
    await sub.unsubscribe().catch(() => undefined);
  }

  private emit(intent: NotificationIntent) {
    if (this.handler) this.handler(intent);
    else this.buffered.push(intent);
  }

  // ---- permissions ----------------------------------------------------------
  async permission(): Promise<PermissionState> {
    if (this.isNative()) {
      const { LocalNotifications } = await import("@capacitor/local-notifications");
      const { display } = await LocalNotifications.checkPermissions();
      return display === "granted" ? "granted" : display === "denied" ? "denied" : "prompt";
    }
    if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
    return Notification.permission === "default" ? "prompt" : (Notification.permission as PermissionState);
  }

  async requestPermission(): Promise<PermissionState> {
    if (this.isNative()) {
      const { LocalNotifications } = await import("@capacitor/local-notifications");
      const { display } = await LocalNotifications.requestPermissions();
      return display === "granted" ? "granted" : display === "denied" ? "denied" : "prompt";
    }
    if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
    const result = await Notification.requestPermission();
    return result === "default" ? "prompt" : (result as PermissionState);
  }

  // ---- scheduling -----------------------------------------------------------
  /**
   * Make the OS schedule match `list` exactly (idempotent; called after every refresh).
   * Only notifications that left the plan are cancelled and only new ones are added,
   * so check-ins and craving alerts are managed independently.
   */
  async sync(list: ScheduledNotification[]): Promise<number> {
    const now = Date.now();
    const future = list.filter((n) => Date.parse(n.at) > now + 5000);
    const signature = future.map((n) => `${n.id}@${n.at}`).join("|");
    if (signature === this.lastSignature) return future.length;
    this.lastSignature = signature;

    if (!this.isNative()) {
      this.scheduleWeb(future);
      return future.length;
    }
    const { LocalNotifications } = await import("@capacitor/local-notifications");
    const wanted = new Map(future.map((n) => [n.id, n]));
    const pending = (await LocalNotifications.getPending()).notifications;
    const pendingIds = new Set(pending.map((n) => n.id));
    const stale = pending.filter((n) => !wanted.has(n.id) && n.id !== TEST_ID && n.id !== PRAISE_ID);
    if (stale.length) await LocalNotifications.cancel({ notifications: stale.map((n) => ({ id: n.id })) });
    const fresh = future.filter((n) => !pendingIds.has(n.id));
    if (fresh.length) await LocalNotifications.schedule({ notifications: fresh.map(toNative) });
    return future.length;
  }

  async cancelAll(): Promise<void> {
    this.lastSignature = "";
    this.clearWebTimers();
    if (!this.isNative()) return;
    const { LocalNotifications } = await import("@capacitor/local-notifications");
    const pending = await LocalNotifications.getPending();
    if (pending.notifications.length) {
      await LocalNotifications.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });
    }
  }

  /** A real check-in notification in a few seconds, covering the last hour. */
  async sendTest(): Promise<void> {
    const end = new Date();
    const start = new Date(end.getTime() - 3600_000);
    const at = new Date(Date.now() + 5000);
    const test: ScheduledNotification = {
      id: TEST_ID,
      kind: "checkin",
      category: "VAPE_CHECKIN",
      at: at.toISOString(),
      title: "Did you puff? (test)",
      body: "In the last hour. Tap No or how much.",
      period_start: start.toISOString(),
      period_end: end.toISOString(),
    };
    if (!this.isNative()) {
      if (this.pushUser) {
        await apiClient.pushTest(this.pushUser);
        return;
      }
      window.setTimeout(() => this.fireWeb(test), 5000);
      return;
    }
    const { LocalNotifications } = await import("@capacitor/local-notifications");
    await LocalNotifications.schedule({ notifications: [toNative(test)] });
  }

  /**
   * Show a message as a notification right now (e.g. the praise after a "No" tapped on
   * the lock screen). Returns false when the app is in front: the caller shows it in-app.
   */
  async notifyNow(title: string, body: string): Promise<boolean> {
    const visible = typeof document !== "undefined" && document.visibilityState === "visible";
    if (visible) return false;
    if (this.isNative()) {
      const { LocalNotifications } = await import("@capacitor/local-notifications");
      await LocalNotifications.schedule({ notifications: [{ id: PRAISE_ID, title, body, schedule: { at: new Date(Date.now() + 1000) } }] });
      return true;
    }
    if ("Notification" in window && Notification.permission === "granted") {
      new Notification(title, { body, tag: "vapict-praise" });
      return true;
    }
    return false;
  }

  // ---- web fallback -----------------------------------------------------------
  private scheduleWeb(list: ScheduledNotification[]) {
    const now = Date.now();
    const wanted = new Map(list.filter((n) => Date.parse(n.at) - now < WEB_LOOKAHEAD_MS).map((n) => [n.id, n]));
    for (const [id, t] of this.webTimers) {
      if (wanted.get(id)?.at !== t.at) {
        window.clearTimeout(t.timer);
        this.webTimers.delete(id);
      }
    }
    for (const n of wanted.values()) {
      if (this.webTimers.has(n.id)) continue;
      const timer = window.setTimeout(() => {
        this.webTimers.delete(n.id);
        this.fireWeb(n);
      }, Date.parse(n.at) - now);
      this.webTimers.set(n.id, { timer, at: n.at });
    }
  }

  private fireWeb(n: ScheduledNotification) {
    const intent: NotificationIntent =
      n.category === "CRAVING_ALERT"
        ? { type: "craving_alert", title: n.title, body: n.body, todoId: n.next_todo_id ?? null }
        : { type: "open_checkin", kind: n.kind, periodStart: n.period_start ?? undefined, periodEnd: n.period_end ?? undefined };
    const visible = typeof document !== "undefined" && document.visibilityState === "visible";
    if (this.pushUser && !visible) return; // the server's push shows it as a system notification
    if ("Notification" in window && Notification.permission === "granted" && !visible) {
      const note = new Notification(n.title, { body: n.body, tag: String(n.id) });
      note.onclick = () => {
        window.focus();
        note.close();
        this.emit(intent);
      };
      return;
    }
    this.emit(intent); // tab is open (or no permission): show the in-app sheet directly
  }

  private clearWebTimers() {
    this.webTimers.forEach((t) => window.clearTimeout(t.timer));
    this.webTimers.clear();
  }
}

function b64ToBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const b64 = (b64url + "=".repeat((4 - (b64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function sameKey(sub: PushSubscription, publicKey: string): boolean {
  const key = sub.options.applicationServerKey;
  if (!key) return true;
  const a = new Uint8Array(key);
  const b = b64ToBytes(publicKey);
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

const TEST_ID = 999_999;
const PRAISE_ID = 999_998;

function toNative(n: ScheduledNotification) {
  return {
    id: n.id,
    title: n.title,
    body: n.body,
    schedule: { at: new Date(n.at), allowWhileIdle: true },
    actionTypeId: n.category,
    extra: {
      kind: n.kind,
      period_start: n.period_start,
      period_end: n.period_end,
      next_todo_id: n.next_todo_id ?? null,
      title: n.title,
      body: n.body,
    } satisfies Extra,
  };
}

export const notificationBridge = new NativeNotificationBridge();
