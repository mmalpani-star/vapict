/**
 * Typed API layer. Every network call in the app goes through here; components
 * never build URLs or call fetch() themselves.
 */
import { localStore } from "@/services/localStore";
import type {
  AuthResult,
  CheckinInput,
  CheckinResult,
  Dashboard,
  NewsFeed,
  NewTodoInput,
  TodoItem,
  NotificationSettings,
  Preset,
  ScheduleInput,
  StartVapeInput,
  TaperStatus,
} from "@/lib/types";

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000").replace(/\/$/, "");

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }

  /** Network failure (offline, server down): safe to retry later. */
  get isNetwork(): boolean {
    return this.status === 0;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(localStore.token() ? { Authorization: `Bearer ${localStore.token()}` } : {}),
        ...(init?.headers ?? {}),
      },
      cache: "no-store",
    });
  } catch {
    throw new ApiError("Can't reach Vapict right now.", 0);
  }
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      if (typeof body.detail === "string") detail = body.detail;
      else if (Array.isArray(body.detail) && body.detail[0]?.msg) detail = String(body.detail[0].msg).replace(/^Value error, /, "");
    } catch {
      /* not JSON */
    }
    throw new ApiError(detail, res.status);
  }
  if (res.status === 204) return null as T;
  return res.json() as Promise<T>;
}

const post = <T>(path: string, body: unknown) => request<T>(path, { method: "POST", body: JSON.stringify(body) });

export const apiClient = {
  register: (userId: string, username: string, password: string) =>
    post<AuthResult>("/api/auth/register", { user_id: userId, username, password }),
  login: (username: string, password: string) => post<AuthResult>("/api/auth/login", { username, password }),
  logout: () => request<null>("/api/auth/logout", { method: "POST" }),

  presets: () => request<Preset[]>("/api/device/presets"),

  startVape: (userId: string, input: StartVapeInput, timezone: string) =>
    post<TaperStatus>("/api/device/start", { user_id: userId, timezone, ...input }),

  logCheckin: (userId: string, input: CheckinInput, clientRef: string) =>
    post<CheckinResult>("/api/checkin", { user_id: userId, client_ref: clientRef, ...input }),

  updateSchedule: (userId: string, input: ScheduleInput) =>
    post<NotificationSettings>("/api/schedule", { user_id: userId, ...input }),

  dashboard: (userId: string) => request<Dashboard>(`/api/dashboard/${encodeURIComponent(userId)}`),

  news: (userId: string) => request<NewsFeed>(`/api/news/${encodeURIComponent(userId)}`),

  fetchTodos: (userId: string) => request<TodoItem[]>(`/api/todos/${encodeURIComponent(userId)}`),

  addTodo: (userId: string, input: NewTodoInput) => post<TodoItem>("/api/todos", { user_id: userId, ...input }),

  toggleTodo: (userId: string, todoId: number, completed?: boolean) =>
    request<TodoItem>(`/api/todos/${todoId}/toggle`, { method: "PATCH", body: JSON.stringify({ user_id: userId, completed }) }),

  deleteTodo: (userId: string, todoId: number) =>
    request<null>(`/api/todos/${todoId}?user_id=${encodeURIComponent(userId)}`, { method: "DELETE" }),

  cravingFeedback: (userId: string, p: { day: string; start_minute: number; end_minute: number }, accurate: boolean) =>
    post<null>("/api/craving/feedback", { user_id: userId, ...p, accurate }),

  pushConfig: () => request<{ enabled: boolean; public_key: string | null }>("/api/push/config"),
  pushSubscribe: (userId: string, sub: PushSubscriptionJSON) =>
    post<{ devices: number }>("/api/push/subscribe", { user_id: userId, endpoint: sub.endpoint, keys: sub.keys }),
  pushUnsubscribe: (endpoint: string) => post<null>("/api/push/unsubscribe", { endpoint }),
  pushTest: (userId: string) => post<{ devices: number }>("/api/push/test", { user_id: userId }),
};
