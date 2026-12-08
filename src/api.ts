import type { Hackathon } from "../shared/schema";

export interface ChangeItem {
  id: string;
  hackathonId: string;
  name: string;
  summary: { changes?: { type: string; claim: string; before?: string; after?: string }[]; note?: string };
  seen: boolean;
  detectedAt: string;
}
export interface AppState {
  workspace: { id: string; displayTz: string };
  hackathons: Hackathon[];
  changes: ChangeItem[];
  ai: { configured: boolean; verifier: boolean; budgetUsedPct: number };
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

const KEY = "preflight.token";
export const tokenStore = {
  get: () => {
    try {
      return localStorage.getItem(KEY);
    } catch {
      return null;
    }
  },
  set: (t: string) => {
    try {
      localStorage.setItem(KEY, t);
    } catch {
      /* private mode: token lives only in this tab */
    }
  },
  clear: () => {
    try {
      localStorage.removeItem(KEY);
    } catch {
      /* ignore */
    }
  },
};

async function call<T>(method: string, path: string, token: string | null, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: { ...(body ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data?.error?.code ?? "error", data?.error?.message ?? "Request failed.");
  return data as T;
}

export const api = {
  createWorkspace: () => call<{ token: string }>("POST", "/api/workspace", null),
  state: (t: string) => call<AppState>("GET", "/api/state", t),
  analyze: (t: string, b: { url?: string; text?: string; name?: string; project?: string }) => call<{ hackathon: Hackathon; cached: boolean }>("POST", "/api/analyze", t, b),
  patch: (t: string, id: string, b: { checklist?: Record<string, boolean>; project?: string | null; name?: string }) => call<{ ok: true }>("PATCH", `/api/hackathons/${id}`, t, b),
  remove: (t: string, id: string) => call<{ ok: true }>("DELETE", `/api/hackathons/${id}`, t),
  setTz: (t: string, displayTz: string) => call<{ ok: true }>("PUT", "/api/settings", t, { displayTz }),
  seen: (t: string) => call<{ ok: true }>("POST", "/api/changes/seen", t),
};
