export interface AdminPrincipal { id: string; username: string }
export interface AdminSessionData { admin: AdminPrincipal; csrfToken: string; sessionExpiresAt: string }

type Envelope<T> = { data: T };
let csrfToken: string | null = null;
const pendingMutations = new Map<string, Promise<unknown>>();
export function setAdminCsrfToken(token: string | null) { csrfToken = token; }

async function performAdminRequest<T>(path: string, init: RequestInit, method: string): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (!["GET", "HEAD", "OPTIONS"].includes(method) && csrfToken && !headers.has("X-CSRF-Token")) headers.set("X-CSRF-Token", csrfToken);
  const response = await fetch(path, { ...init, credentials: "include", cache: "no-store", headers });
  let body: unknown;
  try { body = await response.json(); } catch { body = null; }
  if (!response.ok) {
    const error = (body as { error?: { message?: string } } | null)?.error;
    throw new Error(error?.message || "درخواست انجام نشد.");
  }
  return (body as Envelope<T>).data;
}

export async function adminAuthRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method || "GET").toUpperCase();
  if (["GET", "HEAD", "OPTIONS"].includes(method)) return performAdminRequest<T>(path, init, method);
  const key = `${method}:${path}:${typeof init.body === "string" ? init.body : ""}`;
  const existing = pendingMutations.get(key);
  if (existing) return existing as Promise<T>;
  const request = performAdminRequest<T>(path, init, method);
  pendingMutations.set(key, request);
  try { return await request; }
  finally { if (pendingMutations.get(key) === request) pendingMutations.delete(key); }
}

export const getAdminSession = () => adminAuthRequest<AdminSessionData>("/api/admin/auth/session");
