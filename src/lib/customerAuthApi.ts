import type { Customer } from "@/types";
import { getCustomerCsrfToken, setCustomerCsrfToken } from "./customerCsrf.ts";
export { getCustomerCsrfToken, setCustomerCsrfToken } from "./customerCsrf.ts";

type Envelope<T> = { data: T };
export type CustomerSessionData = {
  customer: { id: string; fullName: string; name: string; familyName: string; phone: string; email: string | null; avatarUrl: string | null; createdAt: string };
  csrfToken: string;
  sessionExpiresAt: string;
};

export async function customerAuthRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method || "GET").toUpperCase();
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (!["GET", "HEAD", "OPTIONS"].includes(method) && getCustomerCsrfToken()) headers.set("X-CSRF-Token", getCustomerCsrfToken()!);
  const response = await fetch(path, { ...init, method, headers, credentials: "include", cache: "no-store" });
  let body: unknown;
  try { body = await response.json(); } catch { body = null; }
  if (!response.ok) {
    const error = (body as { error?: { message?: string } } | null)?.error;
    throw new Error(error?.message || "درخواست حساب مشتری انجام نشد.");
  }
  return (body as Envelope<T>).data;
}

function withRole(customer: CustomerSessionData["customer"]): Customer {
  return { id: customer.id, fullName: customer.fullName, name: customer.name, familyName: customer.familyName, phone: customer.phone, email: customer.email ?? undefined, avatar: customer.avatarUrl ?? undefined, createdAt: customer.createdAt, role: "customer" };
}

export async function getCustomerSession(): Promise<CustomerSessionData> {
  const session = await customerAuthRequest<CustomerSessionData>("/api/customer/auth/session");
  setCustomerCsrfToken(session.csrfToken);
  return session;
}

export async function loginCustomer(identifier: string, password: string): Promise<Customer> {
  const session = await customerAuthRequest<CustomerSessionData>("/api/customer/auth/login", {
    method: "POST", body: JSON.stringify({ identifier, password }),
  });
  setCustomerCsrfToken(session.csrfToken);
  return withRole(session.customer);
}

export async function registerCustomer(input: { fullName: string; phone: string; email?: string; password: string }): Promise<Customer> {
  const session = await customerAuthRequest<CustomerSessionData>("/api/customer/auth/register", {
    method: "POST", body: JSON.stringify(input),
  });
  setCustomerCsrfToken(session.csrfToken);
  return withRole(session.customer);
}

export async function updateCustomerProfile(patch: Partial<Pick<Customer, "fullName" | "phone" | "email" | "avatar">>): Promise<Customer> {
  const body = {
    ...(patch.fullName !== undefined ? { fullName: patch.fullName } : {}),
    ...(patch.phone !== undefined ? { phone: patch.phone } : {}),
    ...(patch.email !== undefined ? { email: patch.email || null } : {}),
    ...(patch.avatar !== undefined ? { avatarUrl: patch.avatar || null } : {}),
  };
  const profile = await customerAuthRequest<CustomerSessionData["customer"]>("/api/customer/profile", {
    method: "PATCH", body: JSON.stringify(body),
  });
  return withRole(profile);
}

export async function logoutCustomer(): Promise<void> {
  try { await customerAuthRequest<{ ok: true }>("/api/customer/auth/logout", { method: "POST" }); }
  finally { setCustomerCsrfToken(null); }
}
