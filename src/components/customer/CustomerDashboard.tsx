import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { useData } from "@/context/DataContext";
import { SectionLabel } from "@/components/primitives";
import { formatToman, BOOKING_STATUSES } from "@/lib/format";
import { formatJalaliDateTime, isoToJalaliDisplay } from "@/lib/jalali";
import { canAccessCustomerDashboard, PAYMENT_STATUS_LABELS } from "@/lib/bookingStatus";
import { getCustomerDossier } from "@/lib/customerDossier";
import { listAdminCustomerBookings, listAdminCustomerHistory, listAdminCategories, listAdminSpecialists } from "@/lib/adminManagementApi";
import type { Booking, ServiceCategory, Specialist } from "@/types";
import { cn } from "@/utils/cn";
import { customerAuthRequest } from "@/lib/customerAuthApi";

type PaymentAttempt = { id: string; bookingId: string; depositAmountToman: number; status: "pending" | "approved" | "rejected"; reviewReason: string | null; submittedAt: string; receiptMimeType: string; };
type CustomerPaymentData = { card: { accountName: string; cardNumber: string; bankName: string } | null; attempts: PaymentAttempt[]; eligibleBookings: { id: string; jalaliDate: string; timeSlot: string; depositAmountToman: number }[] };

type DashboardTab = "overview" | "bookings" | "history" | "profile" | "payments";
type ManagerDashboardData = { customerId: string; bookings: Booking[]; history: import("@/types").BeautyHistory[]; categories: ServiceCategory[]; specialists: Specialist[]; loading: boolean; error: string | null };

export default function CustomerDashboard({ onClose, managerCustomerId }: { onClose?: () => void; managerCustomerId?: string }) {
  const { user: authUser, isAdmin, logout, updateProfile } = useAuth();
  const { customers, bookings: localBookings, history, getCategoryById, specialists: localSpecialists, notifications, updateCustomer, refresh } = useData();
  const managerMode = managerCustomerId !== undefined;
  const selectedCustomer = managerMode ? customers.find((item) => item.id === managerCustomerId && item.role === "customer") || null : null;
  const [tab, setTab] = useState<DashboardTab>("overview");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [avatar, setAvatar] = useState("");
  const [managerData, setManagerData] = useState<ManagerDashboardData | null>(null);
  const [managerReloadKey, setManagerReloadKey] = useState(0);
  const [paymentData, setPaymentData] = useState<CustomerPaymentData | null>(null);
  const [paymentLoading, setPaymentLoading] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [paymentBusy, setPaymentBusy] = useState(false);
  const [paymentFile, setPaymentFile] = useState<File | null>(null);
  const [paymentBookingId, setPaymentBookingId] = useState("");
  const [paymentReloadKey, setPaymentReloadKey] = useState(0);

  useEffect(() => {
    if (!managerMode || !managerCustomerId) {
      setManagerData(null);
      return;
    }
    if (!isAdmin || !selectedCustomer) {
      setManagerData(null);
      return;
    }

    let active = true;
    setManagerData({ customerId: managerCustomerId, bookings: [], history: [], categories: [], specialists: [], loading: true, error: null });
    void Promise.all([listAdminCustomerBookings(managerCustomerId), listAdminCustomerHistory(managerCustomerId), listAdminCategories(), listAdminSpecialists()])
      .then(([bookings, history, categories, specialists]) => {
        if (active) setManagerData({ customerId: managerCustomerId, bookings, history, categories, specialists, loading: false, error: null });
      })
      .catch((error) => {
        if (active) setManagerData({ customerId: managerCustomerId, bookings: [], history: [], categories: [], specialists: [], loading: false, error: error instanceof Error ? error.message : "دریافت اطلاعات مشتری انجام نشد." });
      });
    return () => { active = false; };
  }, [managerMode, managerCustomerId, isAdmin, selectedCustomer?.id, managerReloadKey]);

  useEffect(() => {
    if (managerMode || !canAccessCustomerDashboard(authUser)) { setPaymentData(null); return; }
    let active = true;
    setPaymentLoading(true); setPaymentError(null);
    void customerAuthRequest<CustomerPaymentData>("/api/customer/payment-submissions")
      .then((result) => { if (active) setPaymentData(result); })
      .catch((error) => { if (active) setPaymentError(error instanceof Error ? error.message : "دریافت وضعیت پرداخت‌ها انجام نشد."); })
      .finally(() => { if (active) setPaymentLoading(false); });
    return () => { active = false; };
  }, [managerMode, authUser?.id, paymentReloadKey]);

  const managerDataMatches = managerMode && managerData?.customerId === managerCustomerId;
  const managerLoading = managerMode && (!managerDataMatches || managerData?.loading === true);
  const managerError = managerDataMatches ? managerData?.error || null : null;
  const managerBookings = managerDataMatches ? managerData?.bookings || [] : [];
  const managerCategories = managerDataMatches ? managerData?.categories || [] : [];
  const managerSpecialists = managerDataMatches ? managerData?.specialists || [] : [];
  const managerHistory = managerDataMatches ? managerData?.history || [] : [];
  const managerDossier = managerMode && isAdmin && managerCustomerId
    ? getCustomerDossier(managerCustomerId, customers, managerBookings, managerHistory, notifications)
    : null;
  const customer = managerMode
    ? managerDossier?.customer || null
    : canAccessCustomerDashboard(authUser) ? authUser : null;
  const customerId = customer?.id || null;

  useEffect(() => {
    setFullName(customer?.fullName || "");
    setPhone(customer?.phone || "");
    setEmail(customer?.email || "");
    setAvatar(customer?.avatar || "");
  }, [customer?.id, customer?.fullName, customer?.phone, customer?.email, customer?.avatar]);

  const myBookings = useMemo(() => {
    if (!customerId) return [];
    const rows = managerMode ? managerDossier?.bookings || [] : localBookings.filter((booking) => booking.customerProfileId === customerId);
    return [...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [customerId, managerMode, managerDossier, localBookings]);
  const upcoming = myBookings.filter((booking) => ["pending", "awaiting_payment", "confirmed"].includes(booking.status));
  const myHistory = managerMode ? managerDossier?.history || [] : history.filter((entry) => entry.customerId === customerId);
  const myNotifications = useMemo(() => notifications.filter((notification) => notification.customerId === customerId).slice(0, 10), [notifications, customerId]);
  const itemNameOf = (booking: Booking) => managerMode
    ? managerCategories.find((category) => category.id === booking.serviceId)?.nameFa || "—"
    : getCategoryById(booking.subCategoryId || booking.categoryId)?.nameFa || getCategoryById(booking.categoryId)?.nameFa || "—";
  const specialistNameOf = (booking: Booking) => (managerMode ? managerSpecialists : localSpecialists).find((specialist) => specialist.id === booking.specialistId)?.name || "";
  const retryManagerData = () => setManagerReloadKey((key) => key + 1);
  const submitPaymentReceipt = async () => {
    if (!paymentFile || !paymentBookingId || paymentBusy) return;
    if (!(["image/jpeg", "image/png", "image/webp"].includes(paymentFile.type)) || paymentFile.size > 8 * 1024 * 1024) { setPaymentError("فقط تصویر JPEG، PNG یا WebP تا ۸ مگابایت پذیرفته می‌شود."); return; }
    setPaymentBusy(true); setPaymentError(null);
    try {
      const encoded = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("خواندن فایل انجام نشد."));
        reader.onload = () => resolve(String(reader.result).split(",", 2)[1] || "");
        reader.readAsDataURL(paymentFile);
      });
      await customerAuthRequest("/api/customer/payment-submissions", { method: "POST", body: JSON.stringify({ bookingId: paymentBookingId, mimeType: paymentFile.type, contentBase64: encoded }) });
      setPaymentFile(null); setPaymentBookingId("");
      setPaymentReloadKey((key) => key + 1);
    } catch (error) { setPaymentError(error instanceof Error ? error.message : "ارسال رسید انجام نشد."); }
    finally { setPaymentBusy(false); }
  };

  if (managerMode && !isAdmin) return <div role="alert" className="p-8 text-center text-ivory">دسترسی پنل مشتری در حالت مدیریت فقط برای مدیر مجاز است.</div>;
  if (!customer) return <div className="p-8 text-center text-ivory">{managerMode ? "مشتری انتخاب‌شده در دسترس نیست." : "لطفاً با حساب مشتری وارد شوید."}</div>;
  if (!managerMode && !canAccessCustomerDashboard(authUser)) return <div className="p-8 text-center text-ivory">لطفاً با حساب مشتری وارد شوید.</div>;

  const tabs = [
    { id: "overview", label: "داشبورد" },
    { id: "bookings", label: `نوبت‌ها (${managerLoading ? "…" : myBookings.length})` },
    { id: "history", label: `تاریخچه (${myHistory.length})` },
    { id: "payments", label: "پرداخت‌ها" },
    { id: "profile", label: "پروفایل" },
  ] as const;

  return (
    <div className={cn("min-w-0", managerMode ? "space-y-4" : "min-h-screen bg-ink pb-[env(safe-area-inset-bottom)]")}>
      {managerMode ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-ink-2 px-4 py-3 sm:px-5 sm:py-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-champagne font-serif text-sm font-bold text-ink sm:h-11 sm:w-11">{customer.fullName.slice(0, 1)}</div>
            <div className="min-w-0"><p className="truncate text-sm font-bold text-ivory sm:text-base">پنل کاربری · {customer.fullName}</p><p className="truncate text-xs text-mist">{customer.phone}</p></div>
          </div>
          {onClose && <button type="button" onClick={onClose} className="rounded-full border border-white/10 px-4 py-2 text-xs font-medium text-ivory transition-colors hover:bg-white/5">بازگشت به فهرست مشتریان</button>}
        </div>
      ) : (
        <div className="sticky top-0 z-20 border-b border-white/10 bg-ink/95 backdrop-blur-md">
          <div className="mx-auto flex min-w-0 max-w-[1440px] items-center justify-between gap-3 px-4 py-3 sm:px-5 sm:py-4 md:px-8 lg:px-12">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-champagne font-serif text-sm font-bold text-ink sm:h-11 sm:w-11">{customer.fullName.slice(0, 1)}</div>
              <div className="min-w-0"><p className="truncate text-sm font-bold text-ivory sm:text-base">{customer.fullName}</p><p className="truncate text-xs text-mist">{customer.phone}</p></div>
            </div>
            <div className="flex shrink-0 gap-2">
              {onClose && <button onClick={onClose} className="hidden rounded-full border border-white/10 px-4 py-2 text-xs font-medium text-ivory hover:bg-white/5 sm:inline-flex">بازگشت</button>}
              {onClose && <button onClick={onClose} className="rounded-full border border-white/10 px-3 py-2 text-xs text-ivory sm:hidden">خانه</button>}
              <button onClick={logout} className="rounded-full bg-white/5 px-4 py-2 text-xs font-medium text-ivory hover:bg-white/10">خروج</button>
            </div>
          </div>
        </div>
      )}

      <div className={cn("mx-auto max-w-[1440px]", managerMode ? "" : "px-4 py-4 sm:px-5 sm:py-6 md:px-8 lg:px-12")}>
        {/* تب‌ها — اسکرول افقی روی موبایل */}
        <div className="relative -mx-4 sm:mx-0">
          <div className="flex gap-2 overflow-x-auto px-4 pb-2 sm:flex-wrap sm:overflow-visible sm:px-0 [&::-webkit-scrollbar]:hidden [scrollbar-width:none]">
            {tabs.map((t) => (
              <button key={t.id} onClick={() => setTab(t.id as any)} className={cn("whitespace-nowrap rounded-full px-4 py-2.5 text-xs font-bold tracking-[0.12em] transition-all sm:px-4 sm:py-2.5", tab === t.id ? "bg-champagne text-ink shadow-[0_2px_8px_rgba(198,165,106,0.2)]" : "border border-white/10 bg-white/5 text-ivory hover:bg-white/10 active:scale-95")}>
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {tab === "overview" && (
          <div className="mt-6 grid gap-4 sm:mt-8 sm:gap-6 md:grid-cols-3">
            <div className="rounded-2xl border border-white/10 bg-ink-2 p-5 sm:p-6">
              <SectionLabel className="mb-3 text-xs">پروفایل</SectionLabel>
              <p className="font-serif text-xl text-ivory">{customer.fullName}</p>
              <p className="mt-1 text-xs text-mist">عضویت: {formatJalaliDateTime(customer.createdAt)}</p>
              {managerMode && <p className="mt-1 text-xs text-mist">شناسه مشتری: <span dir="ltr">{customer.id}</span></p>}
              {managerMode && customer.notes && <p className="mt-3 rounded-xl bg-amber-300/10 p-3 text-xs leading-6 text-amber-200">یادداشت مدیر: {customer.notes}</p>}
              <div className="mt-5 grid grid-cols-2 gap-3 text-center">
                <div className="rounded-2xl bg-ink-3 p-4"><p className="text-xl font-bold text-champagne sm:text-2xl">{managerMode && managerLoading ? "…" : myBookings.length}</p><p className="mt-1 text-xs text-mist">کل نوبت‌ها</p></div>
                <div className="rounded-2xl bg-ink-3 p-4"><p className="text-xl font-bold text-emerald-300 sm:text-2xl">{managerMode && managerLoading ? "…" : upcoming.length}</p><p className="mt-1 text-xs text-mist">نوبت آینده</p></div>
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-ink-2 p-5 sm:p-6">
              <h4 className="font-bold text-ivory">نوبت‌های آینده</h4>
              {managerMode && managerLoading ? <p role="status" className="mt-3 rounded-xl border border-dashed border-white/10 p-4 text-center text-xs text-mist">در حال دریافت رزروهای مشتری…</p> : managerMode && managerError ? <div role="alert" className="mt-3 rounded-xl border border-red-300/20 bg-red-300/5 p-3 text-xs text-red-200"><p>دریافت رزروها انجام نشد.</p><button type="button" onClick={retryManagerData} className="mt-2 rounded-full border border-red-200/20 px-3 py-1.5">تلاش دوباره</button></div> : upcoming.length === 0 ? <p className="mt-3 rounded-xl border border-dashed border-white/10 p-4 text-center text-xs text-mist">نوبتی ثبت نشده — از آتلیه رزرو کنید</p> : (
                <ul className="mt-4 space-y-2">
                  {upcoming.slice(0, 3).map((b) => {
                    const svcName = itemNameOf(b);
                    return <li key={b.id} className="rounded-xl border border-white/5 bg-ink-3 p-3"><p className="text-sm font-bold text-ivory">{svcName} · {b.timeSlot}</p><p className="mt-1 text-xs text-mist">{isoToJalaliDisplay(b.date)}</p><span className={cn("mt-2 inline-block rounded-full border px-2.5 py-1 text-[11px] font-medium", BOOKING_STATUSES[b.status].color)}>{BOOKING_STATUSES[b.status].label}</span></li>;
                  })}
                </ul>
              )}
            </div>

            <div className="rounded-2xl border border-white/10 bg-ink-2 p-5 sm:p-6">
              <h4 className="font-bold text-ivory">اعلان‌ها</h4>
              {myNotifications.length === 0 ? <p className="mt-3 text-xs text-mist">پیامی ندارید</p> : (
                <ul className="mt-4 space-y-2">
                  {myNotifications.map((n) => (
                    <li key={n.id} className="rounded-xl bg-ink-3 p-3"><p className="text-sm font-bold text-ivory">{n.title}</p><p className="mt-1 text-xs leading-6 text-ivory-2/80">{n.message}</p></li>
                  ))}
                </ul>
              )}
              {myHistory.length > 0 && <div className="mt-4 rounded-xl bg-champagne/10 p-3 text-xs leading-6 text-champagne">آخرین خدمت: {myHistory[0]?.serviceName} در {isoToJalaliDisplay(myHistory[0]?.date)}</div>}
            </div>

            <div className="md:col-span-3 rounded-2xl border border-white/10 bg-ink-2 p-5 sm:p-6">
              <h4 className="font-bold text-ivory">آخرین خدمات دریافت‌شده</h4>
              {myHistory.length === 0 ? <p className="mt-3 text-xs text-mist">تاریخچه‌ای ثبت نشده</p> : (
                <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {myHistory.slice(0, 3).map((h) => (
                    <div key={h.id} className="overflow-hidden rounded-2xl border border-white/5 bg-ink-3">
                      <div className="p-4">
                        <p className="text-sm font-bold text-ivory">{h.serviceName}</p>
                        <p className="mt-1 text-xs text-mist">{isoToJalaliDisplay(h.date)} · {h.specialistName}</p>
                      </div>
                      {h.beforeImage && (
                        <div className="grid grid-cols-2 gap-1 bg-ink-2 p-1">
                          <img src={h.beforeImage} alt="قبل" className="aspect-[4/3] w-full rounded-lg object-cover" />
                          <img src={h.afterImage} alt="بعد" className="aspect-[4/3] w-full rounded-lg object-cover" />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === "bookings" && (
          <div className="mt-6 space-y-3 sm:mt-8">
            {managerMode && managerLoading ? <p role="status" className="rounded-2xl border border-dashed border-white/10 py-12 text-center text-sm text-mist">در حال دریافت همه صفحه‌های رزرو از سامانه مدیریت…</p> : managerMode && managerError ? <div role="alert" className="rounded-2xl border border-red-300/20 bg-red-300/5 p-5 text-center text-sm text-red-200"><p>رزروهای PostgreSQL دریافت نشدند.</p><button type="button" onClick={retryManagerData} className="mt-3 rounded-full border border-red-200/20 px-4 py-2 text-xs font-bold">تلاش دوباره</button></div> : <>
            {myBookings.map((b) => {
              const serviceName = itemNameOf(b);
              const specialistName = specialistNameOf(b);
              return (
                <div key={b.id} className="overflow-hidden rounded-2xl border border-white/10 bg-ink-2">
                  <div className="p-4 sm:p-5">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 flex-1">
                        <p className="font-serif text-base font-bold text-ivory sm:text-lg">{serviceName}</p>
                        <p className="mt-1.5 text-xs leading-6 text-ivory-2/80">{isoToJalaliDisplay(b.date)} · ساعت {b.timeSlot} · {specialistName}</p>
                        <p className="mt-1 text-xs text-mist">{formatToman(b.totalPrice)} · بیعانه {formatToman(b.depositAmount)} · {b.durationMinutes ?? 0} دقیقه{managerMode ? ` · باقی‌مانده ${formatToman(b.remainingAmount)}` : ""}</p>
                        {b.notes && <p className="mt-2 rounded-xl bg-ink-3 p-2.5 text-xs leading-6 text-ivory-2/80">یادداشت: {b.notes}</p>}
                      </div>
                      <span className={cn("inline-flex w-fit shrink-0 rounded-full border px-3 py-1.5 text-xs font-bold", BOOKING_STATUSES[b.status].color)}>{BOOKING_STATUSES[b.status].label}</span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between border-t border-white/5 bg-ink-3 px-4 py-2.5 text-xs text-mist">
                    <span>شناسه: {b.id.slice(0, 8)}</span>
                    <span>وضعیت پرداخت: {PAYMENT_STATUS_LABELS[b.paymentStatus]}</span>
                  </div>
                </div>
              );
            })}
            {myBookings.length === 0 && <div className="rounded-2xl border border-dashed border-white/10 py-16 text-center"><p className="text-sm text-mist">هنوز نوبتی ثبت نکرده‌اید.</p><p className="mt-2 text-xs text-mist">از آتلیه خدمات، رزرو خود را شروع کنید</p></div>}
            </>}
          </div>
        )}

        {tab === "history" && (
          <div className="mt-6 sm:mt-8">
            <div className="relative border-r-2 border-white/10 pr-4 sm:pr-6">
              {myHistory.length === 0 ? <div className="rounded-2xl border border-dashed border-white/10 py-12 text-center"><p className="text-sm text-mist">تاریخچه‌ای وجود ندارد.</p><p className="mt-1 text-xs text-mist">پس از انجام هر خدمت، پرونده شما اینجا ثبت می‌شود.</p></div> : (
                myHistory.map((h) => (
                  <div key={h.id} className="relative mb-6">
                    <span className="absolute -right-[13px] top-6 h-3 w-3 rounded-full border-2 border-ink bg-champagne sm:-right-[15px]" />
                    <div className="rounded-2xl border border-white/10 bg-ink-2 p-4 sm:p-5">
                      <p className="font-bold text-ivory">{h.serviceName} <span className="text-xs font-normal text-mist">· {getCategoryById(h.categoryId)?.nameFa}</span></p>
                      <p className="mt-1 text-xs text-mist">{isoToJalaliDisplay(h.date)} · {h.specialistName} · {formatToman(h.pricePaid)}</p>
                      {h.description && <p className="mt-3 text-xs leading-7 text-ivory-2/80">{h.description}</p>}
                      {(h.beforeImage || h.afterImage) && (
                        <div className="mt-4 grid grid-cols-2 gap-2 sm:gap-3">
                          {h.beforeImage && <div><p className="mb-1 text-xs font-bold text-mist">قبل</p><img src={h.beforeImage} alt="قبل" className="aspect-[4/3] w-full rounded-xl object-cover" /></div>}
                          {h.afterImage && <div><p className="mb-1 text-xs font-bold text-mist">بعد</p><img src={h.afterImage} alt="بعد" className="aspect-[4/3] w-full rounded-xl object-cover" /></div>}
                        </div>
                      )}
                      <span className="mt-3 inline-flex rounded-full bg-white/5 px-3 py-1 text-xs text-mist">{h.status === "completed" ? "✓ تکمیل شده" : "در جریان"}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {tab === "payments" && (
          <div className="mt-6 grid gap-3 sm:mt-8">
            {!managerMode && <section className="rounded-2xl border border-champagne/20 bg-ink-2 p-4 sm:p-5">
              <h4 className="font-bold text-ivory">کارت‌به‌کارت بیعانه</h4>
              <p className="mt-1 text-xs leading-6 text-mist">ارسال رسید فقط درخواست بررسی است و پرداخت را تأیید نمی‌کند. تأیید نهایی با مدیر انجام می‌شود.</p>
              {paymentLoading && <p role="status" className="mt-3 text-sm text-mist">در حال دریافت اطلاعات پرداخت…</p>}
              {paymentError && <p role="alert" className="mt-3 rounded-xl bg-red-300/10 p-3 text-xs text-red-200">{paymentError} <button type="button" onClick={() => setPaymentReloadKey((key) => key + 1)} className="mr-2 underline">تلاش دوباره</button></p>}
              {paymentData?.card && <div className="mt-3 rounded-xl bg-ink-3 p-4 text-sm"><p className="text-xs text-mist">مقصد انتقال ثبت‌شده توسط مدیریت</p><p className="mt-2 font-bold text-ivory">{paymentData.card.accountName} · {paymentData.card.bankName}</p><p dir="ltr" className="mt-1 select-all text-lg tracking-wider text-champagne">{paymentData.card.cardNumber}</p></div>}
              {paymentData && !paymentData.card && <p className="mt-3 rounded-xl bg-ink-3 p-3 text-xs text-mist">اطلاعات کارت‌به‌کارت در حال حاضر توسط مدیریت فعال نشده است.</p>}
              {paymentData?.eligibleBookings.map((booking) => <div key={booking.id} className="mt-3 flex flex-col gap-3 rounded-xl border border-white/10 bg-ink-3 p-3 sm:flex-row sm:items-center sm:justify-between">
                <div><p className="text-sm font-bold text-ivory">رزرو {booking.jalaliDate} · {booking.timeSlot}</p><p className="mt-1 text-xs text-mist">بیعانهٔ محاسبه‌شده: <span className="font-bold text-champagne">{formatToman(booking.depositAmountToman)}</span></p></div>
                <div className="flex flex-wrap items-center gap-2"><input aria-label="انتخاب تصویر رسید" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => { setPaymentFile(event.target.files?.[0] || null); setPaymentBookingId(booking.id); }} className="max-w-[230px] text-xs text-mist file:ml-2 file:rounded-full file:border-0 file:bg-white/10 file:px-3 file:py-2 file:text-xs file:text-ivory" />
                {paymentBookingId === booking.id && paymentFile && <button type="button" disabled={paymentBusy || !paymentData.card} onClick={() => void submitPaymentReceipt()} className="rounded-full bg-champagne px-4 py-2 text-xs font-bold text-ink disabled:opacity-50">{paymentBusy ? "در حال ارسال…" : "ارسال رسید"}</button>}</div>
              </div>)}
              {paymentData?.attempts.length ? <div className="mt-5"><h5 className="text-sm font-bold text-ivory">درخواست‌ها و سوابق رسید</h5><div className="mt-2 grid gap-2">{paymentData.attempts.map((attempt) => <div key={attempt.id} className="flex flex-col gap-2 rounded-xl border border-white/5 bg-ink-3 p-3 sm:flex-row sm:items-center sm:justify-between">
                <div><p className="text-xs text-ivory">{attempt.status === "pending" ? "در انتظار بررسی" : attempt.status === "approved" ? "بیعانه تأیید شد" : "رد شده"} · {new Date(attempt.submittedAt).toLocaleDateString("fa-IR")}</p>{attempt.reviewReason && <p className="mt-1 text-xs text-mist">دلیل مدیر: {attempt.reviewReason}</p>}</div>
                <a href={`/api/customer/payment-submissions/${encodeURIComponent(attempt.id)}/receipt`} target="_blank" rel="noreferrer" className="text-xs text-champagne underline">مشاهده رسید خصوصی</a>
              </div>)}</div></div> : paymentData && <p className="mt-4 text-xs text-mist">هنوز رسیدی ارسال نشده است.</p>}
            </section>}
            {managerMode && managerLoading ? <p role="status" className="py-12 text-center text-sm text-mist">در حال دریافت وضعیت پرداخت‌ها…</p> : managerMode && managerError ? <div role="alert" className="rounded-2xl border border-red-300/20 bg-red-300/5 p-5 text-center text-sm text-red-200"><p>اطلاعات پرداخت از سامانه مدیریت دریافت نشد.</p><button type="button" onClick={retryManagerData} className="mt-3 rounded-full border border-red-200/20 px-4 py-2 text-xs font-bold">تلاش دوباره</button></div> : <>
              {myBookings.map((b) => (
                <div key={b.id} className="flex flex-col justify-between gap-3 rounded-2xl border border-white/10 bg-ink-2 p-4 sm:flex-row sm:items-center">
                  <div>
                    <p className="text-sm font-bold text-ivory">{itemNameOf(b)}</p>
                    <p className="mt-1 text-xs text-mist">{isoToJalaliDisplay(b.date)} · {b.timeSlot}</p>
                    {managerMode && <p className="mt-1 text-xs text-mist">{BOOKING_STATUSES[b.status]?.label} · {PAYMENT_STATUS_LABELS[b.paymentStatus]}</p>}
                  </div>
                  <div className="text-left sm:text-right">
                    <p className="text-sm font-bold text-champagne">{formatToman(b.totalPrice)}</p>
                    <p className="mt-1 text-xs text-mist">بیعانه {formatToman(b.depositAmount)}</p>
                    {managerMode && <p className="mt-1 text-xs text-mist">باقی‌مانده {formatToman(b.remainingAmount)}</p>}
                  </div>
                </div>
              ))}
              {myBookings.length === 0 && <p className="py-12 text-center text-sm text-mist">تراکنشی یافت نشد.</p>}
            </>}
          </div>
        )}

        {tab === "profile" && (
          <div className="mt-6 max-w-lg rounded-2xl border border-white/10 bg-ink-2 p-5 sm:mt-8 sm:p-6">
            <h4 className="font-serif text-lg font-bold text-ivory">ویرایش پروفایل</h4>
            <p className="mt-1 text-xs text-mist">اطلاعات شما محرمانه است</p>
            {managerMode && <div className="mt-3 space-y-2 rounded-xl bg-ink-3 p-3 text-xs text-mist"><p>شناسه مشتری: <span dir="ltr">{customer.id}</span></p>{customer.notes && <p className="leading-6 text-amber-200">یادداشت مدیر: {customer.notes}</p>}</div>}
            <div className="mt-6 grid gap-4">
              <label className="block"><span className="text-xs font-medium text-mist">نام کامل</span><input value={fullName} onChange={(e) => setFullName(e.target.value)} className="mt-2 w-full rounded-xl border border-white/10 bg-ink-3 p-3.5 text-sm text-ivory outline-none transition-colors focus:border-champagne focus:bg-ink" /></label>
              <label className="block"><span className="text-xs font-medium text-mist">موبایل</span><input value={phone} onChange={(e) => setPhone(e.target.value)} dir="ltr" className="mt-2 w-full rounded-xl border border-white/10 bg-ink-3 p-3.5 text-sm text-ivory outline-none transition-colors focus:border-champagne" /></label>
              <label className="block"><span className="text-xs font-medium text-mist">ایمیل</span><input value={email} onChange={(e) => setEmail(e.target.value)} dir="ltr" className="mt-2 w-full rounded-xl border border-white/10 bg-ink-3 p-3.5 text-sm text-ivory outline-none transition-colors focus:border-champagne" /></label>
              <label className="block"><span className="text-xs font-medium text-mist">آواتار URL</span><input value={avatar} onChange={(e) => setAvatar(e.target.value)} placeholder="https://..." dir="ltr" className="mt-2 w-full rounded-xl border border-white/10 bg-ink-3 p-3.5 text-sm text-ivory outline-none transition-colors placeholder:text-mist/50 focus:border-champagne" /></label>
              {avatar && <img src={avatar} alt="avatar" className="mx-auto h-24 w-24 rounded-full object-cover ring-2 ring-champagne/20" />}
              <button
                onClick={() => { if (customer.role !== "customer") return; void (managerMode ? updateCustomer(customer.id, { fullName, phone, email, avatar }) : updateProfile({ fullName, phone, email, avatar })).then(async (result: any) => { const ok = typeof result === "boolean" ? result : result.ok; if (!ok) { alert(result?.message || "ذخیره پروفایل ناموفق بود."); return; } await refresh(); if (!managerMode) alert("پروفایل با پاسخ PostgreSQL به‌روزرسانی شد."); }); }}
                className="mt-2 rounded-full bg-champagne py-3.5 text-sm font-bold text-ink shadow-[0_4px_16px_rgba(198,165,106,0.25)] transition-all hover:bg-champagne-2 active:scale-[0.98]"
              >
                ذخیره تغییرات
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
