import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, mkdir, rm, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { BACKUP_KEYS, SUPPORTED_BACKUP_KEYS, parseBrowserBackupForImport } from "../src/services/browserBackupPreviewService.ts";
import { BrowserBackupMediaRecoveryService } from "../src/services/browserBackupMediaRecoveryService.ts";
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
    $queryRaw: async () => [], $transaction: async (callback: (tx: any) => Promise<unknown>) => {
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

test("Phase 2 rejects explicit private visibility instead of silently quarantining or changing policy", async () => {
  const { backupValue } = testBackup();
  const rows = JSON.parse(backupValue.data.localStorage[BACKUP_KEYS.media]);
  rows[0].isPublic = false; rows[0].everPublic = false;
  const changed = backup({
    [BACKUP_KEYS.categories]: JSON.parse(backupValue.data.localStorage[BACKUP_KEYS.categories]),
    [BACKUP_KEYS.lookbook]: JSON.parse(backupValue.data.localStorage[BACKUP_KEYS.lookbook]),
    [BACKUP_KEYS.media]: rows,
  });
  const parsed = parseBrowserBackupForImport(changed);
  const { prisma } = memoryPrisma(parsed.backupSha256);
  const { storage } = fakeStorage();
  await assert.rejects(() => new BrowserBackupMediaRecoveryService(prisma, storage, { read: async () => null }).createPlan(changed, "admin-1"), { code: "QUARANTINE_SOURCE_COUNT_MISMATCH" });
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
