import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, mkdir, rm, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { BACKUP_KEYS, SUPPORTED_BACKUP_KEYS, parseBrowserBackupForImport } from "../src/services/browserBackupPreviewService.ts";
import { BrowserBackupMediaRecoveryService } from "../src/services/browserBackupMediaRecoveryService.ts";
import { mapLookbook } from "../src/services/browserBackupImportMappings.ts";
import { PHASE1_PLAN_FINGERPRINT_VERSION, staticMediaId, staticReferenceKey } from "../src/services/browserBackupImportService.ts";
import { LocalMediaStorageService, MAX_MEDIA_BYTES } from "../src/services/mediaStorageService.ts";
import { MEDIA_UPLOAD_BODY_LIMIT, MAX_MEDIA_BASE64_BYTES } from "../src/app.ts";
import { PublicStaticAssetResolver } from "../src/services/publicStaticAssetResolver.ts";
import type { PrismaClientLike } from "../src/repositories/prismaTypes.ts";

const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
test("media upload byte and canonical base64 limits align at exactly 50 MiB", () => {
  assert.equal(MAX_MEDIA_BYTES, 50 * 1024 * 1024);
  assert.equal(MAX_MEDIA_BASE64_BYTES, 4 * Math.ceil(MAX_MEDIA_BYTES / 3));
  assert.ok(MEDIA_UPLOAD_BODY_LIMIT >= MAX_MEDIA_BASE64_BYTES);
});

test("static resolver stats an over-limit local source without loading its bytes", async () => {
  const publicRoot = await mkdtemp(join(tmpdir(), "salon-static-stat-test-"));
  try {
    await mkdir(join(publicRoot, "legacy"));
    const file = join(publicRoot, "legacy", "large.jpg");
    await writeFile(file, Buffer.from([0xff]));
    await truncate(file, MAX_MEDIA_BYTES + 1);
    const resolver = new PublicStaticAssetResolver(publicRoot);
    assert.deepEqual(await resolver.stat("/legacy/large.jpg"), { byteSize: MAX_MEDIA_BYTES + 1 });
    assert.equal(await resolver.read("/legacy/large.jpg"), null);
    assert.equal(await resolver.stat("/../outside.jpg"), null);
  } finally {
    await rm(publicRoot, { recursive: true, force: true });
  }
});
function backup(values: Record<string, unknown>) {
  const all: Record<string, unknown> = {
    [BACKUP_KEYS.categories]: [], [BACKUP_KEYS.services]: [], [BACKUP_KEYS.specialists]: [], [BACKUP_KEYS.lookbook]: [], [BACKUP_KEYS.bookings]: [],
    [BACKUP_KEYS.customers]: [], [BACKUP_KEYS.history]: [], [BACKUP_KEYS.media]: [], [BACKUP_KEYS.sections]: [], [BACKUP_KEYS.settings]: {},
    [BACKUP_KEYS.notifications]: [], [BACKUP_KEYS.audit]: [], [BACKUP_KEYS.cleanupMarker]: true, ...values,
  };
  const localStorage = Object.fromEntries(Object.entries(all).map(([key, value]) => [key, JSON.stringify(value)]));
  const exportedKeys = Object.keys(localStorage);
  const integrity = Object.fromEntries(exportedKeys.map((key) => {
    const raw = localStorage[key], parsed = JSON.parse(raw);
    return [key, { byteLength: Buffer.byteLength(raw), topLevelArrayCount: Array.isArray(parsed) ? parsed.length : null, sha256: digest(Buffer.from(raw)) }];
  }));
  const missingKeys = SUPPORTED_BACKUP_KEYS.filter((key) => !exportedKeys.includes(key));
  const excludedKeys = [BACKUP_KEYS.auth, "salon-quality", "solene-cinematic"].map((key) => ({ key, present: false, reason: "Synthetic test fixture." }));
  return {
    format: "salon2-browser-data-backup", schemaVersion: 1,
    metadata: { application: "salon2", exportedAt: "2036-01-02T03:04:05.000Z", applicationVersion: null, commitId: null, readOnly: true },
    data: { localStorage }, inventory: {
      localStorage: { supportedKeys: [...SUPPORTED_BACKUP_KEYS], exportedKeys, missingKeys, excludedKeys, unresolvedKeys: [] },
      sessionStorage: { inspected: true, observedKeyNames: [], excludedValuesReason: "Values not read." },
      indexedDB: { status: "not-present", databaseNames: [], excludedDataReason: "Contents not read." },
      otherBrowserSources: [],
    }, counts: { supportedStorageKeys: SUPPORTED_BACKUP_KEYS.length, exportedStorageKeys: exportedKeys.length, missingStorageKeys: missingKeys.length, excludedStorageKeys: excludedKeys.length, unresolvedStorageKeys: 0 }, integrity, warnings: [],
  };
}
function videoBytes(size: number, brand: string) {
  const bytes = Buffer.alloc(size, 0x31);
  bytes.writeUInt32BE(24, 0); bytes.write("ftyp", 4); bytes.write(brand, 8);
  return bytes;
}
const phase1Entities = ["categories", "services", "customers", "specialists", "bookings", "history", "lookbook", "media", "sections", "settings", "hero", "notifications", "audit"];
function zeroNoopPhase1Result(backupSha256: string, attestedBy = "admin-noop") {
  const counts = Object.fromEntries(phase1Entities.map((entity) => [entity, { importable: 0, imported: 0, skipped: 0, conflicting: 0, unsupported: 0 }]));
  const phase1PlanFingerprint = "b".repeat(64);
  const payload = {
    status: "no-op-attested", backupSha256, planFingerprint: phase1PlanFingerprint, policyVersion: PHASE1_PLAN_FINGERPRINT_VERSION,
    attestedBy, attestedAt: new Date(Date.now() - 1000).toISOString(), expiresAt: new Date(Date.now() + 60 * 60_000).toISOString(),
    counts, acceptance: { conflicts: true, unsupported: true, skipped: false },
  };
  const canonical = (value: any): string => Array.isArray(value) ? `[${value.map(canonical).join(",")}]` : value && typeof value === "object" ? `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}` : JSON.stringify(value);
  return {
    backupSha256, imported: 0, skipped: 0, conflicting: 0, unsupported: 0, byEntity: counts,
    phase1PlanFingerprint,
    verification: { status: "not-applicable", checksPassed: 0, checksTotal: 0, failedCheckGroups: [], verifiedAt: null },
    phase1NoopAttestation: { ...payload, attestationHash: digest(Buffer.from(canonical(payload))) },
  };
}

function testBackup() {
  const videos = [videoBytes(25 * 1024 * 1024 + 11, "isom"), videoBytes(25 * 1024 * 1024 + 19, "mp42")];
  const quarantineJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x22, 0x33, 0x44, 0x55]);
  const backupValue = backup({
    [BACKUP_KEYS.categories]: [{ id: "root-a", slug: "root-a", nameFa: "دسته", nameEn: "Category", parentId: null }],
    [BACKUP_KEYS.lookbook]: videos.map((_, index) => ({ id: `look-${index + 1}`, titleFa: `عنوان ${index + 1}`, categoryId: "root-a", mediaType: "video", videoUrl: `/videos/phase-two-${index + 1}.mp4` })),
    [BACKUP_KEYS.media]: Array.from({ length: 5 }, (_, index) => ({ id: `legacy-${index + 1}`, url: index === 0 ? `data:image/jpeg;base64,${quarantineJpeg.toString("base64")}` : index === 4 ? "/legacy/over-limit.jpg" : `https://external.invalid/${index + 1}.jpg`, filename: `legacy-${index + 1}.jpg`, ...(index === 0 ? {} : { altText: "" }), mimeType: "image/jpeg", uploadedAt: "2036-01-01", usedIn: [] })),
  });
  return { backupValue, videos, quarantineJpeg };
}
function memoryPrisma(backupSha256: string, failOnCreate?: string, phase1Status = "verified") {
  const db: Record<string, any[]> = {
    categories: [{ id: "root-a", parentId: null }], phase1: [{ id: "phase1", backupSha256, result: { verification: { status: phase1Status, checksPassed: 13, checksTotal: 13, failedCheckGroups: [], verifiedAt: "2036-01-02T03:04:05.000Z" } } }], lookbook: [], media: [], usage: [], recovery: [], quarantine: [],
  };
  const matches = (row: any, where: any = {}) => Object.entries(where).every(([key, value]: [string, any]) => {
    if (key.includes("_") && value && typeof value === "object") return Object.entries(value).every(([inner, expected]) => row[inner] === expected);
    if (value && typeof value === "object" && Array.isArray(value.in)) return value.in.includes(row[key]);
    return row[key] === value;
  });
  const delegate = (name: string) => ({
    findUnique: async ({ where }: any) => db[name].find((row) => matches(row, where)) ?? null,
    findMany: async ({ where }: any = {}) => db[name].filter((row) => matches(row, where)),
    count: async ({ where }: any = {}) => db[name].filter((row) => matches(row, where)).length,
    create: async ({ data }: any) => { if (name === failOnCreate) throw new Error("synthetic transaction failure"); const row = { id: randomUUID(), ...data }; db[name].push(row); return row; },
    update: async ({ where, data }: any) => { const row = db[name].find((item) => matches(item, where)); if (!row) throw new Error("not found"); Object.assign(row, data); return row; },
  });
  const prisma: any = {
    serviceCategory: delegate("categories"), browserDataImport: delegate("phase1"), lookbookEntry: delegate("lookbook"), mediaAsset: delegate("media"), mediaUsage: delegate("usage"),
    mediaRecoveryImport: delegate("recovery"), quarantinedMediaAsset: delegate("quarantine"),
    $queryRaw: async () => [], $executeRaw: async (_strings: TemplateStringsArray, ...values: any[]) => {
      const row = db.lookbook.find((entry) => entry.id === values[2]);
      if (!row) return 0;
      row.videoMediaId = values[0]; row.videoUrl = values[1]; return 1;
    }, $transaction: async (callback: (tx: any) => Promise<unknown>) => {
      const before = structuredClone(db);
      try { return await callback(prisma); }
      catch (error) { for (const key of Object.keys(db)) db[key] = before[key]; throw error; }
    },
  };
  return { prisma: prisma as PrismaClientLike, db };
}
function fakeStorage() {
  const objects = new Map<string, Buffer>();
  const storage = {
    put: async (bytes: Buffer) => { const storageKey = randomUUID(); const copy = Buffer.from(bytes); objects.set(storageKey, copy); return { storageKey, byteSize: bytes.length, sha256: digest(bytes) }; },
    get: async (storageKey: string) => { const bytes = objects.get(storageKey); if (!bytes) throw new Error("not found"); return Buffer.from(bytes); },
    remove: async (storageKey: string) => { objects.delete(storageKey); },
  };
  return { storage: storage as unknown as LocalMediaStorageService, objects };
}

test("Phase 2 preserves exact oversized video bytes, quarantines unknown visibility without public relations, and commits idempotently", async () => {
  const { backupValue, videos, quarantineJpeg } = testBackup();
  const parsed = parseBrowserBackupForImport(backupValue);
  const { prisma, db } = memoryPrisma(parsed.backupSha256);
  const { storage, objects } = fakeStorage();
  const sourceAssets = new Map(videos.map((bytes, index) => [`/videos/phase-two-${index + 1}.mp4`, { bytes, mimeType: "video/mp4", byteSize: bytes.length, sha256: digest(bytes), filename: `phase-two-${index + 1}.mp4` }]));
  const service = new BrowserBackupMediaRecoveryService(prisma, storage, { read: async (path: unknown) => sourceAssets.get(String(path)) ?? null, stat: async (path: unknown) => String(path) === "/legacy/over-limit.jpg" ? { byteSize: MAX_MEDIA_BYTES + 1 } : null });
  const before = videos.map(digest);
  const plan = await service.createPlan(backupValue, "admin-1");
  assert.equal(plan.eligibleLookbookVideoCount, 2);
  assert.equal(plan.quarantineRecordCount, 5);
  assert.equal(plan.canCommit, true, "one over-limit quarantine source must not block the rest of the recovery");
  assert.equal(plan.noRawUrlsReturned, true);
  assert.equal(plan.noDatabaseWritesPerformed, true);
  assert.equal(db.lookbook.length + db.recovery.length + db.quarantine.length + db.media.length, 0);
  assert.ok(plan.totalPlanBytes < 128 * 1024 * 1024);

  const result = await service.commit(backupValue, "admin-1", plan.planToken!, plan.confirmationPhrase);
  assert.equal(result.verification.status, "verified");
  assert.deepEqual(videos.map(digest), before, "source video buffers remain byte-for-byte unchanged");
  assert.equal(db.lookbook.length, 2);
  assert.equal(db.quarantine.length, 5);
  assert.equal(db.usage.length, 2, "only known-public Lookbook video assets receive usage relations");
  assert.ok(db.quarantine.every((row) => row.visibilityStatus === "unknown"));
  assert.equal(db.quarantine.filter((row) => row.bytesStatus === "stored").length, 1);
  assert.equal(db.quarantine.filter((row) => row.bytesStatus === "unavailable").length, 3);
  assert.equal(db.quarantine.filter((row) => row.bytesStatus === "overLimit").length, 1);
  assert.equal(db.quarantine.find((row) => row.bytesStatus === "overLimit").originalMetadata.bytesStatusReason, "source-bytes-exceed-50-mib-cap");
  assert.equal(db.quarantine[0].originalMetadata.altText, null, "missing source altText is explicitly retained as null");
  assert.ok(plan.items.filter((item: any) => item.kind === "unknown-visibility-quarantine").every((item: any) => item.filename.startsWith("legacy-")));
  const savedQuarantine = db.quarantine.find((row) => row.bytesStatus === "stored");
  assert.ok(savedQuarantine?.storageKey);
  const adminFile = await service.quarantinedMediaForAdmin(savedQuarantine.id);
  assert.equal(adminFile.mimeType, "image/jpeg");
  assert.deepEqual(adminFile.bytes, quarantineJpeg, "admin retrieval returns the exact locally available quarantine bytes");
  assert.ok(db.media.every((row) => row.isPublic === true && row.everPublic === true));
  assert.ok(db.media.every((row) => objects.has(row.storageKey)));
  assert.equal(result.verification.checksPassed, result.verification.checksTotal);

  const repeated = await service.commit(backupValue, "admin-1", plan.planToken!, plan.confirmationPhrase);
  assert.equal(repeated.alreadyCommitted, true);
  assert.equal(db.lookbook.length, 2);
  assert.equal(db.quarantine.length, 5);
  assert.equal(db.media.length, 2);
});

test("Phase 2 attaches exact public video bytes to a matching existing Lookbook without changing other fields or timestamps", async () => {
  const bytes = videoBytes(25 * 1024 * 1024 + 31, "isom");
  const path = "/videos/attach-existing.mp4";
  const sourceRow = { id: "look-attach", titleFa: "عنوان محفوظ", titleEn: "Preserved", description: "Existing copy", categoryId: "root-a", subCategoryId: null, mediaType: "video", image: "/images/cover.jpg", beforeImage: "/images/before.jpg", afterImage: "/images/after.jpg", videoUrl: path, videoThumbnail: "/images/thumb.jpg", featured: true, isActive: false, order: 7, createdAt: "2035-06-07T08:09:10.000Z" };
  const source = backup({ [BACKUP_KEYS.categories]: [{ id: "root-a", slug: "root-a", nameFa: "دسته", nameEn: "Category", parentId: null }], [BACKUP_KEYS.lookbook]: [sourceRow] });
  const parsed = parseBrowserBackupForImport(source);
  const { prisma, db } = memoryPrisma(parsed.backupSha256);
  const expected = mapLookbook(sourceRow as any);
  const createdAt = new Date(sourceRow.createdAt), updatedAt = new Date("2036-01-01T00:00:00.000Z");
  db.lookbook.push({ ...expected, videoUrl: null, videoMediaId: null, createdAt, updatedAt });
  const { storage, objects } = fakeStorage();
  const service = new BrowserBackupMediaRecoveryService(prisma, storage, { read: async (candidate: unknown) => candidate === path ? { bytes, mimeType: "video/mp4", byteSize: bytes.length, sha256: digest(bytes), filename: "attach-existing.mp4" } : null });
  const plan = await service.createPlan(source, "admin-attach");
  assert.equal(plan.outcomeCounts["safe-attach-existing"], 1);
  assert.equal(plan.items[0].action, "safe-attach-existing");
  assert.equal(plan.canCommit, true);
  const result = await service.commit(source, "admin-attach", plan.planToken!, plan.confirmationPhrase);
  assert.equal(result.verification.status, "verified");
  assert.equal(db.lookbook.length, 1);
  assert.equal(db.lookbook[0].videoMediaId, db.media[0].id);
  assert.equal(db.lookbook[0].videoUrl, path);
  assert.equal(db.lookbook[0].createdAt.getTime(), createdAt.getTime());
  assert.equal(db.lookbook[0].updatedAt.getTime(), updatedAt.getTime());
  assert.equal(db.lookbook[0].imageUrl, "/images/cover.jpg");
  assert.equal(db.lookbook[0].beforeImageUrl, "/images/before.jpg");
  assert.equal(db.lookbook[0].afterImageUrl, "/images/after.jpg");
  assert.equal(db.lookbook[0].videoThumbnailUrl, "/images/thumb.jpg");
  assert.equal(db.usage.length, 1);
  assert.equal(objects.size, 1);
  assert.equal(result.recoveryOutcome, "complete");
});

test("Phase 2 recognizes an already-attached video and does not duplicate its MediaUsage", async () => {
  const { backupValue, videos } = testBackup();
  const parsed = parseBrowserBackupForImport(backupValue);
  const { prisma, db } = memoryPrisma(parsed.backupSha256);
  const { storage } = fakeStorage();
  const path = "/videos/phase-two-1.mp4";
  const mediaId = staticMediaId(staticReferenceKey(path), digest(videos[0]));
  const stored = await storage.put(videos[0]);
  db.media.push({ id: mediaId, ...stored, originalName: "phase-two-1.mp4", mimeType: "video/mp4", altText: "", isPublic: true, everPublic: true });
  const sourceRow = JSON.parse(backupValue.data.localStorage[BACKUP_KEYS.lookbook])[0];
  db.lookbook.push({ ...mapLookbook(sourceRow), videoUrl: path, videoMediaId: mediaId, createdAt: new Date("2035-01-01T00:00:00Z"), updatedAt: new Date("2036-01-01T00:00:00Z") });
  db.usage.push({ id: "already-existing-usage", mediaId, entityType: "lookbook", entityId: sourceRow.id, field: "video" });
  const assets = new Map(videos.map((bytes, index) => [`/videos/phase-two-${index + 1}.mp4`, { bytes, mimeType: "video/mp4", byteSize: bytes.length, sha256: digest(bytes), filename: `phase-two-${index + 1}.mp4` }]));
  const service = new BrowserBackupMediaRecoveryService(prisma, storage, { read: async (candidate: unknown) => assets.get(String(candidate)) ?? null });
  const plan = await service.createPlan(backupValue, "admin-idempotent-attach");
  assert.equal(plan.outcomeCounts["already-attached"], 1);
  assert.equal(plan.outcomeCounts["create-new"], 1);
  const result = await service.commit(backupValue, "admin-idempotent-attach", plan.planToken!, plan.confirmationPhrase);
  assert.equal(result.verification.status, "verified");
  assert.equal(db.usage.length, 2, "existing exact relationship remains single; new video gets one relationship");
  assert.equal(db.usage.filter((usage) => usage.entityId === sourceRow.id && usage.mediaId === mediaId).length, 1);
  assert.equal(db.lookbook.length, 2);
});

test("Phase 2 isolates an existing-field conflict, requires manual-review acknowledgement, and commits an independent video", async () => {
  const videos = [videoBytes(25 * 1024 * 1024 + 41, "isom"), videoBytes(25 * 1024 * 1024 + 43, "mp42")];
  const paths = ["/videos/manual-conflict.mp4", "/videos/independent-create.mp4"];
  const rows = videos.map((_, index) => ({ id: `look-independent-${index}`, titleFa: `عنوان ${index}`, categoryId: "root-a", mediaType: "video", videoUrl: paths[index] }));
  const source = backup({ [BACKUP_KEYS.categories]: [{ id: "root-a", slug: "root-a", nameFa: "دسته", nameEn: "Category", parentId: null }], [BACKUP_KEYS.lookbook]: rows });
  const parsed = parseBrowserBackupForImport(source);
  const { prisma, db } = memoryPrisma(parsed.backupSha256);
  const conflictingRow = { ...mapLookbook(rows[0] as any), titleFa: "مقدار دستی که باید حفظ شود", videoUrl: null, videoMediaId: null, createdAt: new Date("2035-01-01T00:00:00Z"), updatedAt: new Date("2036-01-01T00:00:00Z") };
  db.lookbook.push(conflictingRow);
  const { storage, objects } = fakeStorage();
  const assets = new Map(paths.map((path, index) => [path, { bytes: videos[index], mimeType: "video/mp4", byteSize: videos[index].length, sha256: digest(videos[index]), filename: `${index}.mp4` }]));
  const service = new BrowserBackupMediaRecoveryService(prisma, storage, { read: async (candidate: unknown) => assets.get(String(candidate)) ?? null });
  const plan = await service.createPlan(source, "admin-partial");
  assert.equal(plan.outcomeCounts["manual-review"], 1);
  assert.equal(plan.outcomeCounts["create-new"], 1);
  assert.equal(plan.items.find((item: any) => item.action === "manual-review").reasonCode, "existing-lookbook-fields-differ");
  assert.equal(plan.canCommit, true);
  await assert.rejects(() => service.commit(source, "admin-partial", plan.planToken!, plan.confirmationPhrase), { code: "MEDIA_RECOVERY_MANUAL_REVIEW_ACK_REQUIRED" });
  assert.equal(objects.size, 0, "missing acknowledgement performs no object writes");
  const result = await service.commit(source, "admin-partial", plan.planToken!, plan.confirmationPhrase, true);
  assert.equal(result.recoveryOutcome, "partial-manual-review");
  assert.equal(result.manualReviewCount, 1);
  assert.equal(result.verification.status, "verified");
  assert.equal(db.lookbook.length, 2);
  assert.equal(db.lookbook[0].titleFa, "مقدار دستی که باید حفظ شود");
  assert.equal(db.lookbook[0].videoMediaId, null);
  assert.equal(db.lookbook[0].updatedAt.toISOString(), "2036-01-01T00:00:00.000Z");
  assert.equal(db.lookbook[1].id, rows[1].id);
  assert.equal(db.usage.length, 1);
});

test("Phase 2 rejects a newly discovered Lookbook conflict despite an old Plan acknowledgement and requires a fresh Plan", async () => {
  const videos = [videoBytes(25 * 1024 * 1024 + 51, "isom"), videoBytes(25 * 1024 * 1024 + 53, "mp42"), videoBytes(25 * 1024 * 1024 + 55, "mp42")];
  const paths = ["/videos/already-manual.mp4", "/videos/stale-attach.mp4", "/videos/still-safe-create.mp4"];
  const rows = videos.map((_, index) => ({ id: `look-stale-${index}`, titleFa: `عنوان ${index}`, description: `Description ${index}`, categoryId: "root-a", mediaType: "video", videoUrl: paths[index] }));
  const source = backup({ [BACKUP_KEYS.categories]: [{ id: "root-a", slug: "root-a", nameFa: "دسته", nameEn: "Category", parentId: null }], [BACKUP_KEYS.lookbook]: rows });
  const parsed = parseBrowserBackupForImport(source);
  const { prisma, db } = memoryPrisma(parsed.backupSha256);
  db.lookbook.push({ ...mapLookbook(rows[0] as any), titleFa: "مقدار دستی که باید حفظ شود", videoUrl: null, videoMediaId: null, createdAt: new Date("2034-01-01T00:00:00Z"), updatedAt: new Date("2036-01-01T00:00:00Z") });
  db.lookbook.push({ ...mapLookbook(rows[1] as any), videoUrl: null, videoMediaId: null, createdAt: new Date("2035-01-01T00:00:00Z"), updatedAt: new Date("2036-01-01T00:00:00Z") });
  const { storage, objects } = fakeStorage();
  const assets = new Map(paths.map((path, index) => [path, { bytes: videos[index], mimeType: "video/mp4", byteSize: videos[index].length, sha256: digest(videos[index]), filename: `${index}.mp4` }]));
  const service = new BrowserBackupMediaRecoveryService(prisma, storage, { read: async (candidate: unknown) => assets.get(String(candidate)) ?? null });
  const oldPlan = await service.createPlan(source, "admin-stale");
  assert.equal(oldPlan.outcomeCounts["manual-review"], 1);
  assert.equal(oldPlan.outcomeCounts["safe-attach-existing"], 1);
  assert.equal(oldPlan.outcomeCounts["create-new"], 1);
  db.lookbook[1].description = "Changed after Plan by another operation";
  await assert.rejects(() => service.commit(source, "admin-stale", oldPlan.planToken!, oldPlan.confirmationPhrase, true), { code: "MEDIA_RECOVERY_MANUAL_REVIEW_ACK_REQUIRED" });
  assert.equal(db.recovery.length, 0, "a newly discovered conflict rolls back before Phase 2 ledger creation");
  assert.equal(db.media.length, 0, "all database writes from the aborted transaction are rolled back");
  assert.equal(db.lookbook.length, 2);
  assert.equal(db.lookbook[0].titleFa, "مقدار دستی که باید حفظ شود");
  assert.equal(db.lookbook[1].description, "Changed after Plan by another operation");
  assert.equal(db.lookbook[1].videoMediaId, null);
  assert.equal(db.usage.length, 0);
  assert.equal(objects.size, 0, "all newly staged media objects are removed after rollback");

  const freshPlan = await service.createPlan(source, "admin-stale");
  assert.equal(freshPlan.outcomeCounts["manual-review"], 2);
  assert.equal(freshPlan.outcomeCounts["create-new"], 1);
  assert.equal(freshPlan.items.filter((item: any) => item.action === "manual-review").length, 2);
  const result = await service.commit(source, "admin-stale", freshPlan.planToken!, freshPlan.confirmationPhrase, true);
  assert.equal(result.recoveryOutcome, "partial-manual-review");
  assert.equal(result.manualReviewCount, 2);
  assert.equal(result.verification.status, "verified");
  assert.equal(db.lookbook.length, 3);
  assert.equal(db.lookbook[0].titleFa, "مقدار دستی که باید حفظ شود");
  assert.equal(db.lookbook[1].description, "Changed after Plan by another operation");
  assert.equal(db.lookbook[1].videoMediaId, null);
  assert.equal(db.lookbook[2].id, rows[2].id);
  assert.equal(objects.size, 1, "only the independent safe video's object is retained");
  assert.equal(db.usage.length, 1);
});

test("Phase 2 requires a fresh Plan after post-Plan MediaUsage or MediaAsset conflicts", async (t) => {
  for (const scenario of ["MediaUsage", "MediaAsset"] as const) await t.test(scenario, async () => {
    const videos = [videoBytes(25 * 1024 * 1024 + 61, "isom"), videoBytes(25 * 1024 * 1024 + 63, "mp42")];
    const paths = [`/videos/${scenario}-conflict.mp4`, `/videos/${scenario}-safe.mp4`];
    const rows = videos.map((_, index) => ({ id: `look-${scenario}-${index}`, titleFa: `عنوان ${index}`, categoryId: "root-a", mediaType: "video", videoUrl: paths[index] }));
    const source = backup({ [BACKUP_KEYS.categories]: [{ id: "root-a", slug: "root-a", nameFa: "دسته", nameEn: "Category", parentId: null }], [BACKUP_KEYS.lookbook]: rows });
    const parsed = parseBrowserBackupForImport(source);
    const { prisma, db } = memoryPrisma(parsed.backupSha256);
    const { storage, objects } = fakeStorage();
    const assets = new Map(paths.map((path, index) => [path, { bytes: videos[index], mimeType: "video/mp4", byteSize: videos[index].length, sha256: digest(videos[index]), filename: `${scenario}-${index}.mp4` }]));
    const service = new BrowserBackupMediaRecoveryService(prisma, storage, { read: async (candidate: unknown) => assets.get(String(candidate)) ?? null });
    const oldPlan = await service.createPlan(source, `admin-${scenario}`);
    assert.equal(oldPlan.outcomeCounts["create-new"], 2);

    const conflictingMediaId = staticMediaId(staticReferenceKey(paths[0]), digest(videos[0]));
    if (scenario === "MediaUsage") {
      db.usage.push({ id: "late-conflicting-usage", mediaId: "different-media-id", entityType: "lookbook", entityId: rows[0].id, field: "video" });
    } else {
      db.media.push({ id: conflictingMediaId, storageKey: "synthetic-private-object", byteSize: videos[0].length, sha256: digest(videos[0]), mimeType: "video/mp4", originalName: "existing.mp4", altText: "", isPublic: false, everPublic: false });
    }

    await assert.rejects(() => service.commit(source, `admin-${scenario}`, oldPlan.planToken!, oldPlan.confirmationPhrase), { code: "MEDIA_RECOVERY_MANUAL_REVIEW_ACK_REQUIRED" });
    assert.equal(db.recovery.length, 0);
    assert.equal(db.lookbook.length, 0);
    assert.equal(db.usage.length, scenario === "MediaUsage" ? 1 : 0);
    assert.equal(objects.size, 0, "objects staged under the stale Plan are cleaned after rollback");
    if (scenario === "MediaAsset") {
      assert.equal(db.media[0].isPublic, false);
      assert.equal(db.media[0].everPublic, false, "visibility is never upgraded during a failed attachment attempt");
    }

    const freshPlan = await service.createPlan(source, `admin-${scenario}`);
    assert.equal(freshPlan.outcomeCounts["manual-review"], 1);
    assert.equal(freshPlan.outcomeCounts["create-new"], 1);
    assert.equal(freshPlan.items.find((item: any) => item.action === "manual-review").reasonCode,
      scenario === "MediaUsage" ? "conflicting-video-usage" : "existing-media-metadata-or-visibility-mismatch");
    const result = await service.commit(source, `admin-${scenario}`, freshPlan.planToken!, freshPlan.confirmationPhrase, true);
    assert.equal(result.recoveryOutcome, "partial-manual-review");
    assert.equal(result.manualReviewCount, 1);
    assert.equal(result.verification.status, "verified");
    assert.equal(db.lookbook.length, 1);
    assert.equal(db.lookbook[0].id, rows[1].id);
    assert.equal(objects.size, 1);
    if (scenario === "MediaUsage") assert.equal(db.usage.length, 2, "the conflicting relationship remains untouched and the independent safe link is created");
    else {
      assert.equal(db.media.find((row) => row.id === conflictingMediaId)?.isPublic, false);
      assert.equal(db.media.filter((row) => row.id === conflictingMediaId).length, 1);
    }
  });
});

test("Phase 2 preserves arbitrary candidate counts from the selected backup and keeps private media separate", async () => {
  const video = videoBytes(25 * 1024 * 1024 + 23, "isom");
  const originalVideo = Buffer.from(video);
  const path = "/videos/one-eligible-video.mp4";
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x22]);
  const mediaRows = [
    { id: "unknown-a", url: `data:image/jpeg;base64,${jpeg.toString("base64")}`, filename: "unknown-a.jpg", altText: "", mimeType: "image/jpeg", uploadedAt: "2036-01-01", usedIn: [] },
    { id: "unknown-b", url: "https://external.invalid/unknown-b.jpg", filename: "unknown-b.jpg", altText: "", mimeType: "image/jpeg", uploadedAt: "2036-01-01", usedIn: [] },
    { id: "explicit-private", url: "https://external.invalid/private.jpg", filename: "private.jpg", altText: "private", mimeType: "image/jpeg", uploadedAt: "2036-01-01", usedIn: [], isPublic: false, everPublic: false },
  ];
  const source = backup({
    [BACKUP_KEYS.categories]: [{ id: "root-a", slug: "root-a", nameFa: "دسته", nameEn: "Category", parentId: null }],
    [BACKUP_KEYS.lookbook]: [{ id: "look-one", titleFa: "ویدیو", categoryId: "root-a", mediaType: "video", videoUrl: path }],
    [BACKUP_KEYS.media]: mediaRows,
  });
  const parsed = parseBrowserBackupForImport(source);
  const { prisma, db } = memoryPrisma(parsed.backupSha256);
  const { storage } = fakeStorage();
  const asset = { bytes: video, mimeType: "video/mp4", byteSize: video.length, sha256: digest(video), filename: "one-eligible-video.mp4" };
  const service = new BrowserBackupMediaRecoveryService(prisma, storage, {
    read: async (candidate: unknown) => candidate === path ? asset : null,
    stat: async (candidate: unknown) => candidate === path ? { byteSize: video.length } : null,
  });
  const plan = await service.createPlan(source, "admin-arbitrary-counts");
  assert.equal(plan.eligibleLookbookVideoCount, 1);
  assert.equal(plan.quarantineRecordCount, 2);
  assert.equal(plan.items.length, 3);
  const result = await service.commit(source, "admin-arbitrary-counts", plan.planToken, plan.confirmationPhrase);
  assert.equal(result.verification.status, "verified");
  assert.equal(result.verification.checksPassed, result.verification.checksTotal);
  assert.equal(db.lookbook.length, 1);
  assert.equal(db.quarantine.length, 2);
  assert.equal(db.usage.length, 1);
  assert.ok(db.quarantine.every((row) => row.visibilityStatus === "unknown"));
  assert.ok(db.media.every((row) => row.isPublic === true && row.everPublic === true));
  assert.deepEqual(video, originalVideo, "original source bytes are not mutated");
});

test("Phase 2 no-op plans are explicit and cannot be committed; unclassifiable local videos fail closed", async () => {
  const noTargets = backup({
    [BACKUP_KEYS.media]: [{ id: "explicit-public", url: "https://external.invalid/public.jpg", filename: "public.jpg", altText: "", mimeType: "image/jpeg", uploadedAt: "2036-01-01", usedIn: [], isPublic: true, everPublic: true }],
  });
  const parsed = parseBrowserBackupForImport(noTargets);
  const { prisma, db } = memoryPrisma(parsed.backupSha256);
  const { storage } = fakeStorage();
  const noOpPlan = await new BrowserBackupMediaRecoveryService(prisma, storage).createPlan(noTargets, "admin-noop");
  assert.equal(noOpPlan.noRecoveryItems, true);
  assert.equal(noOpPlan.recoveryStatus, "not-applicable");
  assert.equal(noOpPlan.canCommit, false);
  assert.equal(noOpPlan.planToken, null);
  assert.equal(db.recovery.length + db.quarantine.length + db.lookbook.length, 0);

  const unresolvedVideo = backup({
    [BACKUP_KEYS.categories]: [{ id: "root-a", slug: "root-a", nameFa: "دسته", nameEn: "Category", parentId: null }],
    [BACKUP_KEYS.lookbook]: [{ id: "look-missing", titleFa: "ویدیو حل‌نشده", categoryId: "root-a", mediaType: "video", videoUrl: "/missing/or-unreadable.mp4" }],
  });
  const missingParsed = parseBrowserBackupForImport(unresolvedVideo);
  const missingPrisma = memoryPrisma(missingParsed.backupSha256).prisma;
  const unresolvedPlan = await new BrowserBackupMediaRecoveryService(missingPrisma, storage, { read: async () => null, stat: async () => null }).createPlan(unresolvedVideo, "admin-unresolved");
  assert.equal(unresolvedPlan.outcomeCounts["manual-review"], 1);
  assert.equal(unresolvedPlan.items[0].reasonCode, "source-bytes-unavailable");
  assert.equal(unresolvedPlan.canCommit, false);
});

test("Phase 2 leaves explicit private visibility untouched and quarantines only rows whose visibility is unknown", async () => {
  const { backupValue, videos } = testBackup();
  const rows = JSON.parse(backupValue.data.localStorage[BACKUP_KEYS.media]);
  rows[0].isPublic = false; rows[0].everPublic = false;
  const changed = backup({
    [BACKUP_KEYS.categories]: JSON.parse(backupValue.data.localStorage[BACKUP_KEYS.categories]),
    [BACKUP_KEYS.lookbook]: JSON.parse(backupValue.data.localStorage[BACKUP_KEYS.lookbook]),
    [BACKUP_KEYS.media]: rows,
  });
  const parsed = parseBrowserBackupForImport(changed);
  const { prisma, db } = memoryPrisma(parsed.backupSha256);
  const { storage } = fakeStorage();
  const sourceAssets = new Map(videos.map((bytes, index) => [`/videos/phase-two-${index + 1}.mp4`, { bytes, mimeType: "video/mp4", byteSize: bytes.length, sha256: digest(bytes), filename: `phase-two-${index + 1}.mp4` }]));
  const plan = await new BrowserBackupMediaRecoveryService(prisma, storage, { read: async (path: unknown) => sourceAssets.get(String(path)) ?? null }).createPlan(changed, "admin-1");
  assert.equal(plan.eligibleLookbookVideoCount, 2);
  assert.equal(plan.quarantineRecordCount, 4);
  assert.equal(plan.items.some((item: any) => item.sourceRef === "media-001"), false, "the explicit private row is not treated as unknown visibility");
  assert.equal(plan.noDatabaseWritesPerformed, true);
  assert.equal(db.quarantine.length + db.recovery.length + db.lookbook.length, 0);
});

test("Phase 2 removes freshly written objects and rolls back inserts when the serializable transaction fails", async () => {
  const { backupValue, videos } = testBackup();
  const parsed = parseBrowserBackupForImport(backupValue);
  const { prisma, db } = memoryPrisma(parsed.backupSha256, "quarantine");
  const { storage, objects } = fakeStorage();
  const sourceAssets = new Map(videos.map((bytes, index) => [`/videos/phase-two-${index + 1}.mp4`, { bytes, mimeType: "video/mp4", byteSize: bytes.length, sha256: digest(bytes), filename: `phase-two-${index + 1}.mp4` }]));
  const service = new BrowserBackupMediaRecoveryService(prisma, storage, { read: async (path: unknown) => sourceAssets.get(String(path)) ?? null, stat: async (path: unknown) => String(path) === "/legacy/over-limit.jpg" ? { byteSize: MAX_MEDIA_BYTES + 1 } : null });
  const plan = await service.createPlan(backupValue, "admin-1");
  await assert.rejects(() => service.commit(backupValue, "admin-1", plan.planToken!, plan.confirmationPhrase), { code: "MEDIA_RECOVERY_COMMIT_FAILED" });
  assert.equal(objects.size, 0, "pre-transaction object writes are removed on rollback");
  assert.equal(db.lookbook.length + db.media.length + db.usage.length + db.recovery.length + db.quarantine.length, 0, "transactional inserts roll back together");
});


test("Phase 2 requires fully verified Phase 1 checks at both Plan and Commit", async () => {
  const { backupValue, videos } = testBackup();
  const parsed = parseBrowserBackupForImport(backupValue);
  const { prisma, db } = memoryPrisma(parsed.backupSha256, undefined, "pending");
  const { storage } = fakeStorage();
  const sourceAssets = new Map(videos.map((bytes, index) => [`/videos/phase-two-${index + 1}.mp4`, { bytes, mimeType: "video/mp4", byteSize: bytes.length, sha256: digest(bytes), filename: `phase-two-${index + 1}.mp4` }]));
  const service = new BrowserBackupMediaRecoveryService(prisma, storage, { read: async (path: unknown) => sourceAssets.get(String(path)) ?? null, stat: async () => null });
  await assert.rejects(() => service.createPlan(backupValue, "admin-1"), { code: "PHASE1_IMPORT_NOT_VERIFIED" });
  db.phase1[0].result.verification.status = "verified";
  const plan = await service.createPlan(backupValue, "admin-1");
  db.phase1[0].result.verification.failedCheckGroups = ["post-commit-mismatch"];
  db.phase1[0].result.verification.checksPassed = 12;
  await assert.rejects(() => service.commit(backupValue, "admin-1", plan.planToken!, plan.confirmationPhrase), { code: "PHASE1_IMPORT_NOT_VERIFIED" });
  assert.equal(db.lookbook.length + db.media.length + db.quarantine.length + db.recovery.length, 0);
});

test("Phase 2 accepts a digest-bound, unexpired no-op attestation but rejects not-applicable without one", async () => {
  const backupValue = backup({});
  const parsed = parseBrowserBackupForImport(backupValue);
  const { prisma, db } = memoryPrisma(parsed.backupSha256, undefined, "not-applicable");
  const { storage } = fakeStorage();
  const service = new BrowserBackupMediaRecoveryService(prisma, storage, { read: async () => null });
  await assert.rejects(() => service.createPlan(backupValue, "admin-phase2"), { code: "PHASE1_IMPORT_NOT_VERIFIED" });
  db.phase1[0].result = zeroNoopPhase1Result(parsed.backupSha256);
  const plan = await service.createPlan(backupValue, "admin-phase2");
  assert.equal(plan.noRecoveryItems, true);
  assert.equal(plan.recoveryStatus, "not-applicable", "Phase 2 still has its own independent no-op state");
});

test("Phase 2 rechecks no-op attestation inside its transaction and rolls back if it changes", async () => {
  const bytes = videoBytes(25 * 1024 * 1024 + 1, "isom");
  const backupValue = backup({
    [BACKUP_KEYS.categories]: [{ id: "root-a", slug: "root-a", nameFa: "دسته", nameEn: "Category", parentId: null }],
    [BACKUP_KEYS.lookbook]: [{ id: "noop-lookbook", titleFa: "نمونه", categoryId: "root-a", mediaType: "video", videoUrl: "/videos/noop.mp4" }],
  });
  const parsed = parseBrowserBackupForImport(backupValue);
  const { prisma, db } = memoryPrisma(parsed.backupSha256, undefined, "not-applicable");
  db.phase1[0].result = zeroNoopPhase1Result(parsed.backupSha256);
  const { storage, objects } = fakeStorage();
  const assets = new Map([["/videos/noop.mp4", { bytes, mimeType: "video/mp4", byteSize: bytes.length, sha256: digest(bytes), filename: "noop.mp4" }]]);
  const service = new BrowserBackupMediaRecoveryService(prisma, storage, { read: async (path: unknown) => assets.get(String(path)) ?? null });
  const plan = await service.createPlan(backupValue, "admin-phase2");
  assert.equal(plan.eligibleLookbookVideoCount, 1);
  const transaction = prisma.$transaction;
  prisma.$transaction = async (callback: (tx: any) => Promise<unknown>) => {
    db.phase1[0].result.phase1NoopAttestation.attestationHash = "0".repeat(64);
    return transaction(callback);
  };
  await assert.rejects(() => service.commit(backupValue, "admin-phase2", plan.planToken!, plan.confirmationPhrase), { code: "PHASE1_IMPORT_NOT_VERIFIED" });
  assert.equal(db.lookbook.length + db.media.length + db.recovery.length + db.quarantine.length + db.usage.length, 0);
  assert.equal(objects.size, 0);
});

test("Phase 2 successfully commits media under an attested no-op while preserving Phase 1 not-applicable", async () => {
  const bytes = videoBytes(25 * 1024 * 1024 + 7, "isom");
  const backupValue = backup({
    [BACKUP_KEYS.categories]: [{ id: "root-a", slug: "root-a", nameFa: "دسته", nameEn: "Category", parentId: null }],
    [BACKUP_KEYS.lookbook]: [{ id: "attested-lookbook", titleFa: "نمونه", categoryId: "root-a", mediaType: "video", videoUrl: "/videos/attested.mp4" }],
  });
  const parsed = parseBrowserBackupForImport(backupValue);
  const { prisma, db } = memoryPrisma(parsed.backupSha256, undefined, "not-applicable");
  db.phase1[0].result = zeroNoopPhase1Result(parsed.backupSha256);
  const { storage } = fakeStorage();
  const assets = new Map([["/videos/attested.mp4", { bytes, mimeType: "video/mp4", byteSize: bytes.length, sha256: digest(bytes), filename: "attested.mp4" }]]);
  const service = new BrowserBackupMediaRecoveryService(prisma, storage, { read: async (path: unknown) => assets.get(String(path)) ?? null });
  const plan = await service.createPlan(backupValue, "admin-phase2");
  const result = await service.commit(backupValue, "admin-phase2", plan.planToken!, plan.confirmationPhrase);
  assert.equal(result.verification.status, "verified");
  assert.equal(db.media.length, 1);
  assert.equal(db.lookbook.length, 1);
  assert.equal(db.phase1[0].result.verification.status, "not-applicable");
  assert.ok(db.phase1[0].result.phase1NoopAttestation);
});
