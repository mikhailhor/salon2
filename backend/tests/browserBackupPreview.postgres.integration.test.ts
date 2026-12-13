import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import test from "node:test";
import { buildApp } from "../src/app.js";
import { createPrismaClient } from "../src/db.js";
import type { PrismaClientLike } from "../src/repositories/prismaTypes.js";
import { PrismaBrowserBackupPreviewRepository, BrowserBackupPreviewService, SUPPORTED_BACKUP_KEYS } from "../src/services/browserBackupPreviewService.js";
import { SalonService } from "../src/services/salonService.js";

// Integration tests only target the ephemeral PostgreSQL service provisioned by
// GitHub Actions. Local DATABASE_URL / .env values are never used by this test.
const testDatabaseUrl = process.env.CI === "true" ? process.env.TEST_DATABASE_URL : undefined;
const origin = "https://preview-ci.salon.invalid";

function emptySyntheticBackup(customers: unknown[] = []) {
  const values: Record<string, unknown> = {
    salon_categories_v2: [], salon_specialists_v2: [], salon_lookbook_v2: [], salon_bookings_v2: [],
    salon_customers_v2: customers, salon_history_v2: [], salon_media_v2: [], salon_sections_v2: [],
    salon_settings_v2: {}, salon_notifications_v2: [], salon_audit_v2: [], salon_non_brow_subs_cleanup_v1: true,
  };
  const localStorage = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, JSON.stringify(value)]));
  const exportedKeys = Object.keys(localStorage);
  const integrity = Object.fromEntries(exportedKeys.map((key) => {
    const raw = localStorage[key];
    return [key, { byteLength: Buffer.byteLength(raw), topLevelArrayCount: Array.isArray(JSON.parse(raw)) ? (JSON.parse(raw) as unknown[]).length : null, sha256: createHash("sha256").update(raw).digest("hex") }];
  }));
  const excludedKeys = ["salon_auth_v2", "salon-quality", "solene-cinematic"];
  const missingKeys = SUPPORTED_BACKUP_KEYS.filter((key) => !exportedKeys.includes(key));
  return {
    format: "salon2-browser-data-backup", schemaVersion: 1,
    metadata: { application: "salon2", exportedAt: "2036-01-02T03:04:05.000Z", applicationVersion: null, commitId: null, readOnly: true },
    data: { localStorage },
    inventory: {
      localStorage: { supportedKeys: [...SUPPORTED_BACKUP_KEYS], exportedKeys, missingKeys, excludedKeys: excludedKeys.map((key) => ({ key, present: false, reason: "Synthetic test fixture omission." })), unresolvedKeys: [] },
      sessionStorage: { inspected: true, observedKeyNames: [], excludedValuesReason: "Values not read." },
      indexedDB: { status: "not-present", databaseNames: [], excludedDataReason: "Contents not opened." },
      otherBrowserSources: [{ source: "Cookies", status: "not-read", reason: "not read" }, { source: "In-memory authentication state", status: "not-read", reason: "not read" }, { source: "Cache Storage / service worker", status: "not-used-by-app-source-audit", reason: "none found" }],
    },
    counts: { supportedStorageKeys: SUPPORTED_BACKUP_KEYS.length, exportedStorageKeys: exportedKeys.length, missingStorageKeys: missingKeys.length, excludedStorageKeys: excludedKeys.length, unresolvedStorageKeys: 0 },
    integrity, warnings: [],
  };
}

async function allReadCounts(prisma: PrismaClientLike) {
  const [categories, specialists, bookings, customers, history, lookbook, media, sections, notifications, audit, settings, holidays, phones, socials, hero] = await Promise.all([
    prisma.serviceCategory.count(), prisma.specialist.count(), prisma.booking.count(), prisma.customerProfile.count(), prisma.customerServiceHistory.count(), prisma.lookbookEntry.count(), prisma.mediaAsset.count(), prisma.cmsSection.count(), prisma.customerNotification.count(), prisma.activityLog.count(), prisma.salonSettings.count(), prisma.holiday.count(), prisma.sitePhone.count(), prisma.siteSocialLink.count(), prisma.cmsHero.count(),
  ]);
  return { categories, specialists, bookings, customers, history, lookbook, media, sections, notifications, audit, settings, holidays, phones, socials, hero };
}

test("PostgreSQL migration preview performs only read methods and leaves disposable CI data unchanged", { skip: !testDatabaseUrl }, async (t) => {
  const prisma = await createPrismaClient(testDatabaseUrl!) as PrismaClientLike;
  const blockedWriteCalls: string[] = [];
  const customerProfileQueries: Array<{ method: string; args: any }> = [];
  const credentialQueries: string[] = [];
  const logLines: string[] = [];
  const loggerStream = { write(chunk: string) { logLines.push(chunk); } };
  const readMethods = new Set(["findMany", "findUnique", "findFirst", "count", "aggregate", "groupBy"]);
  const readOnly = new Proxy(prisma as any, {
    get(target, property) {
      if (property === "$transaction" || property === "$executeRaw") return (..._args: unknown[]) => { blockedWriteCalls.push(String(property)); throw new Error("write method blocked in preview integration fixture"); };
      if (property === "$disconnect") return target[property].bind(target);
      const delegate = target[property];
      if (!delegate || typeof delegate !== "object") return delegate;
      return new Proxy(delegate, {
        get(delegateTarget, method) {
          const value = Reflect.get(delegateTarget, method, delegateTarget);
          if (typeof value !== "function") return value;
          if (String(property).toLowerCase().includes("credential")) return (..._args: unknown[]) => { credentialQueries.push(`${String(property)}.${String(method)}`); throw new Error("credential records are outside preview scope"); };
          if (String(property) === "customerProfile" && String(method) === "findMany") return (args: unknown) => { customerProfileQueries.push({ method: String(method), args }); return value.call(delegateTarget, args); };
          if (!readMethods.has(String(method))) return (..._args: unknown[]) => { blockedWriteCalls.push(`${String(property)}.${String(method)}`); throw new Error("write method blocked in preview integration fixture"); };
          return value.bind(delegateTarget);
        },
      });
    },
  }) as PrismaClientLike;

  const syntheticSession = `synthetic-preview-session-${randomUUID()}`;
  const csrf = `synthetic-preview-csrf-${randomUUID()}`;
  const auth = { authenticate: async (token?: string) => token === syntheticSession ? { id: "synthetic-admin", username: "synthetic-admin" } : null, verifyCsrf: async (token?: string, candidate?: string) => token === syntheticSession && candidate === csrf };
  const app = buildApp(new SalonService({} as never), {
    adminAuth: auth as never,
    allowedAdminOrigins: [origin],
    browserBackupPreview: new BrowserBackupPreviewService(new PrismaBrowserBackupPreviewRepository(readOnly)),
    logger: { level: "info", redact: ["req.body", "req.headers.cookie", "req.headers.x-csrf-token"], stream: loggerStream } as never,
  });
  await app.ready();
  t.after(async () => { await app.close(); await prisma.$disconnect(); });

  const before = await allReadCounts(prisma);
  const pii = {
    id: "synthetic-preview-customer-id",
    name: "SYNTHETIC_PII_NAME_7D8A",
    fullName: "SYNTHETIC_PII_FULL_NAME_4C2B",
    familyName: "SYNTHETIC_PII_FAMILY_9F1A",
    phone: "SYNTHETIC_PII_PHONE_5550109",
    email: "synthetic-pii-31@example.test",
    avatar: "SYNTHETIC_PII_AVATAR_PATH",
    notes: "SYNTHETIC_PII_NOTES_1B3D",
    password: "SYNTHETIC_PLAINTEXT_PASSWORD_2E5C",
    createdAt: "2036-01-01T00:00:00.000Z",
    role: "customer",
  };
  const backup = emptySyntheticBackup([pii]);
  const response = await app.inject({
    method: "POST", url: "/api/admin/migration-preview",
    headers: { origin, cookie: `linda_admin_session=${syntheticSession}`, "x-csrf-token": csrf, "content-type": "application/json" },
    payload: JSON.stringify(backup),
  });
  const after = await allReadCounts(prisma);
  assert.equal(response.statusCode, 200, "the preview should run against the disposable CI PostgreSQL database");
  assert.deepEqual(after, before, "table record counts must be identical before and after preview");
  assert.deepEqual(blockedWriteCalls, [], "no Prisma write method or transaction method may be invoked");
  assert.deepEqual(credentialQueries, [], "credential hash delegates are never queried");
  assert.equal(response.headers["cache-control"], "no-store");
  assert.equal(response.json().data.noDatabaseWritesPerformed, true);
  assert.equal(response.json().data.confirmation, "No database writes performed");
  const report = response.json().data;
  const privateValues = [pii.name, pii.fullName, pii.familyName, pii.phone, pii.email, pii.avatar, pii.notes, pii.password, "SYNTHETIC_DATABASE_PASSWORD_HASH_NEVER_RETURN"];
  for (const value of privateValues) {
    assert.equal(response.body.includes(value), false, `API response leaked a synthetic private value: ${value}`);
    assert.equal(logLines.join("").includes(value), false, `server logs leaked a synthetic private value: ${value}`);
  }
  assert.equal(report.entities.bookings.customerPhoneMatchingUsed, false);
  assert.equal(report.entities.customers.credentialValuesReturned, false);
  assert.ok(report.entities.customers.unverifiedFields.includes("password"));
  assert.ok(report.entities.customers.unverifiedFields.includes("avatarAssetBytes"));
  assert.match(response.body, /customerPhoneMatchingUsed|credentialValuesReturned|unverifiedFields/);
  const profileComparisonQueries = customerProfileQueries.filter((query) => Boolean(query.args.select?.phone));
  assert.ok(profileComparisonQueries.length > 0);
  for (const query of profileComparisonQueries) {
    const select = query.args.select;
    assert.ok(select.fullName && select.name && select.familyName && select.phone && select.email && select.avatarUrl && select.notes && select.createdAt);
    assert.equal("password" in select, false);
    assert.equal("passwordHash" in select, false);
    assert.equal("credential" in select, false);
  }
});
