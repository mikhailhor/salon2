import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("dry-run section accepts the Salon2 JSON format, warns about plaintext credentials, and exposes no import action", async () => {
  const component = await readFile(new URL("../src/components/admin/BrowserMigrationPreview.tsx", import.meta.url), "utf8");
  assert.match(component, /پیش‌نمایش انتقال اطلاعات به دیتابیس/);
  assert.match(component, /بررسی آزمایشی اطلاعات \(بدون انتقال\)/);
  assert.match(component, /plaintext passwords|رمزهای قدیمی را به‌صورت متن‌خام/);
  assert.match(component, /accept="\.json,application\/json"/);
  assert.match(component, /salon2-browser-data-backup/);
  assert.match(component, /schemaVersion/);
  assert.match(component, /\/api\/admin\/migration-preview/);
  assert.doesNotMatch(component, /localStorage|sessionStorage|indexedDB/);
  assert.doesNotMatch(component, /<button[^>]*>[^<]*(?:Import|Commit|واردسازی|ثبت نهایی)/i);
  assert.match(component, /به هیچ سرویس ثالثی/);
  assert.match(component, /هیچ ردیفی را درج، به‌روزرسانی، حذف یا جایگزین نمی‌کند/);
});

test("dry-run preview is rendered only inside the authenticated AdminPanel backup area", async () => {
  const panel = await readFile(new URL("../src/components/admin/AdminPanel.tsx", import.meta.url), "utf8");
  assert.match(panel, /if \(!isAdmin \|\| !user\)/);
  assert.match(panel, /<BrowserMigrationPreview \/>/);
  assert.match(panel, /tab === "backup" && <BrowserBackupTab \/>/);
});
