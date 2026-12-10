import type { Dashboard, IngestResult, NewsFeed } from "./types";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
export const USER_ID = 1;

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return res.json() as Promise<T>;
}

const post = <T>(path: string, body: object = {}) =>
  req<T>(path, { method: "POST", body: JSON.stringify({ user_id: USER_ID, ...body }) });

export const api = {
  dashboard: () => req<Dashboard>(`/api/dashboard/${USER_ID}`),
  news: () => req<NewsFeed>(`/api/news/${USER_ID}`),
  puff: () => post<IngestResult>("/api/ble/simulate", { mode: "single" }),
  binge: () => post<IngestResult>("/api/ble/simulate", { mode: "binge" }),
  fastForward: (hours: number) => post<IngestResult>("/api/ble/fast-forward", { hours }),
  charge: () => post<IngestResult>("/api/ble/charge"),
  swapPod: () => post<IngestResult>("/api/ble/swap-pod"),
  reset: () => post<{ status: string }>("/api/ble/reset"),
  ingestRaw: (raw_hex: string) => post<IngestResult>("/api/ble/puff", { raw_hex, source: "webble" }),
};
