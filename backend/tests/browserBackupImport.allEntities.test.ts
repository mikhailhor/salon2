import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import test from "node:test";
import { BrowserBackupImportService } from "../src/services/browserBackupImportService.js";
import { BACKUP_KEYS, SUPPORTED_BACKUP_KEYS } from "../src/services/browserBackupPreviewService.js";
import { fakeImportPrisma } from "./fixtures/fakeImportPrisma.js";

function fixture() {
  const imageBytes = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08]);
  const rows: Record<string, unknown> = {
    [BACKUP_KEYS.categories]: [{ id: "cat-impl", slug: "cat-impl", nameFa: "دسته", nameEn: "Category", parentId: null, order: 7, isActive: true, price: 900, priceMax: 1100, durationMinutes: 55, depositEnabled: true, depositType: "fixed", depositValue: 100 }],
    [BACKUP_KEYS.services]: [{ id: "svc-impl", name: "Service", nameFa: "خدمت", nameEn: "Service EN", categoryId: "cat-impl", price: 900, durationMinutes: 55 }],
    [BACKUP_KEYS.customers]: [{ id: "cust-impl", name: "Synthetic", familyName: "Customer", fullName: "Synthetic Customer", phone: "+15551001", email: "synthetic@example.test", password: "PLAINTEXT_MUST_NOT_IMPORT", role: "customer", createdAt: "2036-01-01T00:00:00.000Z", avatar: "/images/avatar.jpg", notes: "synthetic" }],
    [BACKUP_KEYS.specialists]: [{ id: "spec-impl", name: "Specialist", nameEn: "Specialist EN", role: "Stylist", bio: "Bio", image: "/images/spec.jpg", phone: "+15551002", categoryIds: ["cat-impl"], isActive: false, capacityPerSlot: 2, workingHours: Array.from({ length: 7 }, (_, dayOfWeek) => ({ dayOfWeek, isWorking: dayOfWeek !== 6, start: "09:00", end: "17:00", breaks: [{ start: "12:00", end: "12:30" }] })), daysOff: ["2036-02-02"] }],
    [BACKUP_KEYS.bookings]: [{ id: "book-impl", customerId: "guest-ref-not-matched", categoryId: "cat-impl", subCategoryId: null, serviceId: "cat-impl", specialistId: "spec-impl", date: "2036-03-04", jalaliDate: "1414/12/14", timeSlot: "09:30", status: "completed", totalPrice: 900, depositAmount: 200, remainingAmount: 700, paymentStatus: "deposit_paid", durationMinutes: 55, notes: "historic", customerName: "Guest Name", customerPhone: "+15551003", customerEmail: "guest@example.test", createdAt: "2036-01-01T00:00:00.000Z", updatedAt: "2036-01-02T00:00:00.000Z" }],
    [BACKUP_KEYS.history]: [{ id: "hist-impl", customerId: "cust-impl", categoryId: "cat-impl", specialistId: "spec-impl", date: "2036-03-04", jalaliDate: "1414/12/14", specialistName: "Specialist", serviceName: "Service", beforeMediaId: "media-private", description: "history", pricePaid: 900, status: "completed" }],
    [BACKUP_KEYS.lookbook]: [{ id: "look-impl", titleFa: "نمونه", titleEn: "Example", description: "desc", categoryId: "cat-impl", subCategoryId: null, mediaType: "single", imageMediaId: "media-public", featured: true, isActive: false, order: 9, createdAt: "2036-01-01T00:00:00.000Z" }],
    [BACKUP_KEYS.media]: [{ id: "media-private", url: `data:image/jpeg;base64,${imageBytes.toString("base64")}`, filename: "private.jpg", altText: "synthetic private", mimeType: "image/jpeg", uploadedAt: "2036-01-01T00:00:00.000Z", usedIn: ["history"], sizeLabel: "12 B", isPublic: false, everPublic: false }, { id: "media-public", url: `data:image/jpeg;base64,${imageBytes.toString("base64")}`, filename: "public.jpg", altText: "synthetic public", mimeType: "image/jpeg", uploadedAt: "2036-01-01T00:00:00.000Z", usedIn: ["gallery"], sizeLabel: "12 B", isPublic: true, everPublic: true }],
    [BACKUP_KEYS.sections]: [{ id: "section-impl", key: "hero-teaser", titleFa: "بخش", titleEn: "Section", subtitle: "sub", description: "desc", image: "", video: "", imageMediaId: "media-public", buttonText: "go", buttonLink: "/", order: 2, isActive: true, mode: "both", bgColor: "#fff" }],
    [BACKUP_KEYS.cmsContent]: { hero: { titleFa: "Hero", titleEn: "Hero EN", subtitle: "sub", description: "description", image: "", video: "", imageMediaId: "media-public", ctaPrimary: "Book", ctaSecondary: "Gallery" } },
    [BACKUP_KEYS.settings]: { brandName: "Salon", brandShort: "S", tagline: "tag", statement: "statement", city: "NY", location: "location", locationShort: "loc", phones: [{ label: "Main", value: "+15551004", tel: "tel:+15551004", wa: "wa:+15551004" }], whatsapp: "wa", whatsappDisplay: "WA", mapsQuery: "map", socialLinks: [{ platform: "social", url: "https://example.test", icon: "social-icon" }], currency: "TOMAN", depositGlobalEnabled: true, depositGlobalType: "fixed", depositGlobalValue: 200, workingHoursNote: "hours", holidays: ["2036-04-01"], seoTitle: "SEO", seoDescription: "Description" },
    [BACKUP_KEYS.notifications]: [{ id: "notif-impl", customerId: "cust-impl", title: "Notice", message: "Hello", read: true, createdAt: "2036-01-01T00:00:00.000Z", type: "promotion" }],
    [BACKUP_KEYS.audit]: [{ id: "audit-impl", userId: "untrusted-legacy-actor", action: "legacy", entity: "booking", entityId: "book-impl", detail: "old log", timestamp: "2036-01-01T00:00:00.000Z" }],
    [BACKUP_KEYS.cleanupMarker]: true,
  };
  const localStorage = Object.fromEntries(Object.entries(rows).map(([key, value]) => [key, JSON.stringify(value)]));
  const exportedKeys = Object.keys(localStorage);
  const integrity = Object.fromEntries(exportedKeys.map((key) => [key, { byteLength: Buffer.byteLength(localStorage[key]), topLevelArrayCount: Array.isArray(JSON.parse(localStorage[key])) ? JSON.parse(localStorage[key]).length : null, sha256: createHash("sha256").update(localStorage[key]).digest("hex") }]));
  const excludedKeys = [BACKUP_KEYS.auth, "salon-quality", "solene-cinematic"];
  const missingKeys = SUPPORTED_BACKUP_KEYS.filter((key) => !exportedKeys.includes(key));
  return { imageBytes, backup: { format: "salon2-browser-data-backup", schemaVersion: 1, metadata: { application: "salon2", exportedAt: "2036-01-01T00:00:00.000Z", applicationVersion: null, commitId: null, readOnly: true }, data: { localStorage }, inventory: { localStorage: { supportedKeys: [...SUPPORTED_BACKUP_KEYS], exportedKeys, missingKeys, excludedKeys: excludedKeys.map((key) => ({ key, present: false, reason: "Synthetic fixture." })), unresolvedKeys: [] }, sessionStorage: { inspected: true, observedKeyNames: [], excludedValuesReason: "Not read." }, indexedDB: { status: "not-present", databaseNames: [], excludedDataReason: "Not read." }, otherBrowserSources: [] }, counts: { supportedStorageKeys: SUPPORTED_BACKUP_KEYS.length, exportedStorageKeys: exportedKeys.length, missingStorageKeys: missingKeys.length, excludedStorageKeys: excludedKeys.length, unresolvedStorageKeys: 0 }, integrity, warnings: [] } };
}

function resealStorageValue(backup: any, key: string, value: unknown) {
  const raw = JSON.stringify(value);
  backup.data.localStorage[key] = raw;
  backup.integrity[key] = { byteLength: Buffer.byteLength(raw), topLevelArrayCount: Array.isArray(value) ? value.length : null, sha256: createHash("sha256").update(raw).digest("hex") };
}

test("all explicit entities map source fields and exact media relations inside one insert-only import", async () => {
  const { backup, imageBytes } = fixture();
  const { prisma, db } = fakeImportPrisma();
  const removed: string[] = [];
  const storage = { put: async (bytes: Buffer) => ({ storageKey: randomUUID(), byteSize: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") }), remove: async (key: string) => { removed.push(key); } } as any;
  const service = new BrowserBackupImportService(prisma, undefined, storage);
  const plan = await service.createPlan(backup, "admin-synthetic");
  assert.equal(plan.totals.importable, 14);
  assert.equal(plan.byEntity.services.importable, 1);
  assert.equal(plan.byEntity.specialists.importable, 1);
  assert.equal(plan.byEntity.bookings.importable, 1);
  const result = await service.commit(backup, "admin-synthetic", plan.planToken, `IMPORT ${plan.backupSha256.slice(0, 12)}`);
  assert.equal(result.imported, 14);
  assert.equal(db.services[0].categoryId, "cat-impl");
  assert.equal(db.specialists[0].categoryLinks.create[0].categoryId, "cat-impl");
  assert.equal(db.specialists[0].workingHours.create[0].breaks.create[0].startMinute, 720);
  assert.equal(db.specialists[0].daysOff.create[0].date.toISOString().slice(0, 10), "2036-02-02");
  assert.equal(db.bookings[0].customerId, "guest-ref-not-matched");
  assert.equal(db.bookings[0].customerProfileId, null, "guest customer references must not be guessed");
  assert.equal(db.bookings[0].depositAmountToman, 200);
  assert.equal(db.history[0].beforeImageUrl, null);
  assert.equal(db.history[0].beforeMediaId, "media-private");
  assert.equal(db.lookbook[0].sortOrder, 9);
  assert.equal(db.lookbook[0].imageMediaId, "media-public");
  assert.equal(db.media.length, 2);
  const privateAsset = db.media.find((row: any) => row.id === "media-private");
  const publicAsset = db.media.find((row: any) => row.id === "media-public");
  assert.equal(privateAsset.byteSize, imageBytes.length);
  assert.equal(privateAsset.sha256, createHash("sha256").update(imageBytes).digest("hex"));
  assert.equal(privateAsset.isPublic, false); assert.equal(privateAsset.everPublic, false);
  assert.equal(publicAsset.isPublic, true); assert.equal(publicAsset.everPublic, true);
  assert.deepEqual(publicAsset.legacyUsedIn, ["gallery"]);
  assert.deepEqual(db.usages.map((row: any) => `${row.mediaId}:${row.entityType}:${row.field}`).sort(), ["media-private:customerHistory:before", "media-public:cmsHero:image", "media-public:cmsSection:image", "media-public:lookbook:image"]);
  assert.equal(db.sections[0].key, "hero-teaser");
  assert.equal(db.sections[0].imageMediaId, "media-public");
  assert.equal(db.hero[0].imageMediaId, "media-public");
  assert.equal(db.siteConfig[0].phones.create[0].telephone, "tel:+15551004");
  assert.equal(db.siteConfig[0].socialLinks.create[0].sortOrder, 0);
  assert.equal(db.holidays[0].date.toISOString().slice(0, 10), "2036-04-01");
  assert.equal(db.salonSettings[0].depositGlobalValue, 200);
  assert.equal(db.notifications[0].customerId, "cust-impl");
  assert.equal(db.logs[0].actorType, "legacy_import");
  assert.equal(db.logs[0].legacyActorId, "untrusted-legacy-actor");
  assert.equal(db.logs[0].actorAdminId, null);
  assert.equal(db.customers[0].credential, undefined);
  assert.deepEqual(removed, []);
});

test("import reports media without explicit visibility and URL-only links as unsupported, never as successful transfers", async () => {
  const { backup } = fixture();
  const media = JSON.parse(backup.data.localStorage[BACKUP_KEYS.media]);
  for (const row of media) { delete row.isPublic; delete row.everPublic; }
  resealStorageValue(backup, BACKUP_KEYS.media, media);
  const history = JSON.parse(backup.data.localStorage[BACKUP_KEYS.history]);
  history[0].beforeImage = "https://legacy.invalid/before.jpg";
  delete history[0].beforeMediaId;
  resealStorageValue(backup, BACKUP_KEYS.history, history);
  const { prisma } = fakeImportPrisma();
  const storage = { put: async () => { throw new Error("must not upload bytes when source visibility is unknown"); }, remove: async () => undefined } as any;
  const plan = await new BrowserBackupImportService(prisma, undefined, storage).createPlan(backup, "admin-synthetic");
  assert.equal(plan.byEntity.media.importable, 0);
  assert.equal(plan.byEntity.media.unsupported, 2);
  assert.equal(plan.byEntity.history.importable, 0);
  assert.equal(plan.byEntity.history.unsupported, 1);
  assert.equal(plan.byEntity.lookbook.importable, 0);
  assert.equal(plan.byEntity.lookbook.unsupported, 1);
  assert.equal(plan.byEntity.sections.importable, 0);
  assert.equal(plan.byEntity.sections.unsupported, 1);
  assert.equal(plan.byEntity.hero.importable, 0);
  assert.equal(plan.byEntity.hero.unsupported, 1);
});
