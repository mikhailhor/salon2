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

function fakePrisma(seed: { categories?: any[]; customers?: any[]; specialists?: any[]; bookings?: any[]; media?: any[]; lookbook?: any[]; failCreate?: boolean } = {}) {
  const names = ["categories", "services", "customers", "specialists", "bookings", "history", "lookbook", "media", "sections", "notifications", "audit", "imports", "logs", "siteConfig", "salonSettings", "hero", "holidays"] as const;
  const db: Record<string, any> = Object.fromEntries(names.map((name) => [name, []]));
  db.categories.push(...(seed.categories || [])); db.customers.push(...(seed.customers || [])); db.specialists.push(...(seed.specialists || [])); db.bookings.push(...(seed.bookings || [])); db.media.push(...(seed.media || [])); db.lookbook.push(...(seed.lookbook || []));
  db.creates = 0;
  const delegate = (name: string) => ({
    findUnique: async ({ where }: any) => db[name].find((row: any) => Object.entries(where).every(([key, value]) => row[key] === value)) || null,
    findMany: async ({ where }: any = {}) => {
      const matches = (row: any, condition: any) => Object.entries(condition ?? {}).every(([key, filter]: [string, any]) => {
        if (filter && typeof filter === "object" && Array.isArray(filter.in)) return filter.in.includes(row[key]);
        return row[key] === filter;
      });
      if (where?.OR) return db[name].filter((row: any) => where.OR.some((condition: any) => matches(row, condition)));
      if (where && Object.keys(where).length) return db[name].filter((row: any) => matches(row, where));
      return [...db[name]];
    },
    create: async ({ data }: any) => {
      if (seed.failCreate) throw new Error("synthetic create failure");
      if (db[name].some((row: any) => data.id !== undefined && row.id === data.id || name === "imports" && row.backupSha256 === data.backupSha256 || name === "sections" && data.key !== undefined && row.key === data.key)) throw Object.assign(new Error("duplicate"), { code: "P2002" });
      db.creates++;
      const row = { ...data };
      db[name].push(row);
      return row;
    },
    update: async ({ where, data }: any) => { const row = db[name].find((item: any) => Object.entries(where).every(([key, value]) => item[key] === value)); if (!row) throw new Error("not found"); Object.assign(row, data); return row; },
    createMany: async ({ data }: any) => { for (const row of data) await delegate(name).create({ data: row }); return { count: data.length }; },
  });
  const prisma: any = {
    serviceCategory: delegate("categories"), legacyService: delegate("services"), customerProfile: delegate("customers"),
    customerCredential: { findMany: async ({ where }: any) => db.customers.filter((row: any) => where.customerId.in.includes(row.id)).flatMap((row: any) => row.credential?.create ? [{ customerId: row.id, ...row.credential.create }] : []) },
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
  const customerReview = plan.review.records.find((record: any) => record.entity === "customers");
  assert.equal(customerReview.status, "importable");
  assert.equal(customerReview.reasonCode, "customer-profile-and-credential-importable-scrypt-hash");
  assert.deepEqual(customerReview.fields, ["password"]);
  assert.equal(JSON.stringify(plan.review).includes("NEVER_IMPORT_PLAINTEXT_PASSWORD"), false);
  assert.equal(db.creates, 0);
  const broken = structuredClone(source);
  broken.data.localStorage[BACKUP_KEYS.categories] = JSON.stringify([category("cat-tampered", "cat-tampered")]);
  await assert.rejects(() => service.createPlan(broken, "admin-fixture"), { code: "BACKUP_TAMPERED" });
  assert.equal(db.creates, 0);
});

test("customer review records exactly reconcile with every customer counter and reason", async (t) => {
  const valid = customer("customer-valid", "+15550119");
  const cases: Array<{ name: string; rows: any[]; seed?: any; status: "importable" | "skipped" | "conflicting" | "unsupported"; reasonCode: string; fields: string[] }> = [
    { name: "required profile field failure", rows: [{ ...valid, fullName: "x" }], status: "skipped", reasonCode: "required-customer-profile-fields-invalid", fields: ["fullName"] },
    // Regression for the previous mismatch: planning incremented unsupported for an invalid avatar,
    // while record diagnostics fell through and labeled the same customer skipped.
    { name: "invalid avatar path counter and record status reconcile", rows: [{ ...valid, avatar: "https://cdn.invalid/customer.jpg" }], status: "unsupported", reasonCode: "customer-avatar-path-unsupported", fields: ["avatar"] },
    { name: "missing legacy password", rows: [Object.fromEntries(Object.entries(valid).filter(([key]) => key !== "password"))], status: "unsupported", reasonCode: "customer-credential-missing-or-invalid-length", fields: ["password"] },
    { name: "empty legacy password", rows: [{ ...valid, password: "" }], status: "unsupported", reasonCode: "customer-credential-missing-or-invalid-length", fields: ["password"] },
    { name: "oversized legacy password", rows: [{ ...valid, password: "x".repeat(1025) }], status: "unsupported", reasonCode: "customer-credential-missing-or-invalid-length", fields: ["password"] },
    { name: "untrusted role", rows: [{ ...valid, role: "admin" }], status: "unsupported", reasonCode: "untrusted-role-not-imported", fields: ["role"] },
    { name: "duplicate source customer ID", rows: [{ ...valid, phone: "+15550120", email: "one@example.test" }, { ...valid, phone: "+15550121", email: "two@example.test" }], status: "conflicting", reasonCode: "duplicate-source-customer-id", fields: ["id"] },
    { name: "duplicate source phone", rows: [{ ...valid, id: "phone-a", phone: "+15550125", email: "a@example.test" }, { ...valid, id: "phone-b", phone: "+15550125", email: "b@example.test" }], status: "conflicting", reasonCode: "duplicate-source-customer-phone", fields: ["phone"] },
    { name: "duplicate source email", rows: [{ ...valid, id: "email-a", phone: "+15550126", email: "duplicate@example.test" }, { ...valid, id: "email-b", phone: "+15550127", email: "duplicate@example.test" }], status: "conflicting", reasonCode: "duplicate-source-customer-email", fields: ["email"] },
    { name: "existing database customer ID", rows: [{ ...valid, id: "existing-customer", phone: "+15550122", email: "id-collision@example.test" }], seed: { customers: [{ id: "existing-customer", phone: "+15550199", email: "other@example.test" }] }, status: "conflicting", reasonCode: "existing-database-customer-id", fields: ["id"] },
    { name: "existing phone collision", rows: [{ ...valid, phone: "+15550123", email: "phone-collision@example.test" }], seed: { customers: [{ id: "other-customer", phone: "+15550123", email: "other@example.test" }] }, status: "conflicting", reasonCode: "existing-database-customer-phone", fields: ["phone"] },
    { name: "existing email collision", rows: [{ ...valid, phone: "+15550124", email: "email-collision@example.test" }], seed: { customers: [{ id: "other-customer", phone: "+15550198", email: "email-collision@example.test" }] }, status: "conflicting", reasonCode: "existing-database-customer-email", fields: ["email"] },
    { name: "valid customer", rows: [valid], status: "importable", reasonCode: "customer-profile-and-credential-importable-scrypt-hash", fields: ["password"] },
  ];
  for (const scenario of cases) await t.test(scenario.name, async () => {
    const source = backup({ [BACKUP_KEYS.customers]: scenario.rows });
    const plan = await new BrowserBackupImportService(fakePrisma(scenario.seed).prisma).createPlan(source, "admin-customer-review");
    const records = plan.review.records.filter((record: any) => record.entity === "customers");
    const countStatus = scenario.status;
    assert.equal(plan.byEntity.customers[countStatus], scenario.rows.length);
    assert.deepEqual(records.map((record: any) => ({ status: record.status, reasonCode: record.reasonCode, fields: record.fields })), scenario.rows.map(() => ({ status: scenario.status, reasonCode: scenario.reasonCode, fields: scenario.fields })));
    for (const status of ["importable", "skipped", "conflicting", "unsupported"] as const) {
      assert.equal(records.filter((record: any) => record.status === status).length, plan.byEntity.customers[status]);
    }
    assert.equal(JSON.stringify(records).includes("NEVER_IMPORT_PLAINTEXT_PASSWORD"), false);
    assert.equal(JSON.stringify(records).includes(String(scenario.rows[0]?.phone ?? "")), false);
  });
});

test("untrusted customer role is classified unsupported and cannot create an admin identity", async () => {
  const { prisma, db } = fakePrisma();
  const source = backup({ [BACKUP_KEYS.customers]: [{ ...customer("cust-role-admin", "+15550109"), role: "admin" }] });
  const plan = await new BrowserBackupImportService(prisma).createPlan(source, "admin-fixture");
  assert.equal(plan.byEntity.customers.unsupported, 1);
  assert.equal(plan.byEntity.customers.importable, 0);
  const customerReview = plan.review.records.find((record: any) => record.entity === "customers");
  assert.deepEqual({ status: customerReview.status, reasonCode: customerReview.reasonCode, fields: customerReview.fields }, {
    status: "unsupported", reasonCode: "untrusted-role-not-imported", fields: ["role"],
  });
  assert.equal(db.customers.length, 0);
});

test("explicit insert-only commit preserves IDs, hashes legacy customer passwords, reports unsupported entities, and is idempotent", async () => {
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
  assert.equal(result.verification?.status, "verified", JSON.stringify(result.verification));
  assert.ok((result.verification?.checksTotal ?? 0) >= 2);
  assert.deepEqual(db.categories.map((row) => row.id).sort(), ["cat-child", "cat-root"]);
  assert.equal(db.categories.find((row) => row.id === "cat-child").parentId, "cat-root");
  assert.equal(db.customers[0].id, "cust-safe");
  assert.equal("password" in db.customers[0], false);
  assert.equal("role" in db.customers[0], false);
  assert.match(db.customers[0].credential.create.passwordHash, /^scrypt\$32768\$8\$1\$/);
  assert.equal(db.customers[0].credential.create.passwordHash.includes("NEVER_IMPORT_PLAINTEXT_PASSWORD"), false);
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

const relationSpecialist = (id: string, categoryIds = ["root-a"]) => ({ id, name: "Synthetic Specialist", nameEn: "Synthetic Specialist", role: "stylist", bio: "synthetic", image: "/images/specialist.jpg", categoryIds, isActive: true, capacityPerSlot: 1, workingHours: Array.from({ length: 7 }, (_, dayOfWeek) => ({ dayOfWeek, isWorking: dayOfWeek < 5, start: "09:00", end: "17:00", breaks: [] })), daysOff: [] });
const relationBooking = (overrides: Record<string, unknown> = {}) => ({ id: "booking-a", customerId: "customer-a", categoryId: "root-a", subCategoryId: "child-a", serviceId: "child-a", specialistId: "specialist-a", date: "2036-01-09", jalaliDate: "1414/10/20", timeSlot: "09:00", status: "pending", totalPrice: 250000, depositAmount: 0, remainingAmount: 250000, durationMinutes: 60, customerName: "Synthetic Customer", customerPhone: "+15550102", ...overrides });
const relationHistory = (overrides: Record<string, unknown> = {}) => ({ id: "history-a", customerId: "customer-a", bookingId: "booking-a", categoryId: "child-a", specialistId: "specialist-a", date: "2036-01-09", jalaliDate: "1414/10/20", specialistName: "Synthetic Specialist", serviceName: "Synthetic Service", pricePaid: 250000, status: "completed", ...overrides });
const relationLookbook = (overrides: Record<string, unknown> = {}) => ({ id: "lookbook-a", titleFa: "نمونه", titleEn: "Example", categoryId: "root-a", subCategoryId: "child-a", mediaType: "single", ...overrides });
function relationBackup(options: { categories?: any[]; customers?: any[]; specialists?: any[]; bookings?: any[]; history?: any[]; lookbook?: any[] }) {
  return backup({
    [BACKUP_KEYS.categories]: options.categories ?? [], [BACKUP_KEYS.customers]: options.customers ?? [],
    [BACKUP_KEYS.specialists]: options.specialists ?? [], [BACKUP_KEYS.bookings]: options.bookings ?? [],
    [BACKUP_KEYS.history]: options.history ?? [], [BACKUP_KEYS.lookbook]: options.lookbook ?? [],
  });
}

 test("planned booking/history relationships require the exact linked customer, date, specialist, and service category", async (t) => {
  const root = category("root-a", "root-a"); const child = category("child-a", "child-a", "root-a");
  const rootB = category("root-b", "root-b"); const childB = category("child-b", "child-b", "root-b");
  const valid = relationBackup({ categories: [root, child], customers: [customer("customer-a", "+15550102")], specialists: [relationSpecialist("specialist-a")], bookings: [relationBooking()], history: [relationHistory()] });
  const { prisma } = fakePrisma();
  const service = new BrowserBackupImportService(prisma);
  const validPlan = await service.createPlan(valid, "admin-fixture");
  assert.equal(validPlan.byEntity.bookings.importable, 1);
  assert.equal(validPlan.byEntity.history.importable, 1);

  const mismatches = [
    { label: "a different customer", history: relationHistory({ customerId: "customer-b" }), customers: [customer("customer-a", "+15550102"), customer("customer-b", "+15550103")] },
    { label: "a guest booking without an exact profile link", booking: relationBooking({ customerId: "unmatched-guest-id" }) },
    { label: "a different date", history: relationHistory({ date: "2036-01-10" }) },
    { label: "a different specialist", history: relationHistory({ specialistId: "specialist-b" }), specialists: [relationSpecialist("specialist-a"), relationSpecialist("specialist-b")] },
    { label: "a different service category", history: relationHistory({ categoryId: "root-b" }), categories: [root, child, rootB, childB] },
  ];
  for (const [index, scenario] of mismatches.entries()) await t.test(scenario.label, async () => {
    const source = relationBackup({ categories: scenario.categories ?? [root, child], customers: scenario.customers ?? [customer("customer-a", "+15550102")], specialists: scenario.specialists ?? [relationSpecialist("specialist-a")], bookings: [scenario.booking ?? relationBooking()], history: [scenario.history ?? relationHistory()] });
    const plan = await new BrowserBackupImportService(fakePrisma().prisma).createPlan(source, `admin-mismatch-${index}`);
    assert.equal(plan.byEntity.history.importable, 0);
    assert.equal(plan.byEntity.history.skipped, 1);
  });

  const wrongChild = relationBackup({ categories: [root, rootB, childB], customers: [customer("customer-a", "+15550102")], specialists: [relationSpecialist("specialist-a")], bookings: [relationBooking({ subCategoryId: "child-b", serviceId: "child-b" })], lookbook: [relationLookbook({ subCategoryId: "child-b" })] });
  const wrongChildPlan = await new BrowserBackupImportService(fakePrisma().prisma).createPlan(wrongChild, "admin-wrong-child");
  assert.equal(wrongChildPlan.byEntity.bookings.importable, 0);
  assert.equal(wrongChildPlan.byEntity.lookbook.importable, 0);
  assert.equal(wrongChildPlan.byEntity.bookings.skipped, 1);
  assert.equal(wrongChildPlan.byEntity.lookbook.skipped, 1);

  const validLookbook = relationBackup({ categories: [root, child], lookbook: [relationLookbook()] });
  const validLookbookPlan = await new BrowserBackupImportService(fakePrisma().prisma).createPlan(validLookbook, "admin-valid-lookbook");
  assert.equal(validLookbookPlan.byEntity.lookbook.importable, 1);
});

test("the same exact relationship checks accept valid PostgreSQL-shaped category, customer, specialist and booking rows already present", async () => {
  const root = category("root-a", "root-a"); const child = category("child-a", "child-a", "root-a");
  const rootB = category("root-b", "root-b"); const childB = category("child-b", "child-b", "root-b");
  const existingCustomer = { id: "customer-a", phone: "+15550102", email: "customer-a@example.test", fullName: "Synthetic Customer" };
  const existingSpecialist = { id: "specialist-a" };
  const existingBooking = { id: "db-booking-a", customerProfileId: "customer-a", categoryId: "root-a", subCategoryId: "child-a", serviceId: "child-a", specialistId: "specialist-a", date: new Date("2036-01-09T00:00:00.000Z") };
  const { prisma } = fakePrisma({ categories: [root, child, rootB, childB], customers: [existingCustomer], specialists: [existingSpecialist], bookings: [existingBooking, { ...existingBooking, id: "db-booking-guest", customerProfileId: null }] });
  const importer = new BrowserBackupImportService(prisma);
  const good = relationBackup({ history: [relationHistory({ id: "history-db-valid", bookingId: "db-booking-a" })], lookbook: [relationLookbook({ id: "lookbook-db-valid" })] });
  const plan = await importer.createPlan(good, "admin-db-relations");
  assert.equal(plan.byEntity.history.importable, 1);
  assert.equal(plan.byEntity.lookbook.importable, 1);

  const guest = relationBackup({ history: [relationHistory({ id: "history-db-guest", bookingId: "db-booking-guest" })] });
  assert.equal((await importer.createPlan(guest, "admin-db-guest")).byEntity.history.importable, 0);
  const wrongDbChild = relationBackup({ lookbook: [relationLookbook({ id: "lookbook-db-wrong-child", subCategoryId: "child-b" })] });
  assert.equal((await importer.createPlan(wrongDbChild, "admin-db-wrong-child")).byEntity.lookbook.importable, 0);
});

test("commit revalidates changed relations and rolls back dependent rows", async (t) => {
  await t.test("a subcategory moved after planning", async () => {
    const root = category("root-a", "root-a"); const otherRoot = category("root-b", "root-b"); const child = category("child-a", "child-a", "root-a");
    const { prisma, db } = fakePrisma({ categories: [root, otherRoot, child] });
    const source = relationBackup({ lookbook: [relationLookbook()] });
    const importer = new BrowserBackupImportService(prisma);
    const plan = await importer.createPlan(source, "admin-commit-recheck");
    assert.equal(plan.byEntity.lookbook.importable, 1);
    db.categories.find((row: any) => row.id === "child-a").parentId = "root-b";
    await assert.rejects(() => importer.commit(source, "admin-commit-recheck", plan.planToken, `IMPORT ${plan.backupSha256.slice(0, 12)}`), { code: "IMPORT_RELATION_CHANGED" });
    assert.equal(db.lookbook.length, 0);
    assert.equal(db.imports.length, 0);
  });
  await t.test("a booking customer profile changes after planning", async () => {
    const root = category("root-a", "root-a"); const child = category("child-a", "child-a", "root-a");
    const customers = [customer("customer-a", "+15550102"), customer("customer-b", "+15550103")];
    const existingBooking = { id: "booking-a", customerProfileId: "customer-a", categoryId: "root-a", subCategoryId: "child-a", serviceId: "child-a", specialistId: "specialist-a", date: new Date("2036-01-09T00:00:00.000Z") };
    const { prisma, db } = fakePrisma({ categories: [root, child], customers, specialists: [{ id: "specialist-a" }], bookings: [existingBooking] });
    const source = relationBackup({ history: [relationHistory()] });
    const importer = new BrowserBackupImportService(prisma);
    const plan = await importer.createPlan(source, "admin-booking-recheck");
    assert.equal(plan.byEntity.history.importable, 1);
    db.bookings[0].customerProfileId = "customer-b";
    await assert.rejects(() => importer.commit(source, "admin-booking-recheck", plan.planToken, `IMPORT ${plan.backupSha256.slice(0, 12)}`), { code: "IMPORT_RELATION_CHANGED" });
    assert.equal(db.history.length, 0);
    assert.equal(db.imports.length, 0);
  });
});

test("zero-import Phase 1 records a separate no-op attestation without changing not-applicable or creating business rows", async () => {
  const { prisma, db } = fakePrisma({
    media: [{ id: "existing-media-preserved", storageKey: "opaque-key", byteSize: 12, sha256: "a".repeat(64), mimeType: "image/jpeg", isPublic: true, everPublic: true }],
    lookbook: [{ id: "existing-lookbook-preserved", titleFa: "Existing", categoryId: "cat-existing", videoMediaId: "existing-media-preserved" }],
  });
  const mediaBefore = structuredClone(db.media), lookbookBefore = structuredClone(db.lookbook);
  let now = new Date("2036-01-03T00:00:00.000Z");
  const service = new BrowserBackupImportService(prisma, () => new Date(now));
  const source = backup({});
  const adminId = "admin-noop-fixture";
  const plan = await service.createPlan(source, adminId);
  assert.equal(plan.totals.importable, 0);
  assert.equal(plan.totals.skipped, 0);
  assert.equal(plan.noOpEligible, true);
  assert.equal(db.creates, 0, "planning must remain read-only");

  const phase1 = await service.commit(source, adminId, plan.planToken, `IMPORT ${plan.backupSha256.slice(0, 12)}`);
  assert.equal(phase1.verification?.status, "not-applicable");
  assert.equal(phase1.imported, 0);
  assert.ok(phase1.phase1PlanFingerprint);
  const unattested = db.imports[0];
  const { findValidPhase1NoopAttestation } = await import("../src/services/browserBackupImportService.js");
  assert.equal(findValidPhase1NoopAttestation(unattested, plan.backupSha256, now), null);

  const attested = await service.attestNoop(source, adminId, plan.planToken, `ATTEST NO-OP ${plan.backupSha256.slice(0, 12)}`, { conflicts: true, unsupported: true });
  assert.equal(attested.verification?.status, "not-applicable", "attestation must never mutate the verification state");
  assert.equal(attested.phase1NoopAttestation?.status, "no-op-attested");
  assert.equal(attested.phase1NoopAttestation?.attestedBy, adminId);
  assert.equal(attested.phase1NoopAttestation?.backupSha256, plan.backupSha256);
  assert.equal(attested.phase1NoopAttestation?.planFingerprint, phase1.phase1PlanFingerprint);
  assert.equal(attested.phase1NoopAttestation?.acceptance.skipped, false);
  assert.equal(db.logs.length, 2, "Phase 1 commit and no-op attestation both have audit entries");
  assert.equal(db.logs[1].action, "browserBackupNoopAttestation");
  assert.equal(db.categories.length + db.services.length + db.customers.length + db.specialists.length + db.bookings.length + db.history.length + db.sections.length + db.notifications.length + db.audit.length, 0, "the no-op path must not create business rows");
  assert.deepEqual(db.media, mediaBefore, "attestation must not alter existing MediaAsset rows");
  assert.deepEqual(db.lookbook, lookbookBefore, "attestation must not alter existing Lookbook rows");

  const ledger = db.imports[0];
  assert.ok(findValidPhase1NoopAttestation(ledger, plan.backupSha256, now));
  assert.equal(findValidPhase1NoopAttestation(ledger, "a".repeat(64), now), null, "a different backup digest cannot reuse the attestation");
  assert.equal(findValidPhase1NoopAttestation(ledger, plan.backupSha256, now, "c".repeat(64)), null, "a different Plan fingerprint cannot reuse the attestation");
  now = new Date("2036-01-04T00:00:00.001Z");
  assert.equal(findValidPhase1NoopAttestation(ledger, plan.backupSha256, now), null, "expired attestations fail closed");
  now = new Date("2036-01-03T00:00:00.000Z");
  await assert.rejects(() => service.attestNoop(source, "another-admin", plan.planToken, `ATTEST NO-OP ${plan.backupSha256.slice(0, 12)}`, { conflicts: true, unsupported: true }), { code: "IMPORT_PLAN_INVALID" });
});

test("no-op attestation refuses importable and skipped rows, requires both explicit acceptances, and adopts legacy zero-import ledgers", async () => {
  const { prisma, db } = fakePrisma();
  const service = new BrowserBackupImportService(prisma, () => new Date("2036-01-03T00:00:00.000Z"));
  const importableSource = backup({ [BACKUP_KEYS.categories]: [category("must-not-import", "must-not-import")] });
  const importablePlan = await service.createPlan(importableSource, "admin-noop-fixture");
  assert.ok(importablePlan.totals.importable > 0);
  await assert.rejects(() => service.attestNoop(importableSource, "admin-noop-fixture", importablePlan.planToken, `ATTEST NO-OP ${importablePlan.backupSha256.slice(0, 12)}`, { conflicts: true, unsupported: true }), { code: "NOOP_ATTESTATION_INELIGIBLE" });

  const skippedSource = backup({ [BACKUP_KEYS.lookbook]: [{ id: "bad-lookbook", categoryId: "missing-root", mediaType: "single" }] });
  const skippedPlan = await service.createPlan(skippedSource, "admin-noop-fixture");
  assert.ok(skippedPlan.totals.skipped > 0);
  await assert.rejects(() => service.attestNoop(skippedSource, "admin-noop-fixture", skippedPlan.planToken, `ATTEST NO-OP ${skippedPlan.backupSha256.slice(0, 12)}`, { conflicts: true, unsupported: true }), { code: "NOOP_ATTESTATION_INELIGIBLE" });

  const emptySource = backup({});
  const emptyPlan = await service.createPlan(emptySource, "admin-noop-fixture");
  await service.commit(emptySource, "admin-noop-fixture", emptyPlan.planToken, `IMPORT ${emptyPlan.backupSha256.slice(0, 12)}`);
  await assert.rejects(() => service.attestNoop(emptySource, "admin-noop-fixture", emptyPlan.planToken, `ATTEST NO-OP ${emptyPlan.backupSha256.slice(0, 12)}`, { conflicts: false, unsupported: true }), { code: "NOOP_ACCEPTANCE_REQUIRED" });
  delete db.imports[0].result.phase1PlanFingerprint;
  const legacyLedgerAttestation = await service.attestNoop(emptySource, "admin-noop-fixture", emptyPlan.planToken, `ATTEST NO-OP ${emptyPlan.backupSha256.slice(0, 12)}`, { conflicts: true, unsupported: true });
  assert.equal(legacyLedgerAttestation.verification?.status, "not-applicable");
  assert.ok(legacyLedgerAttestation.phase1PlanFingerprint, "the server persists the recomputed Plan fingerprint when adopting a legacy zero-import ledger");
});
