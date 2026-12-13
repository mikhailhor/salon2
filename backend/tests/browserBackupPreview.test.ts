import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { buildApp } from "../src/app.js";
import { SalonService } from "../src/services/salonService.js";
import {
  BACKUP_KEYS,
  BROWSER_BACKUP_MAX_BYTES,
  BrowserBackupPreviewService,
  SUPPORTED_BACKUP_KEYS,
  type BrowserBackupPreviewQuery,
  type BrowserBackupPreviewRepository,
  type BrowserBackupPreviewSnapshot,
} from "../src/services/browserBackupPreviewService.js";

const excludedKeys = [BACKUP_KEYS.auth, "salon-quality", "solene-cinematic"];
const category = { id: "synthetic-category-1", slug: "synthetic-category", nameFa: "Synthetic category", nameEn: "Synthetic category", descriptionFa: "", descriptionEn: "", image: "/images/synthetic-safe.jpg", parentId: null, order: 1, isActive: true, price: 100, priceMax: null, durationMinutes: 60, depositEnabled: false, depositType: "percent", depositValue: 0 };
const specialist = { id: "synthetic-specialist-1", name: "Synthetic stylist", nameEn: "Synthetic stylist", role: "Stylist", bio: "Synthetic only", image: "/images/synthetic-specialist.jpg", phone: "5550001", isActive: true, capacityPerSlot: 1, categoryIds: [category.id], workingHours: [{ dayOfWeek: 0, isWorking: true, start: "09:00", end: "17:00", breaks: [] }], daysOff: [] };
const lookbook = { id: "synthetic-lookbook-1", titleFa: "Synthetic Lookbook", titleEn: "Synthetic", description: "Synthetic fixture", categoryId: category.id, subCategoryId: null, mediaType: "single", image: "/images/synthetic-safe.jpg", featured: false, isActive: true, order: 1, createdAt: "2036-01-01T00:00:00.000Z" };
const customer = { id: "synthetic-customer-1", name: "Synthetic", familyName: "User", fullName: "Synthetic User", phone: "5550002", email: "synthetic@example.test", password: "synthetic-legacy-password-do-not-return", avatar: "", createdAt: "2036-01-01T00:00:00.000Z", role: "customer" };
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
  assert.equal(report.entities.categories.exactFieldMatchCount, 1);
  assert.equal(report.entities.specialists.scheduleConflictCount, 0);
  assert.equal(report.passwordMigration.eligibleCredentialRecordCount, 1);
  assert.equal(report.passwordMigration.plaintextValuesReturned, false);
  assert.equal(report.noDatabaseWritesPerformed, true);
  assert.equal(report.confirmation, "No database writes performed");
  assert.equal(repository.writesAttempted, 0);
  assert.ok(repository.queries.length === 1);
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
