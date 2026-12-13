export interface AdminPrincipal { id: string; username: string }
export interface AdminSessionData { admin: AdminPrincipal; csrfToken: string; sessionExpiresAt: string }

type Envelope<T> = { data: T };

export async function adminAuthRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    ...init,
    credentials: "include",
    cache: "no-store",
    headers: { ...(init.body ? { "Content-Type": "application/json" } : {}), ...init.headers },
  });
  let body: unknown;
  try { body = await response.json(); } catch { body = null; }
  if (!response.ok) {
    const error = (body as { error?: { message?: string } } | null)?.error;
    throw new Error(error?.message || "درخواست انجام نشد.");
  }
  return (body as Envelope<T>).data;
}

export const getAdminSession = () => adminAuthRequest<AdminSessionData>("/api/admin/auth/session");
