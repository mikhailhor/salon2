import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import test from "node:test";
import { buildApp } from "../src/app.js";
import { createPrismaClient } from "../src/db.js";
import type { PrismaClientLike } from "../src/repositories/prismaTypes.js";
import { SalonService } from "../src/services/salonService.js";
import { BrowserBackupImportService } from "../src/services/browserBackupImportService.js";
import { BACKUP_KEYS, SUPPORTED_BACKUP_KEYS } from "../src/services/browserBackupPreviewService.js";

const testDatabaseUrl = process.env.CI === "true" ? process.env.TEST_DATABASE_URL : undefined;
const origin = "https://import-ci.salon.invalid";
function syntheticBackup(prefix: string) {
  const data: Record<string, unknown> = {
    [BACKUP_KEYS.categories]: [{ id: `${prefix}-category`, slug: `${prefix}-category`, nameFa: "Synthetic Category", nameEn: "Synthetic Category", parentId: null, order: 11, isActive: true, price: 200000, durationMinutes: 60, depositEnabled: false, depositType: "percent", depositValue: 0 }],
    [BACKUP_KEYS.customers]: [{ id: `${prefix}-customer`, name: "Synthetic", familyName: "Customer", fullName: "Synthetic Customer", phone: `+1555${Math.floor(Math.random() * 1e7).toString().padStart(7, "0")}`, email: `${prefix}@example.test`, password: "SYNTHETIC_PLAINTEXT_CREDENTIAL_NEVER_IMPORTED", role: "customer", createdAt: "2036-01-01T00:00:00.000Z", notes: "Synthetic test notes" }],
    [BACKUP_KEYS.bookings]: [], [BACKUP_KEYS.specialists]: [], [BACKUP_KEYS.lookbook]: [], [BACKUP_KEYS.history]: [], [BACKUP_KEYS.media]: [],
    [BACKUP_KEYS.sections]: [], [BACKUP_KEYS.settings]: {}, [BACKUP_KEYS.notifications]: [], [BACKUP_KEYS.audit]: [], [BACKUP_KEYS.cleanupMarker]: true,
  };
  const localStorage = Object.fromEntries(Object.entries(data).map(([key, value]) => [key, JSON.stringify(value)]));
  const exportedKeys = Object.keys(localStorage);
  const integrity = Object.fromEntries(exportedKeys.map((key) => {
    const raw = localStorage[key]; const parsed = JSON.parse(raw);
    return [key, { byteLength: Buffer.byteLength(raw), topLevelArrayCount: Array.isArray(parsed) ? parsed.length : null, sha256: createHash("sha256").update(raw).digest("hex") }];
  }));
  const excludedKeys = [BACKUP_KEYS.auth, "salon-quality", "solene-cinematic"];
  const missingKeys = SUPPORTED_BACKUP_KEYS.filter((key) => !exportedKeys.includes(key));
  return {
    format: "salon2-browser-data-backup", schemaVersion: 1,
    metadata: { application: "salon2", exportedAt: "2036-01-01T00:00:00.000Z", applicationVersion: null, commitId: null, readOnly: true },
    data: { localStorage },
    inventory: {
      localStorage: { supportedKeys: [...SUPPORTED_BACKUP_KEYS], exportedKeys, missingKeys, excludedKeys: excludedKeys.map((key) => ({ key, present: false, reason: "Synthetic integration fixture." })), unresolvedKeys: [] },
      sessionStorage: { inspected: true, observedKeyNames: [], excludedValuesReason: "Values not read." },
      indexedDB: { status: "not-present", databaseNames: [], excludedDataReason: "Contents not read." },
      otherBrowserSources: ["Cookies", "In-memory authentication state", "Cache Storage / service worker"].map((source) => ({ source, status: "not-read", reason: "Synthetic integration fixture." })),
    },
    counts: { supportedStorageKeys: SUPPORTED_BACKUP_KEYS.length, exportedStorageKeys: exportedKeys.length, missingStorageKeys: missingKeys.length, excludedStorageKeys: excludedKeys.length, unresolvedStorageKeys: 0 },
    integrity, warnings: [],
  };
}

test("PostgreSQL import is authenticated, insert-only, privacy-safe, transactional, and repeat-idempotent", { skip: !testDatabaseUrl }, async (t) => {
  const prisma = await createPrismaClient(testDatabaseUrl!) as PrismaClientLike;
  const suffix = randomUUID().replaceAll("-", "");
  const adminId = `synthetic-import-admin-${suffix}`;
  const authToken = `synthetic-import-session-${suffix}`;
  const csrf = `synthetic-import-csrf-${suffix}`;
  const backup = syntheticBackup(`synthetic-${suffix}`);
  const backupSha = createHash("sha256").update(JSON.stringify(backup)).digest("hex");
  const categoryId = `synthetic-${suffix}-category`;
  const customerId = `synthetic-${suffix}-customer`;
  const phone = JSON.parse(backup.data.localStorage[BACKUP_KEYS.customers])[0].phone;
  await prisma.adminAccount.create({ data: { id: adminId, username: adminId, passwordHash: "synthetic-test-hash-only" } });
  const auth = {
    authenticate: async (token?: string) => token === authToken ? { id: adminId, username: adminId } : null,
    verifyCsrf: async (token?: string, candidate?: string) => token === authToken && candidate === csrf,
  };
  const importer = new BrowserBackupImportService(prisma);
  const app = buildApp(new SalonService({} as never), {
    adminAuth: auth as never, allowedAdminOrigins: [origin], browserBackupImporter: importer,
  });
  await app.ready();
  t.after(async () => {
    await app.close();
    await prisma.browserDataImport.deleteMany({ where: { backupSha256: backupSha } });
    await prisma.activityLog.deleteMany({ where: { actorAdminId: adminId } });
    await prisma.customerProfile.deleteMany({ where: { id: customerId } });
    await prisma.serviceCategory.deleteMany({ where: { id: categoryId } });
    await prisma.adminAccount.deleteMany({ where: { id: adminId } });
    await prisma.$disconnect();
  });

  const url = "/api/admin/migration-import/plan";
  const unauthenticated = await app.inject({ method: "POST", url, headers: { origin, "content-type": "application/json" }, payload: JSON.stringify({ backup }) });
  assert.equal(unauthenticated.statusCode, 401);
  const baseHeaders = { origin, cookie: `linda_admin_session=${authToken}`, "x-csrf-token": csrf, "content-type": "application/json" };
  const beforeCategoryCount = await prisma.serviceCategory.count();
  const beforeCustomerCount = await prisma.customerProfile.count();
  const planResponse = await app.inject({ method: "POST", url, headers: baseHeaders, payload: JSON.stringify({ backup }) });
  assert.equal(planResponse.statusCode, 200);
  assert.equal(planResponse.headers["cache-control"], "no-store");
  const plan = planResponse.json().data;
  assert.equal(plan.totals.importable, 2);
  assert.equal(await prisma.serviceCategory.count(), beforeCategoryCount, "plan must be read-only");
  assert.equal(await prisma.customerProfile.count(), beforeCustomerCount, "plan must be read-only");

  const confirmation = `IMPORT ${plan.backupSha256.slice(0, 12)}`;
  const commitUrl = "/api/admin/migration-import/commit";
  const unconfirmed = await app.inject({ method: "POST", url: commitUrl, headers: baseHeaders, payload: JSON.stringify({ backup, planToken: plan.planToken, confirmation: "no" }) });
  assert.equal(unconfirmed.statusCode, 400);
  assert.equal(await prisma.serviceCategory.count(), beforeCategoryCount);
  const commit = await app.inject({ method: "POST", url: commitUrl, headers: baseHeaders, payload: JSON.stringify({ backup, planToken: plan.planToken, confirmation }) });
  assert.equal(commit.statusCode, 200, commit.body);
  const report = commit.json().data;
  assert.equal(report.imported, 2);
  assert.equal(await prisma.serviceCategory.count(), beforeCategoryCount + 1);
  assert.equal(await prisma.customerProfile.count(), beforeCustomerCount + 1);
  assert.equal(await prisma.serviceCategory.findUnique({ where: { id: categoryId } }).then((row) => row?.sortOrder), 11);
  const importedCustomer = await prisma.customerProfile.findUnique({ where: { id: customerId }, include: { credential: true } }) as any;
  assert.equal(importedCustomer.phone, phone);
  assert.equal(importedCustomer.credential, null, "plaintext browser credentials must never become credentials");
  for (const sentinel of [phone, "SYNTHETIC_PLAINTEXT_CREDENTIAL_NEVER_IMPORTED", "Synthetic Customer", "Synthetic test notes"]) assert.equal(commit.body.includes(sentinel), false);
  const repeated = await app.inject({ method: "POST", url: commitUrl, headers: baseHeaders, payload: JSON.stringify({ backup, planToken: plan.planToken, confirmation }) });
  assert.equal(repeated.statusCode, 200);
  assert.equal(repeated.json().data.alreadyImported, true);
  assert.equal(await prisma.serviceCategory.count(), beforeCategoryCount + 1);
  assert.equal(await prisma.customerProfile.count(), beforeCustomerCount + 1);
  assert.equal((await prisma.browserDataImport.findUnique({ where: { backupSha256: plan.backupSha256 } }))?.adminId, adminId);
});
