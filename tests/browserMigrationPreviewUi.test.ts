import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("preview remains read-only and exposes an explicit confirmation-gated import flow with unsupported counts", async () => {
  const component = await readFile(new URL("../src/components/admin/BrowserMigrationPreview.tsx", import.meta.url), "utf8");
  assert.match(component, /پیش‌نمایش انتقال اطلاعات به دیتابیس/);
  assert.match(component, /بررسی آزمایشی اطلاعات \(بدون انتقال\)/);
  assert.match(component, /plaintext passwords|رمزهای قدیمی را به‌صورت متن‌خام/);
  assert.match(component, /accept="\.json,application\/json"/);
  assert.match(component, /salon2-browser-data-backup/);
  assert.match(component, /schemaVersion/);
  assert.match(component, /\/api\/admin\/migration-preview/);
  assert.doesNotMatch(component, /localStorage|sessionStorage|indexedDB/);
  assert.match(component, /\/api\/admin\/migration-import\/plan/);
  assert.match(component, /\/api\/admin\/migration-import\/commit/);
  assert.match(component, /\/api\/admin\/migration-import\/attest-noop/);
  assert.match(component, /ATTEST NO-OP \$\{importPlan\.backupSha256\.slice\(0, 12\)\}/);
  assert.match(component, /verification همچنان <strong>not-applicable<\/strong>/);
  assert.match(component, /هر مورد skipped/);
  assert.match(component, /IMPORT \$\{importPlan\.backupSha256\.slice\(0, 12\)\}/);
  assert.match(component, /قابل درج/);
  assert.match(component, /پشتیبانی‌نشده/);
  assert.match(component, /videoAssetDiagnostics/);
  assert.match(component, /mediaPolicyDiagnostics/);
  assert.match(component, /customerRoleDiagnostics/);
  assert.match(component, /mappingDiagnostics/);
  assert.match(component, /settingsImportabilityAssessment/);
  assert.match(component, /ever-public|ever-public/i);
  assert.match(component, /noOverwriteProposed/);
  assert.match(component, /هیچ عملیات واردسازی پیشنهاد نشده است|این Preview فقط خواندنی است/);
  assert.doesNotMatch(component, /localStorage\.(?:setItem|removeItem|clear)/);
  assert.match(component, /به هیچ سرویس ثالثی/);
  assert.match(component, /هیچ ردیفی را درج، به‌روزرسانی، حذف یا جایگزین نمی‌کند/);
});

test("business state loads only from the API and exposes outage instead of localStorage or seed fallback", async () => {
  const provider = await readFile(new URL("../src/context/DataContext.tsx", import.meta.url), "utf8");
  assert.match(provider, /fetchBookingCatalog\(\)/);
  assert.match(provider, /\/api\/lookbook/);
  assert.match(provider, /\/api\/cms\/sections/);
  assert.match(provider, /\/api\/site-configuration/);
  assert.match(provider, /site\?\.hero/);
  assert.match(provider, /setHero\(apiHero/);
  const publicPage = await readFile(new URL("../src/components/StandardPage.tsx", import.meta.url), "utf8");
  assert.match(publicPage, /const \{ hero \} = useData\(\)/);
  assert.match(publicPage, /hero\?\.image \|\| IMAGES\.hero/);
  assert.match(publicPage, /videoSrc=\{hero\?\.video \|\| CINEMATIC_VIDEO\}/);
  assert.match(publicPage, /hero\?\.titleFa/);
  assert.match(provider, /دریافت داده‌های پایدار از PostgreSQL ممکن نشد/);
  assert.doesNotMatch(provider, /loadFromStorage|saveToStorage|runBootMigrations|seedCategories|seedSections/);
  assert.doesNotMatch(provider, /localStorage\.(?:setItem|removeItem|clear)/);
});

test("dry-run preview is rendered only inside the authenticated AdminPanel backup area", async () => {
  const panel = await readFile(new URL("../src/components/admin/AdminPanel.tsx", import.meta.url), "utf8");
  assert.match(panel, /if \(!isAdmin \|\| !user\)/);
  assert.match(panel, /<BrowserMigrationPreview \/>/);
  assert.match(panel, /tab === "backup" && <BrowserBackupTab \/>/);
});
