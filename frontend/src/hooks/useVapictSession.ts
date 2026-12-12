"use client";

/**
 * useVapictSession: the app's single source of state.
 * Owns the anonymous profile id, the dashboard, the offline outbox and the
 * notification bridge. Components get data + actions, never fetch or plugins.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, apiClient } from "@/services/apiClient";
import { deviceTimezone, localStore, newId } from "@/services/localStore";
import {
  notificationBridge,
  type NotificationIntent,
  type PermissionState,
  type Platform,
  type PushState,
} from "@/services/nativeNotifications";
import type { CheckinInput, CravingFeedbackPrompt, Dashboard, NewTodoInput, Preset, ScheduleInput, StartVapeInput } from "@/lib/types";

/** "login": this profile is saved to an account and this device's login is missing or expired. */
export type SessionStatus = "loading" | "onboarding" | "ready" | "error" | "login";

/** What the UI should open next (from a notification, a due prompt or a button). */
export type UiIntent =
  | { type: "checkin"; periodStart?: string; periodEnd?: string; kind?: string; source?: CheckinInput["source"] }
  | { type: "craving_alert"; title: string; body: string; todoId: number | null };

const POLL_MS = 60_000;

export function useVapictSession() {
  const [status, setStatus] = useState<SessionStatus>("loading");
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [permission, setPermission] = useState<PermissionState>("prompt");
  const [platform, setPlatform] = useState<Platform>("web");
  /** Web Push on this browser (system notifications even when Vapict is closed). */
  const [push, setPush] = useState<PushState>("unsupported");
  const pushFor = useRef<string | null>(null);
  const [intent, setIntent] = useState<UiIntent | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  /** "Good! Focus on <task>..." after a "No" answer. */
  const [praise, setPraise] = useState<string | null>(null);
  /** Username when this device is logged in to an account; null for an unsaved profile. */
  const [account, setAccount] = useState<string | null>(null);
  /** Bumped after every logged check-in so the 3D vape can animate the puffs. */
  const [lastLog, setLastLog] = useState<{ id: number; puffs: number } | null>(null);

  const userId = useRef<string>("");
  const flushing = useRef(false);

  const say = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? null : t)), 4000);
  }, []);

  /** Send queued check-ins; keep the ones that still can't reach the server. */
  const flushOutbox = useCallback(async () => {
    if (flushing.current || !userId.current) return;
    flushing.current = true;
    try {
      for (const item of localStore.outbox()) {
        try {
          await apiClient.logCheckin(userId.current, item.input, item.ref);
          localStore.remove(item.ref);
        } catch (e) {
          if (e instanceof ApiError && e.isNetwork) break; // still offline: try later
          localStore.remove(item.ref); // rejected by the server: drop it
        }
      }
    } finally {
      flushing.current = false;
    }
  }, []);

  const refresh = useCallback(async () => {
    if (!userId.current) return;
    await flushOutbox();
    try {
      const d = await apiClient.dashboard(userId.current);
      setDashboard(d);
      setStatus("ready");
      setError(null);
      setOffline(false);
      notificationBridge.sync(d.notifications.upcoming).catch(() => undefined);
    } catch (e) {
      const err = e as ApiError;
      if (err.status === 401) {
        setStatus("login");
        setDashboard(null);
        notificationBridge.cancelAll().catch(() => undefined);
      } else if (err.status === 404 || err.status === 409) {
        setStatus("onboarding");
        setDashboard(null);
        notificationBridge.cancelAll().catch(() => undefined);
      } else if (err.isNetwork) {
        setOffline(true);
        setStatus((s) => (s === "loading" ? "error" : s));
        setError(err.message);
      } else {
        setStatus((s) => (s === "loading" ? "error" : s));
        setError(err.message);
      }
    }
  }, [flushOutbox]);

  // ---- notification intents ----
  const logRef = useRef<(input: CheckinInput) => Promise<boolean>>(async () => false);
  const completeRef = useRef<(todoId: number) => Promise<boolean>>(async () => false);
  const onIntent = useCallback(
    (i: NotificationIntent) => {
      if (i.type === "log") {
        logRef.current({
          did_you_puff: i.puffs > 0 ? "yes" : "no",
          puffs_taken: i.puffs,
          estimated: i.estimated,
          period_start: i.periodStart,
          period_end: i.periodEnd,
          source: "notification",
        });
      } else if (i.type === "complete_todo") {
        completeRef.current(i.todoId);
      } else if (i.type === "craving_alert") {
        setIntent(i);
      } else {
        setIntent({ type: "checkin", periodStart: i.periodStart, periodEnd: i.periodEnd, kind: i.kind, source: "notification" });
      }
    },
    [],
  );

  useEffect(() => {
    userId.current = localStore.ensureUserId();
    setAccount(localStore.token() ? localStore.username() : null);
    setPlatform(notificationBridge.platform());
    setPush(notificationBridge.pushState());
    notificationBridge.init(onIntent).catch(() => undefined);
    notificationBridge.permission().then(setPermission).catch(() => undefined);
    apiClient.presets().then(setPresets).catch(() => undefined);
    refresh();

    const id = window.setInterval(refresh, POLL_MS);
    const onVisible = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", refresh);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", refresh);
    };
  }, [refresh, onIntent]);

  // Keep this browser subscribed to Web Push for the profile it's showing.
  useEffect(() => {
    if (status !== "ready" || permission !== "granted" || notificationBridge.isNative()) return;
    if (pushFor.current === userId.current) return;
    pushFor.current = userId.current;
    notificationBridge.enablePush(userId.current).then(() => setPush(notificationBridge.pushState()));
  }, [status, permission, dashboard]);

  // ---- actions ----
  const startNewVape = useCallback(
    async (input: StartVapeInput): Promise<boolean> => {
      try {
        await apiClient.startVape(userId.current, input, deviceTimezone());
        await refresh();
        say("New vape started. Vapict will start asking “Did you puff?”");
        return true;
      } catch (e) {
        setError((e as Error).message);
        return false;
      }
    },
    [refresh, say],
  );

  const logPeriodCheckin = useCallback(
    async (input: CheckinInput): Promise<boolean> => {
      const ref = newId();
      const body: CheckinInput = { ...input, period_end: input.period_end ?? new Date().toISOString() };
      try {
        const res = await apiClient.logCheckin(userId.current, body, ref);
        setLastLog((l) => ({ id: (l?.id ?? 0) + 1, puffs: input.puffs_taken }));
        if (input.puffs_taken === 0) {
          const msg = res.message ?? "Good! No puffs. Keep going.";
          // tapped "No" on the lock screen: answer with a notification; app in front: show it here
          const sent = await notificationBridge.notifyNow("Good! No puffs.", msg).catch(() => false);
          if (!sent) setPraise(msg);
        } else {
          say(`Logged ${input.puffs_taken} puff${input.puffs_taken === 1 ? "" : "s"}. Vapict is learning from it.`);
        }
        await refresh();
        return true;
      } catch (e) {
        const err = e as ApiError;
        if (err.isNetwork) {
          localStore.enqueue({ ref, input: body, queuedAt: new Date().toISOString() });
          say("You're offline. Saved, and it will be sent when you're back online.");
          if (input.puffs_taken === 0) setPraise("Good! No puffs. Keep going.");
          return true;
        }
        setError(err.message);
        say(err.message);
        return false;
      }
    },
    [refresh, say],
  );
  logRef.current = logPeriodCheckin;

  const updateNotificationSchedule = useCallback(
    async (input: ScheduleInput): Promise<boolean> => {
      try {
        await apiClient.updateSchedule(userId.current, input);
        await refresh();
        return true;
      } catch (e) {
        say((e as Error).message);
        return false;
      }
    },
    [refresh, say],
  );

  /** Phase 1 switch: "Did you puff?" check-ins. Leaves craving alerts as they are. */
  const setLearningEnabled = useCallback(
    async (on: boolean): Promise<boolean> => {
      const ok = await updateNotificationSchedule({ learning_enabled: on });
      if (ok) say(on ? "Check-ins are on: Vapict will ask “Did you puff?”" : "Check-ins are off.");
      return ok;
    },
    [updateNotificationSchedule, say],
  );

  /** Phase 2 switch: an alert as each craving time starts. Leaves check-ins as they are. */
  const setInterventionEnabled = useCallback(
    async (on: boolean): Promise<boolean> => {
      const ok = await updateNotificationSchedule({ intervention_enabled: on });
      if (ok) say(on ? "Craving alerts are on. You'll get one as each craving time starts." : "Craving alerts are off.");
      return ok;
    },
    [updateNotificationSchedule, say],
  );

  // ---- to-dos (redirect targets for craving alerts) ----
  // Every change refreshes the dashboard, which re-composes the craving-alert copy on the
  // server and re-syncs it into the OS (ids change with the text, so old alerts are replaced).
  const createTask = useCallback(
    async (input: NewTodoInput): Promise<boolean> => {
      try {
        await apiClient.addTodo(userId.current, input);
        await refresh();
        return true;
      } catch (e) {
        say((e as Error).message);
        return false;
      }
    },
    [refresh, say],
  );

  const toggleTaskDone = useCallback(
    async (todoId: number, completed?: boolean): Promise<boolean> => {
      try {
        const t = await apiClient.toggleTodo(userId.current, todoId, completed);
        if (t.completed) say(`Done: ${t.title}. Nice, that's one less reason to reach for the vape.`);
        await refresh();
        return true;
      } catch (e) {
        say((e as Error).message);
        return false;
      }
    },
    [refresh, say],
  );
  completeRef.current = (todoId: number) => toggleTaskDone(todoId, true);

  const removeTask = useCallback(
    async (todoId: number): Promise<boolean> => {
      try {
        await apiClient.deleteTodo(userId.current, todoId);
        await refresh();
        return true;
      } catch (e) {
        say((e as Error).message);
        return false;
      }
    },
    [refresh, say],
  );

  // ---- account: the same profile on every device ----
  /** Save this device's profile (and everything in it) under a username + password. */
  const createAccount = useCallback(
    async (username: string, password: string): Promise<string | null> => {
      try {
        const r = await apiClient.register(userId.current, username, password);
        localStore.setLogin(r.token, r.username);
        setAccount(r.username);
        say(`Saved. Log in as ${r.username} on any device to see your data.`);
        return null;
      } catch (e) {
        return (e as Error).message;
      }
    },
    [say],
  );

  /** Log in on this device: switches to the account's profile. */
  const logIn = useCallback(
    async (username: string, password: string): Promise<string | null> => {
      try {
        const r = await apiClient.login(username, password);
        await notificationBridge.cancelAll().catch(() => undefined);
        localStore.setUserId(r.user_id);
        localStore.setLogin(r.token, r.username);
        userId.current = r.user_id;
        setAccount(r.username);
        setStatus("loading");
        await refresh();
        say(`Welcome back, ${r.username}.`);
        return null;
      } catch (e) {
        return (e as Error).message;
      }
    },
    [refresh, say],
  );

  /** Log out: your data stays in your account; this device starts a fresh, empty profile. */
  const logOut = useCallback(async () => {
    await notificationBridge.disablePush().catch(() => undefined);
    pushFor.current = null;
    setPush(notificationBridge.pushState());
    await apiClient.logout().catch(() => undefined);
    await notificationBridge.cancelAll().catch(() => undefined);
    localStore.setLogin(null, null);
    const fresh = newId();
    localStore.setUserId(fresh);
    userId.current = fresh;
    setAccount(null);
    setDashboard(null);
    setStatus("onboarding");
  }, []);

  const requestNotificationPermission = useCallback(async () => {
    const p = await notificationBridge.requestPermission();
    setPermission(p);
    if (p === "granted" && !notificationBridge.isNative() && dashboard) {
      pushFor.current = userId.current;
      await notificationBridge.enablePush(userId.current);
      setPush(notificationBridge.pushState());
    }
    if (p === "granted" && dashboard) notificationBridge.sync(dashboard.notifications.upcoming).catch(() => undefined);
    return p;
  }, [dashboard]);

  /** "Was this a craving time for you?" The craving model learns from the answer. */
  const answerCravingFeedback = useCallback(
    async (p: CravingFeedbackPrompt, accurate: boolean): Promise<boolean> => {
      try {
        await apiClient.cravingFeedback(userId.current, p, accurate);
        say(accurate ? "Thanks. Vapict will keep watching that time." : "Thanks. Vapict will rethink that craving time.");
        await refresh();
        return true;
      } catch (e) {
        setError((e as Error).message);
        return false;
      }
    },
    [refresh, say],
  );

  const sendTestNotification = useCallback(async () => {
    if (notificationBridge.pushState() === "on") {
      try {
        await notificationBridge.sendTest();
        say("Test sent to every device you turned notifications on for.");
      } catch (e) {
        setError((e as Error).message);
      }
      return;
    }
    await notificationBridge.sendTest();
    say(notificationBridge.isNative() ? "Test notification in 5 seconds. Lock your phone to see the buttons." : "Test check-in in 5 seconds.");
  }, [say]);

  return {
    status,
    dashboard,
    presets,
    error,
    offline,
    permission,
    platform,
    push,
    intent,
    toast,
    praise,
    clearPraise: () => setPraise(null),
    account,
    createAccount,
    logIn,
    logOut,
    lastLog,
    todos: dashboard?.todos ?? [],
    composedCravingAlert: dashboard?.notifications.composed_craving_alert ?? null,
    createTask,
    toggleTaskDone,
    removeTask,
    clearIntent: () => setIntent(null),
    openCheckin: (opts?: Omit<Extract<UiIntent, { type: "checkin" }>, "type">) => setIntent({ type: "checkin", source: "in_app", ...opts }),
    startNewVape,
    logPeriodCheckin,
    updateNotificationSchedule,
    setLearningEnabled,
    setInterventionEnabled,
    requestNotificationPermission,
    sendTestNotification,
    answerCravingFeedback,
    refresh,
  };
}

export type VapictSession = ReturnType<typeof useVapictSession>;
