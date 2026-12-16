import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildApp } from "../src/app.js";
import { createPrismaClient } from "../src/db.js";
import type { PrismaClientLike } from "../src/repositories/prismaTypes.js";
import { SalonService } from "../src/services/salonService.js";
import { BrowserBackupImportService } from "../src/services/browserBackupImportService.js";
import { findValidPhase1NoopAttestation } from "../src/services/browserBackupImportService.js";
import { BrowserBackupMediaRecoveryService } from "../src/services/browserBackupMediaRecoveryService.js";
import { CustomerAuthService } from "../src/services/customerAuthService.js";
import { LocalMediaStorageService } from "../src/services/mediaStorageService.js";
import { PublicStaticAssetResolver } from "../src/services/publicStaticAssetResolver.js";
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

function replaceBackupValue(backup: any, key: string, value: unknown) {
  const raw = JSON.stringify(value);
  backup.data.localStorage[key] = raw;
  backup.integrity[key] = { byteLength: Buffer.byteLength(raw), topLevelArrayCount: Array.isArray(value) ? value.length : null, sha256: createHash("sha256").update(raw).digest("hex") };
}

const persistedBooking = (id: string, customerId: string, categoryId: string, subCategoryId: string | null, specialistId: string, overrides: Record<string, unknown> = {}) => ({
  id, customerId, categoryId, subCategoryId, serviceId: subCategoryId ?? categoryId, specialistId,
  date: "2036-01-09", jalaliDate: "1414/10/20", timeSlot: "09:00", status: "pending", totalPrice: 250000,
  depositAmount: 0, remainingAmount: 250000, durationMinutes: 60, customerName: "Synthetic Customer", customerPhone: "+15550102", ...overrides,
});
const persistedHistory = (id: string, bookingId: string, customerId: string, categoryId: string, specialistId: string, overrides: Record<string, unknown> = {}) => ({
  id, customerId, bookingId, categoryId, specialistId, date: "2036-01-09", jalaliDate: "1414/10/20",
  specialistName: "Synthetic Specialist", serviceName: "Synthetic Service", pricePaid: 250000, status: "completed", ...overrides,
});
const persistedLookbook = (id: string, categoryId: string, subCategoryId: string | null) => ({ id, titleFa: "نمونه", titleEn: "Example", categoryId, subCategoryId, mediaType: "single" });

test("PostgreSQL persists a zero-import no-op attestation and ActivityLog atomically in the existing JSON ledger", { skip: !testDatabaseUrl }, async (t) => {
  const prisma = await createPrismaClient(testDatabaseUrl!) as PrismaClientLike;
  const suffix = randomUUID().replaceAll("-", "");
  const adminId = `noop-admin-${suffix}`;
  const source = syntheticBackup(`noop-${suffix}`);
  for (const entity of [BACKUP_KEYS.categories, BACKUP_KEYS.services, BACKUP_KEYS.customers, BACKUP_KEYS.specialists, BACKUP_KEYS.bookings, BACKUP_KEYS.history, BACKUP_KEYS.lookbook, BACKUP_KEYS.media, BACKUP_KEYS.sections, BACKUP_KEYS.notifications, BACKUP_KEYS.audit]) replaceBackupValue(source, entity, []);
  replaceBackupValue(source, BACKUP_KEYS.settings, {});
  await prisma.adminAccount.create({ data: { id: adminId, username: adminId, passwordHash: "synthetic-noop-admin-hash" } });
  let ledgerSha: string | null = null;
  t.after(async () => {
    if (ledgerSha) await prisma.browserDataImport.deleteMany({ where: { backupSha256: ledgerSha } });
    await prisma.activityLog.deleteMany({ where: { actorAdminId: adminId } });
    await prisma.adminAccount.deleteMany({ where: { id: adminId } });
    await prisma.$disconnect();
  });

  const businessCounts = async () => Promise.all([
    prisma.serviceCategory.count(), prisma.legacyService.count(), prisma.customerProfile.count(), prisma.specialist.count(), prisma.booking.count(),
    prisma.customerServiceHistory.count(), prisma.lookbookEntry.count(), prisma.mediaAsset.count(), prisma.cmsSection.count(), prisma.customerNotification.count(),
  ]);
  const before = await businessCounts();
  const importer = new BrowserBackupImportService(prisma);
  const recovery = new BrowserBackupMediaRecoveryService(prisma, new LocalMediaStorageService(join(tmpdir(), `noop-media-${suffix}`)));
  const plan = await importer.createPlan(source, adminId);
  assert.equal(plan.totals.importable, 0);
  assert.equal(plan.totals.skipped, 0);
  const phase1 = await importer.commit(source, adminId, plan.planToken, `IMPORT ${plan.backupSha256.slice(0, 12)}`);
  assert.equal(phase1.verification?.status, "not-applicable");
  ledgerSha = plan.backupSha256;
  await assert.rejects(() => recovery.createPlan(source, adminId), { code: "PHASE1_IMPORT_NOT_VERIFIED" }, "Phase 2 must reject not-applicable without a no-op disposition");
  const attested = await importer.attestNoop(source, adminId, plan.planToken, `ATTEST NO-OP ${plan.backupSha256.slice(0, 12)}`, { conflicts: true, unsupported: true });
  assert.equal(attested.verification?.status, "not-applicable");
  assert.equal(attested.phase1NoopAttestation?.status, "no-op-attested");
  const phase2Plan = await recovery.createPlan(source, adminId);
  assert.equal(phase2Plan.noRecoveryItems, true, "a valid attestation opens the Phase 2 Plan gate without making an empty recovery committable");

  const ledger = await prisma.browserDataImport.findUnique({ where: { backupSha256: plan.backupSha256 } });
  assert.equal((ledger?.result as any).verification.status, "not-applicable");
  assert.ok(findValidPhase1NoopAttestation(ledger, plan.backupSha256, new Date()));
  const audit = await prisma.activityLog.findMany({ where: { actorAdminId: adminId, action: "browserBackupNoopAttestation", entityId: plan.backupSha256 } });
  assert.equal(audit.length, 1);
  assert.deepEqual(await businessCounts(), before, "attestation writes no business table rows");
  await assert.rejects(() => importer.attestNoop(source, `other-admin-${suffix}`, plan.planToken, `ATTEST NO-OP ${plan.backupSha256.slice(0, 12)}`, { conflicts: true, unsupported: true }), { code: "IMPORT_PLAN_INVALID" });
});

 test("PostgreSQL relation plans verify exact booking/history identity and root-child category pairs", { skip: !testDatabaseUrl }, async (t) => {
  const prisma = await createPrismaClient(testDatabaseUrl!) as PrismaClientLike;
  const suffix = randomUUID().replaceAll("-", "");
  const rootA = `rel-${suffix}-root-a`, rootB = `rel-${suffix}-root-b`, childA = `rel-${suffix}-child-a`, childB = `rel-${suffix}-child-b`;
  const customerA = `rel-${suffix}-customer-a`, customerB = `rel-${suffix}-customer-b`;
  const specialistA = `rel-${suffix}-specialist-a`, specialistB = `rel-${suffix}-specialist-b`;
  const bookingExisting = `rel-${suffix}-booking-existing`, bookingGuest = `rel-${suffix}-booking-guest`;
  const createdLookbookIds: string[] = [];
  await prisma.serviceCategory.create({ data: { id: rootA, slug: rootA, nameFa: "Root A", nameEn: "Root A" } });
  await prisma.serviceCategory.create({ data: { id: rootB, slug: rootB, nameFa: "Root B", nameEn: "Root B" } });
  await prisma.serviceCategory.create({ data: { id: childA, slug: childA, nameFa: "Child A", nameEn: "Child A", parentId: rootA } });
  await prisma.serviceCategory.create({ data: { id: childB, slug: childB, nameFa: "Child B", nameEn: "Child B", parentId: rootB } });
  const phoneA = `+1555${suffix.slice(0, 7)}`, phoneB = `+1666${suffix.slice(0, 7)}`;
  await prisma.customerProfile.create({ data: { id: customerA, fullName: "Synthetic Customer A", name: "Synthetic", familyName: "A", phone: phoneA, email: `${customerA}@example.test` } });
  await prisma.customerProfile.create({ data: { id: customerB, fullName: "Synthetic Customer B", name: "Synthetic", familyName: "B", phone: phoneB, email: `${customerB}@example.test` } });
  await prisma.specialist.create({ data: { id: specialistA, name: "Synthetic Specialist A", role: "stylist", bio: "synthetic", image: "/images/synthetic.jpg" } });
  await prisma.specialist.create({ data: { id: specialistB, name: "Synthetic Specialist B", role: "stylist", bio: "synthetic", image: "/images/synthetic.jpg" } });
  const createDbBooking = async (id: string, profileId: string | null) => prisma.booking.create({ data: {
    id, customerId: profileId, customerProfileId: profileId, categoryId: rootA, subCategoryId: childA, serviceId: childA, specialistId: specialistA,
    date: new Date("2036-01-09T00:00:00.000Z"), jalaliDate: "1414/10/20", timeSlot: "09:00", startMinute: 540, durationMinutes: 60,
    status: "pending", totalPriceToman: 250000, depositAmountToman: 0, remainingToman: 250000, paymentStatus: "unpaid",
    customerName: "Synthetic Customer", customerPhone: phoneA,
  } });
  await createDbBooking(bookingExisting, customerA);
  await createDbBooking(bookingGuest, null);
  t.after(async () => {
    await prisma.lookbookEntry.deleteMany({ where: { id: { in: createdLookbookIds } } });
    await prisma.customerServiceHistory.deleteMany({ where: { id: { startsWith: `rel-${suffix}-history` } } });
    await prisma.booking.deleteMany({ where: { id: { in: [bookingExisting, bookingGuest] } } });
    await prisma.specialist.deleteMany({ where: { id: { in: [specialistA, specialistB] } } });
    await prisma.customerProfile.deleteMany({ where: { id: { in: [customerA, customerB] } } });
    await prisma.serviceCategory.deleteMany({ where: { id: { in: [childA, childB] } } });
    await prisma.serviceCategory.deleteMany({ where: { id: { in: [rootA, rootB] } } });
    await prisma.$disconnect();
  });
  const importer = new BrowserBackupImportService(prisma);
  const make = (prefix: string, bookings: unknown[] = [], history: unknown[] = [], lookbook: unknown[] = []) => {
    const source = syntheticBackup(prefix);
    replaceBackupValue(source, BACKUP_KEYS.categories, []);
    replaceBackupValue(source, BACKUP_KEYS.customers, []);
    replaceBackupValue(source, BACKUP_KEYS.specialists, []);
    replaceBackupValue(source, BACKUP_KEYS.bookings, bookings);
    replaceBackupValue(source, BACKUP_KEYS.history, history);
    replaceBackupValue(source, BACKUP_KEYS.lookbook, lookbook);
    return source;
  };
  const validBooking = persistedBooking(`rel-${suffix}-booking-new`, customerA, rootA, childA, specialistA);
  const validHistory = persistedHistory(`rel-${suffix}-history-valid`, validBooking.id, customerA, childA, specialistA);
  const valid = await importer.createPlan(make("valid", [validBooking], [validHistory], [persistedLookbook(`rel-${suffix}-lookbook-valid`, rootA, childA)]), `admin-${suffix}`);
  assert.equal(valid.byEntity.bookings.importable, 1, "source booking may reference exact existing root, child, customer and specialist rows");
  assert.equal(valid.byEntity.history.importable, 1, "history must match the projected exact customer-profile link and booking fields");
  assert.equal(valid.byEntity.lookbook.importable, 1, "valid persisted root-child lookbook relation imports");

  const mismatches = [
    persistedHistory(`rel-${suffix}-history-other-customer`, bookingExisting, customerB, childA, specialistA),
    persistedHistory(`rel-${suffix}-history-guest`, bookingGuest, customerA, childA, specialistA),
    persistedHistory(`rel-${suffix}-history-date`, bookingExisting, customerA, childA, specialistA, { date: "2036-01-10" }),
    persistedHistory(`rel-${suffix}-history-specialist`, bookingExisting, customerA, childA, specialistB),
    persistedHistory(`rel-${suffix}-history-category`, bookingExisting, customerA, rootB, specialistA),
  ];
  for (const [index, history] of mismatches.entries()) {
    const plan = await importer.createPlan(make(`mismatch-${index}`, [], [history]), `admin-${suffix}-${index}`);
    assert.equal(plan.byEntity.history.importable, 0, `relationship mismatch ${index} must not be importable`);
  }
  const wrongChild = await importer.createPlan(make("wrong-child", [persistedBooking(`rel-${suffix}-booking-wrong-child`, customerA, rootA, childB, specialistA)], [], [persistedLookbook(`rel-${suffix}-lookbook-wrong-child`, rootA, childB)]), `admin-${suffix}-wrong-child`);
  assert.equal(wrongChild.byEntity.bookings.importable, 0);
  assert.equal(wrongChild.byEntity.lookbook.importable, 0);

  const raceSource = make("race", [], [], [persistedLookbook(`rel-${suffix}-lookbook-race`, rootA, childA)]);
  const racePlan = await importer.createPlan(raceSource, `admin-${suffix}-race`);
  assert.equal(racePlan.byEntity.lookbook.importable, 1);
  await prisma.serviceCategory.update({ where: { id: childA }, data: { parentId: rootB } });
  await assert.rejects(() => importer.commit(raceSource, `admin-${suffix}-race`, racePlan.planToken, `IMPORT ${racePlan.backupSha256.slice(0, 12)}`), { code: "IMPORT_RELATION_CHANGED" });
  assert.equal(await prisma.lookbookEntry.count({ where: { id: `rel-${suffix}-lookbook-race` } }), 0);
});

test("PostgreSQL commit persists verified public static bytes and exact Lookbook MediaUsage in the disposable database", { skip: !testDatabaseUrl }, async (t) => {
  const prisma = await createPrismaClient(testDatabaseUrl!) as PrismaClientLike;
  const suffix = randomUUID().replaceAll("-", "");
  const adminId = `static-import-admin-${suffix}`;
  const categoryId = `static-import-category-${suffix}`;
  const lookbookId = `static-import-lookbook-${suffix}`;
  const customerIds = [`static-import-customer-a-${suffix}`, `static-import-customer-b-${suffix}`];
  const backup = syntheticBackup(`static-import-${suffix}`);
  replaceBackupValue(backup, BACKUP_KEYS.categories, [{ id: categoryId, slug: categoryId, nameFa: "Synthetic static category", nameEn: "Synthetic static category", parentId: null, order: 1, isActive: true }]);
  replaceBackupValue(backup, BACKUP_KEYS.customers, customerIds.map((id, index) => ({ id, name: "Synthetic", familyName: `Customer ${index}`, fullName: `Synthetic Customer ${index}`, phone: `+1555${Math.floor(Math.random() * 1e7).toString().padStart(7, "0")}`, email: `${id}@example.test`, password: `SYNTHETIC_STATIC_PASSWORD_${index}_NEVER_RETURNED`, role: "customer", createdAt: "2036-01-01T00:00:00.000Z" })));
  replaceBackupValue(backup, BACKUP_KEYS.specialists, []);
  replaceBackupValue(backup, BACKUP_KEYS.bookings, []);
  replaceBackupValue(backup, BACKUP_KEYS.history, []);
  replaceBackupValue(backup, BACKUP_KEYS.media, []);
  replaceBackupValue(backup, BACKUP_KEYS.sections, []);
  replaceBackupValue(backup, BACKUP_KEYS.lookbook, [{ id: lookbookId, titleFa: "Synthetic static Lookbook", categoryId, subCategoryId: null, mediaType: "beforeAfter", image: "/assets/static.jpg", beforeImage: "/assets/static.jpg", afterImage: "/assets/static.jpg", order: 7, isActive: true }]);
  const tempRoot = await mkdtemp(join(tmpdir(), "salon-pg-static-import-"));
  const publicRoot = join(tempRoot, "public");
  const storageRoot = join(tempRoot, "media-objects");
  await mkdir(join(publicRoot, "assets"), { recursive: true });
  const bytes = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08]);
  await writeFile(join(publicRoot, "assets", "static.jpg"), bytes);
  await prisma.adminAccount.create({ data: { id: adminId, username: adminId, passwordHash: "synthetic-static-import-hash" } });
  const storage = new LocalMediaStorageService(storageRoot);
  const importer = new BrowserBackupImportService(prisma, () => new Date(), storage, new PublicStaticAssetResolver(publicRoot));
  t.after(async () => {
    const media = await prisma.mediaAsset.findMany({ where: { uploadedByAdminId: adminId }, select: { id: true, storageKey: true } });
    await prisma.mediaUsage.deleteMany({ where: { mediaId: { in: media.map((row: any) => row.id) } } });
    await prisma.lookbookEntry.deleteMany({ where: { id: lookbookId } });
    await prisma.mediaAsset.deleteMany({ where: { uploadedByAdminId: adminId } });
    await prisma.browserDataImport.deleteMany({ where: { adminId } });
    await prisma.activityLog.deleteMany({ where: { actorAdminId: adminId } });
    await prisma.customerProfile.deleteMany({ where: { id: { in: customerIds } } });
    await prisma.serviceCategory.deleteMany({ where: { id: categoryId } });
    await prisma.adminAccount.deleteMany({ where: { id: adminId } });
    await rm(tempRoot, { recursive: true, force: true });
    await prisma.$disconnect();
  });
  const plan = await importer.createPlan(backup, adminId);
  assert.equal(plan.byEntity.media.importable, 1);
  assert.equal(plan.byEntity.lookbook.importable, 1);
  await assert.rejects(() => readdir(storageRoot), { code: "ENOENT" }, "planning must not persist the static file");
  assert.equal(await prisma.serviceCategory.count({ where: { id: categoryId } }), 0);
  const result = await importer.commit(backup, adminId, plan.planToken, `IMPORT ${plan.backupSha256.slice(0, 12)}`);
  assert.equal(result.imported, 5);
  assert.equal(result.verification?.status, "verified");
  assert.equal(result.verification?.checksPassed, result.verification?.checksTotal);
  const importedLookbook = await prisma.lookbookEntry.findUnique({ where: { id: lookbookId } });
  assert.ok(importedLookbook?.imageMediaId);
  assert.equal(importedLookbook?.imageUrl, null);
  const asset = await prisma.mediaAsset.findUnique({ where: { id: importedLookbook.imageMediaId } });
  assert.equal(asset.isPublic, true);
  assert.equal(asset.everPublic, true);
  assert.equal(asset.sha256, createHash("sha256").update(bytes).digest("hex"));
  const usages = await prisma.mediaUsage.findMany({ where: { mediaId: asset.id, entityType: "lookbook", entityId: lookbookId } });
  assert.deepEqual(usages.map((row: any) => row.field).sort(), ["after", "before", "image"]);
  assert.equal(await prisma.customerCredential.count({ where: { customerId: { in: customerIds } } }), 2);
  assert.deepEqual(await storage.get(asset.storageKey), bytes);
});

test("PostgreSQL import is authenticated, insert-only, privacy-safe, transactional, and repeat-idempotent",   { skip: !testDatabaseUrl }, async (t) => {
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
  assert.equal(report.verification.status, "verified");
  assert.equal(report.verification.checksPassed, report.verification.checksTotal);
  assert.equal(await prisma.serviceCategory.count(), beforeCategoryCount + 1);
  assert.equal(await prisma.customerProfile.count(), beforeCustomerCount + 1);
  assert.equal(await prisma.serviceCategory.findUnique({ where: { id: categoryId } }).then((row) => row?.sortOrder), 11);
  const importedCustomer = await prisma.customerProfile.findUnique({ where: { id: customerId }, include: { credential: true } }) as any;
  assert.equal(importedCustomer.phone, phone);
  assert.match(importedCustomer.credential.passwordHash, /^scrypt\$32768\$8\$1\$/);
  assert.equal(importedCustomer.credential.passwordHash.includes("SYNTHETIC_PLAINTEXT_CREDENTIAL_NEVER_IMPORTED"), false);
  const customerLogin = await new CustomerAuthService(prisma).login(phone, "SYNTHETIC_PLAINTEXT_CREDENTIAL_NEVER_IMPORTED", "synthetic-import-test");
  assert.equal(customerLogin.session.customer.id, customerId, "the imported scrypt credential must authenticate through the production customer login service");
  for (const sentinel of [phone, "SYNTHETIC_PLAINTEXT_CREDENTIAL_NEVER_IMPORTED", "Synthetic Customer", "Synthetic test notes"]) assert.equal(commit.body.includes(sentinel), false);
  const repeated = await app.inject({ method: "POST", url: commitUrl, headers: baseHeaders, payload: JSON.stringify({ backup, planToken: plan.planToken, confirmation }) });
  assert.equal(repeated.statusCode, 200);
  assert.equal(repeated.json().data.alreadyImported, true);
  assert.equal(await prisma.serviceCategory.count(), beforeCategoryCount + 1);
  assert.equal(await prisma.customerProfile.count(), beforeCustomerCount + 1);
  const importLedger = await prisma.browserDataImport.findUnique({ where: { backupSha256: plan.backupSha256 } });
  assert.equal(importLedger?.adminId, adminId);
  assert.equal((importLedger?.result as any)?.verification?.status, "verified", "post-import verification status is persisted in the idempotency ledger");
});

test("PostgreSQL post-commit verification failure injection leaves the SHA ledger pending with redacted groups", { skip: !testDatabaseUrl }, async (t) => {
  const prisma = await createPrismaClient(testDatabaseUrl!) as PrismaClientLike;
  const suffix = randomUUID().replaceAll("-", "");
  const tempRoot = await mkdtemp(join(tmpdir(), "salon-pg-verify-faults-"));
  const publicRoot = join(tempRoot, "public"); const storageRoot = join(tempRoot, "media");
  await mkdir(join(publicRoot, "assets"), { recursive: true });
  const bytes = Buffer.from([0xff, 0xd8, 0xff, 0x00, 1, 2, 3, 4, 5, 6, 7, 8]);
  const cases = [
    { mode: "credential", group: "customer-credentials-scrypt" },
    { mode: "usage", group: "media-usage-tuples" },
    { mode: "metadata", group: "media-metadata-integrity-and-visibility" },
    { mode: "relationship", group: "lookbook-media-relations-and-visibility" },
  ] as const;
  const ids: Array<{ adminId: string; categoryId: string; customerId: string; lookbookId: string; sha: string; mediaIds: string[] }> = [];
  t.after(async () => {
    for (const item of ids) {
      const assets = await prisma.mediaAsset.findMany({ where: { uploadedByAdminId: item.adminId }, select: { id: true } });
      await prisma.mediaUsage.deleteMany({ where: { OR: [{ entityId: item.lookbookId }, { mediaId: { in: assets.map((row: any) => row.id) } }] } });
      await prisma.lookbookEntry.deleteMany({ where: { id: item.lookbookId } });
      await prisma.mediaAsset.deleteMany({ where: { uploadedByAdminId: item.adminId } });
      await prisma.browserDataImport.deleteMany({ where: { backupSha256: item.sha } });
      await prisma.activityLog.deleteMany({ where: { actorAdminId: item.adminId } });
      await prisma.customerProfile.deleteMany({ where: { id: item.customerId } });
      await prisma.serviceCategory.deleteMany({ where: { id: item.categoryId } });
      await prisma.adminAccount.deleteMany({ where: { id: item.adminId } });
    }
    await rm(tempRoot, { recursive: true, force: true });
    await prisma.$disconnect();
  });

  for (const { mode, group } of cases) {
    const adminId = `verify-${mode}-admin-${suffix}`;
    const categoryId = `verify-${mode}-category-${suffix}`;
    const customerId = `verify-${mode}-customer-${suffix}`;
    const lookbookId = `verify-${mode}-lookbook-${suffix}`;
    const filename = `${mode}.jpg`;
    await writeFile(join(publicRoot, "assets", filename), bytes);
    const source = syntheticBackup(`verify-${mode}-${suffix}`);
    replaceBackupValue(source, BACKUP_KEYS.categories, [{ id: categoryId, slug: categoryId, nameFa: "Synthetic verification category", nameEn: "Synthetic verification category", parentId: null, order: 1, isActive: true }]);
    replaceBackupValue(source, BACKUP_KEYS.customers, [{ id: customerId, name: "Synthetic", familyName: "Verification", fullName: "Synthetic Verification", phone: `+1555${Math.floor(Math.random() * 1e7).toString().padStart(7, "0")}`, email: `${mode}-${suffix}@example.test`, password: `SYNTHETIC_${mode}_PASSWORD_NEVER_RETURNED`, role: "customer", createdAt: "2036-01-01T00:00:00.000Z" }]);
    replaceBackupValue(source, BACKUP_KEYS.specialists, []); replaceBackupValue(source, BACKUP_KEYS.bookings, []);
    replaceBackupValue(source, BACKUP_KEYS.history, []); replaceBackupValue(source, BACKUP_KEYS.media, []);
    replaceBackupValue(source, BACKUP_KEYS.sections, []);
    replaceBackupValue(source, BACKUP_KEYS.lookbook, [{ id: lookbookId, titleFa: "Synthetic verification Lookbook", categoryId, mediaType: "single", image: `/assets/${filename}`, order: 1, isActive: true }]);
    await prisma.adminAccount.create({ data: { id: adminId, username: adminId, passwordHash: "synthetic-verification-admin-hash" } });
    const storage = new LocalMediaStorageService(storageRoot);
    let injectFault = false;
    const faultClient = new Proxy(prisma as any, { get(target, property, receiver) {
      const value = Reflect.get(target, property, receiver);
      if (["customerCredential", "mediaUsage", "mediaAsset", "lookbookEntry"].includes(String(property)) && value) return new Proxy(value, { get(delegate, method, delegateReceiver) {
        const operation = Reflect.get(delegate, method, delegateReceiver);
        if (typeof operation !== "function") return operation;
        return async (args: any) => {
          if (injectFault && mode === "credential" && property === "customerCredential" && method === "findMany") return [];
          if (injectFault && mode === "usage" && property === "mediaUsage" && method === "findMany") return [];
          if (injectFault && mode === "metadata" && property === "mediaAsset" && method === "findMany" && args?.select?.sha256) {
            const rows = await operation.call(delegate, args); return rows.map((row: any) => ({ ...row, sha256: "0".repeat(64) }));
          }
          if (injectFault && mode === "relationship" && property === "lookbookEntry" && method === "findMany" && args?.select?.imageMediaId) throw new Error("synthetic relation read failure");
          return operation.call(delegate, args);
        };
      } });
      return typeof value === "function" ? value.bind(target) : value;
    } }) as PrismaClientLike;
    const importer = new BrowserBackupImportService(faultClient, () => new Date(), storage, new PublicStaticAssetResolver(publicRoot));
    const plan = await importer.createPlan(source, adminId);
    assert.equal(plan.byEntity.customers.importable, 1);
    assert.equal(plan.byEntity.media.importable, 1);
    assert.equal(plan.byEntity.lookbook.importable, 1);
    const sha = plan.backupSha256;
    ids.push({ adminId, categoryId, customerId, lookbookId, sha, mediaIds: [] });
    injectFault = true;
    const result = await importer.commit(source, adminId, plan.planToken, `IMPORT ${sha.slice(0, 12)}`);
    assert.equal(result.verification?.status, "pending", `${mode} fault must not report verified`);
    assert.ok(result.verification?.failedCheckGroups.includes(group));
    assert.equal(JSON.stringify(result.verification).includes(`SYNTHETIC_${mode}_PASSWORD_NEVER_RETURNED`), false);
    assert.equal(JSON.stringify(result.verification).includes(customerId), false);
    const ledger = await prisma.browserDataImport.findUnique({ where: { backupSha256: sha } });
    assert.equal((ledger?.result as any)?.verification?.status, "pending");
  }
});
