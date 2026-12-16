import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { BrowserBackupImportService } from "../src/services/browserBackupImportService.js";
import { LocalMediaStorageService, MAX_MEDIA_BYTES } from "../src/services/mediaStorageService.js";
import { PublicStaticAssetResolver } from "../src/services/publicStaticAssetResolver.js";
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
  assert.equal(plan.totals.importable, 18);
  assert.equal(plan.byEntity.services.importable, 1);
  assert.equal(plan.byEntity.specialists.importable, 1);
  assert.equal(plan.byEntity.bookings.importable, 1);
  const result = await service.commit(backup, "admin-synthetic", plan.planToken, `IMPORT ${plan.backupSha256.slice(0, 12)}`);
  assert.equal(result.imported, 18);
  assert.equal(result.verification?.status, "verified", JSON.stringify(result.verification));
  assert.equal(result.verification?.checksPassed, result.verification?.checksTotal);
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
  assert.equal(db.siteConfig[0].id, "site");
  assert.equal(db.sitePhones[0].telephone, "tel:+15551004");
  assert.equal(db.siteSocials[0].sortOrder, 0);
  assert.equal(db.holidays[0].date.toISOString().slice(0, 10), "2036-04-01");
  assert.equal(db.salonSettings[0].depositGlobalValue, 200);
  assert.equal(db.notifications[0].customerId, "cust-impl");
  assert.equal(db.logs[0].actorType, "legacy_import");
  assert.equal(db.logs[0].legacyActorId, "untrusted-legacy-actor");
  assert.equal(db.logs[0].actorAdminId, null);
  assert.match(db.customers[0].credential.create.passwordHash, /^scrypt\$32768\$8\$1\$/);
  assert.equal(db.customers[0].credential.create.passwordHash.includes("PLAINTEXT_MUST_NOT_IMPORT"), false);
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

test("public static resolver reads only bounded in-public files and rejects traversal, symlinks, external URLs, and spoofed MIME", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "salon-public-resolver-"));
  const publicRoot = join(root, "public");
  const outsideRoot = join(root, "outside");
  await mkdir(join(publicRoot, "assets"), { recursive: true });
  await mkdir(outsideRoot, { recursive: true });
  const validBytes = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08]);
  await writeFile(join(publicRoot, "assets", "valid.jpg"), validBytes);
  await writeFile(join(publicRoot, "assets", "valid.heic"), Buffer.from("\x00\x00\x00\x18ftypheic\x00\x00\x00\x00"));
  await writeFile(join(publicRoot, "assets", "valid.mov"), Buffer.from("\x00\x00\x00\x18ftypqt  \x00\x00\x00\x00"));
  await writeFile(join(publicRoot, "assets", "spoof.jpg"), Buffer.from("not an image"));
  await writeFile(join(outsideRoot, "secret.jpg"), validBytes);
  await symlink(join(outsideRoot, "secret.jpg"), join(publicRoot, "assets", "escape.jpg"));
  await writeFile(join(publicRoot, "assets", "too-large.jpg"), Buffer.alloc(MAX_MEDIA_BYTES + 1, 0x01));
  t.after(() => rm(root, { recursive: true, force: true }));

  const resolver = new PublicStaticAssetResolver(publicRoot);
  const found = await resolver.read("/assets/valid.jpg");
  assert.equal(found?.mimeType, "image/jpeg");
  assert.deepEqual(found?.bytes, validBytes);
  assert.equal((await resolver.read("/assets/valid.heic"))?.mimeType, "image/heic");
  assert.equal((await resolver.read("/assets/valid.mov"))?.mimeType, "video/quicktime");
  assert.equal(await resolver.read("/assets/../outside/secret.jpg"), null);
  assert.equal(await resolver.read("/%2e%2e/outside/secret.jpg"), null);
  assert.equal(await resolver.read("/assets/escape.jpg"), null);
  assert.equal(await resolver.read("/assets/too-large.jpg"), null);
  assert.equal(await resolver.read("/assets/spoof.jpg"), null);
  assert.equal(await resolver.read("https://cdn.invalid/secret.jpg"), null);
  assert.equal(await resolver.read("//cdn.invalid/secret.jpg"), null);
});

test("85 Lookbook rows and CMS records receive independent anonymized diagnostics; only valid local media is imported", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "salon-static-plan-"));
  const publicRoot = join(root, "public");
  await mkdir(join(publicRoot, "assets"), { recursive: true });
  const imageBytes = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08]);
  await writeFile(join(publicRoot, "assets", "work.jpg"), imageBytes);
  t.after(() => rm(root, { recursive: true, force: true }));
  const { backup } = fixture();
  const empty: Record<string, unknown> = {
    [BACKUP_KEYS.services]: [], [BACKUP_KEYS.specialists]: [], [BACKUP_KEYS.customers]: [], [BACKUP_KEYS.bookings]: [],
    [BACKUP_KEYS.history]: [], [BACKUP_KEYS.media]: [], [BACKUP_KEYS.settings]: {}, [BACKUP_KEYS.notifications]: [], [BACKUP_KEYS.audit]: [],
  };
  for (const [key, value] of Object.entries(empty)) resealStorageValue(backup, key, value);
  const lookbook = Array.from({ length: 85 }, (_, index) => ({ id: `lb-row-${String(index + 1).padStart(3, "0")}`, titleFa: "Synthetic item", titleEn: "Synthetic item", description: "synthetic", categoryId: "cat-impl", subCategoryId: null, mediaType: "single", image: "/assets/work.jpg", featured: false, isActive: true, order: index + 1 }));
  lookbook[0].image = "https://cdn.invalid/one.jpg";
  lookbook[1].image = "https://cdn.invalid/two.jpg";
  lookbook[2].image = "https://cdn.invalid/three.jpg";
  lookbook[3].subCategoryId = "not-a-child";
  resealStorageValue(backup, BACKUP_KEYS.lookbook, lookbook);
  const cmsSections = [
    ...Array.from({ length: 3 }, (_, index) => ({ id: `cms-ok-${index}`, key: `synthetic-section-${index}`, titleFa: "Synthetic section", image: "/assets/work.jpg", video: "", order: index, isActive: true, mode: "both" })),
    { id: "cms-bad-order", key: "synthetic-bad-order", titleFa: "Synthetic section", image: "", video: "", order: "not-a-number", isActive: true, mode: "both" },
    { id: "cms-external", key: "synthetic-external", titleFa: "Synthetic section", image: "https://cdn.invalid/cms.jpg", video: "", order: 4, isActive: true, mode: "both" },
  ];
  resealStorageValue(backup, BACKUP_KEYS.sections, cmsSections);
  resealStorageValue(backup, BACKUP_KEYS.cmsContent, {});

  const { prisma } = fakeImportPrisma();
  const storageRoot = join(root, "persistent-media");
  const storage = new LocalMediaStorageService(storageRoot);
  const service = new BrowserBackupImportService(prisma, undefined, storage, new PublicStaticAssetResolver(publicRoot));
  const plan = await service.createPlan(backup, "admin-synthetic");
  assert.equal(plan.byEntity.lookbook.importable, 81);
  assert.equal(plan.byEntity.lookbook.unsupported, 3);
  assert.equal(plan.byEntity.lookbook.skipped, 1);
  assert.equal(plan.byEntity.sections.importable, 3);
  assert.equal(plan.byEntity.sections.skipped, 1);
  assert.equal(plan.byEntity.sections.unsupported, 1);
  const lookbookRows = plan.review.records.filter((record: any) => record.entity === "lookbook");
  const sectionRows = plan.review.records.filter((record: any) => record.entity === "sections");
  assert.equal(lookbookRows.length, 85);
  assert.equal(sectionRows.length, 5);
  assert.equal(lookbookRows.filter((record: any) => record.reasonCode === "external-url-not-fetched").length, 3);
  assert.equal(lookbookRows.find((record: any) => record.sourceRef === "lookbook-0004").reasonCode, "category-parentage-invalid");
  assert.equal(sectionRows.find((record: any) => record.sourceRef === "sections-0004").reasonCode, "invalid-cms-section-order");
  assert.equal(sectionRows.find((record: any) => record.sourceRef === "sections-0005").reasonCode, "external-url-not-fetched");
  const serializedReview = JSON.stringify(plan.review);
  assert.equal(serializedReview.includes("cdn.invalid"), false);
  assert.equal(serializedReview.includes("Synthetic section"), false);
  await assert.rejects(() => readdir(storageRoot), { code: "ENOENT" }, "Plan may read files but must not persist them");
});

test("static media byte budget is shared across media rows and Lookbook paths with one cached read per path", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "salon-static-plan-budget-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const { backup } = fixture();
  for (const [key, value] of Object.entries({
    [BACKUP_KEYS.services]: [], [BACKUP_KEYS.specialists]: [], [BACKUP_KEYS.customers]: [], [BACKUP_KEYS.bookings]: [],
    [BACKUP_KEYS.history]: [], [BACKUP_KEYS.sections]: [], [BACKUP_KEYS.settings]: {}, [BACKUP_KEYS.notifications]: [], [BACKUP_KEYS.audit]: [],
  })) resealStorageValue(backup, key, value);
  const bytes = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08]);
  const mimeType = "image/jpeg";
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const declaredSizes = new Map([["/assets/a.jpg", 96 * 1024 * 1024], ["/assets/over-budget.jpg", 40 * 1024 * 1024], ["/assets/within-budget.jpg", 20 * 1024 * 1024]]);
  const readCounts = new Map<string, number>();
  const virtualResolver = { read: async (reference: unknown) => {
    const path = String(reference);
    readCounts.set(path, (readCounts.get(path) ?? 0) + 1);
    const byteSize = declaredSizes.get(path);
    return byteSize ? { bytes, mimeType, byteSize, sha256, filename: path.split("/").at(-1)! } : null;
  } };
  resealStorageValue(backup, BACKUP_KEYS.media, [{
    id: "media-static-a", url: "/assets/a.jpg", filename: "a.jpg", altText: "synthetic", mimeType,
    uploadedAt: "2036-01-01T00:00:00.000Z", usedIn: [], sizeLabel: "virtual", isPublic: true, everPublic: true,
  }]);
  resealStorageValue(backup, BACKUP_KEYS.lookbook, [
    { id: "lookbook-static-a", titleFa: "A", categoryId: "cat-impl", mediaType: "single", image: "/assets/a.jpg", order: 1 },
    { id: "lookbook-static-over", titleFa: "Over", categoryId: "cat-impl", mediaType: "single", image: "/assets/over-budget.jpg", order: 2 },
    { id: "lookbook-static-within", titleFa: "Within", categoryId: "cat-impl", mediaType: "single", image: "/assets/within-budget.jpg", order: 3 },
  ]);
  resealStorageValue(backup, BACKUP_KEYS.cmsContent, {});

  const { prisma } = fakeImportPrisma();
  const plan = await new BrowserBackupImportService(prisma, undefined, new LocalMediaStorageService(join(root, "media")), virtualResolver).createPlan(backup, "admin-synthetic");
  assert.equal(plan.byEntity.media.importable, 2, "source static media and a later in-budget Lookbook asset should remain candidates");
  assert.equal(plan.byEntity.lookbook.importable, 2);
  assert.equal(plan.byEntity.lookbook.unsupported, 1);
  assert.equal(plan.review.records.find((record: any) => record.sourceRef === "lookbook-0002")?.reasonCode, "static-plan-total-byte-budget-exceeded");
  assert.deepEqual([...readCounts.entries()].sort(), [["/assets/a.jpg", 1], ["/assets/over-budget.jpg", 1], ["/assets/within-budget.jpg", 1]]);
});

test("explicitly private static media cannot be promoted by a Lookbook path reference", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "salon-private-static-reference-"));
  const publicRoot = join(root, "public");
  const storageRoot = join(root, "persistent-media");
  await mkdir(join(publicRoot, "assets"), { recursive: true });
  const imageBytes = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08]);
  await writeFile(join(publicRoot, "assets", "private.jpg"), imageBytes);
  t.after(() => rm(root, { recursive: true, force: true }));

  const { backup } = fixture();
  for (const [key, value] of Object.entries({
    [BACKUP_KEYS.services]: [], [BACKUP_KEYS.specialists]: [], [BACKUP_KEYS.customers]: [], [BACKUP_KEYS.bookings]: [],
    [BACKUP_KEYS.history]: [], [BACKUP_KEYS.sections]: [], [BACKUP_KEYS.settings]: {}, [BACKUP_KEYS.notifications]: [], [BACKUP_KEYS.audit]: [],
  })) resealStorageValue(backup, key, value);
  resealStorageValue(backup, BACKUP_KEYS.media, [{
    id: "private-static-source", url: "/assets/private.jpg", filename: "private.jpg", altText: "synthetic private asset",
    mimeType: "image/jpeg", uploadedAt: "2036-01-01T00:00:00.000Z", usedIn: [], sizeLabel: "12 B", isPublic: false, everPublic: false,
  }]);
  resealStorageValue(backup, BACKUP_KEYS.lookbook, [{
    id: "lookbook-private-static-ref", titleFa: "Synthetic private reference", titleEn: "Synthetic private reference", description: "synthetic",
    categoryId: "cat-impl", subCategoryId: null, mediaType: "single", image: "/assets/private.jpg", featured: false, isActive: true, order: 1,
  }]);
  resealStorageValue(backup, BACKUP_KEYS.cmsContent, {});

  const { prisma, db } = fakeImportPrisma();
  const storage = new LocalMediaStorageService(storageRoot);
  const resolver = new PublicStaticAssetResolver(publicRoot);
  const readPaths: string[] = [];
  const guardedResolver = { read: async (reference: unknown) => { readPaths.push(String(reference)); return resolver.read(reference); } };
  const plan = await new BrowserBackupImportService(prisma, undefined, storage, guardedResolver).createPlan(backup, "admin-synthetic");

  assert.equal(plan.byEntity.media.importable, 0);
  assert.equal(plan.byEntity.media.unsupported, 1);
  assert.equal(plan.byEntity.lookbook.importable, 0);
  assert.equal(plan.byEntity.lookbook.unsupported, 1);
  assert.equal(plan.review.records.find((record: any) => record.entity === "media")?.reasonCode, "static-source-media-explicitly-private");
  assert.equal(plan.review.records.find((record: any) => record.entity === "lookbook")?.reasonCode, "static-source-media-explicitly-private");
  assert.deepEqual(readPaths, [], "explicit false/false visibility blocks resolving the local bytes");
  assert.equal(db.media.length, 0);
  assert.equal(db.lookbook.length, 0);
  assert.equal(db.imports.length, 0);
  await assert.rejects(() => readdir(storageRoot), { code: "ENOENT" }, "planning must not persist media bytes");
});

test("public Lookbook, CMS, and Hero paths become exact public MediaAsset and MediaUsage links at commit", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "salon-static-commit-"));
  const publicRoot = join(root, "public");
  await mkdir(join(publicRoot, "assets"), { recursive: true });
  const imageBytes = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08]);
  await writeFile(join(publicRoot, "assets", "shared.jpg"), imageBytes);
  t.after(() => rm(root, { recursive: true, force: true }));
  const { backup } = fixture();
  for (const [key, value] of Object.entries({
    [BACKUP_KEYS.services]: [], [BACKUP_KEYS.specialists]: [], [BACKUP_KEYS.customers]: [], [BACKUP_KEYS.bookings]: [], [BACKUP_KEYS.history]: [],
    [BACKUP_KEYS.media]: [], [BACKUP_KEYS.settings]: {}, [BACKUP_KEYS.notifications]: [], [BACKUP_KEYS.audit]: [],
  })) resealStorageValue(backup, key, value);
  const lookbook = JSON.parse(backup.data.localStorage[BACKUP_KEYS.lookbook]);
  lookbook[0].image = "/assets/shared.jpg"; delete lookbook[0].imageMediaId;
  resealStorageValue(backup, BACKUP_KEYS.lookbook, lookbook);
  const sections = JSON.parse(backup.data.localStorage[BACKUP_KEYS.sections]);
  sections[0].image = "/assets/shared.jpg"; delete sections[0].imageMediaId;
  resealStorageValue(backup, BACKUP_KEYS.sections, sections);
  const cms = { hero: { titleFa: "Synthetic hero", subtitle: "subtitle", description: "description", image: "/assets/shared.jpg", video: "", ctaPrimary: "primary", ctaSecondary: "secondary" } };
  resealStorageValue(backup, BACKUP_KEYS.cmsContent, cms);
  const { prisma, db } = fakeImportPrisma();
  const storageRoot = join(root, "persistent-media");
  const service = new BrowserBackupImportService(prisma, undefined, new LocalMediaStorageService(storageRoot), new PublicStaticAssetResolver(publicRoot));
  const plan = await service.createPlan(backup, "admin-synthetic");
  assert.equal(plan.byEntity.media.importable, 1, "same exact path/content deduplicates to one asset");
  assert.equal(plan.byEntity.lookbook.importable, 1);
  assert.equal(plan.byEntity.sections.importable, 1);
  assert.equal(plan.byEntity.hero.importable, 1);
  await assert.rejects(() => readdir(storageRoot), { code: "ENOENT" });
  const result = await service.commit(backup, "admin-synthetic", plan.planToken, `IMPORT ${plan.backupSha256.slice(0, 12)}`);
  assert.equal(result.imported, 5);
  assert.equal(db.media.length, 1);
  assert.equal(db.media[0].isPublic, true);
  assert.equal(db.media[0].everPublic, true);
  assert.equal(db.media[0].sha256, createHash("sha256").update(imageBytes).digest("hex"));
  const mediaId = db.media[0].id;
  assert.equal(db.lookbook[0].imageMediaId, mediaId);
  assert.equal(db.lookbook[0].imageUrl, null);
  assert.equal(db.sections[0].imageMediaId, mediaId);
  assert.equal(db.sections[0].imageUrl, null);
  assert.equal(db.hero[0].imageMediaId, mediaId);
  assert.equal(db.hero[0].imageUrl, null);
  assert.deepEqual(db.usages.map((usage: any) => `${usage.entityType}:${usage.entityId}:${usage.field}`).sort(), ["cmsHero:hero:image", "cmsSection:section-impl:image", "lookbook:look-impl:image"]);
  const storedObject = await readFile(join(storageRoot, db.media[0].storageKey));
  assert.deepEqual(storedObject, imageBytes);
  const repeated = await service.commit(backup, "admin-synthetic", plan.planToken, `IMPORT ${plan.backupSha256.slice(0, 12)}`);
  assert.equal(repeated.alreadyImported, true);
  assert.equal((await readdir(storageRoot)).length, 1, "idempotent retry does not write a second object");
});

test("static import never promotes private history media or exposes private assets to public entities; external URLs are not fetched", async () => {
  const { backup, imageBytes } = fixture();
  for (const [key, value] of Object.entries({ [BACKUP_KEYS.bookings]: [], [BACKUP_KEYS.specialists]: [], [BACKUP_KEYS.services]: [], [BACKUP_KEYS.settings]: {}, [BACKUP_KEYS.notifications]: [], [BACKUP_KEYS.audit]: [] })) resealStorageValue(backup, key, value);
  const media = [
    { id: "private-media", url: `data:image/jpeg;base64,${imageBytes.toString("base64")}`, filename: "private.jpg", altText: "private fixture", mimeType: "image/jpeg", uploadedAt: "2036-01-01T00:00:00.000Z", usedIn: [], isPublic: false, everPublic: false },
    { id: "public-media", url: `data:image/jpeg;base64,${imageBytes.toString("base64")}`, filename: "public.jpg", altText: "public fixture", mimeType: "image/jpeg", uploadedAt: "2036-01-01T00:00:00.000Z", usedIn: [], isPublic: true, everPublic: true },
  ];
  resealStorageValue(backup, BACKUP_KEYS.media, media);
  resealStorageValue(backup, BACKUP_KEYS.lookbook, [{ id: "look-private-link", titleFa: "Synthetic", categoryId: "cat-impl", mediaType: "single", imageMediaId: "private-media" }]);
  resealStorageValue(backup, BACKUP_KEYS.history, [
    { id: "history-public-link", customerId: "cust-impl", categoryId: "cat-impl", date: "2036-03-04", jalaliDate: "1414/12/14", specialistName: "Synthetic", serviceName: "Synthetic", pricePaid: 0, beforeMediaId: "public-media" },
    { id: "history-static-path", customerId: "cust-impl", categoryId: "cat-impl", date: "2036-03-04", jalaliDate: "1414/12/14", specialistName: "Synthetic", serviceName: "Synthetic", pricePaid: 0, beforeImage: "/assets/private.jpg" },
  ]);
  let resolverCalls = 0;
  const resolver = { read: async () => { resolverCalls++; return null; } };
  const storage = { put: async (bytes: Buffer) => ({ storageKey: randomUUID(), byteSize: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") }), remove: async () => undefined } as any;
  const { prisma } = fakeImportPrisma();
  const plan = await new BrowserBackupImportService(prisma, undefined, storage, resolver).createPlan(backup, "admin-synthetic");
  assert.equal(plan.byEntity.lookbook.importable, 0);
  assert.equal(plan.byEntity.lookbook.unsupported, 1);
  assert.equal(plan.byEntity.history.importable, 0);
  assert.equal(plan.byEntity.history.unsupported, 2);
  assert.equal(resolverCalls, 0, "private history paths and URL references must not be opened or fetched");
});

test("CMS section review classifies existing ID/key collisions consistently with plan counters", async (t) => {
  const scenarios = [
    {
      name: "existing database ID with a new key",
      source: { id: "section-id-existing", key: "section-key-new" },
      existing: { id: "section-id-existing", key: "section-key-old" },
    },
    {
      name: "new ID with an existing database key",
      source: { id: "section-id-new", key: "section-key-existing" },
      existing: { id: "section-id-old", key: "section-key-existing" },
    },
    {
      name: "both ID and key exist in the database",
      source: { id: "section-id-existing-both", key: "section-key-existing-both" },
      existing: { id: "section-id-existing-both", key: "section-key-existing-both" },
    },
  ];

  for (const scenario of scenarios) await t.test(scenario.name, async () => {
    const { backup } = fixture();
    resealStorageValue(backup, BACKUP_KEYS.sections, []);
    resealStorageValue(backup, BACKUP_KEYS.cmsContent, { sections: [{
      ...scenario.source,
      titleFa: "Synthetic section",
      image: "https://cdn.invalid/synthetic-section.jpg",
      order: 1,
    }] });
    const { prisma } = fakeImportPrisma({ sections: [scenario.existing] });

    const plan = await new BrowserBackupImportService(prisma).createPlan(backup, "admin-synthetic");
    const records = plan.review.records.filter((record: any) => record.entity === "sections");
    const record = records[0];
    const statusCounts = Object.fromEntries(["importable", "conflicting", "unsupported", "skipped"].map((status) => [
      status,
      records.filter((item: any) => item.status === status).length,
    ]));

    assert.equal(records.length, 1);
    assert.equal(record.status, "conflicting");
    assert.equal(record.reasonCode, "existing-cms-section-preserved");
    assert.deepEqual(statusCounts, {
      importable: plan.byEntity.sections.importable,
      conflicting: plan.byEntity.sections.conflicting,
      unsupported: plan.byEntity.sections.unsupported,
      skipped: plan.byEntity.sections.skipped,
    });
    assert.equal(plan.byEntity.sections.conflicting, 1);
    assert.equal(plan.byEntity.sections.unsupported, 0);
  });
});

test("existing category and specialist IDs are conflicts before incomplete or unsupported image fields are assessed", async () => {
  const { backup } = fixture();
  resealStorageValue(backup, BACKUP_KEYS.categories, [{ id: "already-category", image: "https://cdn.invalid/old.jpg" }]);
  resealStorageValue(backup, BACKUP_KEYS.specialists, [{ id: "already-specialist", image: "https://cdn.invalid/old.jpg" }]);
  const { prisma } = fakeImportPrisma({
    categories: [{ id: "already-category", slug: "already-category", parentId: null }],
    specialists: [{ id: "already-specialist" }],
  });
  const plan = await new BrowserBackupImportService(prisma).createPlan(backup, "admin-synthetic");
  assert.equal(plan.byEntity.categories.conflicting, 1);
  assert.equal(plan.byEntity.categories.unsupported, 0);
  assert.equal(plan.byEntity.specialists.conflicting, 1);
  assert.equal(plan.byEntity.specialists.skipped, 0);
  assert.equal(plan.review.records.find((record: any) => record.entity === "categories").reasonCode, "existing-id-preserved");
  assert.equal(plan.review.records.find((record: any) => record.entity === "specialists").reasonCode, "existing-id-preserved");
});

test("settings components are planned and inserted independently without overwriting config, deposit, or duplicate holidays", async () => {
  const { backup } = fixture();
  for (const [key, value] of Object.entries({ [BACKUP_KEYS.categories]: [], [BACKUP_KEYS.services]: [], [BACKUP_KEYS.specialists]: [], [BACKUP_KEYS.customers]: [], [BACKUP_KEYS.bookings]: [], [BACKUP_KEYS.history]: [], [BACKUP_KEYS.lookbook]: [], [BACKUP_KEYS.media]: [], [BACKUP_KEYS.sections]: [], [BACKUP_KEYS.notifications]: [], [BACKUP_KEYS.audit]: [] })) resealStorageValue(backup, key, value);
  resealStorageValue(backup, BACKUP_KEYS.settings, {
    brandName: "Backup brand", phones: [
      { label: "Existing", value: "Synthetic value", tel: "tel:synthetic" },
      { label: "New", value: "Synthetic new", tel: "tel:new" },
    ],
    socialLinks: [
      { platform: "existing", url: "https://example.test/old", icon: "old" },
      { platform: "new", url: "https://example.test/new", icon: "new" },
    ],
    depositGlobalEnabled: false, depositGlobalType: "fixed", depositGlobalValue: 1,
    holidays: ["2036-04-01", "2036-04-02"],
  });
  const initial = {
    siteConfig: [{ id: "site", brandName: "Current brand", city: "Current city" }],
    sitePhones: [{ id: "phone-existing", siteConfigurationId: "site", label: "Existing", value: "Synthetic value", telephone: "tel:synthetic", whatsapp: null, sortOrder: 0 }],
    siteSocials: [{ id: "social-existing", siteConfigurationId: "site", platform: "existing", url: "https://example.test/old", icon: "old", sortOrder: 0 }],
    salonSettings: [{ id: "salon", depositGlobalEnabled: true, depositGlobalType: "percent", depositGlobalValue: 25 }],
    holidays: [{ date: new Date("2036-04-01T00:00:00.000Z"), label: "existing synthetic" }],
  };
  const { prisma, db } = fakeImportPrisma(initial);
  const service = new BrowserBackupImportService(prisma);
  const plan = await service.createPlan(backup, "admin-synthetic");
  assert.deepEqual(plan.review.settings.siteConfiguration, { source: 1, importable: 0, conflicting: 1, unsupported: 0, skipped: 0, reasonCodes: ["site-configuration-exists-preserved"] });
  assert.equal(plan.review.settings.phones.importable, 1);
  assert.equal(plan.review.settings.phones.conflicting, 1);
  assert.equal(plan.review.settings.socialLinks.importable, 1);
  assert.equal(plan.review.settings.socialLinks.conflicting, 1);
  assert.equal(plan.review.settings.salonSettings.conflicting, 1);
  assert.equal(plan.review.settings.holidays.importable, 1);
  assert.equal(plan.review.settings.holidays.conflicting, 1);
  assert.equal(plan.byEntity.settings.importable, 3);
  const result = await service.commit(backup, "admin-synthetic", plan.planToken, `IMPORT ${plan.backupSha256.slice(0, 12)}`);
  assert.equal(result.imported, 3);
  assert.equal(db.siteConfig[0].brandName, "Current brand");
  assert.equal(db.siteConfig.length, 1);
  assert.equal(db.sitePhones.length, 2);
  assert.equal(db.siteSocials.length, 2);
  assert.deepEqual(db.salonSettings, initial.salonSettings);
  assert.deepEqual(db.holidays.map((row: any) => row.date.toISOString().slice(0, 10)).sort(), ["2036-04-01", "2036-04-02"]);
  const repeated = await service.commit(backup, "admin-synthetic", plan.planToken, `IMPORT ${plan.backupSha256.slice(0, 12)}`);
  assert.equal(repeated.alreadyImported, true);
  assert.equal(db.sitePhones.length, 2);
  assert.equal(db.holidays.length, 2);
});

test("failed database transaction removes every persisted static media object", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "salon-static-rollback-"));
  const publicRoot = join(root, "public");
  await mkdir(join(publicRoot, "assets"), { recursive: true });
  const imageBytes = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08]);
  await writeFile(join(publicRoot, "assets", "rollback.jpg"), imageBytes);
  t.after(() => rm(root, { recursive: true, force: true }));
  const { backup } = fixture();
  for (const [key, value] of Object.entries({ [BACKUP_KEYS.services]: [], [BACKUP_KEYS.specialists]: [], [BACKUP_KEYS.customers]: [], [BACKUP_KEYS.bookings]: [], [BACKUP_KEYS.history]: [], [BACKUP_KEYS.media]: [], [BACKUP_KEYS.settings]: {}, [BACKUP_KEYS.sections]: [], [BACKUP_KEYS.notifications]: [], [BACKUP_KEYS.audit]: [] })) resealStorageValue(backup, key, value);
  const lookbook = JSON.parse(backup.data.localStorage[BACKUP_KEYS.lookbook]);
  lookbook[0].image = "/assets/rollback.jpg"; delete lookbook[0].imageMediaId;
  resealStorageValue(backup, BACKUP_KEYS.lookbook, lookbook);
  resealStorageValue(backup, BACKUP_KEYS.cmsContent, {});
  const { prisma, db } = fakeImportPrisma();
  const storageRoot = join(root, "persistent-media");
  const storage = new LocalMediaStorageService(storageRoot);
  prisma.mediaAsset.create = async () => { throw new Error("synthetic transaction failure after object write"); };
  const service = new BrowserBackupImportService(prisma, undefined, storage, new PublicStaticAssetResolver(publicRoot));
  const plan = await service.createPlan(backup, "admin-synthetic");
  await assert.rejects(() => service.commit(backup, "admin-synthetic", plan.planToken, `IMPORT ${plan.backupSha256.slice(0, 12)}`), { code: "IMPORT_TRANSACTION_FAILED" });
  assert.equal(db.media.length, 0);
  assert.equal(db.lookbook.length, 0);
  assert.deepEqual(await readdir(storageRoot), []);
});
