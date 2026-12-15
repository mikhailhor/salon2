import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? sourceFiles(path) : /\.[jt]sx?$/.test(entry.name) ? [path] : [];
  });
}

test("login/register markup preserves the customer/admin sign-in paths and adds a safe show-password toggle", () => {
  const auth = read("src/components/auth/AuthModal.tsx");
  assert.match(auth, /mode === "login" \? "موبایل یا ایمیل" : "شماره موبایل \*"/);
  assert.match(auth, /mode === "login" \? "0912\.\.\. یا email@example\.com" : "0912\.\.\."/);
  assert.match(auth, /mode === "register" && \(\s*<label className="block">\s*<span className="text-xs text-mist">ایمیل \(اختیاری\)<\/span>/s);
  assert.match(auth, /email: email \|\| undefined/);
  assert.match(auth, /type=\{showPassword \? "text" : "password"\}/);
  assert.match(auth, /type="button" aria-label=\{showPassword \? "پنهان کردن رمز عبور" : "نمایش رمز عبور"\}/);
  assert.match(auth, /setShowPassword\(\(visible\) => !visible\)/);
  assert.equal((auth.match(/type=\{showPassword \? "text" : "password"\}/g) || []).length, 1);
});

test("admin and customer panels stay distinct while customer account records are available in the integrated customer tab", () => {
  const header = read("src/components/Header.tsx");
  const dashboard = read("src/components/customer/CustomerDashboard.tsx");
  const app = read("src/App.tsx");
  const admin = read("src/components/admin/AdminPanel.tsx");
  assert.equal((header.match(/!isAdmin && <button onClick=\{\(\) => go\("dashboard"\)\}/g) || []).length, 2);
  assert.match(header, /isAdmin && <button onClick=\{\(\) => go\("admin"\)\}/);
  assert.match(app, /user\.role !== "customer" \|\| isAdmin/);
  assert.match(dashboard, /canAccessCustomerDashboard\(authUser\)/);
  assert.match(dashboard, /managerCustomerId\?: string/);
  assert.match(dashboard, /getCustomerDossier\(managerCustomerId, customers, managerBookings, managerHistory, notifications\)/);
  assert.match(dashboard, /listAdminCustomerBookings\(managerCustomerId\)/);
  assert.match(dashboard, /Promise\.all\(\[listAdminCustomerBookings\(managerCustomerId\), listAdminCustomerHistory\(managerCustomerId\), listAdminCategories\(\), listAdminSpecialists\(\)\]\)/);
  assert.match(dashboard, /{ id: "overview", label: "داشبورد" }/);
  assert.match(dashboard, /{ id: "bookings", label:/);
  assert.match(dashboard, /{ id: "history", label:/);
  assert.match(dashboard, /{ id: "payments", label: "پرداخت‌ها" }/);
  assert.match(dashboard, /{ id: "profile", label: "پروفایل" }/);
  assert.match(dashboard, /myNotifications\.map/);
  assert.match(dashboard, /managerMode \? managerDossier\?\.bookings/);
  assert.match(dashboard, /managerCategories\.find\(\(category\) => category\.id === booking\.serviceId\)/);
  assert.match(dashboard, /const \{ user: authUser, isAdmin, logout, updateProfile \} = useAuth\(\)/);
  assert.match(dashboard, /managerMode && isAdmin && managerCustomerId/);
  assert.doesNotMatch(dashboard, /setAdminSession|setCustomerUser|setAdminCsrfToken/);
  assert.match(dashboard, /updateProfile\(\{ fullName, phone, email, avatar \}\)/);
  assert.match(dashboard, /!managerMode &&/);
  assert.match(dashboard, /if \(managerMode && !isAdmin\)/);
  assert.match(dashboard, /if \(!managerMode && !canAccessCustomerDashboard\(authUser\)\)/);
  const managerHeader = dashboard.slice(dashboard.indexOf("{managerMode ? ("), dashboard.indexOf(") : ("));
  assert.match(managerHeader, /بازگشت به فهرست مشتریان/);
  assert.doesNotMatch(managerHeader, /logout|خروج/);

  const customerTab = admin.slice(admin.indexOf("function CustomersTab()"), admin.indexOf("function SpecialistsTab()"));
  assert.match(admin, /\{ id: "customers", label: "پنل کاربری" \}/);
  assert.equal((admin.match(/tabs\.map\(\(t\) =>/g) || []).length, 2, "the same user-panel tab list serves desktop and mobile navigation");
  assert.match(customerTab, /const \{ customers, history, notifications, addCustomerNote \} = useData\(\)/);
  assert.match(customerTab, /const customerRows = customers\.filter\(\(customer\) => customer\.role === "customer"\)/);
  assert.match(customerTab, /<CustomerDashboard key=\{selectedCustomer\.id\} managerCustomerId=\{selectedCustomer\.id\} onClose=\{\(\) => setSelectedId\(null\)\} \/>/);
  assert.match(customerTab, /setSelectedId\(customer\.id\)/);
  assert.match(customerTab, /addCustomerNote\(customer\.id, note\)/);
  assert.doesNotMatch(customerTab, /\bbookings\b/);
  assert.doesNotMatch(admin, /onNavigateView\("dashboard"\)/);
  const dossier = read("src/lib/customerDossier.ts");
  assert.match(dossier, /item\.id === customerId && item\.role === "customer"/);
  assert.match(dossier, /booking\.customerProfileId === customer\.id/);
  assert.match(dossier, /entry\.customerId === customer\.id/);
  assert.match(dossier, /notification\.customerId === customer\.id/);
  assert.match(dossier, /delete safeCustomer\.password/);
});

test("admin self-account is a separate responsive management tab backed by authenticated account endpoints", () => {
  const admin = read("src/components/admin/AdminPanel.tsx");
  const auth = read("src/context/AuthContext.tsx");
  assert.match(admin, /\{ id: "account", label: "حساب کاربری من" \}/);
  assert.equal((admin.match(/tabs\.map\(\(t\) =>/g) || []).length, 2, "desktop and mobile use the same account tab list");
  assert.match(admin, /tab === "account" && <AdminAccountTab \/>/);
  const accountTab = admin.slice(admin.indexOf("function AdminAccountTab()"), admin.indexOf("function DashboardTab()"));
  assert.match(accountTab, /adminAuthRequest<AdminAccountView>\("\/api\/admin\/account"\)/);
  assert.match(accountTab, /method: "PATCH", body: JSON\.stringify\(\{ username, currentPassword \}\)/);
  assert.match(accountTab, /"\/api\/admin\/account\/password"/);
  assert.match(accountTab, /newPassword !== confirmPassword/);
  assert.match(accountTab, /confirmPassword \}\)/);
  assert.match(accountTab, /type="password"/);
  assert.match(accountTab, /مدل فعلی حساب مدیر، فقط نام کاربری و رمز عبور ذخیره می‌شوند/);
  assert.match(accountTab, /refreshAdminSession\(\)/);
  assert.match(auth, /refreshAdminSession: \(\) => Promise<AdminSessionData>/);
});

test("all component date selectors use shared Jalali UI, retain ISO values for requests, and render Jalali dates", () => {
  const nativeDateInputs = sourceFiles(new URL("../src/components", import.meta.url).pathname)
    .flatMap((path) => readFileSync(path, "utf8").match(/type=["']date["']/g) || []);
  assert.deepEqual(nativeDateInputs, [], "browser Gregorian date inputs must not remain in the UI");
  const picker = read("src/components/ui/JalaliDatePicker.tsx");
  const calendar = read("src/components/ui/JalaliCalendar.tsx");
  const booking = read("src/components/booking/NewBookingModal.tsx");
  const admin = read("src/components/admin/AdminPanel.tsx");
  assert.match(picker, /onChange: \(isoDate: string\) => void/);
  assert.match(picker, /<JalaliCalendar/);
  assert.match(calendar, /jalaliToIso\(cursor\.jy, cursor\.jm, d\)/);
  assert.match(booking, /onChange=\{\(iso\) => setBooking\(\{ date: iso/);
  assert.match(admin, /setFilterDate\(date\)/);
  assert.match(admin, /isoToJalaliDisplay\(holiday\.date\)/);
  assert.match(admin, /isoToJalaliDisplay\(b\.date\)/);
});

test("booking detail uses the booking's exact service ID and separately labels reservation and payment status", () => {
  const api = read("src/lib/adminManagementApi.ts");
  const admin = read("src/components/admin/AdminPanel.tsx");
  assert.match(api, /serviceId: string; specialistId: string; durationMinutes: number/);
  assert.match(admin, /categories\.find\(\(category\) => category\.id === b\.serviceId\)/);
  assert.match(admin, /دسته‌بندی اصلی:/);
  assert.match(admin, /زیردسته:/);
  assert.match(admin, /متخصص:/);
  assert.match(admin, /وضعیت پرداخت:/);
  assert.match(admin, /وضعیت رزرو:/);
});

test("admin media library uses native video controls for video assets and keeps image previews unchanged", () => {
  const admin = read("src/components/admin/AdminPanel.tsx");
  const mediaTab = admin.slice(admin.indexOf("function MediaTab()"), admin.indexOf("function CmsTab()"));

  assert.match(mediaTab, /m\.mimeType\?\.startsWith\("video\/"\)/);
  assert.match(mediaTab, /<video\s+src=\{m\.url\}\s+controls\s+playsInline\s+preload="metadata"/s);
  assert.match(mediaTab, /<img src=\{m\.url\} alt=\{m\.altText\}/);
});

test("footer ending contains only the exact attribution sentence and its safe aipik link", () => {
  const footer = read("src/components/Footer.tsx");
  const footerEnding = footer.slice(footer.indexOf('<div className="border-t border-white/8">'));
  assert.match(footerEnding, /<p>طراحی، توسعه و پیاده‌سازی توسط تیم <a href="https:\/\/aipik\.ir" target="_blank" rel="noopener noreferrer">aipik\.ir<\/a><\/p>/);
  assert.equal((footerEnding.match(/<p(?:\s|>)/g) || []).length, 1, "the bottom footer should render a single paragraph");
  assert.doesNotMatch(footerEnding, /©|20\d{2}|getFullYear|لیندا|settings\.brandShort|settings\.city|فقط با تعیین وقت/);
});
