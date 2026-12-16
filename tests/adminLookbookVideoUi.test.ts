import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const source = await readFile(new URL("../src/components/admin/AdminPanel.tsx", import.meta.url), "utf8");

test("admin Lookbook video cards use the API URL in a native controlled video player", () => {
  assert.match(source, /<video[\s\S]*?src=\{src\}[\s\S]*?poster=\{poster \|\| undefined\}[\s\S]*?controls[\s\S]*?playsInline[\s\S]*?preload="metadata"/);
  assert.match(source, /نشانی ویدیو موجود نیست/);
  assert.match(source, /بارگذاری ویدیو ناموفق بود/);
  assert.doesNotMatch(source, /autoPlay/);
  assert.doesNotMatch(source, /<span className="absolute inset-0 flex items-center justify-center text-lg">▶<\/span>/);
});
