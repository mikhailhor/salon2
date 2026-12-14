import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { Customer } from "@/types";
import { adminAuthRequest, getAdminSession, setAdminCsrfToken, type AdminSessionData } from "@/lib/adminAuthApi";
import { getCustomerSession, loginCustomer, logoutCustomer, registerCustomer, setCustomerCsrfToken, updateCustomerProfile } from "@/lib/customerAuthApi";

type AuthUser = Customer;
interface AuthContextValue {
  user: AuthUser | null;
  isAdmin: boolean;
  isAuthenticated: boolean;
  authLoading: boolean;
  login: (phoneOrEmail: string, password: string) => Promise<{ ok: boolean; message?: string }>;
  register: (data: { fullName: string; phone: string; email?: string; password: string }) => Promise<{ ok: boolean; message?: string }>;
  logout: () => void;
  updateProfile: (patch: Partial<Customer>) => Promise<{ ok: boolean; message?: string }>;
  refreshAdminSession: () => Promise<AdminSessionData>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [adminSession, setAdminSession] = useState<AdminSessionData | null>(null);
  const [customerUser, setCustomerUser] = useState<Customer | null>(null);
  const [authLoading, setAuthLoading] = useState(true);

  useEffect(() => {
    let active = true;
    void Promise.allSettled([getAdminSession(), getCustomerSession()]).then(([adminResult, customerResult]) => {
      if (!active) return;
      if (adminResult.status === "fulfilled") {
        setAdminSession(adminResult.value);
        setAdminCsrfToken(adminResult.value.csrfToken);
      } else {
        setAdminSession(null);
        setAdminCsrfToken(null);
      }
      if (customerResult.status === "fulfilled") {
        setCustomerUser({ ...customerResult.value.customer, email: customerResult.value.customer.email ?? undefined, avatar: customerResult.value.customer.avatarUrl ?? undefined, role: "customer" });
        setCustomerCsrfToken(customerResult.value.csrfToken);
      } else {
        setCustomerUser(null);
        setCustomerCsrfToken(null);
      }
      setAuthLoading(false);
    });
    return () => { active = false; };
  }, []);

  const login = useCallback(async (identifier: string, password: string) => {
    let adminError: unknown;
    try {
      const session = await adminAuthRequest<AdminSessionData>("/api/admin/auth/login", {
        method: "POST", body: JSON.stringify({ username: identifier, password }),
      });
      setAdminSession(session);
      setAdminCsrfToken(session.csrfToken);
      setCustomerUser(null);
      setCustomerCsrfToken(null);
      return { ok: true };
    } catch (error) { adminError = error; }

    try {
      const customer = await loginCustomer(identifier, password);
      setAdminSession(null);
      setAdminCsrfToken(null);
      setCustomerUser(customer);
      return { ok: true };
    } catch (customerError) {
      return { ok: false, message: customerError instanceof Error ? customerError.message : adminError instanceof Error ? adminError.message : "ورود انجام نشد." };
    }
  }, []);

  const register = useCallback(async (data: { fullName: string; phone: string; email?: string; password: string }) => {
    try {
      const customer = await registerCustomer(data);
      setAdminSession(null);
      setAdminCsrfToken(null);
      setCustomerUser(customer);
      return { ok: true };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : "ثبت‌نام انجام نشد." };
    }
  }, []);

  const logout = useCallback(() => {
    const admin = adminSession;
    if (admin) {
      void adminAuthRequest("/api/admin/auth/logout", { method: "POST", headers: { "X-CSRF-Token": admin.csrfToken } }).catch(() => undefined);
    }
    if (customerUser) void logoutCustomer().catch(() => undefined);
    setAdminSession(null);
    setAdminCsrfToken(null);
    setCustomerUser(null);
    setCustomerCsrfToken(null);
  }, [adminSession, customerUser]);

  const updateProfile = useCallback(async (patch: Partial<Customer>) => {
    if (!customerUser) return { ok: false, message: "نشست مشتری معتبر نیست." };
    try {
      const updated = await updateCustomerProfile(patch);
      setCustomerUser(updated);
      return { ok: true };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : "ذخیره پروفایل انجام نشد." };
    }
  }, [customerUser]);

  const refreshAdminSession = useCallback(async () => {
    const session = await getAdminSession();
    setAdminSession(session);
    setAdminCsrfToken(session.csrfToken);
    return session;
  }, []);

  const user: AuthUser | null = adminSession
    ? { id: adminSession.admin.id, fullName: adminSession.admin.username, name: adminSession.admin.username, phone: "", avatar: "", createdAt: adminSession.sessionExpiresAt, role: "admin" }
    : customerUser;
  const value = useMemo<AuthContextValue>(() => ({
    user, isAdmin: Boolean(adminSession), isAuthenticated: Boolean(adminSession || customerUser), authLoading,
    login, register, logout, updateProfile, refreshAdminSession,
  }), [user, adminSession, customerUser, authLoading, login, register, logout, updateProfile, refreshAdminSession]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be inside AuthProvider");
  return ctx;
}
