import { useEffect, useMemo, useRef, useState } from "react";
import { useData } from "@/context/DataContext";
import { useAuth } from "@/context/AuthContext";
import { formatToman, formatDuration, toFaDigits, BOOKING_STATUSES } from "@/lib/format";
import { BOOKING_STATUS_TRANSITIONS, PAYMENT_STATUS_LABELS } from "@/lib/bookingStatus";
import { JalaliDatePicker } from "@/components/ui/JalaliDatePicker";
import CustomerDashboard from "@/components/customer/CustomerDashboard";
import type { ServiceCategory, Specialist, WorkingHour } from "@/types";
import { formatJalaliDateTime, isoToJalaliDisplay } from "@/lib/jalali";
import { cn } from "@/utils/cn";
import { uid } from "@/lib/storage";
import { itemBelongsToCategory, subCategoriesOf, sortCategories } from "@/lib/categories";
import { adminAuthRequest } from "@/lib/adminAuthApi";
import { fromApiCategory, fromApiBooking, listAdminCategories, listAdminSpecialists, listAdminBookings, saveGlobalDeposit, listGlobalHolidays, fromApiSpecialist, toApiCategory, toApiHours } from "@/lib/adminManagementApi";
import { exportCurrentBrowserData, type BrowserBackup } from "@/lib/browserDataExport";
import BrowserMigrationPreview from "./BrowserMigrationPreview";
import MediaRecoveryPanel from "./MediaRecoveryPanel";

type Tab = "dashboard" | "categories" | "lookbook" | "bookings" | "customers" | "account" | "specialists" | "media" | "cms" | "finance" | "settings" | "audit" | "backup";

export default function AdminPanel({ onClose }: { onClose?: () => void }) {
  const [tab, setTab] = useState<Tab>("dashboard");
  const { user, isAdmin, logout } = useAuth();
  const data = useData();
  const { categories, specialists, lookbook, auditLogs } = data;

  const tabs: { id: Tab; label: string }[] = [
    { id: "dashboard", label: "داشبورد" },
    { id: "categories", label: "دسته‌بندی‌ها" },
    { id: "lookbook", label: "لُک‌بوک" },
    { id: "bookings", label: "رزروها" },
    { id: "customers", label: "پنل کاربری" },
    { id: "account", label: "حساب کاربری من" },
    { id: "specialists", label: "متخصصان" },
    { id: "media", label: "رسانه" },
    { id: "cms", label: "محتوای سایت" },
    { id: "finance", label: "مالی" },
    { id: "settings", label: "تنظیمات" },
    { id: "audit", label: "گزارش‌ها" },
    { id: "backup", label: "پشتیبان‌گیری و انتقال اطلاعات" },
  ];

  if (!isAdmin || !user) {
    return <div className="p-12 text-center text-ivory">دسترسی محدود به مدیران است. لطفاً وارد حساب مدیر شوید.</div>;
  }

  return (
    <div className="min-h-screen bg-ink text-ivory">
      <div className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-ink px-4 py-3 sm:px-6">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <span className="rounded-full bg-champagne px-3 py-1 text-xs font-bold text-ink">پنل مدیریت لیندا</span>
          <span className="hidden text-xs text-mist md:inline">مدیر: {user.fullName}</span>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-2">
          {onClose && <button onClick={onClose} className="rounded-full border border-white/10 px-4 py-1.5 text-xs text-ivory">بازگشت به سایت</button>}
          <button onClick={logout} className="rounded-full bg-white/5 px-4 py-1.5 text-xs text-ivory">خروج</button>
        </div>
      </div>

      <div className="flex min-w-0">
        <aside className="sticky top-[57px] hidden h-[calc(100vh-57px)] w-56 shrink-0 overflow-y-auto border-l border-white/10 bg-ink-2 p-3 md:block">
          <nav className="grid gap-1">
            {tabs.map((t) => (
              <button key={t.id} onClick={() => setTab(t.id)} className={cn("rounded-lg px-3 py-2.5 text-right text-xs font-bold tracking-wide", tab === t.id ? "bg-champagne text-ink" : "text-ivory hover:bg-white/5")}>
                {t.label}
              </button>
            ))}
          </nav>
          <p className="mt-6 text-[11px] leading-relaxed text-mist">تمام تغییرات به صورت آنی در سایت اعمال می‌شوند و در حالت سینمایی و معمولی هماهنگ هستند.</p>
        </aside>

        <div className="min-w-0 flex-1">
          {/* mobile tabs */}
          <div className="flex gap-2 overflow-x-auto border-b border-white/10 bg-ink-2 p-3 md:hidden">
            {tabs.map((t) => (
              <button key={t.id} onClick={() => setTab(t.id)} className={cn("whitespace-nowrap rounded-full px-3 py-1.5 text-xs", tab === t.id ? "bg-champagne text-ink font-bold" : "border border-white/10 text-ivory")}>
                {t.label}
              </button>
            ))}
          </div>

          <div className="p-4 sm:p-6 lg:p-8">
            {tab === "dashboard" && <DashboardTab />}
            {tab === "categories" && <CategoriesTab />}
            {tab === "lookbook" && <LookbookTab />}
            {tab === "bookings" && <BookingsTab />}
            {tab === "customers" && <CustomersTab />}
            {tab === "account" && <AdminAccountTab />}
            {tab === "specialists" && <SpecialistsTab />}
            {tab === "media" && <MediaTab />}
            {tab === "cms" && <CmsTab />}
            {tab === "finance" && <FinanceTab />}
            {tab === "settings" && <SettingsTab />}
            {tab === "audit" && (
              <div className="space-y-2">
                <h3 className="font-serif text-xl text-ivory">گزارش عملیات (Audit Log)</h3>
                <div className="max-h-[60vh] overflow-y-auto rounded-xl border border-white/10 bg-ink-2 p-3">
                  {auditLogs.length === 0 ? <p className="text-xs text-mist">هنوز عملیاتی ثبت نشده</p> : auditLogs.slice(0, 50).map((log) => (
                    <div key={log.id} className="flex justify-between border-b border-white/5 py-2 text-xs">
                      <span className="text-ivory">{log.action} · {log.entity} {log.entityId.slice(0, 6)}</span>
                      <span className="text-mist">{formatJalaliDateTime(log.timestamp)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {tab === "backup" && <BrowserBackupTab />}
          </div>
        </div>
      </div>
    </div>
  );
}

type AdminAccountView = { id: string; username: string };

function AdminAccountTab() {
  const { refreshAdminSession } = useAuth();
  const [account, setAccount] = useState<AdminAccountView | null>(null);
  const [username, setUsername] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [passwordCurrent, setPasswordCurrent] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void adminAuthRequest<AdminAccountView>("/api/admin/account")
      .then((row) => { if (active) { setAccount(row); setUsername(row.username); } })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : "دریافت اطلاعات حساب مدیر انجام نشد."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const saveUsername = async (event: import("react").FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null); setSuccess(null); setSavingProfile(true);
    try {
      const updated = await adminAuthRequest<AdminAccountView>("/api/admin/account", {
        method: "PATCH", body: JSON.stringify({ username, currentPassword }),
      });
      setAccount(updated); setUsername(updated.username); setCurrentPassword("");
      await refreshAdminSession();
      setSuccess("نام کاربری حساب مدیر ذخیره شد.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "ذخیره اطلاعات حساب انجام نشد.");
    } finally { setSavingProfile(false); }
  };

  const changePassword = async (event: import("react").FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null); setSuccess(null);
    if (newPassword !== confirmPassword) { setError("تکرار رمز جدید با رمز واردشده مطابقت ندارد."); return; }
    setSavingPassword(true);
    try {
      await adminAuthRequest<{ ok: true }>("/api/admin/account/password", {
        method: "POST", body: JSON.stringify({ currentPassword: passwordCurrent, newPassword, confirmPassword }),
      });
      setPasswordCurrent(""); setNewPassword(""); setConfirmPassword("");
      setSuccess("رمز عبور با موفقیت تغییر کرد. نشست‌های دیگر حساب خارج شدند.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تغییر رمز عبور انجام نشد.");
    } finally { setSavingPassword(false); }
  };

  if (loading) return <p role="status" className="rounded-xl border border-white/10 bg-ink-2 p-6 text-center text-sm text-mist">در حال دریافت اطلاعات حساب مدیر…</p>;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h2 className="font-serif text-2xl text-ivory">حساب کاربری من</h2>
        <p className="mt-1 text-sm text-mist">اطلاعات حساب مدیر فعلی، برگرفته از نشست احرازشده.</p>
      </div>
      {error && <div role="alert" className="rounded-xl border border-red-300/20 bg-red-300/5 p-3 text-sm text-red-200">{error}</div>}
      {success && <div role="status" className="rounded-xl border border-emerald-300/20 bg-emerald-300/5 p-3 text-sm text-emerald-200">{success}</div>}

      <section className="rounded-xl border border-white/10 bg-ink-2 p-4 sm:p-6">
        <h3 className="font-bold text-ivory">اطلاعات حساب مدیر</h3>
        {account && <p className="mt-2 text-xs text-mist">شناسهٔ حساب احرازشده: <span dir="ltr">{account.id}</span></p>}
        <p className="mt-3 rounded-lg bg-ink-3 p-3 text-xs leading-6 text-mist">در مدل فعلی حساب مدیر، فقط نام کاربری و رمز عبور ذخیره می‌شوند؛ فیلد نام نمایشی، موبایل و ایمیل برای مدیر تعریف نشده است و در این فرم جعل یا در دادهٔ مشتریان ذخیره نمی‌شود.</p>
        <form onSubmit={saveUsername} className="mt-5 grid gap-4">
          <label className="grid gap-2 text-xs font-medium text-mist">نام کاربری ورود
            <input required minLength={3} maxLength={64} pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,63}" autoComplete="username" dir="ltr" value={username} onChange={(event) => setUsername(event.target.value)} className="w-full rounded-xl border border-white/10 bg-ink-3 p-3 text-sm text-ivory outline-none focus:border-champagne" />
          </label>
          <label className="grid gap-2 text-xs font-medium text-mist">برای تغییر نام کاربری، رمز فعلی را تأیید کنید
            <input required type="password" maxLength={1024} autoComplete="current-password" dir="ltr" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} className="w-full rounded-xl border border-white/10 bg-ink-3 p-3 text-sm text-ivory outline-none focus:border-champagne" />
          </label>
          <button disabled={savingProfile || !account} className="w-full rounded-full bg-champagne px-5 py-3 text-sm font-bold text-ink disabled:opacity-50 sm:w-fit">{savingProfile ? "در حال ذخیره…" : "ذخیره اطلاعات حساب"}</button>
        </form>
      </section>

      <section className="rounded-xl border border-white/10 bg-ink-2 p-4 sm:p-6">
        <h3 className="font-bold text-ivory">تغییر رمز عبور</h3>
        <p className="mt-1 text-xs leading-6 text-mist">رمز فعلی برای تأیید لازم است. رمز جدید باید حداقل ۱۶ نویسه و شامل دست‌کم ۸ نویسهٔ متفاوت باشد؛ فقط hash رمز روی سرور نگهداری می‌شود.</p>
        <form onSubmit={changePassword} className="mt-5 grid gap-4">
          <label className="grid gap-2 text-xs font-medium text-mist">رمز فعلی<input required type="password" maxLength={1024} autoComplete="current-password" dir="ltr" value={passwordCurrent} onChange={(event) => setPasswordCurrent(event.target.value)} className="w-full rounded-xl border border-white/10 bg-ink-3 p-3 text-sm text-ivory outline-none focus:border-champagne" /></label>
          <label className="grid gap-2 text-xs font-medium text-mist">رمز جدید<input required type="password" minLength={16} maxLength={1024} autoComplete="new-password" dir="ltr" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} className="w-full rounded-xl border border-white/10 bg-ink-3 p-3 text-sm text-ivory outline-none focus:border-champagne" /></label>
          <label className="grid gap-2 text-xs font-medium text-mist">تکرار رمز جدید<input required type="password" minLength={16} maxLength={1024} autoComplete="new-password" dir="ltr" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} className="w-full rounded-xl border border-white/10 bg-ink-3 p-3 text-sm text-ivory outline-none focus:border-champagne" /></label>
          <button disabled={savingPassword} className="w-full rounded-full border border-champagne/40 px-5 py-3 text-sm font-bold text-champagne disabled:opacity-50 sm:w-fit">{savingPassword ? "در حال تغییر…" : "تغییر رمز عبور"}</button>
        </form>
      </section>
    </div>
  );
}

function DashboardTab() {
  const [report, setReport] = useState<{ totalBookings: number; todayBookings: number; pendingBookings: number; revenueToman: number; depositsToman: number; categories: number; customers: number; recentBookings: { id: string; customerName: string; timeSlot: string; status: keyof typeof BOOKING_STATUSES }[] } | null>(null);
  useEffect(() => { let active = true; void adminAuthRequest<typeof report>("/api/admin/dashboard").then((data) => { if (active) setReport(data); }).catch((error) => alert(error instanceof Error ? error.message : "درخواست انجام نشد.")); return () => { active = false; }; }, []);
  const stats = report ? { totalBookings: report.totalBookings, todayBookings: report.todayBookings, pending: report.pendingBookings, revenue: report.revenueToman, deposits: report.depositsToman, customers: report.customers, categories: report.categories } : null;
  const recent = report?.recentBookings || [];
  return (
    <div className="space-y-6">
      <h2 className="font-serif text-2xl text-ivory">داشبورد مدیریتی</h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { label: "کل رزروها", value: stats?.totalBookings ?? 0 },
          { label: "رزروهای امروز", value: stats?.todayBookings ?? 0 },
          { label: "در انتظار تأیید", value: stats?.pending ?? 0 },
          { label: "مشتریان", value: stats?.customers ?? 0 },
          { label: "درآمد کل", value: formatToman(stats?.revenue ?? 0) },
          { label: "بیعانه‌ها", value: formatToman(stats?.deposits ?? 0) },
          { label: "دسته‌ها", value: stats?.categories ?? 0 },
        ].map((s) => (
          <div key={s.label} className="rounded-xl border border-white/10 bg-ink-2 p-4">
            <p className="text-xs text-mist">{s.label}</p>
            <p className="mt-2 text-lg font-bold text-ivory">{s.value}</p>
          </div>
        ))}
      </div>
      <div className="rounded-xl border border-white/10 bg-ink-2 p-4">
        <h4 className="font-bold text-ivory">رزروهای اخیر</h4>
        <div className="mt-3 grid gap-2">
          {recent.map((b) => (
            <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-ink-3 p-3 text-xs">
              <span className="min-w-0 break-words text-ivory">{b.customerName} · {b.timeSlot}</span>
              <span className={cn("rounded-full border px-2 py-0.5 text-[10px]", BOOKING_STATUSES[b.status].color)}>{BOOKING_STATUSES[b.status].label}</span>
            </div>
          ))}
          {report && recent.length === 0 && <p className="text-xs text-mist">رزروی وجود ندارد</p>}
        </div>
      </div>
    </div>
  );
}

function CategoriesTab() {
  const { lookbook } = useData();
  const [categories, setCategories] = useState<ServiceCategory[]>([]);
  const addCategoryInFlight = useRef(false);
  useEffect(() => { let active = true; void listAdminCategories().then((rows) => { if (active) setCategories(rows); }).catch((error) => alert(error.message)); return () => { active = false; }; }, []);
  const addCategory = async (input: Partial<ServiceCategory>) => {
    if (addCategoryInFlight.current) return false;
    addCategoryInFlight.current = true;
    try {
      const row = await adminAuthRequest<any>("/api/admin/categories", { method: "POST", body: JSON.stringify(toApiCategory(input)) });
      const category = fromApiCategory(row); setCategories((prev) => [...prev, category]); return true;
    } catch (error) { alert(error instanceof Error ? error.message : "درخواست انجام نشد."); return false; }
    finally { addCategoryInFlight.current = false; }
  };
  const updateCategory = async (id: string, patch: Partial<ServiceCategory>) => {
    try {
      const row = await adminAuthRequest<any>(`/api/admin/categories/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(toApiCategory(patch)) });
      const category = fromApiCategory(row); setCategories((prev) => prev.map((item) => item.id === id ? category : item)); return true;
    } catch (error) { alert(error instanceof Error ? error.message : "درخواست انجام نشد."); return false; }
  };
  const deleteCategory = async (id: string) => {
    const ok = await updateCategory(id, { isActive: false });
    return { ok, message: ok ? undefined : "این دسته قابل غیرفعال‌سازی نیست." };
  };
  const moveCategoryOrder = async (id: string, direction: "up" | "down") => {
    const sorted = [...categories].sort((a, b) => a.order - b.order); const index = sorted.findIndex((item) => item.id === id);
    const other = sorted[index + (direction === "up" ? -1 : 1)]; if (!other) return;
    const current = sorted[index];
    try {
      await adminAuthRequest(`/api/admin/categories/${encodeURIComponent(current.id)}`, { method: "PATCH", body: JSON.stringify({ order: other.order }) });
      await adminAuthRequest(`/api/admin/categories/${encodeURIComponent(other.id)}`, { method: "PATCH", body: JSON.stringify({ order: current.order }) });
      setCategories((prev) => prev.map((item) => item.id === current.id ? { ...item, order: other.order } : item.id === other.id ? { ...item, order: current.order } : item));
    } catch (error) { alert(error instanceof Error ? error.message : "درخواست انجام نشد."); }
  };
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<any>({});
  const [newMode, setNewMode] = useState(false);
  const [newForm, setNewForm] = useState({ nameFa: "", nameEn: "", slug: "", descriptionFa: "", image: "", price: 0, durationMinutes: 60, parentId: "" as string | null });

  const mainCats = sortCategories(categories.filter((c) => !c.parentId));
  const subsOf = (parentId: string) => sortCategories(categories.filter((c) => c.parentId === parentId));
  const openNewWithParent = (parentId: string | null) => {
    setNewForm({ nameFa: "", nameEn: "", slug: "", descriptionFa: "", image: "", price: 0, durationMinutes: 60, parentId });
    setNewMode(true);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-serif text-xl text-ivory">مدیریت دسته‌بندی‌ها (Centralized)</h2>
        <button onClick={() => openNewWithParent(null)} className="rounded-full bg-champagne px-4 py-2 text-xs font-bold text-ink">+ دسته جدید</button>
      </div>
      <p className="text-xs leading-relaxed text-mist">این دسته‌بندی‌ها به‌صورت یکپارچه در آتلیه خدمات، نمونه‌کارها و نوبت‌دهی استفاده می‌شوند. همه‌ی دسته‌ها می‌توانند زیردسته داشته باشند (در نسخه‌ی کناری فقط «لاین تخصصی پیگمنتیشن ابرو» زیردسته دارد). برای انتقال نمونه‌کارها و خدمات موجود به زیردسته‌های تازه‌ساخته، از پنل «تخصیص» زیر همان دسته استفاده کنید. حذف دسته دارای وابستگی با اخطار انجام می‌شود.</p>

      {newMode && (
        <div className="rounded-xl border border-champagne/20 bg-champagne/5 p-4">
          <h4 className="font-bold text-ivory">افزودن دسته جدید</h4>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <input placeholder="نام فارسی" value={newForm.nameFa} onChange={(e) => setNewForm({ ...newForm, nameFa: e.target.value })} className="rounded-lg border border-white/10 bg-ink-3 p-2 text-sm text-ivory" />
            <input placeholder="نام انگلیسی" value={newForm.nameEn} onChange={(e) => setNewForm({ ...newForm, nameEn: e.target.value })} className="rounded-lg border border-white/10 bg-ink-3 p-2 text-sm text-ivory" />
            <input placeholder="slug (مثال: hair-color)" value={newForm.slug} onChange={(e) => setNewForm({ ...newForm, slug: e.target.value })} className="rounded-lg border border-white/10 bg-ink-3 p-2 text-sm text-ivory" />
            {!newForm.parentId && <input placeholder="تصویر URL" value={newForm.image} onChange={(e) => setNewForm({ ...newForm, image: e.target.value })} className="rounded-lg border border-white/10 bg-ink-3 p-2 text-sm text-ivory" />}
            {newForm.parentId && <p className="rounded-lg border border-white/5 bg-ink-3/50 p-2 text-xs text-mist">زیردسته کاور ندارد — کاور از دسته‌ی اصلی گرفته می‌شود</p>}
            <input placeholder="توضیح فارسی" value={newForm.descriptionFa} onChange={(e) => setNewForm({ ...newForm, descriptionFa: e.target.value })} className="md:col-span-2 rounded-lg border border-white/10 bg-ink-3 p-2 text-sm text-ivory" />
            <input placeholder="قیمت (تومان)" value={newForm.price || ""} onChange={(e) => setNewForm({ ...newForm, price: Number(e.target.value) || 0 })} className="rounded-lg border border-white/10 bg-ink-3 p-2 text-sm text-ivory" />
            <input placeholder="مدت (دقیقه)" value={newForm.durationMinutes || ""} onChange={(e) => setNewForm({ ...newForm, durationMinutes: Number(e.target.value) || 60 })} className="rounded-lg border border-white/10 bg-ink-3 p-2 text-sm text-ivory" />
            <select value={newForm.parentId || ""} onChange={(e) => setNewForm({ ...newForm, parentId: e.target.value || null })} className="rounded-lg border border-white/10 bg-ink-3 p-2 text-sm text-ivory">
              <option value="">بدون والد (دسته اصلی)</option>
              {mainCats.map((c) => (
                <optgroup key={c.id} label={c.nameFa}>
                  <option value={c.id}>{c.nameFa}</option>
                  {subsOf(c.id).map((sc) => <option key={sc.id} value={sc.id}>↳ {sc.nameFa}</option>)}
                </optgroup>
              ))}
            </select>
          </div>
          <div className="mt-3 flex gap-2">
            <button onClick={async () => { const saved = await addCategory({ nameFa: newForm.nameFa || (newForm.parentId ? "زیردسته جدید" : "دسته جدید"), nameEn: newForm.nameEn || "New", slug: newForm.slug || `cat-${Date.now()}`, descriptionFa: newForm.descriptionFa, image: newForm.parentId ? undefined : (newForm.image || "/images/services/color.jpg"), price: newForm.price || 0, durationMinutes: newForm.durationMinutes || 60, parentId: newForm.parentId }); if (saved) { setNewMode(false); setNewForm({ nameFa: "", nameEn: "", slug: "", descriptionFa: "", image: "", price: 0, durationMinutes: 60, parentId: null }); } }} className="rounded-full bg-champagne px-4 py-2 text-xs font-bold text-ink">ذخیره</button>
            <button onClick={() => setNewMode(false)} className="rounded-full border border-white/10 px-4 py-2 text-xs text-ivory">انصراف</button>
          </div>
        </div>
      )}

      <div className="grid gap-3">
        {mainCats.map((cat) => {
          const lbCount = lookbook.filter((l) => itemBelongsToCategory(categories, l.categoryId, l.subCategoryId, cat.id)).length;
          const subs = subsOf(cat.id);
          const bookables = subs.length > 0 ? subs : [cat];
          const isEditing = editing === cat.id;
          return (
            <div key={cat.id} className="rounded-xl border border-white/10 bg-ink-2 p-4">
              {isEditing ? (
                <div className="grid gap-2 md:grid-cols-3">
                  <input value={form.nameFa} onChange={(e) => setForm({ ...form, nameFa: e.target.value })} className="rounded-lg border border-white/10 bg-ink-3 p-2 text-sm text-ivory" placeholder="نام فارسی" />
                  <input value={form.nameEn} onChange={(e) => setForm({ ...form, nameEn: e.target.value })} className="rounded-lg border border-white/10 bg-ink-3 p-2 text-sm text-ivory" placeholder="نام انگلیسی" />
                  {cat.parentId ? <p className="self-center text-xs text-mist">زیردسته کاور ندارد</p> : <input value={form.image || ""} onChange={(e) => setForm({ ...form, image: e.target.value, imageMediaId: null })} className="rounded-lg border border-white/10 bg-ink-3 p-2 text-sm text-ivory" placeholder="تصویر" />}
                  <input value={form.descriptionFa} onChange={(e) => setForm({ ...form, descriptionFa: e.target.value })} className="md:col-span-3 rounded-lg border border-white/10 bg-ink-3 p-2 text-sm text-ivory" placeholder="توضیح" />
                  <input placeholder="قیمت (تومان)" value={form.price ?? 0} onChange={(e) => setForm({ ...form, price: Number(e.target.value) || 0 })} className="rounded-lg border border-white/10 bg-ink-3 p-2 text-sm text-ivory" />
                  <input placeholder="حداکثر قیمت (اختیاری)" value={form.priceMax ?? ""} onChange={(e) => setForm({ ...form, priceMax: e.target.value ? Number(e.target.value) : null })} className="rounded-lg border border-white/10 bg-ink-3 p-2 text-sm text-ivory" />
                  <input placeholder="مدت (دقیقه)" value={form.durationMinutes ?? 60} onChange={(e) => setForm({ ...form, durationMinutes: Number(e.target.value) || 60 })} className="rounded-lg border border-white/10 bg-ink-3 p-2 text-sm text-ivory" />
                  <label className="flex items-center gap-1 text-xs text-mist"><input type="checkbox" checked={form.depositEnabled || false} onChange={(e) => setForm({ ...form, depositEnabled: e.target.checked })} /> بیعانه</label>
                  {form.depositEnabled && (
                    <>
                      <select value={form.depositType || "percent"} onChange={(e) => setForm({ ...form, depositType: e.target.value })} className="rounded-lg border border-white/10 bg-ink-3 p-2 text-xs text-ivory"><option value="percent">درصد</option><option value="fixed">ثابت</option></select>
                      <input placeholder="مقدار بیعانه" value={form.depositValue ?? 0} onChange={(e) => setForm({ ...form, depositValue: Number(e.target.value) || 0 })} className="rounded-lg border border-white/10 bg-ink-3 p-2 text-sm text-ivory" />
                    </>
                  )}
                  <div className="flex gap-2">
                    <button onClick={async () => { if (await updateCategory(cat.id, form)) setEditing(null); }} className="rounded-full bg-champagne px-4 py-1 text-xs font-bold text-ink">ذخیره</button>
                    <button onClick={() => setEditing(null)} className="rounded-full border border-white/10 px-4 py-1 text-xs text-ivory">انصراف</button>
                  </div>
                </div>
              ) : (
                <div className="flex gap-3">
                  {cat.image ? (
                    <img src={cat.image} alt={cat.nameFa} className="h-16 w-16 rounded-lg object-cover" />
                  ) : (
                    <div className="flex h-16 w-16 items-center justify-center rounded-lg bg-ink-3 text-xl text-mist">{cat.nameFa.charAt(0)}</div>
                  )}
                  <div className="flex-1">
                    <p className="font-bold text-ivory">{cat.nameFa} <span className="text-xs text-mist">/ {cat.nameEn}</span></p>
                    <p className="text-xs text-mist">{cat.slug} · {lbCount} نمونه‌کار · {subs.length} زیردسته</p>
                    <p className="text-xs text-champagne">
                      {bookables.filter((b) => (b.price || 0) > 0).length === bookables.length
                        ? bookables.map((b) => `${b.nameFa}: ${formatToman(b.price || 0)}`).join(" · ")
                        : "برای رزرو، قیمت و مدت را در ویرایش تکمیل کنید"}
                    </p>
                    <p className="mt-1 text-xs text-ivory-2/80">{cat.descriptionFa}</p>
                  </div>
                  <div className="flex flex-col gap-1">
                    <button onClick={() => openNewWithParent(cat.id)} className="rounded-full border border-champagne/30 px-3 py-1 text-xs text-champagne">+ زیردسته</button>
                    <button onClick={() => { setForm(cat); setEditing(cat.id); }} className="rounded-full border border-white/10 px-3 py-1 text-xs text-ivory">ویرایش</button>
                    <button onClick={() => moveCategoryOrder(cat.id, "up")} className="rounded-full border border-white/10 px-3 py-1 text-xs text-ivory">↑</button>
                    <button onClick={() => moveCategoryOrder(cat.id, "down")} className="rounded-full border border-white/10 px-3 py-1 text-xs text-ivory">↓</button>
                    <button onClick={async () => { const res = await deleteCategory(cat.id); if (!res.ok) alert(res.message); }} className="rounded-full bg-red-500/10 px-3 py-1 text-xs text-red-300">حذف</button>
                    <label className="flex items-center gap-1 text-xs text-mist"><input type="checkbox" checked={cat.isActive} onChange={(e) => updateCategory(cat.id, { isActive: e.target.checked })} /> فعال</label>
                  </div>
                </div>
              )}
              {subs.length > 0 && (
                <div className="mt-3 grid gap-2 border-t border-white/5 pt-3">
                  {subs.map((sub) => {
                    const isSubEditing = editing === sub.id;
                    return (
                      <div key={sub.id} className="flex items-center justify-between rounded-lg bg-ink-3 p-2">
                        {isSubEditing ? (
                          <div className="flex flex-1 gap-2">
                            <input value={form.nameFa} onChange={(e) => setForm({ ...form, nameFa: e.target.value })} className="flex-1 rounded border border-white/10 bg-ink p-1 text-xs text-ivory" />
                            <button onClick={async () => { if (await updateCategory(sub.id, form)) setEditing(null); }} className="rounded bg-champagne px-2 py-1 text-xs text-ink">ذخیره</button>
                            <button onClick={() => setEditing(null)} className="rounded border border-white/10 px-2 py-1 text-xs text-ivory">✕</button>
                          </div>
                        ) : (
                          <>
                            <span className="text-xs text-ivory">↳ {sub.nameFa} <span className="text-mist">/ {sub.nameEn}</span></span>
                            <span className="flex gap-1">
                              <button onClick={() => { setForm(sub); setEditing(sub.id); }} className="text-xs text-champagne">ویرایش</button>
                              <button onClick={async () => { const r = await deleteCategory(sub.id); if (!r.ok) alert(r.message); }} className="text-xs text-red-300">حذف</button>
                            </span>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              {subs.length > 0 && !isEditing && <CategoryAllocation cat={cat} subs={subs} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * تخصیص نمونه‌کارها و خدمات موجودِ یک دسته به زیردسته‌های آن.
 * وقتی برای دسته‌ای که قبلاً بدون زیردسته کار می‌کرد، زیردسته‌ی تازه ساخته می‌شود،
 * مدیر از اینجا موارد موجود را به زیردسته‌ها تخصیص می‌دهد (تکی یا گروهی).
 */
function CategoryAllocation({ cat, subs }: { cat: ServiceCategory; subs: ServiceCategory[] }) {
  const { categories, lookbook, updateLookbook } = useData();
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState<Set<string>>(() => new Set());
  const [target, setTarget] = useState("");

  const lbItems = useMemo(
    () => lookbook.filter((l) => itemBelongsToCategory(categories, l.categoryId, l.subCategoryId, cat.id)).sort((a, b) => a.order - b.order),
    [lookbook, categories, cat.id]
  );

  const unassignedCount = lbItems.filter((l) => !l.subCategoryId).length;
  const allSelected = lbItems.length > 0 && lbItems.every((l) => sel.has(l.id));

  const toggle = (id: string) =>
    setSel((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleAll = () => setSel(allSelected ? new Set<string>() : new Set(lbItems.map((l) => l.id)));

  const assignOne = (id: string, subId: string | null) => {
    const lb = lbItems.find((l) => l.id === id);
    if (!lb) return;
    // اگر categoryId آیتم روی زیردسته بود، به دسته‌ی والد برگردانده شود
    const fixParent = subs.some((sc) => sc.id === lb.categoryId);
    updateLookbook(id, { subCategoryId: subId, ...(fixParent ? { categoryId: cat.id } : null) });
  };

  const assignSelected = () => {
    if (!target) return;
    const subId = target === "__none" ? null : target;
    sel.forEach((id) => assignOne(id, subId));
    setSel(new Set());
    setTarget("");
  };

  return (
    <div className="mt-3 border-t border-white/5 pt-3">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center justify-between rounded-lg bg-white/5 px-3 py-2 text-xs font-bold text-ivory transition-colors hover:bg-white/10">
        <span>
          تخصیص نمونه‌کارها به زیردسته‌ها
          {unassignedCount > 0 && <span className="text-champagne"> — {toFaDigits(unassignedCount)} مورد بدون زیردسته</span>}
        </span>
        <span className="text-mist">{open ? "▲" : "▼"}</span>
      </button>

      {open && (
        <div className="mt-3 space-y-3">
          <p className="text-[11px] leading-5 text-mist">
            نمونه‌کارهای موجود این دسته را به زیردسته‌ها تخصیص دهید تا در گروه‌بندی سایت درست نمایش داده شوند. هر تغییر بلافاصله اعمال می‌شود.
          </p>

          <div>
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-ivory">نمونه‌کارها ({toFaDigits(lbItems.length)})</p>
              <label className="flex items-center gap-1 text-[11px] text-mist">
                <input type="checkbox" checked={allSelected} onChange={toggleAll} /> انتخاب همه
              </label>
            </div>
            <div className="mt-2 grid gap-1.5">
              {lbItems.length === 0 && <p className="text-[11px] text-mist">نمونه‌کاری در این دسته ثبت نشده است.</p>}
              {lbItems.map((l) => {
                const thumb = l.mediaType === "single" ? l.image : l.mediaType === "video" ? l.videoThumbnail : l.afterImage || l.beforeImage;
                return (
                  <div key={l.id} className="flex items-center gap-2 rounded-lg bg-ink-3 px-2 py-1.5">
                    <input type="checkbox" checked={sel.has(l.id)} onChange={() => toggle(l.id)} className="shrink-0" />
                    {thumb ? <img src={thumb} alt="" className="h-8 w-8 shrink-0 rounded object-cover" /> : <span className="h-8 w-8 shrink-0 rounded bg-ink" />}
                    <span className="min-w-0 flex-1 truncate text-xs text-ivory">{l.titleFa}</span>
                    <select
                      value={l.subCategoryId || ""}
                      onChange={(e) => assignOne(l.id, e.target.value || null)}
                      className="shrink-0 rounded border border-white/10 bg-ink px-2 py-1 text-[11px] text-ivory"
                      title="زیردسته این نمونه‌کار"
                    >
                      <option value="">بدون زیردسته</option>
                      {subs.map((sc) => <option key={sc.id} value={sc.id}>{sc.nameFa}</option>)}
                    </select>
                  </div>
                );
              })}
            </div>
          </div>

          {sel.size > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-champagne/20 bg-champagne/5 p-2.5">
              <span className="text-xs font-bold text-ivory">{toFaDigits(sel.size)} مورد انتخاب شده</span>
              <select value={target} onChange={(e) => setTarget(e.target.value)} className="rounded border border-white/10 bg-ink px-2 py-1.5 text-xs text-ivory">
                <option value="">زیردسته مقصد…</option>
                {subs.map((sc) => <option key={sc.id} value={sc.id}>{sc.nameFa}</option>)}
                <option value="__none">بدون زیردسته</option>
              </select>
              <button type="button" onClick={assignSelected} disabled={!target} className={cn("rounded-full px-4 py-1.5 text-xs font-bold", target ? "bg-champagne text-ink" : "cursor-not-allowed bg-white/10 text-mist")}>تخصیص</button>
              <button type="button" onClick={() => setSel(new Set())} className="rounded-full border border-white/10 px-3 py-1.5 text-xs text-ivory">لغو انتخاب</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function LookbookVideo({ src, poster, title }: { src?: string | null; poster?: string | null; title: string }) {
  const [loadError, setLoadError] = useState(false);
  useEffect(() => setLoadError(false), [src]);

  if (!src) {
    return <p role="status" className="rounded bg-ink-3 p-3 text-sm text-amber-200">نشانی ویدیو موجود نیست.</p>;
  }

  return (
    <div className="overflow-hidden rounded bg-ink-3">
      <video
        src={src}
        poster={poster || undefined}
        controls
        playsInline
        preload="metadata"
        aria-label={`پخش ویدیو: ${title}`}
        onError={() => setLoadError(true)}
        className="block max-h-72 w-full"
      />
      {loadError && <p role="alert" className="p-2 text-sm text-red-300">بارگذاری ویدیو ناموفق بود. نشانی یا قالب فایل را بررسی کنید.</p>}
    </div>
  );
}

function LookbookTab() {
  const { lookbook, categories, addLookbook, updateLookbook, deleteLookbook } = useData();
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<any>({});
  const [showAdd, setShowAdd] = useState(false);
  const mediaTypes: { id: string; label: string }[] = [
    { id: "single", label: "تک‌عکس" },
    { id: "beforeAfter", label: "قبل / بعد" },
    { id: "video", label: "ویدیو" },
  ];

  const onFileToDataUrl = (file: File, field: string, thumbField?: string) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      if (thumbField) setForm((prev: any) => ({ ...prev, [field]: result, [thumbField]: prev[thumbField] || result }));
      else setForm((prev: any) => ({ ...prev, [field]: result }));
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-serif text-xl text-ivory">گالری نمونه‌کارها</h2>
          <p className="mt-1 text-xs text-mist">هر آیتم می‌تواند تک‌عکس، قبل/بعد یا ویدیو باشد؛ هر تصویر قابل آپلود و فیلترپذیر است.</p>
        </div>
        <button onClick={() => { setForm({ mediaType: "single", titleFa: "", categoryId: categories[0]?.id, isActive: true, featured: false }); setShowAdd(true); }} className="rounded-full bg-champagne px-4 py-2 text-xs font-bold text-ink">+ افزودن به گالری</button>
      </div>

      {showAdd && (
        <div className="rounded-xl border border-champagne/20 bg-champagne/5 p-4">
          <h4 className="font-bold text-ivory">افزودن به گالری</h4>
          <div className="mt-3 grid gap-2 md:grid-cols-2">
            <input placeholder="عنوان فارسی" value={form.titleFa || ""} onChange={(e) => setForm({ ...form, titleFa: e.target.value })} className="rounded bg-ink-3 p-2 text-sm text-ivory" />
            <input placeholder="توضیح کوتاه" value={form.description || ""} onChange={(e) => setForm({ ...form, description: e.target.value })} className="rounded bg-ink-3 p-2 text-sm text-ivory" />
            <select value={form.categoryId || ""} onChange={(e) => setForm({ ...form, categoryId: e.target.value, subCategoryId: null })} className="rounded bg-ink-3 p-2 text-sm text-ivory">
              <option value="">دسته</option>
              {categories.filter((c) => !c.parentId).map((c) => <option key={c.id} value={c.id}>{c.nameFa}</option>)}
            </select>
            <select value={form.subCategoryId || ""} onChange={(e) => setForm({ ...form, subCategoryId: e.target.value || null })} className="rounded bg-ink-3 p-2 text-sm text-ivory">
              <option value="">زیردسته (اختیاری)</option>
              {(form.categoryId ? sortCategories(categories.filter((c) => c.parentId === form.categoryId)) : []).map((c) => <option key={c.id} value={c.id}>{c.nameFa}</option>)}
            </select>
            <select value={form.mediaType || "single"} onChange={(e) => setForm({ ...form, mediaType: e.target.value })} className="rounded bg-ink-3 p-2 text-sm text-ivory">
              {mediaTypes.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
            <label className="flex items-center gap-1 text-xs text-mist"><input type="checkbox" checked={form.featured || false} onChange={(e) => setForm({ ...form, featured: e.target.checked })} /> ویژه</label>

            {(form.mediaType === "single" || !form.mediaType) && (
              <>
                <input placeholder="تصویر URL" value={form.image || ""} onChange={(e) => setForm({ ...form, image: e.target.value, imageMediaId: null })} className="rounded bg-ink-3 p-2 text-sm text-ivory" />
                <label className="rounded bg-ink-3 p-2 text-xs text-mist">آپلود تصویر<input type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={(e) => e.target.files?.[0] && onFileToDataUrl(e.target.files[0], "image")} className="mt-1 block w-full text-xs" /></label>
              </>
            )}
            {form.mediaType === "beforeAfter" && (
              <>
                <input placeholder="تصویر قبل URL" value={form.beforeImage || ""} onChange={(e) => setForm({ ...form, beforeImage: e.target.value, beforeMediaId: null })} className="rounded bg-ink-3 p-2 text-sm text-ivory" />
                <input placeholder="تصویر بعد URL" value={form.afterImage || ""} onChange={(e) => setForm({ ...form, afterImage: e.target.value, afterMediaId: null })} className="rounded bg-ink-3 p-2 text-sm text-ivory" />
                <label className="rounded bg-ink-3 p-2 text-xs text-mist">آپلود قبل<input type="file" accept="image/*" onChange={(e) => e.target.files?.[0] && onFileToDataUrl(e.target.files[0], "beforeImage")} className="mt-1 block w-full text-xs" /></label>
                <label className="rounded bg-ink-3 p-2 text-xs text-mist">آپلود بعد<input type="file" accept="image/*" onChange={(e) => e.target.files?.[0] && onFileToDataUrl(e.target.files[0], "afterImage")} className="mt-1 block w-full text-xs" /></label>
              </>
            )}
            {form.mediaType === "video" && (
              <>
                <input placeholder="آدرس ویدیو URL / مسیر" value={form.videoUrl || ""} onChange={(e) => setForm({ ...form, videoUrl: e.target.value, videoMediaId: null })} className="rounded bg-ink-3 p-2 text-sm text-ivory" />
                <input placeholder="کاور ویدیو URL" value={form.videoThumbnail || ""} onChange={(e) => setForm({ ...form, videoThumbnail: e.target.value, thumbnailMediaId: null })} className="rounded bg-ink-3 p-2 text-sm text-ivory" />
                <label className="rounded bg-ink-3 p-2 text-xs text-mist">آپلود ویدیو<input type="file" accept="video/*" onChange={(e) => e.target.files?.[0] && onFileToDataUrl(e.target.files[0], "videoUrl")} className="mt-1 block w-full text-xs" /></label>
                <label className="rounded bg-ink-3 p-2 text-xs text-mist">آپلود کاور<input type="file" accept="image/*" onChange={(e) => e.target.files?.[0] && onFileToDataUrl(e.target.files[0], "videoThumbnail")} className="mt-1 block w-full text-xs" /></label>
              </>
            )}
          </div>
          <div className="mt-3 flex gap-2">
            <button onClick={async () => { if (await addLookbook(form)) { setShowAdd(false); setForm({}); } }} className="rounded bg-champagne px-4 py-1 text-xs font-bold text-ink">ذخیره</button>
            <button onClick={() => setShowAdd(false)} className="rounded border border-white/10 px-4 py-1 text-xs text-ivory">انصراف</button>
          </div>
        </div>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        {lookbook
          .slice()
          .sort((a, b) => a.order - b.order)
          .map((item) => {
          const cat = categories.find((c) => c.id === item.categoryId);
          const lbSub = categories.find((c) => c.id === item.subCategoryId);
          const isEditing = editing === item.id;
          return (
            <div key={item.id} className="rounded-xl border border-white/10 bg-ink-2 p-3">
              {isEditing ? (
                <div className="grid gap-2">
                  <input value={form.titleFa || ""} onChange={(e) => setForm({ ...form, titleFa: e.target.value })} className="rounded bg-ink-3 p-2 text-sm text-ivory" placeholder="عنوان" />
                  <input value={form.description || ""} onChange={(e) => setForm({ ...form, description: e.target.value })} className="rounded bg-ink-3 p-2 text-sm text-ivory" placeholder="توضیح" />
                  <select value={form.categoryId || ""} onChange={(e) => setForm({ ...form, categoryId: e.target.value, subCategoryId: null })} className="rounded bg-ink-3 p-2 text-sm text-ivory">
                    <option value="">دسته</option>
                    {categories.filter((c) => !c.parentId).map((c) => <option key={c.id} value={c.id}>{c.nameFa}</option>)}
                  </select>
                  <select value={form.subCategoryId || ""} onChange={(e) => setForm({ ...form, subCategoryId: e.target.value || null })} className="rounded bg-ink-3 p-2 text-sm text-ivory">
                    <option value="">زیردسته (اختیاری)</option>
                    {(form.categoryId ? sortCategories(categories.filter((c) => c.parentId === form.categoryId)) : []).map((c) => <option key={c.id} value={c.id}>{c.nameFa}</option>)}
                  </select>
                  <select value={form.mediaType || "single"} onChange={(e) => setForm({ ...form, mediaType: e.target.value })} className="rounded bg-ink-3 p-2 text-sm text-ivory">
                    {mediaTypes.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                  </select>
                  {(form.mediaType === "single" || !form.mediaType) && (
                    <>
                      <input value={form.image || ""} onChange={(e) => setForm({ ...form, image: e.target.value, imageMediaId: null })} className="rounded bg-ink-3 p-2 text-sm text-ivory" placeholder="تک‌عکس URL" />
                      <label className="rounded bg-ink-3 p-2 text-xs text-mist">آپلود<input type="file" accept="image/*" onChange={(e) => e.target.files?.[0] && onFileToDataUrl(e.target.files[0], "image")} className="mt-1 block w-full text-xs" /></label>
                    </>
                  )}
                  {form.mediaType === "beforeAfter" && (
                    <>
                      <input value={form.beforeImage || ""} onChange={(e) => setForm({ ...form, beforeImage: e.target.value, beforeMediaId: null })} className="rounded bg-ink-3 p-2 text-sm text-ivory" placeholder="قبل URL" />
                      <input value={form.afterImage || ""} onChange={(e) => setForm({ ...form, afterImage: e.target.value, afterMediaId: null })} className="rounded bg-ink-3 p-2 text-sm text-ivory" placeholder="بعد URL" />
                      <label className="rounded bg-ink-3 p-2 text-xs text-mist">آپلود قبل<input type="file" accept="image/*" onChange={(e) => e.target.files?.[0] && onFileToDataUrl(e.target.files[0], "beforeImage")} className="mt-1 block w-full text-xs" /></label>
                      <label className="rounded bg-ink-3 p-2 text-xs text-mist">آپلود بعد<input type="file" accept="image/*" onChange={(e) => e.target.files?.[0] && onFileToDataUrl(e.target.files[0], "afterImage")} className="mt-1 block w-full text-xs" /></label>
                    </>
                  )}
                  {form.mediaType === "video" && (
                    <>
                      <input value={form.videoUrl || ""} onChange={(e) => setForm({ ...form, videoUrl: e.target.value, videoMediaId: null })} className="rounded bg-ink-3 p-2 text-sm text-ivory" placeholder="ویدیو URL" />
                      <input value={form.videoThumbnail || ""} onChange={(e) => setForm({ ...form, videoThumbnail: e.target.value, thumbnailMediaId: null })} className="rounded bg-ink-3 p-2 text-sm text-ivory" placeholder="کاور URL" />
                      <label className="rounded bg-ink-3 p-2 text-xs text-mist">آپلود ویدیو<input type="file" accept="video/*" onChange={(e) => e.target.files?.[0] && onFileToDataUrl(e.target.files[0], "videoUrl")} className="mt-1 block w-full text-xs" /></label>
                      <label className="rounded bg-ink-3 p-2 text-xs text-mist">آپلود کاور<input type="file" accept="image/*" onChange={(e) => e.target.files?.[0] && onFileToDataUrl(e.target.files[0], "videoThumbnail")} className="mt-1 block w-full text-xs" /></label>
                    </>
                  )}
                  <div className="flex gap-2">
                    <button onClick={async () => { if (await updateLookbook(item.id, form)) setEditing(null); }} className="rounded bg-champagne px-3 py-1 text-xs font-bold text-ink">ذخیره</button>
                    <button onClick={() => setEditing(null)} className="rounded border border-white/10 px-3 py-1 text-xs text-ivory">انصراف</button>
                  </div>
                </div>
              ) : (
                <>
                  {item.mediaType === "single" && item.image && <img src={item.image} alt={item.titleFa} className="h-32 w-full rounded object-cover" />}
                  {item.mediaType === "beforeAfter" && (
                    <div className="flex gap-2">
                      <img src={item.beforeImage} alt="before" className="h-20 w-1/2 rounded object-cover" />
                      <img src={item.afterImage} alt="after" className="h-20 w-1/2 rounded object-cover" />
                    </div>
                  )}
                  {item.mediaType === "video" && <LookbookVideo src={item.videoUrl} poster={item.videoThumbnail} title={item.titleFa} />}
                  <p className="mt-2 text-sm font-bold text-ivory">{item.titleFa} <span className="text-xs text-mist">· {cat?.nameFa}{lbSub ? ` / ${lbSub.nameFa}` : ""}</span> <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-mist">{mediaTypes.find((m) => m.id === item.mediaType)?.label}</span></p>
                  {item.description && <p className="text-xs text-ivory-2/80 line-clamp-2">{item.description}</p>}
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button onClick={() => { setForm(item); setEditing(item.id); }} className="rounded border border-white/10 px-2 py-1 text-xs text-ivory">ویرایش</button>
                    <button onClick={() => deleteLookbook(item.id)} className="rounded bg-red-500/10 px-2 py-1 text-xs text-red-300">حذف</button>
                    <button onClick={() => updateLookbook(item.id, { featured: !item.featured })} className="rounded border border-white/10 px-2 py-1 text-xs text-ivory">{item.featured ? "حذف ویژه" : "ویژه کن"}</button>
                    <button onClick={() => updateLookbook(item.id, { isActive: !item.isActive })} className="rounded border border-white/10 px-2 py-1 text-xs text-ivory">{item.isActive ? "غیرفعال" : "فعال"}</button>
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function BookingsTab() {
  const { addHistory } = useData();
  const [bookings, setBookings] = useState<import("@/types").Booking[]>([]);
  const [specialists, setSpecialists] = useState<Specialist[]>([]);
  const [categories, setCategories] = useState<ServiceCategory[]>([]);
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [filterDate, setFilterDate] = useState("");
  const [filterSpecialist, setFilterSpecialist] = useState("all");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [reissuingGuestLink, setReissuingGuestLink] = useState<string | null>(null);
  const [guestPaymentLink, setGuestPaymentLink] = useState<{ bookingId: string; url: string; expiresAt: string } | null>(null);
  const [guestLinkError, setGuestLinkError] = useState<{ bookingId: string; message: string } | null>(null);
  const [guestLinkCopied, setGuestLinkCopied] = useState(false);
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ page: String(page), pageSize: "50" });
    if (filterStatus !== "all") params.set("status", filterStatus);
    if (filterDate) params.set("date", filterDate);
    if (filterSpecialist !== "all") params.set("specialistId", filterSpecialist);
    void Promise.all([listAdminBookings(params), listAdminSpecialists(), listAdminCategories()])
      .then(([result, staff, cats]) => { if (active) { setBookings(result.data); setTotal(result.total); setSpecialists(staff); setCategories(cats); } })
      .catch((error) => { if (active) alert(error.message); });
    return () => { active = false; };
  }, [page, filterStatus, filterDate, filterSpecialist]);
  const updateStatus = async (id: string, status: string, expectedStatus: string) => {
    if (saving) return false;
    setSaving(id);
    try {
      const row = await adminAuthRequest<any>(`/api/admin/bookings/${encodeURIComponent(id)}/status`, { method: "PATCH", body: JSON.stringify({ status, expectedStatus }) });
      const saved = fromApiBooking(row);
      setBookings((prev) => prev.map((item) => item.id === id ? saved : item));
      setGuestPaymentLink((current) => current?.bookingId === id ? null : current);
      setGuestLinkError((current) => current?.bookingId === id ? null : current);
      return true;
    } catch (error) { alert(error instanceof Error ? error.message : "درخواست انجام نشد."); return false; }
    finally { setSaving(null); }
  };
  const reissueGuestPaymentLink = async (bookingId: string) => {
    if (reissuingGuestLink) return;
    const confirmed = window.confirm("صدور لینک جایگزین، لینک پرداخت قبلی را فوراً باطل می‌کند. لینک جدید فقط یک‌بار نمایش داده می‌شود؛ ادامه می‌دهید؟");
    if (!confirmed) return;
    setReissuingGuestLink(bookingId); setGuestPaymentLink(null); setGuestLinkError(null); setGuestLinkCopied(false);
    try {
      const result = await adminAuthRequest<{ bookingId: string; guestPaymentUrl: string; expiresAt: string }>(`/api/admin/bookings/${encodeURIComponent(bookingId)}/guest-payment-link/reissue`, { method: "POST" });
      setGuestPaymentLink({ bookingId: result.bookingId, url: result.guestPaymentUrl, expiresAt: result.expiresAt });
    } catch (error) { setGuestLinkError({ bookingId, message: error instanceof Error ? error.message : "صدور لینک پرداخت انجام نشد." }); }
    finally { setReissuingGuestLink(null); }
  };
  const copyGuestPaymentLink = async () => {
    if (!guestPaymentLink) return;
    try { await navigator.clipboard.writeText(guestPaymentLink.url); setGuestLinkCopied(true); setGuestLinkError(null); }
    catch { setGuestLinkError({ bookingId: guestPaymentLink.bookingId, message: "کپی خودکار در دسترس نیست؛ لینک نمایش‌داده‌شده را به‌صورت دستی کپی کنید." }); }
  };
  return <div className="space-y-4"><h2 className="font-serif text-xl text-ivory">مدیریت رزروها</h2>
    <div className="flex flex-wrap gap-2"><select value={filterStatus} onChange={(e) => { setPage(1); setFilterStatus(e.target.value); }} className="rounded-full border border-white/10 bg-ink-3 px-3 py-1.5 text-xs text-ivory"><option value="all">همه وضعیت‌ها</option>{Object.entries(BOOKING_STATUSES).map(([key, value]) => <option key={key} value={key}>{value.label}</option>)}</select>
      <JalaliDatePicker value={filterDate || null} onChange={(date) => { setPage(1); setFilterDate(date); }} allowPast allowFridays clearable placeholder="انتخاب تاریخ" className="rounded-full border border-white/10 bg-ink-3 px-3 py-1.5 text-xs text-ivory" />
      <select value={filterSpecialist} onChange={(e) => { setPage(1); setFilterSpecialist(e.target.value); }} className="rounded-full border border-white/10 bg-ink-3 px-3 py-1.5 text-xs text-ivory"><option value="all">همه متخصصان</option>{specialists.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><span className="px-2 py-1 text-xs text-mist">{total} رزرو</span>
    </div>
    <div className="grid gap-3">{bookings.map((b) => {
      const primaryName = categories.find((category) => category.id === b.categoryId)?.nameFa || "ثبت نشده";
      const selectedService = categories.find((category) => category.id === b.serviceId);
      const rowServiceName = selectedService?.nameFa || "ثبت نشده";
      const assignedSpecialist = specialists.find((specialist) => specialist.id === b.specialistId);
      const isSel = selected === b.id;
      const allowedTargets = BOOKING_STATUS_TRANSITIONS[b.status];
      const duration = b.durationMinutes || selectedService?.durationMinutes;
      const canReissueGuestLink = !b.customerProfileId && b.depositAmount > 0 && b.paymentStatus === "unpaid" && ["pending", "awaiting_payment", "confirmed"].includes(b.status);
      return <div key={b.id} className="rounded-xl border border-white/10 bg-ink-2 p-3">
        <div className="flex flex-wrap justify-between gap-2"><div><p className="text-sm font-bold text-ivory">{b.customerName} · {rowServiceName}</p><p className="text-xs text-ivory-2/80">{isoToJalaliDisplay(b.date)} ساعت {b.timeSlot} · متخصص: {assignedSpecialist?.name || "ثبت نشده"}</p><p className="text-xs text-champagne">{formatToman(b.totalPrice)} · بیعانه {formatToman(b.depositAmount)} · وضعیت پرداخت: {PAYMENT_STATUS_LABELS[b.paymentStatus]}</p></div><span className={cn("h-fit rounded-full border px-2 py-1 text-xs", BOOKING_STATUSES[b.status].color)}>وضعیت رزرو: {BOOKING_STATUSES[b.status].label}</span></div>
        {allowedTargets.length > 0 && <div className="mt-3 flex flex-wrap gap-1">{allowedTargets.filter((status) => status !== "completed").map((status) => <button key={status} disabled={saving === b.id} onClick={() => void updateStatus(b.id, status, b.status)} className="rounded-full border border-white/10 px-2 py-1 text-[11px] text-ivory">{BOOKING_STATUSES[status].label}</button>)}</div>}
        <div className="mt-2 flex flex-wrap gap-2"><button onClick={() => setSelected(isSel ? null : b.id)} className="rounded border border-white/10 px-2 py-1 text-xs text-ivory">جزئیات</button>{canReissueGuestLink && <button type="button" disabled={reissuingGuestLink === b.id} onClick={() => void reissueGuestPaymentLink(b.id)} className="rounded border border-champagne/40 bg-champagne/10 px-3 py-1 text-xs font-bold text-champagne disabled:opacity-50">{reissuingGuestLink === b.id ? "در حال صدور لینک…" : "صدور مجدد لینک پرداخت مهمان"}</button>}{allowedTargets.includes("completed") && <button disabled={saving === b.id} onClick={() => { if (!confirm("آیا این رزرو به تاریخچه زیبایی مشتری اضافه شود؟")) return; void updateStatus(b.id, "completed", b.status).then(async (ok) => { if (!ok) return; if (!b.customerProfileId) { alert("رزرو مهمان تکمیل شد، اما بدون حساب مشتری قابل‌اتصال، سابقه‌ای ساخته نشد."); return; } const historySaved = await addHistory({ customerId: b.customerProfileId, bookingId: b.id, categoryId: b.subCategoryId || b.categoryId, date: b.date, jalaliDate: b.jalaliDate, specialistId: b.specialistId, specialistName: assignedSpecialist?.name || "", serviceName: rowServiceName, description: `انجام ${rowServiceName}`, pricePaid: b.totalPrice, status: "completed" }); if (!historySaved) alert("وضعیت رزرو تکمیل شد، اما ثبت سابقه ناموفق بود. سابقه را جداگانه بررسی کنید."); }); }} className="rounded bg-emerald-500/20 px-2 py-1 text-xs text-emerald-300">ثبت انجام‌شده</button>}<button onClick={() => alert("رزروها از سامانه حذف نمی‌شوند.")} className="rounded bg-red-500/10 px-2 py-1 text-xs text-red-300">حذف</button></div>
        {guestLinkError?.bookingId === b.id && <p role="alert" className="mt-2 rounded bg-red-300/10 p-2 text-xs text-red-100">{guestLinkError.message}</p>}
        {guestPaymentLink?.bookingId === b.id && <div role="status" className="mt-3 rounded-xl border border-amber-300/30 bg-amber-300/10 p-3"><p className="text-xs font-bold text-amber-100">لینک جدید فعال است و لینک قبلی باطل شده است. این لینک فقط اکنون نمایش داده می‌شود؛ آن را امن برای صاحب رزرو ارسال کنید.</p><p className="mt-2 break-all rounded bg-ink/60 p-2 text-left text-xs text-ivory" dir="ltr">{guestPaymentLink.url}</p><div className="mt-2 flex flex-wrap items-center gap-3"><button type="button" onClick={() => void copyGuestPaymentLink()} className="rounded-full bg-champagne px-3 py-1.5 text-xs font-bold text-ink">{guestLinkCopied ? "کپی شد" : "کپی لینک"}</button><span className="text-[11px] text-mist">اعتبار تا {new Date(guestPaymentLink.expiresAt).toLocaleDateString("fa-IR")}</span></div></div>}
        {isSel && <div className="mt-3 grid gap-2 rounded-lg bg-ink-3 p-3 text-xs sm:grid-cols-2">
          <p className="text-ivory">مشتری: {b.customerName || "ثبت نشده"}</p><p className="text-ivory">شماره موبایل: {b.customerPhone || "ثبت نشده"}</p><p className="text-ivory">ایمیل: {b.customerEmail || "ثبت نشده"}</p>
          <p className="text-ivory">دسته‌بندی اصلی: {primaryName}</p><p className="text-ivory">زیردسته: {b.subCategoryId ? categories.find((category) => category.id === b.subCategoryId)?.nameFa || "ثبت نشده" : "ندارد"}</p><p className="text-ivory">خدمت: {rowServiceName}</p>
          <p className="text-ivory">متخصص: {assignedSpecialist?.name || "ثبت نشده"}</p><p className="text-ivory">تاریخ: {isoToJalaliDisplay(b.date)}</p><p className="text-ivory">ساعت: {b.timeSlot || "ثبت نشده"}</p><p className="text-ivory">مدت: {duration ? formatDuration(duration) : "ثبت نشده"}</p>
          <p className="text-ivory">مبلغ کل: {formatToman(b.totalPrice)}</p><p className="text-ivory">بیعانه: {formatToman(b.depositAmount)}</p><p className="text-ivory">باقی‌مانده: {formatToman(b.remainingAmount)}</p>
          <p className="text-ivory">وضعیت پرداخت: {PAYMENT_STATUS_LABELS[b.paymentStatus]}</p><p className="text-ivory">وضعیت رزرو: {BOOKING_STATUSES[b.status]?.label || "ثبت نشده"}</p>
          <p className="text-mist sm:col-span-2">یادداشت: {b.notes || "ثبت نشده"}</p><p className="text-mist sm:col-span-2">شناسه رزرو: {b.id}</p>
        </div>}
      </div>;
    })}{bookings.length === 0 && <p className="py-8 text-center text-sm text-mist">رزروی یافت نشد</p>}</div>
    {total > 50 && <div className="flex gap-2"><button disabled={page <= 1} onClick={() => setPage((value) => value - 1)} className="rounded border border-white/10 px-3 py-1 text-xs text-ivory">←</button><span className="px-2 py-1 text-xs text-mist">{page}</span><button disabled={page * 50 >= total} onClick={() => setPage((value) => value + 1)} className="rounded border border-white/10 px-3 py-1 text-xs text-ivory">→</button></div>}
  </div>;
}

function CustomersTab() {
  const { customers, history, notifications, addCustomerNote } = useData();
  const customerRows = customers.filter((customer) => customer.role === "customer");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedCustomer = customerRows.find((customer) => customer.id === selectedId);

  if (selectedCustomer) {
    return <CustomerDashboard key={selectedCustomer.id} managerCustomerId={selectedCustomer.id} onClose={() => setSelectedId(null)} />;
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-serif text-xl text-ivory">پنل کاربری مشتریان</h2>
        <p className="mt-1 text-xs text-mist">برای مشاهده داشبورد کامل مشتری، پروندهٔ او را باز کنید.</p>
      </div>
      {customerRows.length === 0 ? <p className="rounded-xl border border-dashed border-white/10 p-8 text-center text-sm text-mist">مشتری‌ای ثبت نشده است.</p> : <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {customerRows.map((customer) => {
          const historyCount = history.filter((entry) => entry.customerId === customer.id).length;
          const notificationCount = notifications.filter((item) => item.customerId === customer.id).length;
          return <article key={customer.id} className="rounded-xl border border-white/10 bg-ink-2 p-4">
            <div className="flex items-center gap-3">
              {customer.avatar ? <img src={customer.avatar} alt="" className="h-11 w-11 rounded-full object-cover" /> : <span className="flex h-11 w-11 items-center justify-center rounded-full bg-ink-3 font-bold text-champagne">{customer.fullName.slice(0, 1)}</span>}
              <div className="min-w-0"><p className="truncate font-bold text-ivory">{customer.fullName}</p><p className="truncate text-xs text-mist">{customer.phone || "شماره ثبت نشده"}</p></div>
            </div>
            <p className="mt-3 text-xs text-mist">{historyCount} تاریخچه · {notificationCount} اعلان</p>
            <button type="button" onClick={() => setSelectedId(customer.id)} className="mt-3 w-full rounded-full border border-white/10 px-3 py-2 text-xs font-bold text-ivory transition-colors hover:bg-white/5">بازکردن پنل کاربری</button>
            <button type="button" onClick={() => { const note = prompt("یادداشت:", customer.notes || ""); if (note !== null) addCustomerNote(customer.id, note); }} className="mt-2 w-full rounded-full bg-white/5 px-3 py-2 text-xs text-mist hover:text-ivory">یادداشت مدیر</button>
          </article>;
        })}
      </div>}
    </div>
  );
}

function SpecialistsTab() {
  const [specialists, setSpecialists] = useState<Specialist[]>([]);
  const [categories, setCategories] = useState<ServiceCategory[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState<any>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [scheduleFor, setScheduleFor] = useState<string | null>(null);
  const [schedules, setSchedules] = useState<Record<string, WorkingHour[]>>({});
  const [dayOffDraft, setDayOffDraft] = useState<Record<string, string>>({});
  useEffect(() => { let active = true; void Promise.all([listAdminSpecialists(), listAdminCategories()]).then(([rows, cats]) => { if (active) { setSpecialists(rows); setCategories(cats); } }).catch((error) => alert(error.message)); return () => { active = false; }; }, []);
  const allowedCategories = sortCategories(categories.filter((category) => category.isActive));
  const request = async (path: string, method: string, body?: unknown) => adminAuthRequest<any>(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const saveNew = async () => {
    try {
      const row = await request("/api/admin/specialists", "POST", { name: form.name || "", nameEn: form.nameEn || null, role: form.role || "", bio: form.bio || "", image: form.image || "", phone: form.phone || null, capacityPerSlot: Number(form.capacityPerSlot) || 1, categoryIds: form.categoryIds || [] });
      setSpecialists((prev) => [...prev, fromApiSpecialist(row)]); setShowAdd(false); setForm({});
    } catch (error) { alert(error instanceof Error ? error.message : "درخواست انجام نشد."); }
  };
  const saveProfile = async (id: string, patch: Record<string, unknown>) => {
    try { const row = await request(`/api/admin/specialists/${encodeURIComponent(id)}`, "PATCH", patch); const mapped = fromApiSpecialist(row); setSpecialists((prev) => prev.map((item) => item.id === id ? mapped : item)); return true; }
    catch (error) { alert(error instanceof Error ? error.message : "درخواست انجام نشد."); return false; }
  };
  const defaultWeek = (): WorkingHour[] => Array.from({ length: 7 }, (_, dayOfWeek) => ({ dayOfWeek, isWorking: false, start: "09:00", end: "17:00", breaks: [] }));
  const showScheduleEditor = (sp: Specialist) => {
    const current = [...sp.workingHours];
    setSchedules((prev) => ({ ...prev, [sp.id]: Array.from({ length: 7 }, (_, day) => current.find((item) => item.dayOfWeek === day) || defaultWeek()[day]) }));
    setScheduleFor(scheduleFor === sp.id ? null : sp.id);
  };
  const saveSchedule = async (sp: Specialist) => {
    const hours = schedules[sp.id] || defaultWeek();
    try { const row = await request(`/api/admin/specialists/${encodeURIComponent(sp.id)}/working-hours`, "PUT", { workingHours: toApiHours(hours) }); setSpecialists((prev) => prev.map((item) => item.id === sp.id ? fromApiSpecialist(row) : item)); setScheduleFor(null); }
    catch (error) { alert(error instanceof Error ? error.message : "درخواست انجام نشد."); }
  };
  const addDayOff = async (sp: Specialist) => {
    const date = dayOffDraft[sp.id]; if (!date) return;
    try { const dates = await request(`/api/admin/specialists/${encodeURIComponent(sp.id)}/days-off`, "POST", { date }); setSpecialists((prev) => prev.map((item) => item.id === sp.id ? { ...item, daysOff: dates } : item)); setDayOffDraft((prev) => ({ ...prev, [sp.id]: "" })); }
    catch (error) { alert(error instanceof Error ? error.message : "درخواست انجام نشد."); }
  };
  const removeDayOff = async (sp: Specialist, date: string) => {
    try { const dates = await request(`/api/admin/specialists/${encodeURIComponent(sp.id)}/days-off/${encodeURIComponent(date)}`, "DELETE"); setSpecialists((prev) => prev.map((item) => item.id === sp.id ? { ...item, daysOff: dates } : item)); }
    catch (error) { alert(error instanceof Error ? error.message : "درخواست انجام نشد."); }
  };
  return (
    <div className="space-y-4">
      <div className="flex justify-between"><h2 className="font-serif text-xl text-ivory">متخصصان</h2><button onClick={() => setShowAdd(true)} className="rounded-full bg-champagne px-4 py-2 text-xs font-bold text-ink">+ متخصص</button></div>
      {showAdd && <div className="rounded-xl border border-champagne/20 bg-champagne/5 p-4"><div className="grid gap-2 md:grid-cols-2">
        <input placeholder="نام" value={form.name || ""} onChange={(e) => setForm({ ...form, name: e.target.value })} className="rounded bg-ink-3 p-2 text-sm text-ivory" />
        <input placeholder="نام انگلیسی" value={form.nameEn || ""} onChange={(e) => setForm({ ...form, nameEn: e.target.value })} className="rounded bg-ink-3 p-2 text-sm text-ivory" />
        <input placeholder="نقش" value={form.role || ""} onChange={(e) => setForm({ ...form, role: e.target.value })} className="rounded bg-ink-3 p-2 text-sm text-ivory" />
        <input placeholder="تلفن" value={form.phone || ""} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="rounded bg-ink-3 p-2 text-sm text-ivory" />
        <input placeholder="تصویر URL" value={form.image || ""} onChange={(e) => setForm({ ...form, image: e.target.value, imageMediaId: null })} className="rounded bg-ink-3 p-2 text-sm text-ivory" />
        <input placeholder="ظرفیت رزرو هم‌زمان" type="number" min={1} max={50} value={form.capacityPerSlot ?? 1} onChange={(e) => setForm({ ...form, capacityPerSlot: Number(e.target.value) })} className="rounded bg-ink-3 p-2 text-sm text-ivory" />
        <input placeholder="بیو" value={form.bio || ""} onChange={(e) => setForm({ ...form, bio: e.target.value })} className="rounded bg-ink-3 p-2 md:col-span-2 text-sm text-ivory" />
      </div><div className="mt-2"><p className="text-xs text-mist">دسته‌های قابل ارائه (دسته یا زیردسته):</p><div className="mt-1 flex flex-wrap gap-1">{allowedCategories.map((c) => <label key={c.id} className="flex items-center gap-1 rounded bg-ink-3 px-2 py-1 text-xs text-ivory"><input type="checkbox" checked={form.categoryIds?.includes(c.id) || false} onChange={(e) => { const arr = form.categoryIds || []; setForm({ ...form, categoryIds: e.target.checked ? [...arr, c.id] : arr.filter((x: string) => x !== c.id) }); }} />{c.parentId ? `↳ ${c.nameFa}` : c.nameFa}</label>)}</div></div>
      <div className="mt-3 flex gap-2"><button onClick={() => void saveNew()} className="rounded bg-champagne px-4 py-1 text-xs font-bold text-ink">ذخیره</button><button onClick={() => setShowAdd(false)} className="rounded border border-white/10 px-4 py-1 text-xs text-ivory">انصراف</button></div></div>}
      <div className="grid gap-3 md:grid-cols-2">{specialists.map((sp) => <div key={sp.id} className="rounded-xl border border-white/10 bg-ink-2 p-3">
        {editing === sp.id ? <div className="grid gap-2">
          <input value={form.name || ""} onChange={(e) => setForm({ ...form, name: e.target.value })} className="rounded bg-ink-3 p-2 text-sm text-ivory" placeholder="نام" />
          <input value={form.nameEn || ""} onChange={(e) => setForm({ ...form, nameEn: e.target.value })} className="rounded bg-ink-3 p-2 text-sm text-ivory" placeholder="نام انگلیسی" />
          <input value={form.role || ""} onChange={(e) => setForm({ ...form, role: e.target.value })} className="rounded bg-ink-3 p-2 text-sm text-ivory" placeholder="نقش" />
          <input value={form.bio || ""} onChange={(e) => setForm({ ...form, bio: e.target.value })} className="rounded bg-ink-3 p-2 text-sm text-ivory" placeholder="بیو" />
          <input value={form.image || ""} onChange={(e) => setForm({ ...form, image: e.target.value, imageMediaId: null })} className="rounded bg-ink-3 p-2 text-sm text-ivory" placeholder="تصویر URL" />
          <input value={form.phone || ""} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="rounded bg-ink-3 p-2 text-sm text-ivory" placeholder="تلفن" />
          <input value={form.capacityPerSlot ?? 1} onChange={(e) => setForm({ ...form, capacityPerSlot: Number(e.target.value) })} className="rounded bg-ink-3 p-2 text-sm text-ivory" placeholder="ظرفیت" type="number" min={1} max={50} />
          <div className="flex flex-wrap gap-1">{allowedCategories.map((category) => <label key={category.id} className="flex items-center gap-1 rounded bg-ink-3 px-2 py-1 text-xs text-ivory"><input type="checkbox" checked={(form.categoryIds || []).includes(category.id)} onChange={(e) => { const activeIds = new Set(allowedCategories.map((item) => item.id)); const ids = (form.categoryIds || []).filter((id: string) => activeIds.has(id)); setForm({ ...form, categoryIds: e.target.checked ? [...ids, category.id] : ids.filter((id: string) => id !== category.id) }); }} />{category.parentId ? `↳ ${category.nameFa}` : category.nameFa}</label>)}</div>
          <div className="flex gap-2"><button onClick={async () => { const patch: Record<string, unknown> = { name: form.name, nameEn: form.nameEn || null, role: form.role, bio: form.bio, image: form.image, phone: form.phone || null, capacityPerSlot: Number(form.capacityPerSlot) }; if (JSON.stringify(form.categoryIds || []) !== JSON.stringify(sp.categoryIds || [])) patch.categoryIds = (form.categoryIds || []).filter((id: string) => allowedCategories.some((category) => category.id === id)); if (await saveProfile(sp.id, patch)) setEditing(null); }} className="rounded bg-champagne px-3 py-1 text-xs font-bold text-ink">ذخیره</button><button onClick={() => setEditing(null)} className="rounded border border-white/10 px-3 py-1 text-xs text-ivory">انصراف</button></div>
        </div> : <><div className="flex gap-3"><img src={sp.image} alt={sp.name} className="h-14 w-14 rounded-lg object-cover" /><div className="flex-1"><p className="font-bold text-ivory">{sp.name}</p><p className="text-xs text-champagne">{sp.role}</p><p className="text-xs text-ivory-2/80">{sp.bio}</p><p className="text-xs text-mist">ظرفیت: {sp.capacityPerSlot} · {sp.isActive ? "فعال" : "غیرفعال"}</p></div></div>
          <div className="mt-2 flex gap-1"><button onClick={() => { setForm({ ...sp, categoryIds: [...sp.categoryIds] }); setEditing(sp.id); }} className="rounded border border-white/10 px-2 py-1 text-xs text-ivory">ویرایش</button><button onClick={() => { if (confirm("آیا متخصص غیرفعال شود؟")) void saveProfile(sp.id, { isActive: false }); }} className="rounded bg-red-500/10 px-2 py-1 text-xs text-red-300">حذف</button><button onClick={() => void saveProfile(sp.id, { isActive: !sp.isActive })} className="rounded border border-white/10 px-2 py-1 text-xs text-ivory">{sp.isActive ? "غیرفعال" : "فعال"}</button><button onClick={() => showScheduleEditor(sp)} className="rounded border border-white/10 px-2 py-1 text-xs text-ivory">ساعات کاری</button></div>
          {scheduleFor === sp.id && <div className="mt-3 grid gap-2 border-t border-white/5 pt-3">{(schedules[sp.id] || defaultWeek()).map((day, index) => <div key={day.dayOfWeek} className="grid grid-cols-2 gap-2 rounded bg-ink-3 p-2 text-xs md:grid-cols-4"><label className="flex items-center gap-1 text-ivory"><input type="checkbox" checked={day.isWorking} onChange={(e) => setSchedules((prev) => ({ ...prev, [sp.id]: (prev[sp.id] || defaultWeek()).map((item, i) => i === index ? { ...item, isWorking: e.target.checked } : item) }))} />{day.dayOfWeek}</label><input type="time" value={day.start} onChange={(e) => setSchedules((prev) => ({ ...prev, [sp.id]: (prev[sp.id] || defaultWeek()).map((item, i) => i === index ? { ...item, start: e.target.value } : item) }))} className="rounded bg-ink p-1 text-ivory"/><input type="time" value={day.end} onChange={(e) => setSchedules((prev) => ({ ...prev, [sp.id]: (prev[sp.id] || defaultWeek()).map((item, i) => i === index ? { ...item, end: e.target.value } : item) }))} className="rounded bg-ink p-1 text-ivory"/><input placeholder="استراحت: 12:00-12:30, ..." value={(day.breaks || []).map((item) => `${item.start}-${item.end}`).join(", ")} onChange={(e) => { const breaks = e.target.value.split(",").map((value) => value.trim()).filter(Boolean).map((value) => { const [start, end] = value.split("-"); return { start, end }; }); setSchedules((prev) => ({ ...prev, [sp.id]: (prev[sp.id] || defaultWeek()).map((item, i) => i === index ? { ...item, breaks } : item) })); }} className="rounded bg-ink p-1 text-ivory"/></div>)}<button onClick={() => void saveSchedule(sp)} className="rounded bg-champagne px-3 py-1 text-xs font-bold text-ink">ذخیره</button></div>}
          <div className="mt-3 border-t border-white/5 pt-2"><div className="flex flex-wrap items-center gap-2"><JalaliDatePicker value={dayOffDraft[sp.id] || null} onChange={(date) => setDayOffDraft((prev) => ({ ...prev, [sp.id]: date }))} allowPast allowFridays className="rounded bg-ink-3 p-1 text-xs text-ivory"/><button onClick={() => void addDayOff(sp)} className="rounded border border-white/10 px-2 py-1 text-xs text-ivory">افزودن تعطیلی</button></div>{(sp.daysOff || []).map((date) => <button key={date} onClick={() => void removeDayOff(sp, date)} className="mr-1 mt-1 rounded bg-ink-3 px-2 py-1 text-xs text-ivory">{isoToJalaliDisplay(date)} ×</button>)}</div>
        </>}
      </div>)}</div>
    </div>
  );
}

function MediaTab() {
  const { media, addMedia, deleteMedia, updateMedia } = useData();
  const [url, setUrl] = useState("");
  const [alt, setAlt] = useState("");
  const [preview, setPreview] = useState<string | null>(null);

  const handleUpload = async () => {
    const match = /^data:([^;,]+);base64,([A-Za-z0-9+/]+={0,2})$/.exec(url);
    if (!match) { alert("برای انتقال واقعی به فضای پایدار، ابتدا یک فایل محلی انتخاب کنید؛ URL به‌تنهایی آپلود نیست."); return; }
    const mimeType = match[1].toLowerCase();
    const extension = ({ "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/avif": "avif" } as Record<string, string>)[mimeType];
    if (!extension) { alert("نوع فایل انتخاب‌شده پشتیبانی نمی‌شود."); return; }
    const saved = await addMedia({ url, filename: `image-${Date.now()}.${extension}`, altText: alt || "تصویر", mimeType, isPublic: true, usedIn: [] });
    if (saved) { setUrl(""); setAlt(""); setPreview(null); }
  };

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      setUrl(result);
      setPreview(result);
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="space-y-4">
      <h2 className="font-serif text-xl text-ivory">کتابخانه رسانه</h2>
      <MediaRecoveryPanel />
      <div className="rounded-xl border border-white/10 bg-ink-2 p-4">
        <h4 className="text-sm font-bold text-ivory">آپلود تصویر</h4>
        <div className="mt-3 grid gap-2 md:grid-cols-3">
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="URL تصویر یا انتخاب فایل" className="rounded bg-ink-3 p-2 text-sm text-ivory" />
          <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={handleFile} className="rounded bg-ink-3 p-2 text-xs text-ivory" />
          <input value={alt} onChange={(e) => setAlt(e.target.value)} placeholder="متن جایگزین (Alt)" className="rounded bg-ink-3 p-2 text-sm text-ivory" />
        </div>
        <p className="mt-2 text-xs text-mist">فرمت‌های مجاز: JPG, PNG, WebP, AVIF — کیفیت اصلی حفظ می‌شود.</p>
        {preview && <img src={preview} alt="preview" className="mt-3 h-24 w-24 rounded object-cover" />}
        <button onClick={handleUpload} className="mt-3 rounded-full bg-champagne px-4 py-2 text-xs font-bold text-ink">افزودن به کتابخانه</button>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {media.map((m) => (
          <div key={m.id} className="rounded-xl border border-white/10 bg-ink-2 p-2">
            {m.mimeType?.startsWith("video/") ? (
              <video
                src={m.url}
                controls
                playsInline
                preload="metadata"
                aria-label={`پیش‌نمایش ویدیو: ${m.filename}`}
                className="aspect-square w-full rounded-lg bg-ink object-contain"
              />
            ) : (
              <img src={m.url} alt={m.altText} className="aspect-square w-full rounded-lg object-cover" loading="lazy" />
            )}
            <p className="mt-2 truncate text-xs text-ivory">{m.filename}</p>
            <p className="text-[11px] text-mist">{m.altText}</p>
            <div className="mt-2 flex gap-1">
              <button onClick={() => {
                const newAlt = prompt("Alt جدید:", m.altText);
                if (newAlt !== null) updateMedia(m.id, { altText: newAlt });
              }} className="rounded border border-white/10 px-2 py-1 text-[11px] text-ivory">ویرایش Alt</button>
              <button onClick={() => { if (confirm(m.isPublic ? "رسانه خصوصی شود؟ اگر در محتوای عمومی استفاده شده باشد سرور رد می‌کند." : "رسانه عمومی شود؟ سابقه مشتری هرگز عمومی نمی‌شود.")) void updateMedia(m.id, { isPublic: !m.isPublic }).then((ok) => { if (!ok) alert("تغییر دسترسی ممکن نشد؛ وابستگی و سیاست محرمانگی بررسی شود."); }); }} className="rounded border border-white/10 px-2 py-1 text-[11px] text-ivory">{m.isPublic ? "عمومی" : "خصوصی"}</button>
              <button onClick={() => deleteMedia(m.id)} className="rounded bg-red-500/10 px-2 py-1 text-[11px] text-red-300">حذف</button>
            </div>
            <p className="mt-1 text-[11px] text-mist">استفاده: {m.usedIn.join(", ") || "—"}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function CmsTab() {
  const { sections, updateSection, addSection, deleteSection, reorderSections, settings, updateSettings, media } = useData();
  const [showPreview, setShowPreview] = useState(false);
  const sorted = [...sections].sort((a, b) => a.order - b.order);
  return (
    <div className="space-y-6">
      <div className="flex justify-between">
        <h2 className="font-serif text-xl text-ivory">مدیریت محتوای صفحات (CMS)</h2>
        <button onClick={() => setShowPreview(!showPreview)} className="rounded-full border border-white/10 px-4 py-2 text-xs text-ivory">{showPreview ? "بستن پیش‌نمایش" : "پیش‌نمایش"}</button>
      </div>

      {showPreview && (
        <div className="rounded-xl border border-champagne/20 bg-ink-2 p-4">
          <p className="text-xs text-champagne">پیش‌نمایش:</p>
          <div className="mt-2 space-y-2">
            {sorted.filter((s) => s.isActive).map((s) => (
              <div key={s.id} className="rounded bg-ink-3 p-3">
                <p className="text-sm font-bold text-ivory">{s.titleFa}</p>
                <p className="text-xs text-mist">{s.subtitle}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-xl border border-white/10 bg-ink-2 p-4">
        <h4 className="font-bold text-ivory">ترتیب نمایش سکشن‌ها (Drag با دکمه‌های ↑↓)</h4>
        <div className="mt-3 grid gap-2">
          {sorted.map((s) => (
            <div key={s.id} className="flex items-center justify-between rounded-lg bg-ink-3 p-2">
              <div>
                <p className="text-sm font-bold text-ivory">{s.order}. {s.titleFa} <span className="text-xs text-mist">({s.key})</span></p>
                <p className="text-xs text-mist">{s.mode === "both" ? "هر دو حالت" : s.mode === "cinematic" ? "سینمایی" : "معمولی"} · {s.isActive ? "فعال" : "غیرفعال"}</p>
              </div>
              <div className="flex gap-1">
                <button onClick={() => {
                  const idx = sorted.findIndex((x) => x.id === s.id);
                  if (idx > 0) {
                    const newOrder = [...sorted];
                    [newOrder[idx - 1], newOrder[idx]] = [newOrder[idx], newOrder[idx - 1]];
                    reorderSections(newOrder.map((x) => x.id));
                  }
                }} className="rounded border border-white/10 px-2 py-1 text-xs text-ivory">↑</button>
                <button onClick={() => {
                  const idx = sorted.findIndex((x) => x.id === s.id);
                  if (idx < sorted.length - 1) {
                    const newOrder = [...sorted];
                    [newOrder[idx], newOrder[idx + 1]] = [newOrder[idx + 1], newOrder[idx]];
                    reorderSections(newOrder.map((x) => x.id));
                  }
                }} className="rounded border border-white/10 px-2 py-1 text-xs text-ivory">↓</button>
                <button onClick={() => updateSection(s.id, { isActive: !s.isActive })} className="rounded border border-white/10 px-2 py-1 text-xs text-ivory">{s.isActive ? "غیرفعال" : "فعال"}</button>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="grid gap-3">
        {sorted.map((s) => (
          <SectionEditor key={s.id} section={s} media={media} onUpdate={updateSection} onDelete={deleteSection} />
        ))}
        <button onClick={() => addSection({ key: `sec_${Date.now()}`, titleFa: "سکشن جدید", order: sections.length + 1 })} className="rounded-xl border border-dashed border-white/10 p-4 text-xs text-ivory hover:bg-white/5">+ افزودن سکشن</button>
      </div>

      <div className="rounded-xl border border-white/10 bg-ink-2 p-4">
        <h4 className="font-bold text-ivory">فوتر و اطلاعات تماس</h4>
        <div className="mt-3 grid gap-2 md:grid-cols-2">
          <input value={settings.brandName} onChange={(e) => updateSettings({ brandName: e.target.value })} placeholder="نام برند" className="rounded bg-ink-3 p-2 text-sm text-ivory" />
          <input value={settings.location} onChange={(e) => updateSettings({ location: e.target.value })} className="rounded bg-ink-3 p-2 text-sm text-ivory" placeholder="آدرس" />
          <input value={settings.whatsapp} onChange={(e) => updateSettings({ whatsapp: e.target.value })} className="rounded bg-ink-3 p-2 text-sm text-ivory" placeholder="واتساپ" />
          <input value={settings.mapsQuery} onChange={(e) => updateSettings({ mapsQuery: e.target.value })} className="rounded bg-ink-3 p-2 text-sm text-ivory" placeholder="نقشه" />
        </div>
        <h4 className="mt-4 font-bold text-ivory">شبکه‌های اجتماعی</h4>
        {settings.socialLinks.map((link, idx) => (
          <div key={idx} className="mt-2 flex gap-2">
            <input value={link.platform} onChange={(e) => {
              const arr = [...settings.socialLinks];
              arr[idx] = { ...arr[idx], platform: e.target.value };
              updateSettings({ socialLinks: arr });
            }} className="flex-1 rounded bg-ink-3 p-2 text-sm text-ivory" placeholder="پلتفرم" />
            <input value={link.url} onChange={(e) => {
              const arr = [...settings.socialLinks];
              arr[idx] = { ...arr[idx], url: e.target.value };
              updateSettings({ socialLinks: arr });
            }} className="flex-[2] rounded bg-ink-3 p-2 text-sm text-ivory" placeholder="لینک" />
            <button onClick={() => updateSettings({ socialLinks: settings.socialLinks.filter((_, i) => i !== idx) })} className="rounded bg-red-500/10 px-2 py-1 text-xs text-red-300">حذف</button>
          </div>
        ))}
        <button onClick={() => updateSettings({ socialLinks: [...settings.socialLinks, { platform: "instagram", url: "", icon: "instagram" }] })} className="mt-2 rounded border border-white/10 px-3 py-1 text-xs text-ivory">+ شبکه</button>
      </div>
    </div>
  );
}

function SectionEditor({ section, media, onUpdate, onDelete }: { section: any; media: any[]; onUpdate: any; onDelete: any }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-xl border border-white/10 bg-ink-2 p-3">
      <div className="flex justify-between">
        <p className="text-sm font-bold text-ivory">{section.titleFa}</p>
        <div className="flex gap-1">
          <button onClick={() => setOpen(!open)} className="rounded border border-white/10 px-2 py-1 text-xs text-ivory">{open ? "بستن" : "ویرایش"}</button>
          <button onClick={() => onDelete(section.id)} className="rounded bg-red-500/10 px-2 py-1 text-xs text-red-300">حذف</button>
        </div>
      </div>
      {open && (
        <div className="mt-3 grid gap-2 md:grid-cols-2">
          <input value={section.titleFa} onChange={(e) => onUpdate(section.id, { titleFa: e.target.value })} placeholder="عنوان فارسی" className="rounded bg-ink-3 p-2 text-sm text-ivory" />
          <input value={section.titleEn || ""} onChange={(e) => onUpdate(section.id, { titleEn: e.target.value })} placeholder="Title EN" className="rounded bg-ink-3 p-2 text-sm text-ivory" />
          <input value={section.subtitle || ""} onChange={(e) => onUpdate(section.id, { subtitle: e.target.value })} placeholder="زیرعنوان" className="rounded bg-ink-3 p-2 text-sm text-ivory" />
          <input value={section.description || ""} onChange={(e) => onUpdate(section.id, { description: e.target.value })} placeholder="توضیح" className="rounded bg-ink-3 p-2 text-sm text-ivory" />
          <input value={section.image || ""} onChange={(e) => onUpdate(section.id, { image: e.target.value })} placeholder="تصویر URL" className="rounded bg-ink-3 p-2 text-sm text-ivory" />
          <select value={section.mode} onChange={(e) => onUpdate(section.id, { mode: e.target.value })} className="rounded bg-ink-3 p-2 text-sm text-ivory">
            <option value="both">هر دو حالت</option>
            <option value="cinematic">فقط سینمایی</option>
            <option value="standard">فقط معمولی</option>
          </select>
          <input value={section.buttonText || ""} onChange={(e) => onUpdate(section.id, { buttonText: e.target.value })} placeholder="متن دکمه" className="rounded bg-ink-3 p-2 text-sm text-ivory" />
          <input value={section.buttonLink || ""} onChange={(e) => onUpdate(section.id, { buttonLink: e.target.value })} placeholder="لینک دکمه" className="rounded bg-ink-3 p-2 text-sm text-ivory" />
          <div className="md:col-span-2">
            <p className="text-xs text-mist">انتخاب از کتابخانه رسانه:</p>
            <div className="mt-1 flex gap-1 overflow-x-auto">
              {media.filter((item) => item.isPublic).slice(0, 8).map((m) => (
                <img key={m.id} src={m.url} alt={m.altText} onClick={() => onUpdate(section.id, { image: m.url, imageMediaId: m.id })} className="h-12 w-12 cursor-pointer rounded object-cover hover:ring-2 hover:ring-champagne" />
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function FinanceTab() {
  const [report, setReport] = useState<{ revenueToman: number; depositsToman: number; cancelledBookings: number; revenueByService: { categoryId: string; name: string; revenueToman: number }[]; recentPayments: { id: string; customerName: string; date: string; totalPriceToman: number; paymentStatus: string }[] } | null>(null);
  const [card, setCard] = useState<{ accountName: string; cardNumber: string; bankName: string; isActive: boolean } | null>(null);
  const [paymentQueue, setPaymentQueue] = useState<any[]>([]);
  const [paymentHistory, setPaymentHistory] = useState<any[]>([]);
  const [paymentQueueError, setPaymentQueueError] = useState<string | null>(null);
  const [cardSaving, setCardSaving] = useState(false);
  const reloadPaymentQueue = () => Promise.all([adminAuthRequest<any[]>("/api/admin/payment-submissions?status=pending"), adminAuthRequest<any[]>("/api/admin/payment-submissions")]).then(([queue, history]) => { setPaymentQueue(queue); setPaymentHistory(history); }).catch((error) => setPaymentQueueError(error instanceof Error ? error.message : "دریافت رسیدها انجام نشد."));
  useEffect(() => { let active = true; void adminAuthRequest<typeof report>("/api/admin/finance").then((data) => { if (active) setReport(data); }).catch((error) => alert(error instanceof Error ? error.message : "درخواست انجام نشد.")); void Promise.all([adminAuthRequest<NonNullable<typeof card>>("/api/admin/payment-card"), adminAuthRequest<any[]>("/api/admin/payment-submissions?status=pending"), adminAuthRequest<any[]>("/api/admin/payment-submissions")]).then(([settings, queue, history]) => { if (active) { setCard(settings); setPaymentQueue(queue); setPaymentHistory(history); } }).catch((error) => { if (active) setPaymentQueueError(error instanceof Error ? error.message : "دریافت رسیدها انجام نشد."); }); return () => { active = false; }; }, []);
  const savePaymentCard = async () => {
    if (!card || cardSaving) return;

    setCardSaving(true);
    setPaymentQueueError(null);

    try {
      const payload = {
        accountName: card.accountName,
        cardNumber: card.cardNumber,
        bankName: card.bankName,
        isActive: card.isActive,
      };

      setCard(await adminAuthRequest("/api/admin/payment-card", {
        method: "PUT",
        body: JSON.stringify(payload),
      }));
    } catch (error) {
      setPaymentQueueError(
        error instanceof Error ? error.message : "ذخیره اطلاعات کارت انجام نشد."
      );
    } finally {
      setCardSaving(false);
    }
  };  const reviewPayment = async (id: string, decision: "approved" | "rejected") => { const reason = prompt(decision === "rejected" ? "دلیل رد رسید (الزامی):" : "یادداشت بررسی (اختیاری):"); if (reason === null) return; setPaymentQueueError(null); try { await adminAuthRequest(`/api/admin/payment-submissions/${encodeURIComponent(id)}/review`, { method: "POST", body: JSON.stringify({ decision, reason }) }); await reloadPaymentQueue(); } catch (error) { setPaymentQueueError(error instanceof Error ? error.message : "بررسی رسید انجام نشد."); } };
  const revenueByService = report?.revenueByService || [];
  const totalRevenue = report?.revenueToman ?? 0;
  const totalDeposits = report?.depositsToman ?? 0;
  const cancelled = report?.cancelledBookings ?? 0;

  return (
    <div className="space-y-6">
      <h2 className="font-serif text-xl text-ivory">گزارش مالی</h2>
      <section className="rounded-xl border border-champagne/20 bg-ink-2 p-4">
        <h3 className="font-bold text-ivory">کارت مقصد کارت‌به‌کارت</h3><p className="mt-1 text-xs leading-6 text-mist">اطلاعات واقعی مقصد را وارد کنید؛ تا زمان فعال‌سازی دستی در اختیار مشتری قرار نمی‌گیرد.</p>
        {card && <><div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="text-xs text-mist">نام صاحب کارت<input value={card.accountName} onChange={(event) => setCard({ ...card, accountName: event.target.value })} maxLength={120} className="mt-1 w-full rounded bg-ink-3 p-2 text-sm text-ivory" /></label><label className="text-xs text-mist">نام بانک<input value={card.bankName} onChange={(event) => setCard({ ...card, bankName: event.target.value })} maxLength={80} className="mt-1 w-full rounded bg-ink-3 p-2 text-sm text-ivory" /></label><label className="text-xs text-mist sm:col-span-2">شماره کارت ۱۶ رقمی<input inputMode="numeric" dir="ltr" value={card.cardNumber} onChange={(event) => setCard({ ...card, cardNumber: event.target.value })} maxLength={32} className="mt-1 w-full rounded bg-ink-3 p-2 text-sm text-ivory" /></label></div><label className="mt-3 flex items-center gap-2 text-sm text-ivory"><input type="checkbox" checked={card.isActive} onChange={(event) => setCard({ ...card, isActive: event.target.checked })} /> فعال‌سازی نمایش به مشتری</label><button type="button" disabled={cardSaving} onClick={() => void savePaymentCard()} className="mt-3 rounded-full bg-champagne px-4 py-2 text-xs font-bold text-ink disabled:opacity-50">{cardSaving ? "در حال ذخیره…" : "ذخیره اطلاعات کارت"}</button></>}
        {paymentQueueError && <p role="alert" className="mt-3 text-xs text-red-200">{paymentQueueError}</p>}
      </section>
      <section className="rounded-xl border border-white/10 bg-ink-2 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold text-ivory">رسیدهای در انتظار بررسی ({paymentQueue.length})</h3><button type="button" onClick={() => void reloadPaymentQueue()} className="text-xs text-champagne underline">تازه‌سازی</button></div>
        {paymentQueue.length === 0 ? <p className="mt-3 text-xs text-mist">رسید در صف بررسی نیست.</p> : <div className="mt-3 grid gap-3">{paymentQueue.map((attempt) => <article key={attempt.id} className="grid gap-3 rounded-xl bg-ink-3 p-3 sm:grid-cols-[1fr_auto] sm:items-center"><div><p className="text-sm font-bold text-ivory">{attempt.booking?.customerName || "مشتری"} · {attempt.booking?.customerPhone || ""}</p><p className="mt-1 text-xs text-mist">رزرو {attempt.booking?.jalaliDate} · {attempt.booking?.timeSlot} · وضعیت رزرو: {BOOKING_STATUSES[attempt.booking?.status as keyof typeof BOOKING_STATUSES]?.label || "نامشخص"} · بیعانه {formatToman(attempt.depositAmountToman)}</p><p className="mt-1 text-[11px] text-mist">ارسال: {new Date(attempt.submittedAt).toLocaleString("fa-IR")}</p><a href={`/api/admin/payment-submissions/${encodeURIComponent(attempt.id)}/receipt`} target="_blank" rel="noreferrer" className="mt-2 inline-block text-xs text-champagne underline">مشاهده رسید خصوصی</a></div><div className="flex flex-wrap gap-2"><button type="button" disabled={!(["pending", "awaiting_payment", "confirmed"].includes(attempt.booking?.status))} title={!(["pending", "awaiting_payment", "confirmed"].includes(attempt.booking?.status)) ? "وضعیت رزرو برای تأیید بیعانه مجاز نیست" : undefined} onClick={() => void reviewPayment(attempt.id, "approved")} className="rounded-full bg-emerald-300/15 px-4 py-2 text-xs font-bold text-emerald-200 disabled:cursor-not-allowed disabled:opacity-40">تأیید بیعانه</button><button type="button" onClick={() => void reviewPayment(attempt.id, "rejected")} className="rounded-full bg-red-300/10 px-4 py-2 text-xs font-bold text-red-200">رد با ذکر دلیل</button></div></article>)}</div>}
      </section>
      <section className="rounded-xl border border-white/10 bg-ink-2 p-4"><h3 className="font-bold text-ivory">سوابق رسیدها و تلاش‌های قبلی</h3><div className="mt-3 max-h-80 space-y-2 overflow-y-auto">{paymentHistory.map((attempt) => <div key={attempt.id} className="rounded-lg bg-ink-3 p-3 text-xs"><div className="flex flex-wrap justify-between gap-2"><span className="text-ivory">{attempt.booking?.customerName || "مشتری"} · {attempt.booking?.jalaliDate} · رزرو: {BOOKING_STATUSES[attempt.booking?.status as keyof typeof BOOKING_STATUSES]?.label || "نامشخص"} · {formatToman(attempt.depositAmountToman)}</span><span className={attempt.status === "approved" ? "text-emerald-200" : attempt.status === "rejected" ? "text-red-200" : "text-amber-200"}>{attempt.status === "approved" ? "تأییدشده" : attempt.status === "rejected" ? "ردشده" : "در انتظار"}</span></div>{attempt.reviewReason && <p className="mt-1 leading-5 text-mist">دلیل/یادداشت: {attempt.reviewReason}</p>}<div className="mt-1 flex justify-between text-[11px] text-mist"><span>ارسال: {new Date(attempt.submittedAt).toLocaleString("fa-IR")}{attempt.reviewedAt ? ` · بررسی: ${new Date(attempt.reviewedAt).toLocaleString("fa-IR")}` : ""}</span><a href={`/api/admin/payment-submissions/${encodeURIComponent(attempt.id)}/receipt`} target="_blank" rel="noreferrer" className="text-champagne underline">رسید خصوصی</a></div></div>)}</div></section>
      <div className="grid gap-3 md:grid-cols-3">
        <div className="rounded-xl bg-ink-2 p-4"><p className="text-xs text-mist">درآمد تأییدشده</p><p className="mt-2 text-lg font-bold text-champagne">{formatToman(totalRevenue)}</p></div>
        <div className="rounded-xl bg-ink-2 p-4"><p className="text-xs text-mist">مجموع بیعانه</p><p className="mt-2 text-lg font-bold text-ivory">{formatToman(totalDeposits)}</p></div>
        <div className="rounded-xl bg-ink-2 p-4"><p className="text-xs text-mist">رزروهای لغوشده</p><p className="mt-2 text-lg font-bold text-red-300">{cancelled}</p></div>
      </div>
      <div className="rounded-xl bg-ink-2 p-4">
        <h4 className="font-bold text-ivory">پرفروش‌ترین دسته‌ها</h4>
        {report && revenueByService.length === 0 ? <p className="mt-2 text-xs text-mist">داده‌ای موجود نیست</p> : (
          <ul className="mt-3 space-y-2">
            {revenueByService.map((item) => <li key={item.categoryId} className="flex flex-wrap justify-between gap-2 rounded bg-ink-3 p-2 text-xs"><span className="min-w-0 break-words text-ivory">{item.name}</span><span className="text-champagne">{formatToman(item.revenueToman)}</span></li>)}
          </ul>
        )}
      </div>
      <div className="rounded-xl bg-ink-2 p-4">
        <h4 className="font-bold text-ivory">سوابق پرداخت</h4>
        <div className="mt-3 max-h-64 overflow-y-auto">
          {(report?.recentPayments || []).map((payment) => (
            <div key={payment.id} className="flex flex-wrap justify-between gap-2 border-b border-white/5 py-2 text-xs">
              <span className="min-w-0 break-words text-ivory">{payment.customerName} · {isoToJalaliDisplay(payment.date)}</span>
              <span className="text-champagne">{formatToman(payment.totalPriceToman)} ({payment.paymentStatus})</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function SettingsTab() {
  const { settings, updateSettings } = useData();
  const [deposit, setDeposit] = useState<{ enabled: boolean; type: "fixed" | "percent"; value: number } | null>(null);
  const [holidays, setHolidays] = useState<{ date: string; label: string | null }[]>([]);
  const [holidayDate, setHolidayDate] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => { let active = true; void Promise.all([adminAuthRequest<{ enabled: boolean; type: "fixed" | "percent"; value: number }>("/api/admin/booking-settings"), listGlobalHolidays()]).then(([current, dates]) => { if (active) { setDeposit(current); setHolidays(dates); } }).catch((error) => alert(error.message)); return () => { active = false; }; }, []);
  const addHoliday = async () => {
    if (!holidayDate) return;
    try { const added = await adminAuthRequest<{ date: string; label: string | null }>("/api/admin/holidays", { method: "POST", body: JSON.stringify({ date: holidayDate }) }); setHolidays((prev) => [...prev, added].sort((a, b) => a.date.localeCompare(b.date))); setHolidayDate(""); }
    catch (error) { alert(error instanceof Error ? error.message : "درخواست انجام نشد."); }
  };
  const removeHoliday = async (date: string) => {
    try { await adminAuthRequest(`/api/admin/holidays/${encodeURIComponent(date)}`, { method: "DELETE" }); setHolidays((prev) => prev.filter((item) => item.date !== date)); }
    catch (error) { alert(error instanceof Error ? error.message : "درخواست انجام نشد."); }
  };
  const saveDeposit = async () => {
    if (!deposit || saving) return; setSaving(true);
    try { const saved = await saveGlobalDeposit(deposit); setDeposit(saved); }
    catch (error) { alert(error instanceof Error ? error.message : "درخواست انجام نشد."); }
    finally { setSaving(false); }
  };
  return <div className="space-y-6"><h2 className="font-serif text-xl text-ivory">تنظیمات کلی و مالی</h2>
    <div className="rounded-xl bg-ink-2 p-4"><h4 className="font-bold text-ivory">واحد پول</h4><p className="mt-2 text-sm text-ivory-2/90">واحد پول فعلی: <span className="font-bold text-champagne">تومان</span> — تمام قیمت‌ها به تومان نمایش داده می‌شوند و هیچ اثری از دلار در رابط کاربری نیست.</p></div>
    <div className="rounded-xl bg-ink-2 p-4"><h4 className="font-bold text-ivory">مدیریت بیعانه</h4>
      {deposit && <><label className="mt-3 flex items-center gap-2 text-sm text-ivory"><input type="checkbox" checked={deposit.enabled} onChange={(e) => setDeposit({ ...deposit, enabled: e.target.checked })} /> فعال‌سازی کلی بیعانه</label>
      <div className="mt-3 grid gap-2 md:grid-cols-3"><select value={deposit.type} onChange={(e) => setDeposit({ ...deposit, type: e.target.value as "fixed" | "percent" })} className="rounded bg-ink-3 p-2 text-sm text-ivory"><option value="percent">درصد</option><option value="fixed">مبلغ ثابت</option></select><input type="number" min={0} max={deposit.type === "percent" ? 100 : undefined} value={deposit.value} onChange={(e) => setDeposit({ ...deposit, value: Number(e.target.value) })} className="rounded bg-ink-3 p-2 text-sm text-ivory" /><span className="text-xs text-mist self-center">{deposit.type === "percent" ? `${deposit.value}% از مبلغ کل` : formatToman(deposit.value)}</span></div>
      <button disabled={saving} onClick={() => void saveDeposit()} className="mt-3 rounded-full bg-champagne px-4 py-2 text-xs font-bold text-ink">ذخیره</button></>}
      <p className="mt-2 text-xs text-mist">در صورت فعال بودن بیعانه کلی، تمام خدماتی که بیعانه اختصاصی ندارند از این مقدار استفاده می‌کنند. در صورت غیرفعال بودن، فقط خدمات دارای بیعانه اختصاصی بیعانه می‌گیرند.</p>
    </div>
    <div className="rounded-xl bg-ink-2 p-4"><h4 className="font-bold text-ivory">ساعات کاری و تعطیلات</h4><input value={settings.workingHoursNote} onChange={(e) => updateSettings({ workingHoursNote: e.target.value })} className="mt-2 w-full rounded bg-ink-3 p-2 text-sm text-ivory" placeholder="ساعات کاری" /><p className="mt-2 text-xs text-mist">تعطیلات:</p>
      <div className="mt-1 flex flex-wrap gap-1">{holidays.map((holiday) => <span key={holiday.date} className="rounded-full bg-ink-3 px-2 py-1 text-xs text-ivory"><button onClick={async () => { const label = prompt("نام تعطیلی:", holiday.label || ""); if (label === null) return; try { const updated = await adminAuthRequest<{ date: string; label: string | null }>(`/api/admin/holidays/${encodeURIComponent(holiday.date)}`, { method: "PATCH", body: JSON.stringify({ label }) }); setHolidays((prev) => prev.map((item) => item.date === holiday.date ? updated : item)); } catch (error) { alert(error instanceof Error ? error.message : "درخواست انجام نشد."); } }}>{isoToJalaliDisplay(holiday.date)}{holiday.label ? ` · ${holiday.label}` : ""}</button> <button onClick={() => void removeHoliday(holiday.date)} className="text-red-300">✕</button></span>)}</div>
      <div className="mt-2 flex flex-wrap items-center gap-2"><JalaliDatePicker value={holidayDate || null} onChange={setHolidayDate} allowPast allowFridays className="rounded bg-ink-3 p-2 text-xs text-ivory" /><button onClick={() => void addHoliday()} className="rounded bg-white/5 px-3 py-1 text-xs text-ivory">افزودن تعطیلی</button></div>
    </div>
  </div>;
}

function BrowserBackupTab() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastReport, setLastReport] = useState<BrowserBackup | null>(null);
  const [downloadedName, setDownloadedName] = useState<string | null>(null);

  const download = async () => {
    setError(null);
    const accepted = window.confirm(
      "هشدار محرمانگی: نسخهٔ پشتیبان ممکن است شامل اطلاعات حساس مشتریان، از جمله رمزهای قدیمیِ ذخیره‌شده به‌صورت متن‌خام در رکوردهای مشتری باشد. فایل را فقط در محل امن و محدود نگهداری کنید. کلید احراز هویت جاری و نشست مدیر عمداً صادر نمی‌شوند. ادامه می‌دهید؟",
    );
    if (!accepted) return;

    setBusy(true);
    try {
      const result = await exportCurrentBrowserData();
      setLastReport(result.backup);
      setDownloadedName(result.filename);
    } catch {
      // Never attach raw storage values or exception details to UI/log output.
      setError("خواندن امن داده‌های مرورگر یا ساخت فایل پشتیبان انجام نشد. هیچ داده‌ای به سرور ارسال نشده است.");
    } finally {
      setBusy(false);
    }
  };

  const unresolvedCount = lastReport?.inventory.localStorage.unresolvedKeys.length ?? 0;
  const sessionCount = lastReport?.inventory.sessionStorage.observedKeyNames.length ?? 0;
  const idbCount = lastReport?.inventory.indexedDB.databaseNames.length ?? 0;

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div>
        <h2 className="font-serif text-2xl text-ivory">پشتیبان‌گیری و انتقال اطلاعات</h2>
        <p className="mt-2 text-sm leading-7 text-mist">نسخهٔ خام و فقط‌خواندنی از کلیدهای شناخته‌شدهٔ مرورگر فعلی می‌سازد. فایل در همین مرورگر دانلود می‌شود؛ به API، سرور، یا سرویس بیرونی ارسال نمی‌شود و هیچ مقداری در مرورگر تغییر نمی‌کند.</p>
      </div>

      <div role="alert" className="rounded-xl border border-amber-300/30 bg-amber-300/5 p-4 text-sm leading-7 text-amber-100">
        این پشتیبان ممکن است حاوی اطلاعات محرمانهٔ مشتریان باشد. داده‌های مشتری می‌توانند فیلد رمز قدیمی و متن‌خام داشته باشند؛ فایل را با دیگران به‌اشتراک نگذارید و در محل امن نگهداری کنید. در مرحلهٔ واردسازی آتی، رمزهای مهاجرتی باید پیش از ذخیره‌سازی با سازوکار امن hash شوند. مقدار کلید نشست/احراز هویت جاری از پشتیبان حذف می‌شود.
      </div>

      {error && <p role="alert" className="rounded-xl border border-red-300/20 bg-red-300/5 p-3 text-sm text-red-200">{error}</p>}
      <button type="button" onClick={() => void download()} disabled={busy} className="rounded-full bg-champagne px-5 py-3 text-sm font-bold text-ink disabled:opacity-50">
        {busy ? "در حال آماده‌سازی نسخهٔ پشتیبان…" : "دانلود نسخه پشتیبان اطلاعات مرورگر"}
      </button>

      {downloadedName && lastReport && (
        <section role="status" className="space-y-3 rounded-xl border border-white/10 bg-ink-2 p-4 text-sm">
          <p className="font-bold text-emerald-200">فایل آماده شد: <span dir="ltr">{downloadedName}</span></p>
          <p className="text-mist">کلیدهای پشتیبانی‌شدهٔ صادرشده: {lastReport.inventory.localStorage.exportedKeys.length} از {lastReport.inventory.localStorage.supportedKeys.length}؛ کلیدهای غایب: {lastReport.inventory.localStorage.missingKeys.length}.</p>
          <p className="text-mist">منابع حل‌نشدهٔ LocalStorage: {unresolvedCount}؛ نام‌های sessionStorage صادرنشده: {sessionCount}؛ پایگاه‌های IndexedDB که فقط نامشان دیده شد: {idbCount}.</p>
          <p className="text-mist">کلید احراز هویت legacy عمداً صادر نشد. گزارش کاملِ منابع صادرشده، حذف‌شده و حل‌نشده داخل فایل JSON است؛ مقدار منابع حل‌نشده داخل فایل قرار نمی‌گیرد.</p>
          {lastReport.warnings.length > 0 && <ul className="list-inside list-disc space-y-1 text-xs text-amber-200">{lastReport.warnings.map((warning, index) => <li key={`${index}-${warning}`}>{warning}</li>)}</ul>}
        </section>
      )}

      <BrowserMigrationPreview />
    </div>
  );
}
