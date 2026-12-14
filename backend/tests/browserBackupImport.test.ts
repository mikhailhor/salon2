import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import type { PrismaClientLike } from "../src/repositories/prismaTypes.js";
import { BACKUP_KEYS, SUPPORTED_BACKUP_KEYS } from "../src/services/browserBackupPreviewService.js";
import { BrowserBackupImportService } from "../src/services/browserBackupImportService.js";

function backup(values: Record<string, unknown>) {
  const all: Record<string, unknown> = {
    [BACKUP_KEYS.categories]: [], [BACKUP_KEYS.services]: [], [BACKUP_KEYS.specialists]: [], [BACKUP_KEYS.lookbook]: [], [BACKUP_KEYS.bookings]: [],
    [BACKUP_KEYS.customers]: [], [BACKUP_KEYS.history]: [], [BACKUP_KEYS.media]: [], [BACKUP_KEYS.sections]: [], [BACKUP_KEYS.settings]: {},
    [BACKUP_KEYS.notifications]: [], [BACKUP_KEYS.audit]: [], [BACKUP_KEYS.cleanupMarker]: true,
    ...values,
  };
  const localStorage = Object.fromEntries(Object.entries(all).map(([key, value]) => [key, JSON.stringify(value)]));
  const exportedKeys = Object.keys(localStorage);
  const integrity = Object.fromEntries(exportedKeys.map((key) => {
    const raw = localStorage[key]; const parsed = JSON.parse(raw);
    return [key, { byteLength: Buffer.byteLength(raw), topLevelArrayCount: Array.isArray(parsed) ? parsed.length : null, sha256: createHash("sha256").update(raw).digest("hex") }];
  }));
  const excludedKeys = [BACKUP_KEYS.auth, "salon-quality", "solene-cinematic"];
  const missingKeys = SUPPORTED_BACKUP_KEYS.filter((key) => !exportedKeys.includes(key));
  return {
    format: "salon2-browser-data-backup", schemaVersion: 1,
    metadata: { application: "salon2", exportedAt: "2036-01-02T03:04:05.000Z", applicationVersion: null, commitId: null, readOnly: true },
    data: { localStorage },
    inventory: {
      localStorage: { supportedKeys: [...SUPPORTED_BACKUP_KEYS], exportedKeys, missingKeys, excludedKeys: excludedKeys.map((key) => ({ key, present: false, reason: "Synthetic test fixture." })), unresolvedKeys: [] },
      sessionStorage: { inspected: true, observedKeyNames: [], excludedValuesReason: "Values not read." },
      indexedDB: { status: "not-present", databaseNames: [], excludedDataReason: "Contents not read." },
      otherBrowserSources: ["Cookies", "In-memory authentication state", "Cache Storage / service worker"].map((source) => ({ source, status: "not-read", reason: "Synthetic fixture." })),
    },
    counts: { supportedStorageKeys: SUPPORTED_BACKUP_KEYS.length, exportedStorageKeys: exportedKeys.length, missingStorageKeys: missingKeys.length, excludedStorageKeys: excludedKeys.length, unresolvedStorageKeys: 0 },
    integrity, warnings: [],
  };
}

function fakePrisma(seed: { categories?: any[]; customers?: any[]; failCreate?: boolean } = {}) {
  const names = ["categories", "services", "customers", "specialists", "bookings", "history", "lookbook", "media", "sections", "notifications", "audit", "imports", "logs", "siteConfig", "salonSettings", "hero", "holidays"] as const;
  const db: Record<string, any> = Object.fromEntries(names.map((name) => [name, []]));
  db.categories.push(...(seed.categories || [])); db.customers.push(...(seed.customers || []));
  db.creates = 0;
  const delegate = (name: string) => ({
    findUnique: async ({ where }: any) => db[name].find((row: any) => Object.entries(where).every(([key, value]) => row[key] === value)) || null,
    findMany: async ({ where }: any = {}) => {
      const conditions = where?.OR || [];
      if (!conditions.length) return [...db[name]];
      return db[name].filter((row: any) => conditions.some((condition: any) => Object.entries(condition).every(([key, filter]) => {
        const accepted = Array.isArray(filter?.in) ? filter.in : [filter];
        return accepted.includes(row[key]);
      })));
    },
    create: async ({ data }: any) => {
      if (seed.failCreate) throw new Error("synthetic create failure");
      if (db[name].some((row: any) => row.id === data.id || (name === "imports" && row.backupSha256 === data.backupSha256) || (name === "sections" && row.key === data.key))) throw Object.assign(new Error("duplicate"), { code: "P2002" });
      db.creates++;
      const row = { ...data };
      db[name].push(row);
      return row;
    },
    createMany: async ({ data }: any) => { for (const row of data) await delegate(name).create({ data: row }); return { count: data.length }; },
  });
  const prisma: any = {
    serviceCategory: delegate("categories"), legacyService: delegate("services"), customerProfile: delegate("customers"),
    specialist: delegate("specialists"), booking: delegate("bookings"), customerServiceHistory: delegate("history"), lookbookEntry: delegate("lookbook"),
    mediaAsset: delegate("media"), cmsSection: delegate("sections"), customerNotification: delegate("notifications"), activityLog: delegate("logs"),
    browserDataImport: delegate("imports"), siteConfiguration: delegate("siteConfig"), salonSettings: delegate("salonSettings"), cmsHero: delegate("hero"), holiday: delegate("holidays"),
    $queryRaw: async () => [],
    $transaction: async (callback: (tx: any) => Promise<unknown>) => {
      const before = structuredClone(db);
      try { return await callback(prisma); }
      catch (error) { for (const name of names) db[name] = before[name]; db.creates = before.creates; throw error; }
    },
  };
  return { prisma: prisma as PrismaClientLike, db };
}

const category = (id: string, slug: string, parentId: string | null = null) => ({ id, slug, nameFa: `فارسی ${id}`, nameEn: `English ${id}`, descriptionFa: "توضیح", descriptionEn: "description", parentId, order: 4, isActive: true, price: 250000, durationMinutes: 60, depositEnabled: false, depositType: "percent", depositValue: 0 });
const customer = (id: string, phone: string) => ({ id, fullName: "Synthetic Customer", name: "Synthetic", familyName: "Customer", phone, email: `${id}@example.test`, password: "NEVER_IMPORT_PLAINTEXT_PASSWORD", role: "customer", createdAt: "2035-01-01T00:00:00.000Z", avatar: "/images/synthetic/avatar.jpg", notes: "fixture note" });

test("import planning validates exact versioned digests and performs no database writes", async () => {
  const { prisma, db } = fakePrisma();
  const service = new BrowserBackupImportService(prisma, () => new Date("2036-01-03T00:00:00Z"));
  const source = backup({ [BACKUP_KEYS.categories]: [category("cat-import", "cat-import")], [BACKUP_KEYS.customers]: [customer("cust-import", "+15550101")] });
  const plan = await service.createPlan(source, "admin-fixture");
  assert.equal(plan.totals.importable, 2);
  assert.equal(plan.byEntity.categories.importable, 1);
  assert.equal(plan.byEntity.customers.importable, 1);
  assert.equal(db.creates, 0);
  const broken = structuredClone(source);
  broken.data.localStorage[BACKUP_KEYS.categories] = JSON.stringify([category("cat-tampered", "cat-tampered")]);
  await assert.rejects(() => service.createPlan(broken, "admin-fixture"), { code: "BACKUP_TAMPERED" });
  assert.equal(db.creates, 0);
});

test("explicit insert-only commit preserves source IDs, ignores plaintext credentials, reports unsupported entities, and is idempotent", async () => {
  const { prisma, db } = fakePrisma();
  const service = new BrowserBackupImportService(prisma);
  const source = backup({
    [BACKUP_KEYS.categories]: [category("cat-root", "cat-root"), category("cat-child", "cat-child", "cat-root")],
    [BACKUP_KEYS.customers]: [customer("cust-safe", "+15550102")],
    [BACKUP_KEYS.bookings]: [{ id: "bk-not-imported", customerId: "guest-id", categoryId: "cat-root", specialistId: "spec-id", date: "2036-01-09", jalaliDate: "1414/10/20", timeSlot: "09:00", customerName: "Synthetic Guest", customerPhone: "+15550999", status: "pending", totalPrice: 250000, depositAmount: 0, remainingAmount: 250000, paymentStatus: "unpaid", durationMinutes: 60 }],
  });
  const plan = await service.createPlan(source, "admin-fixture");
  assert.equal(plan.totals.importable, 3);
  assert.equal(plan.byEntity.bookings.skipped, 1);
  await assert.rejects(() => service.commit(source, "admin-fixture", plan.planToken, "not the confirmation"), { code: "IMPORT_CONFIRMATION_REQUIRED" });
  const confirmation = `IMPORT ${plan.backupSha256.slice(0, 12)}`;
  const result = await service.commit(source, "admin-fixture", plan.planToken, confirmation);
  assert.equal(result.imported, 3);
  assert.deepEqual(db.categories.map((row) => row.id).sort(), ["cat-child", "cat-root"]);
  assert.equal(db.categories.find((row) => row.id === "cat-child").parentId, "cat-root");
  assert.equal(db.customers[0].id, "cust-safe");
  assert.equal("password" in db.customers[0], false);
  assert.equal("role" in db.customers[0], false);
  assert.equal(result.unsupported, 0);
  const repeated = await service.commit(source, "admin-fixture", plan.planToken, confirmation);
  assert.equal(repeated.alreadyImported, true);
  assert.equal(db.categories.length, 2);
  assert.equal(db.customers.length, 1);
  assert.equal(db.imports.length, 1);
});

test("existing ID, slug, phone and email conflicts are reported without overwrite", async () => {
  const { prisma, db } = fakePrisma({ categories: [{ id: "same-id", slug: "original-slug" }], customers: [{ id: "same-customer", phone: "+15550103", email: "existing@example.test", fullName: "Original" }] });
  const service = new BrowserBackupImportService(prisma);
  const source = backup({
    [BACKUP_KEYS.categories]: [category("same-id", "new-slug"), category("new-id", "original-slug")],
    [BACKUP_KEYS.customers]: [customer("same-customer", "+15550104"), customer("new-customer", "+15550103"), { ...customer("email-collision", "+15550105"), email: "existing@example.test" }],
  });
  const plan = await service.createPlan(source, "admin-fixture");
  assert.equal(plan.byEntity.categories.conflicting, 2);
  assert.equal(plan.byEntity.customers.conflicting, 3);
  assert.equal(db.creates, 0);
  assert.equal(db.categories[0].slug, "original-slug");
  assert.equal(db.customers[0].fullName, "Original");
});

test("transaction failure leaves all import targets unchanged", async () => {
  const { prisma, db } = fakePrisma({ failCreate: true });
  const service = new BrowserBackupImportService(prisma);
  const source = backup({ [BACKUP_KEYS.categories]: [category("cat-rollback", "cat-rollback")] });
  const plan = await service.createPlan(source, "admin-fixture");
  await assert.rejects(() => service.commit(source, "admin-fixture", plan.planToken, `IMPORT ${plan.backupSha256.slice(0, 12)}`), { code: "IMPORT_TRANSACTION_FAILED" });
  assert.equal(db.categories.length, 0);
  assert.equal(db.imports.length, 0);
  assert.equal(db.logs.length, 0);
});
