import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { webcrypto } from "node:crypto";
import test from "node:test";
import {
  BROWSER_BACKUP_STORAGE_KEYS,
  EXCLUDED_AUTH_STORAGE_KEY,
  APP_PREFERENCE_STORAGE_KEYS,
  buildBrowserDataBackup,
  downloadBrowserDataBackup,
  type StorageReader,
} from "../src/lib/browserDataExport.ts";

class MemoryStorage implements StorageReader {
  writes = 0;
  reads: string[] = [];
  readonly rows: Map<string, string>;
  private readonly denied: Set<string>;
  constructor(rows: Map<string, string>, denied = new Set<string>()) {
    this.rows = rows;
    this.denied = denied;
  }
  get length() { return this.rows.size; }
  key(index: number) { return [...this.rows.keys()][index] ?? null; }
  getItem(key: string) {
    this.reads.push(key);
    if (this.denied.has(key)) throw new Error("Synthetic read denial");
    return this.rows.get(key) ?? null;
  }
  setItem() { this.writes++; }
  removeItem() { this.writes++; }
  clear() { this.writes++; }
}

function rawValues() {
  return new Map(BROWSER_BACKUP_STORAGE_KEYS.map((key, index) => [
    key,
    key === "salon_customers_v2"
      ? ' [ {"id":"synthetic-customer-17","fullName":"Fixture User","phone":"5550000","password":"fixture-password-only"} ] '
      : ` { "fixture": ${index}, "original": "  exact raw value  " } `,
  ]));
}

test("browser export preserves raw supported values and identifiers without modifying storage or reading auth secrets", async () => {
  const rows = rawValues();
  rows.set(EXCLUDED_AUTH_STORAGE_KEY, "SYNTHETIC_AUTH_SECRET_DO_NOT_EXPORT");
  rows.set(APP_PREFERENCE_STORAGE_KEYS[0], "SYNTHETIC_PREFERENCE_VALUE_DO_NOT_EXPORT");
  rows.set(APP_PREFERENCE_STORAGE_KEYS[1], "SYNTHETIC_CINEMATIC_VALUE_DO_NOT_EXPORT");
  rows.set("salon_future_feature_v9", "SYNTHETIC_UNKNOWN_VALUE_DO_NOT_EXPORT");
  rows.set("unrelated-same-origin", "SYNTHETIC_UNRELATED_VALUE_DO_NOT_EXPORT");
  const storage = new MemoryStorage(rows);
  const session = new MemoryStorage(new Map([["temporary-auth", "SYNTHETIC_SESSION_SECRET_DO_NOT_EXPORT"]]));
  const backup = await buildBrowserDataBackup({
    localStorage: storage,
    sessionStorage: session,
    indexedDB: { databases: async () => [{ name: "unknown-fixture-db" }] },
    subtle: webcrypto.subtle,
    now: () => new Date("2036-02-03T04:05:06.000Z"),
  });

  assert.equal(backup.format, "salon2-browser-data-backup");
  assert.equal(backup.schemaVersion, 1);
  assert.equal(backup.metadata.application, "salon2");
  assert.equal(backup.metadata.exportedAt, "2036-02-03T04:05:06.000Z");
  assert.equal(backup.metadata.readOnly, true);
  assert.deepEqual(backup.counts, {
    supportedStorageKeys: BROWSER_BACKUP_STORAGE_KEYS.length,
    exportedStorageKeys: BROWSER_BACKUP_STORAGE_KEYS.length,
    missingStorageKeys: 0,
    excludedStorageKeys: 1 + APP_PREFERENCE_STORAGE_KEYS.length,
    unresolvedStorageKeys: 2,
  });
  assert.deepEqual(backup.inventory.localStorage.supportedKeys, [...BROWSER_BACKUP_STORAGE_KEYS]);
  assert.deepEqual(backup.inventory.localStorage.exportedKeys.sort(), [...BROWSER_BACKUP_STORAGE_KEYS].sort());
  assert.deepEqual(backup.inventory.localStorage.missingKeys, []);

  for (const key of BROWSER_BACKUP_STORAGE_KEYS) {
    assert.equal(backup.data.localStorage[key], rows.get(key), `raw source value must be preserved for ${key}`);
    assert.equal(typeof backup.integrity[key].sha256, "string");
  }
  assert.equal(Object.hasOwn(backup.data.localStorage, EXCLUDED_AUTH_STORAGE_KEY), false);
  assert.equal(storage.reads.includes(EXCLUDED_AUTH_STORAGE_KEY), false, "auth snapshot value must never be read");
  assert.equal(storage.writes, 0);
  assert.equal(session.writes, 0);
  assert.equal(backup.inventory.localStorage.excludedKeys.length, 1 + APP_PREFERENCE_STORAGE_KEYS.length);
  assert.equal(backup.inventory.localStorage.excludedKeys[0].key, EXCLUDED_AUTH_STORAGE_KEY);
  assert.equal(backup.inventory.localStorage.excludedKeys[0].present, true);
  assert.match(backup.inventory.localStorage.excludedKeys[0].reason, /sensitive customer fields/);
  for (const [index, key] of APP_PREFERENCE_STORAGE_KEYS.entries()) {
    const excluded = backup.inventory.localStorage.excludedKeys[index + 1];
    assert.equal(excluded.key, key);
    assert.equal(excluded.present, true);
    assert.match(excluded.reason, /Presentation preference is intentionally excluded/);
    assert.equal(storage.reads.includes(key), false, "preference value must not be read");
  }
  assert.ok(backup.inventory.localStorage.unresolvedKeys.some((entry) => entry.key === "salon_future_feature_v9"));
  assert.ok(backup.inventory.localStorage.unresolvedKeys.some((entry) => entry.key === "unrelated-same-origin"));
  assert.equal(backup.inventory.localStorage.unresolvedKeys.some((entry) => new Set<string>([EXCLUDED_AUTH_STORAGE_KEY, ...APP_PREFERENCE_STORAGE_KEYS]).has(entry.key)), false);
  assert.deepEqual(backup.inventory.sessionStorage.observedKeyNames, ["temporary-auth"]);
  assert.deepEqual(backup.inventory.indexedDB.databaseNames, ["unknown-fixture-db"]);
  assert.equal(backup.inventory.indexedDB.status, "enumerated");

  const json = JSON.stringify(backup);
  assert.match(json, /synthetic-customer-17/);
  assert.match(json, /fixture-password-only/, "legacy customer record values are preserved for secure future import handling");
  assert.doesNotMatch(json, /SYNTHETIC_AUTH_SECRET_DO_NOT_EXPORT/);
  assert.doesNotMatch(json, /SYNTHETIC_PREFERENCE_VALUE_DO_NOT_EXPORT/);
  assert.doesNotMatch(json, /SYNTHETIC_CINEMATIC_VALUE_DO_NOT_EXPORT/);
  assert.doesNotMatch(json, /SYNTHETIC_UNKNOWN_VALUE_DO_NOT_EXPORT/);
  assert.doesNotMatch(json, /SYNTHETIC_UNRELATED_VALUE_DO_NOT_EXPORT/);
  assert.doesNotMatch(json, /SYNTHETIC_SESSION_SECRET_DO_NOT_EXPORT/);
});

test("unreadable supported keys and unsupported IndexedDB enumeration are explicitly reported", async () => {
  const rows = rawValues();
  const storage = new MemoryStorage(rows, new Set(["salon_sections_v2"]));
  const backup = await buildBrowserDataBackup({
    localStorage: storage,
    indexedDB: {},
    now: () => new Date("2036-02-03T04:05:06.000Z"),
  });
  assert.equal(Object.hasOwn(backup.data.localStorage, "salon_sections_v2"), false);
  assert.ok(backup.inventory.localStorage.unresolvedKeys.some((item) => item.key === "salon_sections_v2" && /denied reading/.test(item.reason)));
  assert.equal(backup.inventory.indexedDB.status, "enumeration-unsupported");
  assert.equal(backup.inventory.sessionStorage.inspected, false);
  assert.ok(backup.warnings.length > 0);
});

test("download serializes the backup to a local object URL and never calls fetch", async () => {
  const backup = await buildBrowserDataBackup({ localStorage: new MemoryStorage(rawValues()), subtle: webcrypto.subtle, now: () => new Date("2036-02-03T04:05:06.000Z") });
  let fetched = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => { fetched++; throw new Error("network must not be used"); }) as typeof fetch;
  let clicked: { url: string; filename: string } | undefined;
  let revoked: string | undefined;
  let deferred: (() => void) | undefined;
  let capturedBlob: Blob | undefined;
  try {
    const filename = downloadBrowserDataBackup(backup, {
      createObjectURL: (blob) => { capturedBlob = blob; return "blob:local-test"; },
      clickDownload: (url, name) => { clicked = { url, filename: name }; },
      revokeObjectURL: (url) => { revoked = url; },
      defer: (callback) => { deferred = callback; },
    });
    assert.equal(filename, "salon2-browser-backup-2036-02-03T04-05-06-000Z.json");
    assert.deepEqual(clicked, { url: "blob:local-test", filename });
    assert.ok(capturedBlob);
    assert.deepEqual(JSON.parse(await capturedBlob.text()), backup);
    assert.equal(fetched, 0);
    deferred?.();
    assert.equal(revoked, "blob:local-test");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("backup UI is nested behind the server-authenticated admin panel guard", async () => {
  const source = await readFile(new URL("../src/components/admin/AdminPanel.tsx", import.meta.url), "utf8");
  assert.match(source, /if \(!isAdmin \|\| !user\)/);
  assert.match(source, /پشتیبان‌گیری و انتقال اطلاعات/);
  assert.match(source, /دانلود نسخه پشتیبان اطلاعات مرورگر/);
  assert.match(source, /tab === "backup" && <BrowserBackupTab \/>/);
});
