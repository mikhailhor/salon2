import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { Customer } from "@/types";
import { loadFromStorage, saveToStorage, STORAGE_KEYS, uid } from "@/lib/storage";
import { useData } from "@/context/DataContext";
import { adminAuthRequest, getAdminSession, setAdminCsrfToken, type AdminSessionData } from "@/lib/adminAuthApi";

type AuthUser = Customer;

interface AuthContextValue {
  user: AuthUser | null;
  isAdmin: boolean;
  isAuthenticated: boolean;
  authLoading: boolean;
  login: (phoneOrEmail: string, password: string) => Promise<{ ok: boolean; message?: string }>;
  register: (data: { fullName: string; phone: string; email?: string; password: string }) => { ok: boolean; message?: string };
  logout: () => void;
  updateProfile: (patch: Partial<Customer>) => void;
  refreshAdminSession: () => Promise<AdminSessionData>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { customers, updateCustomer, addCustomer } = useData();
  const [adminSession, setAdminSession] = useState<AdminSessionData | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [customerUser, setCustomerUser] = useState<Customer | null>(() => {
    const stored = loadFromStorage<Customer | null>(STORAGE_KEYS.auth, null);
    // A legacy localStorage role is never accepted as an admin credential.
    return stored?.role === "customer" ? stored : null;
  });

  useEffect(() => {
    let active = true;
    void getAdminSession().then((session) => {
      if (active) { setAdminSession(session); setAdminCsrfToken(session.csrfToken); }
    }).catch(() => {
      if (active) { setAdminSession(null); setAdminCsrfToken(null); }
    }).finally(() => {
      if (active) setAuthLoading(false);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    // Do not overwrite or migrate existing local auth data during this security
    // rollout. New customer sessions remain explicitly separate from admin auth.
    if (customerUser?.role === "customer") saveToStorage(STORAGE_KEYS.auth, customerUser);
  }, [customerUser]);

  useEffect(() => {
    if (customerUser) {
      const fresh = customers.find((customer) => customer.id === customerUser.id && customer.role === "customer");
      if (fresh && JSON.stringify(fresh) !== JSON.stringify(customerUser)) setCustomerUser(fresh);
    }
  }, [customers, customerUser]);

  const login = useCallback(async (phoneOrEmail: string, password: string) => {
    try {
      const session = await adminAuthRequest<AdminSessionData>("/api/admin/auth/login", {
        method: "POST",
        body: JSON.stringify({ username: phoneOrEmail, password }),
      });
      setAdminSession(session);
      setAdminCsrfToken(session.csrfToken);
      setCustomerUser(null);
      return { ok: true };
    } catch (adminError) {
      // Customer sign-in remains a separate local-only flow. A local role value,
      // including legacy `admin`, can never grant management access.
      const found = customers.find((customer) =>
        customer.role === "customer" &&
        (customer.phone === phoneOrEmail || customer.email === phoneOrEmail) &&
        customer.password === password,
      );
      if (!found) return { ok: false, message: adminError instanceof Error ? adminError.message : "شماره موبایل/ایمیل یا رمز عبور اشتباه است." };
      setAdminSession(null);
      setAdminCsrfToken(null);
      setCustomerUser(found);
      return { ok: true };
    }
  }, [customers]);

  const register = useCallback((data: { fullName: string; phone: string; email?: string; password: string }) => {
    if (customers.some((customer) => customer.role === "customer" && customer.phone === data.phone)) {
      return { ok: false, message: "این شماره موبایل قبلاً ثبت شده است." };
    }
    if (data.email && customers.some((customer) => customer.role === "customer" && customer.email === data.email)) {
      return { ok: false, message: "این ایمیل قبلاً ثبت شده است." };
    }
    const newCustomer: Customer = {
      id: uid("cust"), fullName: data.fullName, name: data.fullName.split(" ")[0] || data.fullName,
      familyName: data.fullName.split(" ").slice(1).join(" ") || "", phone: data.phone,
      email: data.email, password: data.password, avatar: "", createdAt: new Date().toISOString(), role: "customer",
    };
    addCustomer(newCustomer);
    setCustomerUser(newCustomer);
    setAdminSession(null);
    return { ok: true };
  }, [customers, addCustomer]);

  const logout = useCallback(() => {
    const current = adminSession;
    if (current) {
      void adminAuthRequest("/api/admin/auth/logout", {
        method: "POST",
        headers: { "X-CSRF-Token": current.csrfToken },
      }).catch(() => undefined);
    }
    setAdminSession(null);
    setAdminCsrfToken(null);
    setCustomerUser(null);
    saveToStorage(STORAGE_KEYS.auth, null);
  }, [adminSession]);

  const updateProfile = useCallback((patch: Partial<Customer>) => {
    if (!customerUser) return;
    const updated = { ...customerUser, ...patch };
    setCustomerUser(updated);
    updateCustomer(customerUser.id, patch);
  }, [customerUser, updateCustomer]);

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
    user,
    isAdmin: Boolean(adminSession),
    isAuthenticated: Boolean(adminSession || customerUser),
    authLoading,
    login,
    register,
    logout,
    updateProfile,
    refreshAdminSession,
  }), [user, adminSession, customerUser, authLoading, login, register, logout, updateProfile, refreshAdminSession]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be inside AuthProvider");
  return ctx;
}
