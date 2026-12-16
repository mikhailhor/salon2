import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { MAX_MEDIA_BYTES } from "../src/services/mediaStorageService.js";
import { buildApp } from "../src/app.js";
import { SalonService } from "../src/services/salonService.js";
import {
  BACKUP_KEYS,
  BROWSER_BACKUP_MAX_BYTES,
  BrowserBackupPreviewService,
  PublicStaticAssetResolver,
  SUPPORTED_BACKUP_KEYS,
  type BrowserBackupPreviewQuery,
  type BrowserBackupPreviewRepository,
  type BrowserBackupPreviewSnapshot,
} from "../src/services/browserBackupPreviewService.js";

const excludedKeys = [BACKUP_KEYS.auth, "salon-quality", "solene-cinematic"];
const category = { id: "synthetic-category-1", slug: "synthetic-category", nameFa: "Synthetic category", nameEn: "Synthetic category", descriptionFa: "", descriptionEn: "", image: "/images/synthetic-safe.jpg", parentId: null, order: 1, isActive: true, price: 100, priceMax: null, durationMinutes: 60, depositEnabled: false, depositType: "percent", depositValue: 0 };
const specialist = { id: "synthetic-specialist-1", name: "Synthetic stylist", nameEn: "Synthetic stylist", role: "Stylist", bio: "Synthetic only", image: "/images/synthetic-specialist.jpg", phone: "5550001", isActive: true, capacityPerSlot: 1, categoryIds: [category.id], workingHours: [{ dayOfWeek: 0, isWorking: true, start: "09:00", end: "17:00", breaks: [] }], daysOff: [] };
const lookbook = { id: "synthetic-lookbook-1", titleFa: "Synthetic Lookbook", titleEn: "Synthetic", description: "Synthetic fixture", categoryId: category.id, subCategoryId: null, mediaType: "single", image: "/images/synthetic-safe.jpg", featured: false, isActive: true, order: 1, createdAt: "2036-01-01T00:00:00.000Z" };
const customer = { id: "synthetic-customer-1", name: "Synthetic", familyName: "User", fullName: "Synthetic User", phone: "5550002", email: "synthetic@example.test", password: "synthetic-legacy-password-do-not-return", avatar: "", notes: "Synthetic customer note", createdAt: "2036-01-01T00:00:00.000Z", role: "customer" };
const siteSettings = {
  brandName: "Synthetic Salon", brandShort: "Synthetic", tagline: "fixture", statement: "fixture", city: "fixture city", location: "fixture location", locationShort: "fixture", phones: [], whatsapp: "", whatsappDisplay: "", mapsQuery: "", socialLinks: [], currency: "TOMAN", depositGlobalEnabled: false, depositGlobalType: "percent", depositGlobalValue: 0, workingHoursNote: "", holidays: [], seoTitle: "", seoDescription: "",
};

function makeData(overrides: Record<string, unknown> = {}): Record<string, string> {
  const values: Record<string, unknown> = {
    [BACKUP_KEYS.categories]: [category],
    [BACKUP_KEYS.specialists]: [specialist],
    [BACKUP_KEYS.lookbook]: [lookbook],
    [BACKUP_KEYS.bookings]: [],
    [BACKUP_KEYS.customers]: [customer],
    [BACKUP_KEYS.history]: [],
    [BACKUP_KEYS.media]: [{ id: "synthetic-media-1", url: "/images/synthetic-safe.jpg", filename: "fixture.jpg", altText: "Synthetic", mimeType: "image/jpeg", sizeLabel: "1 KB", uploadedAt: "2036-01-01T00:00:00.000Z", usedIn: ["synthetic"] }],
    [BACKUP_KEYS.sections]: [{ id: "synthetic-section-1", key: "synthetic-section", titleFa: "Synthetic section", image: "/images/synthetic-safe.jpg", order: 1, isActive: true, mode: "both" }],
    [BACKUP_KEYS.settings]: siteSettings,
    [BACKUP_KEYS.notifications]: [],
    [BACKUP_KEYS.audit]: [],
    [BACKUP_KEYS.cleanupMarker]: true,
    ...overrides,
  };
  return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, JSON.stringify(value)]));
}

function makeBackup(overrides: Record<string, unknown> = {}) {
  const data = makeData(overrides);
  const exportedKeys = Object.keys(data);
  const missingKeys = SUPPORTED_BACKUP_KEYS.filter((key) => !exportedKeys.includes(key));
  const integrity = Object.fromEntries(exportedKeys.map((key) => {
    const raw = data[key]; const parsed: unknown = JSON.parse(raw);
    return [key, { byteLength: Buffer.byteLength(raw), topLevelArrayCount: Array.isArray(parsed) ? parsed.length : null, sha256: createHash("sha256").update(raw).digest("hex") }];
  }));
  return {
    format: "salon2-browser-data-backup",
    schemaVersion: 1,
    metadata: { application: "salon2", exportedAt: "2036-01-02T03:04:05.000Z", applicationVersion: null, commitId: null, readOnly: true },
    data: { localStorage: data },
    inventory: {
      localStorage: {
        supportedKeys: [...SUPPORTED_BACKUP_KEYS], exportedKeys, missingKeys,
        excludedKeys: excludedKeys.map((key) => ({ key, present: key === BACKUP_KEYS.auth, reason: "Synthetic omission fixture." })),
        unresolvedKeys: [],
      },
      sessionStorage: { inspected: true, observedKeyNames: [], excludedValuesReason: "Values were not read or exported." },
      indexedDB: { status: "not-present", databaseNames: [], excludedDataReason: "Contents were not opened." },
      otherBrowserSources: [
        { source: "Cookies", status: "not-read", reason: "not read" },
        { source: "In-memory authentication state", status: "not-read", reason: "not read" },
        { source: "Cache Storage / service worker", status: "not-used-by-app-source-audit", reason: "none found" },
      ],
    },
    counts: { supportedStorageKeys: SUPPORTED_BACKUP_KEYS.length, exportedStorageKeys: exportedKeys.length, missingStorageKeys: missingKeys.length, excludedStorageKeys: excludedKeys.length, unresolvedStorageKeys: 0 },
    integrity,
    warnings: [],
  };
}

function makeSnapshot(overrides: Partial<BrowserBackupPreviewSnapshot> = {}): BrowserBackupPreviewSnapshot {
  return {
    counts: { categories: 1, specialists: 1, bookings: 7, customers: 3, history: 2, lookbook: 9, media: 4, sections: 5, notifications: 6, audit: 8, holidays: 2 },
    categories: [{ id: category.id, slug: category.slug, nameFa: category.nameFa, nameEn: category.nameEn, descriptionFa: "", descriptionEn: "", image: category.image, parentId: null, sortOrder: 1, isActive: true, priceToman: 100, priceMaxToman: null, durationMinutes: 60, depositEnabled: false, depositType: "percent", depositValue: 0 }],
    specialists: [{ id: specialist.id, name: specialist.name, nameEn: specialist.nameEn, role: specialist.role, bio: specialist.bio, image: specialist.image, phone: specialist.phone, isActive: true, capacityPerSlot: 1, categoryLinks: [{ categoryId: category.id }], workingHours: [{ dayOfWeek: 0, isWorking: true, startMinute: 540, endMinute: 1020, breaks: [] }], daysOff: [] }],
    customers: [], bookings: [], history: [], lookbook: [], media: [], sections: [], notifications: [], audit: [],
    customerCredentialIds: [], siteConfiguration: { brandName: "Synthetic Salon", brandShort: "Synthetic", tagline: "fixture", statement: "fixture", city: "fixture city", location: "fixture location", locationShort: "fixture", whatsapp: "", whatsappDisplay: "", mapsQuery: "", currency: "TOMAN", workingHoursNote: "", seoTitle: "", seoDescription: "" },
    salonSettings: { depositGlobalEnabled: false, depositGlobalType: "percent", depositGlobalValue: 0 }, phones: [], socialLinks: [], holidays: [], cmsHero: null,
    categoryReferenceIds: [category.id], specialistReferenceIds: [specialist.id], customerReferenceIds: [], bookingReferenceIds: [], mediaReferenceIds: [],
    ...overrides,
  };
}
const completeCustomerDb = () => ({ id: customer.id, fullName: customer.fullName, name: customer.name, familyName: customer.familyName, phone: customer.phone, email: customer.email, avatarUrl: customer.avatar, notes: customer.notes, createdAt: new Date(customer.createdAt), passwordHash: "SYNTHETIC_DATABASE_PASSWORD_HASH_NEVER_RETURN" });
const syntheticBooking = () => ({ id: "synthetic-booking-1", customerId: customer.id, categoryId: category.id, subCategoryId: null, serviceId: category.id, specialistId: specialist.id, date: "2036-01-02", jalaliDate: "1414/10/12", timeSlot: "09:00", durationMinutes: 60, status: "confirmed", totalPrice: 1200, depositAmount: 300, remainingAmount: 900, paymentStatus: "deposit_paid", customerName: "Synthetic Booking Customer", customerPhone: "5550100", customerEmail: "booking@example.test", notes: "Synthetic booking note", createdAt: "2036-01-01T12:00:00.000Z", updatedAt: "2036-01-01T13:00:00.000Z" });
const syntheticBookingDb = (row = syntheticBooking()) => ({ id: row.id, customerId: row.customerId, categoryId: row.categoryId, subCategoryId: row.subCategoryId, serviceId: row.serviceId, specialistId: row.specialistId, date: new Date(`${row.date}T00:00:00.000Z`), jalaliDate: row.jalaliDate, timeSlot: row.timeSlot, durationMinutes: row.durationMinutes, status: row.status, totalPriceToman: row.totalPrice, depositAmountToman: row.depositAmount, remainingToman: row.remainingAmount, paymentStatus: row.paymentStatus, customerName: row.customerName, customerPhone: row.customerPhone, customerEmail: row.customerEmail, notes: row.notes, createdAt: new Date(row.createdAt), updatedAt: new Date(row.updatedAt) });
const syntheticHistory = () => ({ id: "synthetic-history-1", customerId: customer.id, bookingId: "synthetic-booking-1", categoryId: category.id, date: "2036-01-02", jalaliDate: "1414/10/12", specialistId: specialist.id, specialistName: "Synthetic stylist", serviceName: "Synthetic service", beforeImage: "/api/admin/media/synthetic-before/content", afterImage: "/api/admin/media/synthetic-after/content", description: "Synthetic history note", pricePaid: 1200, status: "completed" });
const syntheticHistoryDb = (row = syntheticHistory()) => ({ id: row.id, customerId: row.customerId, bookingId: row.bookingId, categoryId: row.categoryId, date: new Date(`${row.date}T00:00:00.000Z`), jalaliDate: row.jalaliDate, specialistId: row.specialistId, specialistName: row.specialistName, serviceName: row.serviceName, beforeImageUrl: row.beforeImage, afterImageUrl: row.afterImage, description: row.description, pricePaidToman: row.pricePaid, status: row.status });
const syntheticMedia = () => ({ id: "synthetic-media-complete", url: "/api/media/synthetic-media-complete", filename: "synthetic-image.jpg", altText: "Synthetic alt", mimeType: "image/jpeg", sizeLabel: "1 KB", uploadedAt: "2036-01-01T12:00:00.000Z", usedIn: ["lookbook"] });
const syntheticMediaDb = (row = syntheticMedia()) => ({ id: row.id, originalName: row.filename, mimeType: row.mimeType, altText: row.altText, createdAt: new Date(row.uploadedAt) });
const syntheticAudit = () => ({ id: "synthetic-audit-1", action: "SYNTHETIC_ACTION", entity: "SyntheticEntity", entityId: "synthetic-entity-1", userId: "synthetic-user-1", detail: "Synthetic audit detail", timestamp: "2036-01-01T12:00:00.000Z" });
const syntheticAuditDb = (row = syntheticAudit()) => ({ id: row.id, action: row.action, entity: row.entity, entityId: row.entityId, detail: row.detail, createdAt: new Date(row.timestamp) });
function snapshotWithEntity(entity: "bookings" | "history" | "media" | "audit", rows: unknown[]) {
  const base = makeSnapshot();
  return makeSnapshot({ ...base, counts: { ...base.counts, [entity]: rows.length }, [entity]: rows } as Partial<BrowserBackupPreviewSnapshot>);
}

class FixtureRepository implements BrowserBackupPreviewRepository {
  readonly queries: BrowserBackupPreviewQuery[] = [];
  writesAttempted = 0;
  constructor(public snapshot = makeSnapshot(), private readonly failWith?: Error) {}
  async readSnapshot(query: BrowserBackupPreviewQuery) {
    this.queries.push(query);
    if (this.failWith) throw this.failWith;
    return this.snapshot;
  }
}
class FixtureAssets {
  checked: string[] = [];
  async check(path: string) { this.checked.push(path); return path === "/images/synthetic-safe.jpg"; }
}

test("valid versioned backup is parsed, verified and compared without proposing an import", async () => {
  const repository = new FixtureRepository();
  const report = await new BrowserBackupPreviewService(repository, new FixtureAssets()).preview(makeBackup());
  assert.equal(report.validation.status, "valid");
  assert.equal(report.validation.integrity.verifiedSha256, 12);
  assert.equal(report.validation.integrity.tamperedValues, 0);
  assert.equal(report.sourceCounts.categories, 1);
  assert.equal(report.existingPostgresCounts.bookings, 7);
  assert.equal(report.entities.bookings.emptySource, true);
  assert.equal(report.entities.notifications.emptySource, true);
  assert.equal(report.entities.audit.emptySource, true);
  assert.equal(report.entities.bookings.emptySourceIsNotDeleteInstruction, true);
  assert.equal(report.entities.bookings.noImportProposed, true);
  assert.equal(report.entities.bookings.existingPostgresCount, 7);
  assert.equal(report.entities.categories.exactFieldMatchCount, 0, "an image path match cannot verify asset bytes and omitted fields remain incomplete");
  assert.equal(report.entities.categories.idMatchIncompleteCount, 1);
  assert.ok(report.entities.categories.unverifiedFields.includes("imageAssetBytes"));
  assert.equal(report.entities.specialists.scheduleConflictCount, 0);
  assert.equal(report.passwordMigration.eligibleCredentialRecordCount, 1);
  assert.equal(report.passwordMigration.plaintextValuesReturned, false);
  assert.equal(report.noDatabaseWritesPerformed, true);
  assert.equal(report.confirmation, "No database writes performed");
  assert.equal(repository.writesAttempted, 0);
  assert.ok(repository.queries.length === 1);
});

test("customer profile comparisons cover name, identity, avatar and notes without comparing credentials", async () => {
  const service = new BrowserBackupPreviewService(new FixtureRepository(makeSnapshot({ customers: [completeCustomerDb()] })), new FixtureAssets());
  const changes: Array<[string, unknown]> = [["fullName", "Changed Synthetic Full Name"], ["name", "Changed Synthetic Name"], ["familyName", "Changed Family"], ["phone", "5550111"], ["email", "changed@example.test"], ["avatar", "/synthetic/changed-avatar.jpg"], ["notes", "Changed Synthetic Note"]];
  for (const [field, value] of changes) {
    const report = await service.preview(makeBackup({ [BACKUP_KEYS.customers]: [{ ...customer, [field]: value }] }));
    assert.ok(report.entities.customers.fieldConflicts.some((item: { fields: string[] }) => item.fields.includes(field)), `${field} differences must be detected`);
    assert.equal(report.entities.customers.exactFieldMatchCount, 0);
    assert.equal(report.entities.customers.importability, "not-assessed");
  }
  const incomplete = { ...customer } as Record<string, unknown>;
  delete incomplete.familyName; delete incomplete.email; delete incomplete.avatar; delete incomplete.notes;
  const report = await service.preview(makeBackup({ [BACKUP_KEYS.customers]: [incomplete] }));
  assert.equal(report.entities.customers.exactFieldMatchCount, 0);
  assert.equal(report.entities.customers.idMatchIncompleteCount, 1);
  for (const field of ["familyName", "email", "avatar", "notes", "role", "password"]) assert.ok(report.entities.customers.unverifiedFields.includes(field));
  assert.doesNotMatch(JSON.stringify(report), /synthetic-legacy-password-do-not-return|SYNTHETIC_DATABASE_PASSWORD_HASH_NEVER_RETURN/);
});

test("booking comparisons cover every mapped source field and classify complete exact matches", async () => {
  const source = syntheticBooking();
  const db = syntheticBookingDb(source);
  const service = new BrowserBackupPreviewService(new FixtureRepository(snapshotWithEntity("bookings", [db])), new FixtureAssets());
  const baseline = await service.preview(makeBackup({ [BACKUP_KEYS.bookings]: [source] }));
  assert.equal(baseline.entities.bookings.exactFieldMatchCount, 1);
  assert.equal(baseline.entities.bookings.idMatchIncompleteCount, 0);
  const changes: Array<[string, unknown]> = [
    ["customerId", "synthetic-other-customer"], ["categoryId", "synthetic-other-category"], ["subCategoryId", "synthetic-other-subcategory"],
    ["serviceId", "synthetic-other-service"], ["specialistId", "synthetic-other-specialist"], ["date", "2036-01-03"],
    ["jalaliDate", "1414/10/13"], ["timeSlot", "10:00"], ["durationMinutes", 90], ["status", "completed"],
    ["totalPrice", 1400], ["depositAmount", 350], ["remainingAmount", 1050], ["paymentStatus", "paid"],
    ["customerName", "Changed Synthetic Booking Customer"], ["customerPhone", "5550190"], ["customerEmail", "changed-booking@example.test"],
    ["notes", "Changed Synthetic Booking Note"], ["createdAt", "2036-01-01T14:00:00.000Z"], ["updatedAt", "2036-01-01T15:00:00.000Z"],
  ];
  for (const [field, value] of changes) {
    const changed = { ...source, [field]: value };
    const report = await service.preview(makeBackup({ [BACKUP_KEYS.bookings]: [changed] }));
    assert.ok(report.entities.bookings.fieldConflicts.some((item: { fields: string[] }) => item.fields.includes(field)), `${field} differences must be detected`);
  }
});

test("history comparisons cover all supported fields and never equate matching media URLs with asset bytes", async () => {
  const source = syntheticHistory();
  const service = new BrowserBackupPreviewService(new FixtureRepository(snapshotWithEntity("history", [syntheticHistoryDb(source)])), new FixtureAssets());
  const baseline = await service.preview(makeBackup({ [BACKUP_KEYS.history]: [source] }));
  assert.equal(baseline.entities.history.exactFieldMatchCount, 0);
  assert.equal(baseline.entities.history.idMatchIncompleteCount, 1);
  assert.ok(baseline.entities.history.unverifiedFields.includes("beforeImageAssetBytes"));
  assert.ok(baseline.entities.history.unverifiedFields.includes("afterImageAssetBytes"));
  const changes: Array<[string, unknown]> = [
    ["customerId", "synthetic-other-customer"], ["bookingId", "synthetic-other-booking"], ["categoryId", "synthetic-other-category"],
    ["date", "2036-01-03"], ["jalaliDate", "1414/10/13"], ["specialistId", "synthetic-other-specialist"],
    ["specialistName", "Changed Synthetic Specialist"], ["serviceName", "Changed Synthetic Service"],
    ["beforeImage", "/api/admin/media/synthetic-other-before/content"], ["afterImage", "/api/admin/media/synthetic-other-after/content"],
    ["description", "Changed Synthetic Description"], ["pricePaid", 1300], ["status", "in_progress"],
  ];
  for (const [field, value] of changes) {
    const report = await service.preview(makeBackup({ [BACKUP_KEYS.history]: [{ ...source, [field]: value }] }));
    assert.ok(report.entities.history.fieldConflicts.some((item: { fields: string[] }) => item.fields.includes(field)), `${field} differences must be detected`);
    assert.equal(report.entities.history.exactFieldMatchCount, 0);
  }
});

test("media and audit comparison coverage explicitly reports unmapped fields", async () => {
  const media = syntheticMedia();
  const mediaService = new BrowserBackupPreviewService(new FixtureRepository(snapshotWithEntity("media", [syntheticMediaDb(media)])), new FixtureAssets());
  const mediaBaseline = await mediaService.preview(makeBackup({ [BACKUP_KEYS.media]: [media] }));
  assert.equal(mediaBaseline.entities.media.exactFieldMatchCount, 0);
  assert.equal(mediaBaseline.entities.media.idMatchIncompleteCount, 1);
  for (const field of ["url", "sizeLabel", "usedIn"]) assert.ok(mediaBaseline.entities.media.unverifiedFields.includes(field));
  for (const [field, value] of [["filename", "changed.jpg"], ["mimeType", "image/webp"], ["altText", "changed alt"], ["uploadedAt", "2036-01-02T12:00:00.000Z"]] as Array<[string, unknown]>) {
    const report = await mediaService.preview(makeBackup({ [BACKUP_KEYS.media]: [{ ...media, [field]: value }] }));
    assert.ok(report.entities.media.fieldConflicts.some((item: { fields: string[] }) => item.fields.includes(field)));
  }
  for (const [field, value] of [["url", "/api/media/different-synthetic-id"], ["sizeLabel", "2 KB"], ["usedIn", ["synthetic-other"]]] as Array<[string, unknown]>) {
    const report = await mediaService.preview(makeBackup({ [BACKUP_KEYS.media]: [{ ...media, [field]: value }] }));
    assert.equal(report.entities.media.fieldConflictCount, 0, `${field} has no trustworthy direct mapping`);
    assert.equal(report.entities.media.idMatchIncompleteCount, 1);
    assert.ok(report.entities.media.unverifiedFields.includes(field));
  }

  const audit = syntheticAudit();
  const auditService = new BrowserBackupPreviewService(new FixtureRepository(snapshotWithEntity("audit", [syntheticAuditDb(audit)])), new FixtureAssets());
  const auditBaseline = await auditService.preview(makeBackup({ [BACKUP_KEYS.audit]: [audit] }));
  assert.equal(auditBaseline.entities.audit.exactFieldMatchCount, 0);
  assert.equal(auditBaseline.entities.audit.idMatchIncompleteCount, 1);
  assert.ok(auditBaseline.entities.audit.unverifiedFields.includes("userId"));
  for (const [field, value] of [["action", "CHANGED_ACTION"], ["entity", "ChangedEntity"], ["entityId", "synthetic-other-entity"], ["detail", "Changed synthetic detail"], ["timestamp", "2036-01-02T12:00:00.000Z"]] as Array<[string, unknown]>) {
    const report = await auditService.preview(makeBackup({ [BACKUP_KEYS.audit]: [{ ...audit, [field]: value }] }));
    assert.ok(report.entities.audit.fieldConflicts.some((item: { fields: string[] }) => item.fields.includes(field)));
  }
  const changedUser = await auditService.preview(makeBackup({ [BACKUP_KEYS.audit]: [{ ...audit, userId: "synthetic-other-user" }] }));
  assert.equal(changedUser.entities.audit.fieldConflictCount, 0);
  assert.equal(changedUser.entities.audit.idMatchIncompleteCount, 1);
});

test("tampered hashes, invalid JSON values, unsupported schemas and unexpected payload keys are rejected", async () => {
  const service = new BrowserBackupPreviewService(new FixtureRepository(), new FixtureAssets());
  const changedHash = makeBackup();
  changedHash.data.localStorage[BACKUP_KEYS.categories] = JSON.stringify([category, { ...category, id: "tampered" }]);
  await assert.rejects(service.preview(changedHash), (error: any) => error?.code === "BACKUP_TAMPERED");
  await assert.rejects(service.preview({ ...makeBackup(), schemaVersion: 99 }), (error: any) => error?.code === "UNSUPPORTED_BACKUP");
  const unknownPayload = makeBackup();
  unknownPayload.data.localStorage["unknown-local-key"] = "[]";
  await assert.rejects(service.preview(unknownPayload), (error: any) => error?.code === "INVALID_BACKUP");
  const malformedCollection = makeBackup({ [BACKUP_KEYS.categories]: "not-an-array" });
  await assert.rejects(service.preview(malformedCollection), (error: any) => error?.code === "INVALID_BACKUP");
});

test("missing keys and unknown key names are reported as counts without importing unknown contents", async () => {
  const backup = makeBackup();
  const local = backup.inventory.localStorage;
  local.unresolvedKeys.push({ key: "synthetic_unknown_key", reason: "synthetic only" });
  backup.counts.unresolvedStorageKeys = 1;
  const report = await new BrowserBackupPreviewService(new FixtureRepository(), new FixtureAssets()).preview(backup);
  assert.equal(report.auxiliarySourceCounts.missingSupportedKeys, 2);
  assert.equal(report.unknownLocalStorageKeyCount, 1);
  assert.equal(report.entities.services.sourceCount, 0);
  assert.equal(report.entities.cmsContent.sourcePresent, false);
  assert.doesNotMatch(JSON.stringify(report), /synthetic_unknown_key/);
});

test("duplicate IDs, dangling relations, category slug conflicts and field mismatches are reported safely", async () => {
  const duplicateCategory = { ...category, nameFa: "Synthetic changed field" };
  const backup = makeBackup({
    [BACKUP_KEYS.categories]: [category, duplicateCategory],
    [BACKUP_KEYS.specialists]: [{ ...specialist, categoryIds: ["missing-category"] }],
  });
  const snapshot = makeSnapshot({ categories: [{ ...makeSnapshot().categories[0], nameFa: "Database authoritative", slug: "synthetic-category" }] });
  const report = await new BrowserBackupPreviewService(new FixtureRepository(snapshot), new FixtureAssets()).preview(backup);
  assert.equal(report.duplicateIdentifiers.categories, 1);
  assert.equal(report.entities.categories.uniqueSlugConflictCount, 0);
  assert.equal(report.entities.categories.fieldConflictCount, 0, "duplicate IDs are not arbitrarily compared against one existing row");
  const slugCollision = makeBackup({ [BACKUP_KEYS.categories]: [category, { ...category, id: "synthetic-category-other", nameFa: "Other synthetic category" }] });
  const slugReport = await new BrowserBackupPreviewService(new FixtureRepository(makeSnapshot()), new FixtureAssets()).preview(slugCollision);
  assert.equal(slugReport.entities.categories.uniqueSlugConflictCount, 1);
  assert.equal(slugReport.entities.categories.missingIdCount, 1);
  const fieldMismatch = await new BrowserBackupPreviewService(new FixtureRepository(makeSnapshot({ categories: [{ ...makeSnapshot().categories[0], nameFa: "Database authoritative" }] })), new FixtureAssets()).preview(makeBackup());
  assert.ok(fieldMismatch.entities.categories.fieldConflicts.some((item: { fields: string[] }) => item.fields.includes("nameFa")));
  assert.equal(report.entities.specialists.invalidCategoryReferenceCount, 1);
  assert.equal(report.references.invalidReferenceCount, 1);
});

test("customer identity collisions and legacy passwords are counted but never returned, logged or inferred", async () => {
  const backup = makeBackup({ [BACKUP_KEYS.customers]: [{ ...customer, fullName: "SYNTHETIC_NAME_DO_NOT_RETURN", phone: "5550199", email: "private@example.test", password: "SYNTHETIC_PASSWORD_DO_NOT_RETURN" }] });
  const snapshot = makeSnapshot({ customers: [{ id: "different-db-customer", phone: "5550199", email: "private@example.test" }] });
  const report = await new BrowserBackupPreviewService(new FixtureRepository(snapshot), new FixtureAssets()).preview(backup);
  const result = JSON.stringify(report);
  assert.equal(report.customerIdentityConflicts.count, 1);
  assert.equal(report.passwordMigration.eligibleCredentialRecordCount, 1);
  assert.equal(report.customerIdentityConflicts.automaticMergeProposed, false);
  assert.doesNotMatch(result, /SYNTHETIC_NAME_DO_NOT_RETURN|5550199|private@example\.test|SYNTHETIC_PASSWORD_DO_NOT_RETURN/);
});

test("asset analysis rejects traversal, classifies external and data URLs, and never fetches or returns paths", async () => {
  const dataUrl = "data:image/png;base64,c3ludGhldGljLW9ubHk=";
  const backup = makeBackup({
    [BACKUP_KEYS.categories]: [{ ...category, image: "/images/synthetic-safe.jpg" }],
    [BACKUP_KEYS.lookbook]: [{ ...lookbook, beforeImage: "/../../private/synthetic.jpg", videoUrl: "https://media.example.test/private-video.mp4" }],
    [BACKUP_KEYS.media]: [{ id: "media-a", url: dataUrl, filename: "synthetic.png", altText: "Synthetic", mimeType: "image/png", uploadedAt: "2036-01-01", usedIn: [] }],
  });
  const assets = new FixtureAssets();
  const report = await new BrowserBackupPreviewService(new FixtureRepository(), assets).preview(backup);
  assert.equal(report.mediaPathAnalysis.unsafe, 1);
  assert.equal(report.mediaPathAnalysis.external, 1);
  assert.equal(report.mediaPathAnalysis.dataUrl, 1);
  assert.equal(report.mediaPathAnalysis.externalNetworkRequestsMade, 0);
  assert.equal(report.mediaPathAnalysis.relationships.referenceCount, 6);
  assert.equal(report.mediaPathAnalysis.relationships.customerHistoryImageReferenceCount, 0);
  assert.equal(report.mediaPathAnalysis.relationships.mediaVisibilityChangesProposed, 0);
  assert.equal(assets.checked.includes("/../../private/synthetic.jpg"), false);
  assert.equal(assets.checked.includes("https://media.example.test/private-video.mp4"), false);
  assert.doesNotMatch(JSON.stringify(report), /private-video|private\/synthetic|data:image/);
});

test("authenticated API response and server logs redact exact synthetic PII and credential sentinels", async () => {
  const pii = {
    id: "synthetic-api-customer-id",
    name: "SYNTHETIC_API_NAME_76A1",
    fullName: "SYNTHETIC_API_FULL_NAME_2B93",
    familyName: "SYNTHETIC_API_FAMILY_9D0C",
    phone: "SYNTHETIC_API_PHONE_5550148",
    email: "synthetic-api-private-4f9@example.test",
    avatar: "SYNTHETIC_API_AVATAR_1E71",
    notes: "SYNTHETIC_API_NOTES_3C25",
    password: "SYNTHETIC_API_PLAINTEXT_PASSWORD_8A42",
    createdAt: "2036-01-01T00:00:00.000Z",
    role: "customer",
  };
  const hash = "SYNTHETIC_API_DATABASE_PASSWORD_HASH_91D8";
  const guestBearer = "SYNTHETIC_GUEST_BEARER_TOKEN_17C4";
  const logs: string[] = [];
  const snapshot = makeSnapshot({ customers: [{ ...completeCustomerDb(), id: pii.id, name: pii.name, fullName: pii.fullName, familyName: pii.familyName, phone: pii.phone, email: pii.email, avatarUrl: pii.avatar, notes: pii.notes, passwordHash: hash }] });
  const auth = {
    authenticate: async (token?: string) => token === "synthetic-private-admin-session" ? { id: "synthetic-admin", username: "synthetic-admin" } : null,
    verifyCsrf: async (token?: string, csrf?: string) => token === "synthetic-private-admin-session" && csrf === "synthetic-private-csrf",
  };
  const app = buildApp(new SalonService({} as never), {
    adminAuth: auth as never,
    allowedAdminOrigins: ["https://admin.synthetic.test"],
    browserBackupPreview: new BrowserBackupPreviewService(new FixtureRepository(snapshot), new FixtureAssets()),
    logger: { level: "info", redact: ["req.body", "req.headers.cookie", "req.headers.x-csrf-token"], stream: { write(chunk: string) { logs.push(chunk); } } } as never,
  });
  await app.ready();
  try {
    const response = await app.inject({
      method: "POST", url: "/api/admin/migration-preview",
      headers: { origin: "https://admin.synthetic.test", cookie: "linda_admin_session=synthetic-private-admin-session", "x-csrf-token": "synthetic-private-csrf", authorization: `Bearer ${guestBearer}`, "content-type": "application/json" },
      payload: JSON.stringify(makeBackup({ [BACKUP_KEYS.customers]: [pii] })),
    });
    assert.equal(response.statusCode, 200);
    const report = response.json().data;
    for (const value of [pii.name, pii.fullName, pii.familyName, pii.phone, pii.email, pii.avatar, pii.notes, pii.password, hash]) {
      assert.equal(response.body.includes(value), false, `response leaked ${value}`);
      assert.equal(logs.join("").includes(value), false, `logs leaked ${value}`);
    }
    assert.equal(logs.join("").includes(guestBearer), false, "authorization bearer tokens are forcibly redacted even when the caller's logger redaction list omits them");
    assert.equal(report.entities.customers.exactFieldMatchCount, 0);
    assert.equal(report.entities.customers.fieldConflictCount, 0, "legacy plaintext is never compared with the database credential hash");
    assert.equal(report.entities.customers.idMatchIncompleteCount, 1);
    assert.equal(report.entities.customers.credentialValuesReturned, false);
    assert.ok(report.entities.customers.unverifiedFields.includes("password"));
    assert.ok(report.entities.bookings.customerPhoneMatchingUsed === false);
    assert.match(response.body, /customerPhoneMatchingUsed|credentialValuesReturned|unverifiedFields/);
  } finally { await app.close(); }
});

test("read-only admin preview endpoint enforces origin, admin session, CSRF, limits and safe errors", async () => {
  const repository = new FixtureRepository();
  const auth = {
    authenticate: async (token?: string) => token === "synthetic-admin-session-token" ? { id: "admin-synthetic", username: "synthetic-admin" } : null,
    verifyCsrf: async (token?: string, csrf?: string) => token === "synthetic-admin-session-token" && csrf === "synthetic-csrf-token",
  };
  const app = buildApp(new SalonService({} as never), {
    adminAuth: auth as never,
    allowedAdminOrigins: ["https://admin.synthetic.test"],
    browserBackupPreview: new BrowserBackupPreviewService(repository, new FixtureAssets()),
  });
  await app.ready();
  const cookie = "linda_admin_session=synthetic-admin-session-token";
  const origin = "https://admin.synthetic.test";
  const csrf = "synthetic-csrf-token";
  try {
    const anonymous = await app.inject({ method: "POST", url: "/api/admin/migration-preview", headers: { origin, "content-type": "application/json" }, payload: JSON.stringify(makeBackup()) });
    assert.equal(anonymous.statusCode, 401);
    const wrongOrigin = await app.inject({ method: "POST", url: "/api/admin/migration-preview", headers: { origin: "https://attacker.invalid", cookie, "x-csrf-token": csrf, "content-type": "application/json" }, payload: JSON.stringify(makeBackup()) });
    assert.equal(wrongOrigin.statusCode, 403);
    const noCsrf = await app.inject({ method: "POST", url: "/api/admin/migration-preview", headers: { origin, cookie, "content-type": "application/json" }, payload: JSON.stringify(makeBackup()) });
    assert.equal(noCsrf.statusCode, 403);
    const ok = await app.inject({ method: "POST", url: "/api/admin/migration-preview", headers: { origin, cookie, "x-csrf-token": csrf, "content-type": "application/json" }, payload: JSON.stringify(makeBackup()) });
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.headers["cache-control"], "no-store");
    assert.equal(ok.json().data.confirmation, "No database writes performed");
    assert.equal(repository.writesAttempted, 0);

    const malformed = await app.inject({ method: "POST", url: "/api/admin/migration-preview", headers: { origin, cookie, "x-csrf-token": csrf, "content-type": "application/json" }, payload: "{not-json" });
    assert.equal(malformed.statusCode, 400);
    assert.doesNotMatch(malformed.body, /not-json/);
    const unsupported = await app.inject({ method: "POST", url: "/api/admin/migration-preview", headers: { origin, cookie, "x-csrf-token": csrf, "content-type": "application/json" }, payload: JSON.stringify({ ...makeBackup(), schemaVersion: 8 }) });
    assert.equal(unsupported.statusCode, 400);
    const tooLarge = await app.inject({ method: "POST", url: "/api/admin/migration-preview", headers: { origin, cookie, "x-csrf-token": csrf, "content-type": "application/json" }, payload: `"${"x".repeat(BROWSER_BACKUP_MAX_BYTES)}"` });
    assert.equal(tooLarge.statusCode, 413);
    const failingRepo = new FixtureRepository(makeSnapshot(), new Error("SYNTHETIC_PHONE SYNTHETIC_PASSWORD private@example.test"));
    const failingApp = buildApp(new SalonService({} as never), { adminAuth: auth as never, allowedAdminOrigins: [origin], browserBackupPreview: new BrowserBackupPreviewService(failingRepo, new FixtureAssets()) });
    await failingApp.ready();
    try {
      const failed = await failingApp.inject({ method: "POST", url: "/api/admin/migration-preview", headers: { origin, cookie, "x-csrf-token": csrf, "content-type": "application/json" }, payload: JSON.stringify(makeBackup()) });
      assert.equal(failed.statusCode, 503);
      assert.doesNotMatch(failed.body, /SYNTHETIC_PHONE|SYNTHETIC_PASSWORD|private@example\.test/);
    } finally { await failingApp.close(); }
  } finally { await app.close(); }
});

test("Preview identifies the safe customer-role rule without mapping admin identities to customers", async () => {
  const backup = makeBackup({ [BACKUP_KEYS.customers]: [{ ...customer, id: "synthetic-admin-role-id", role: "admin" }] });
  const report = await new BrowserBackupPreviewService(new FixtureRepository(), new FixtureAssets()).preview(backup);
  assert.deepEqual(report.customerRoleDiagnostics, [{ sourceRef: "customers-001", reasonCode: "untrusted-role-not-imported", safeMapping: "none" }]);
  const serialized = JSON.stringify(report);
  assert.doesNotMatch(serialized, /synthetic-admin-role-id|synthetic-legacy-password-do-not-return/);
  assert.equal(report.privacy.customerNamesReturned, false);
});

test("Preview explains why media visibility cannot be inferred even from conflicting exact relations", async () => {
  const mediaId = "synthetic-media-visibility-id";
  const backup = makeBackup({
    [BACKUP_KEYS.media]: [{ id: mediaId, url: `/api/media/${mediaId}`, filename: "do-not-return.jpg", altText: "synthetic", mimeType: "image/jpeg", uploadedAt: "2036-01-01T00:00:00.000Z", usedIn: [] }],
    [BACKUP_KEYS.lookbook]: [{ ...lookbook, image: `/api/media/${mediaId}` }],
    [BACKUP_KEYS.history]: [{ id: "synthetic-history-visibility", customerId: customer.id, categoryId: category.id, date: "2036-01-01", jalaliDate: "1414/10/11", specialistName: "synthetic", serviceName: "synthetic", beforeImage: `/api/media/${mediaId}` }],
  });
  const report = await new BrowserBackupPreviewService(new FixtureRepository(), new FixtureAssets()).preview(backup);
  assert.deepEqual(report.mediaPathAnalysis.mediaPolicyDiagnostics, [{ sourceRef: "media-001", reasonCode: "mixed-public-private-relations-no-safe-policy", relationEvidence: ["private", "public"] }]);
  assert.equal(report.mediaPathAnalysis.visibilityChangesProposed, 0);
  assert.doesNotMatch(JSON.stringify(report), /synthetic-media-visibility-id|do-not-return\.jpg|\/api\/media/);
});

test("Preview diagnoses missing, invalid-signature, and oversized local Lookbook video references without returning paths", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "salon-preview-video-diagnostics-"));
  const publicRoot = join(root, "public");
  await mkdir(join(publicRoot, "videos"), { recursive: true });
  await writeFile(join(publicRoot, "videos", "invalid.mp4"), Buffer.alloc(32, 0x11));
  await writeFile(join(publicRoot, "videos", "image-not-video.mp4"), Buffer.from([0xff, 0xd8, 0xff, 0, 1, 2, 3, 4, 5, 6, 7, 8]));
  await writeFile(join(publicRoot, "videos", "oversized.mp4"), Buffer.alloc(MAX_MEDIA_BYTES + 1, 0x11));
  t.after(() => rm(root, { recursive: true, force: true }));
  const backup = makeBackup({
    [BACKUP_KEYS.lookbook]: [
      { ...lookbook, id: "synthetic-video-missing", videoUrl: "/videos/not-present.mp4" },
      { ...lookbook, id: "synthetic-video-invalid", videoUrl: "/videos/invalid.mp4" },
      { ...lookbook, id: "synthetic-video-image-kind", videoUrl: "/videos/image-not-video.mp4" },
      { ...lookbook, id: "synthetic-video-large", videoUrl: "/videos/oversized.mp4" },
    ],
  });
  const report = await new BrowserBackupPreviewService(new FixtureRepository(), new PublicStaticAssetResolver(publicRoot)).preview(backup);
  assert.deepEqual(report.mediaPathAnalysis.videoAssetDiagnostics?.map(({ sourceRef, field, reasonCode }) => ({ sourceRef, field, reasonCode })), [
    { sourceRef: "lookbook-001", field: "videoUrl", reasonCode: "public-static-file-not-found" },
    { sourceRef: "lookbook-002", field: "videoUrl", reasonCode: "media-signature-invalid" },
    { sourceRef: "lookbook-003", field: "videoUrl", reasonCode: "media-kind-mismatch-video-expected" },
    { sourceRef: "lookbook-004", field: "videoUrl", reasonCode: "media-exceeds-size-limit" },
  ]);
  const serialized = JSON.stringify(report);
  assert.doesNotMatch(serialized, /not-present\.mp4|invalid\.mp4|image-not-video\.mp4|oversized\.mp4|synthetic-video-(missing|invalid|large|image-kind)/);
  assert.equal(report.mediaPathAnalysis.externalNetworkRequestsMade, 0);
});

test("Preview classifies LegacyService rows using the planner contract and keeps the model distinct from bookable categories", async () => {
  const backup = makeBackup({ [BACKUP_KEYS.services]: [
    { id: "synthetic-valid-service", name: "synthetic service", categoryId: category.id, price: 123 },
    { id: "synthetic-existing-service", name: "existing" },
    { id: "synthetic-existing-service", name: "duplicate" },
    { id: "synthetic-duplicate-source", name: "first duplicate" },
    { id: "synthetic-duplicate-source", name: "second duplicate" },
    { id: "synthetic-invalid-service", name: "invalid", price: "not-a-number" },
  ] });
  const report = await new BrowserBackupPreviewService(new FixtureRepository(makeSnapshot({ legacyServiceIds: ["synthetic-existing-service"] })), new FixtureAssets()).preview(backup);
  assert.equal(report.entities.services.comparisonStatusCounts.importable, 1);
  assert.equal(report.entities.services.comparisonStatusCounts.conflicting, 4);
  assert.equal(report.entities.services.comparisonStatusCounts.skipped, 1);
  assert.equal(report.entities.services.recordsNotSafelyMapped, 1);
  assert.equal(report.entities.services.mapping, "LegacyService records are imported separately from bookable ServiceCategory records.");
  assert.doesNotMatch(JSON.stringify(report.mappingDiagnostics), /no-direct-postgres-service-model|synthetic-existing-service|synthetic-invalid-service|synthetic service/);
});

test("Preview distinguishes settings comparison field conflicts from independently importable child items", async () => {
  const siteSource = { ...siteSettings,
    phones: [{ label: "A", value: "A", tel: "tel:a" }, { label: "B", value: "B", tel: "tel:b" }, { label: "C", value: "C", tel: "tel:c" }],
    socialLinks: [{ platform: "one", url: "https://example.test/one", icon: "one" }, { platform: "two", url: "https://example.test/two", icon: "two" }],
    holidays: ["2036-05-01", "2036-05-02"],
  };
  const snapshot = makeSnapshot();
  const siteConfiguration = { ...snapshot.siteConfiguration } as any;
  for (const field of ["brandName", "brandShort", "tagline", "statement", "city", "location", "locationShort", "whatsapp", "whatsappDisplay", "mapsQuery"]) siteConfiguration[field] = `preserved-${field}`;
  const salonSettings = { ...snapshot.salonSettings, depositGlobalEnabled: true, depositGlobalType: "fixed", depositGlobalValue: 99 };
  const backup = makeBackup({ [BACKUP_KEYS.settings]: siteSource });
  const report = await new BrowserBackupPreviewService(new FixtureRepository(makeSnapshot({ siteConfiguration, salonSettings })), new FixtureAssets()).preview(backup);
  assert.equal(report.entities.settings.fieldConflictCount, 16);
  assert.deepEqual(report.settingsImportabilityAssessment, {
    comparisonConflictFieldCount: 16,
    independentlyImportableCount: 7,
    components: { siteConfiguration: 0, phones: 3, socialLinks: 2, salonSettings: 0, holidays: 2 },
    existingValuesPreserved: true,
    noOverwriteProposed: true,
  });
});

test("Preview never derives media visibility from public-only, private-only, mixed, or absent relationships", async () => {
  const ids = ["media-public-only", "media-private-only", "media-mixed", "media-unreferenced"];
  const backup = makeBackup({
    [BACKUP_KEYS.media]: ids.map((id) => ({ id, url: `/api/media/${id}`, filename: "synthetic.jpg", altText: "synthetic", mimeType: "image/jpeg", uploadedAt: "2036-01-01T00:00:00.000Z", usedIn: [] })),
    [BACKUP_KEYS.lookbook]: ids.slice(0, 1).concat(ids[2]).map((id, index) => ({ ...lookbook, id: `look-${index}`, imageMediaId: id })),
    [BACKUP_KEYS.history]: [ids[1], ids[2]].map((id, index) => ({ id: `history-${index}`, customerId: customer.id, categoryId: category.id, date: "2036-01-01", jalaliDate: "1414/10/11", specialistName: "synthetic", serviceName: "synthetic", beforeMediaId: id })),
  });
  const report = await new BrowserBackupPreviewService(new FixtureRepository(), new FixtureAssets()).preview(backup);
  assert.deepEqual(report.mediaPathAnalysis.mediaPolicyDiagnostics?.map(({ sourceRef, reasonCode, relationEvidence }) => ({ sourceRef, reasonCode, relationEvidence })), [
    { sourceRef: "media-001", reasonCode: "public-relation-does-not-prove-ever-public", relationEvidence: ["public"] },
    { sourceRef: "media-002", reasonCode: "private-relation-does-not-prove-never-public", relationEvidence: ["private"] },
    { sourceRef: "media-003", reasonCode: "mixed-public-private-relations-no-safe-policy", relationEvidence: ["private", "public"] },
    { sourceRef: "media-004", reasonCode: "no-exact-trusted-relation-no-safe-policy", relationEvidence: [] },
  ]);
  assert.equal(report.mediaPathAnalysis.visibilityChangesProposed, 0);
  assert.doesNotMatch(JSON.stringify(report), /media-public-only|media-private-only|media-mixed|media-unreferenced|synthetic\.jpg/);
});
