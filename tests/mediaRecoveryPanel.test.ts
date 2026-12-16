import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("Phase 2 admin review is separate, confirmation-gated, and labels unknown-visibility quarantine with byte status", async () => {
  const panel = await readFile(new URL("../src/components/admin/MediaRecoveryPanel.tsx", import.meta.url), "utf8");
  const adminPanel = await readFile(new URL("../src/components/admin/AdminPanel.tsx", import.meta.url), "utf8");
  assert.match(adminPanel, /<MediaRecoveryPanel \/>/);
  assert.match(panel, /\/api\/admin\/media-recovery\/plan/);
  assert.match(panel, /\/api\/admin\/media-recovery\/commit/);
  assert.match(panel, /confirmation !== plan\.confirmationPhrase/);
  assert.match(panel, /acknowledgeManualReview/);
  assert.match(panel, /A new item requires manual review after planning\./);
  assert.match(panel, /لطفاً Plan تازه بسازید/);
  assert.match(panel, /result\.noRecoveryItems/);
  assert.match(panel, /به‌معنای تکمیل مهاجرت نیست/);
  assert.match(panel, /نیازمند بررسی دسترسی/);
  assert.match(panel, /بایت در دسترس نیست/);
  assert.match(panel, /دریافت بایت اصلی \(مدیر\)/);
  assert.match(panel, /\/api\/admin\/quarantined-media/);
  assert.doesNotMatch(panel, /localStorage\.(?:setItem|removeItem|clear)|fetch\(["']https?:/);
});
