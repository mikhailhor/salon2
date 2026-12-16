import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readdir, rm, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildApp } from "../src/app.js";
import { createPrismaClient } from "../src/db.js";
import type { PrismaClientLike } from "../src/repositories/prismaTypes.js";
import { PrismaAdminAuthRepository } from "../src/repositories/prismaAdminAuthRepository.js";
import { AdminAuthService } from "../src/services/adminAuthService.js";
import { BrowserBackupMediaRecoveryService, MEDIA_RECOVERY_STAGE } from "../src/services/browserBackupMediaRecoveryService.js";
import { mapLookbook } from "../src/services/browserBackupImportMappings.js";
import { BACKUP_KEYS, parseBrowserBackupForImport, SUPPORTED_BACKUP_KEYS } from "../src/services/browserBackupPreviewService.js";
import { LocalMediaStorageService, MAX_MEDIA_BYTES } from "../src/services/mediaStorageService.js";
import { PersistentDataService } from "../src/services/persistentDataService.js";
import { PublicStaticAssetResolver, type ResolvedPublicAsset } from "../src/services/publicStaticAssetResolver.js";
import { SalonService } from "../src/services/salonService.js";
import { staticMediaId, staticReferenceKey, MAX_PLAN_STATIC_BYTES } from "../src/services/browserBackupImportService.js";

const testDatabaseUrl = process.env.CI === "true" ? process.env.TEST_DATABASE_URL : undefined;
const origin = "https://phase2-media-ci.salon.invalid";
const sha256 = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const phase1Verification = { status: "verified", checksPassed: 13, checksTotal: 13, failedCheckGroups: [], verifiedAt: "2036-01-01T00:00:00.000Z" };

function createBackup(input: { categoryId: string; lookbookIds: string[]; videoPaths: string[]; ordinaryVideos?: Array<{ id: string; videoUrl: string; videoMediaId: string }>; mediaUrls: string[]; suffix: string }) {
  const phase2Videos = input.videoPaths.map((videoUrl, index) => ({ id: input.lookbookIds[index], videoUrl, titleFa: `نمونه بزرگ ${index + 1}`, titleEn: `Large example ${index + 1}`, description: `Phase 2 fixture ${index + 1}`, categoryId: input.categoryId, mediaType: "video", featured: false, isActive: true, order: index + 1 }));
  const ordinaryVideos = (input.ordinaryVideos ?? []).map((video, index) => ({ id: video.id, videoUrl: video.videoUrl, videoMediaId: video.videoMediaId, titleFa: `نمونه عادی ${index + 1}`, titleEn: `Ordinary example ${index + 1}`, description: `Phase 1 ordinary video ${index + 1}`, categoryId: input.categoryId, mediaType: "video", featured: false, isActive: true, order: input.videoPaths.length + index + 1 }));
  const data: Record<string, unknown> = {
    [BACKUP_KEYS.categories]: [{ id: input.categoryId, slug: input.categoryId, nameFa: "دسته آزمون", nameEn: "Integration category", parentId: null }],
    [BACKUP_KEYS.services]: [], [BACKUP_KEYS.specialists]: [],
    [BACKUP_KEYS.lookbook]: [...phase2Videos, ...ordinaryVideos],
    [BACKUP_KEYS.bookings]: [], [BACKUP_KEYS.customers]: [], [BACKUP_KEYS.history]: [],
    [BACKUP_KEYS.media]: input.mediaUrls.map((url, index) => ({ id: `legacy-${input.suffix}-${index + 1}`, url, filename: `legacy-${index + 1}.jpg`, altText: index === 4 ? `Synthetic alt\u00005 ${"x".repeat(700)}` : `Synthetic alt ${index + 1} caption`, mimeType: "image/jpeg", uploadedAt: "2036-01-01T00:00:00.000Z", usedIn: [] })),
    [BACKUP_KEYS.sections]: [], [BACKUP_KEYS.settings]: {}, [BACKUP_KEYS.notifications]: [], [BACKUP_KEYS.audit]: [], [BACKUP_KEYS.cleanupMarker]: true,
  };
  const localStorage = Object.fromEntries(Object.entries(data).map(([key, value]) => [key, JSON.stringify(value)]));
  const exportedKeys = Object.keys(localStorage);
  const integrity = Object.fromEntries(exportedKeys.map((key) => {
    const raw = localStorage[key], parsed = JSON.parse(raw);
    return [key, { byteLength: Buffer.byteLength(raw), topLevelArrayCount: Array.isArray(parsed) ? parsed.length : null, sha256: sha256(raw) }];
  }));
  const excludedKeys = [BACKUP_KEYS.auth, "salon-quality", "solene-cinematic"].map((key) => ({ key, present: false, reason: "Synthetic disposable PostgreSQL integration fixture." }));
  const missingKeys = SUPPORTED_BACKUP_KEYS.filter((key) => !exportedKeys.includes(key));
  return {
    format: "salon2-browser-data-backup", schemaVersion: 1,
    metadata: { application: "salon2", exportedAt: "2036-01-01T00:00:00.000Z", applicationVersion: null, commitId: null, readOnly: true },
    data: { localStorage },
    inventory: {
      localStorage: { supportedKeys: [...SUPPORTED_BACKUP_KEYS], exportedKeys, missingKeys, excludedKeys, unresolvedKeys: [] },
      sessionStorage: { inspected: true, observedKeyNames: [], excludedValuesReason: "Values not read." },
      indexedDB: { status: "not-present", databaseNames: [], excludedDataReason: "Contents not read." },
      otherBrowserSources: ["Cookies", "In-memory authentication state", "Cache Storage / service worker"].map((source) => ({ source, status: "not-read", reason: "Synthetic integration fixture." })),
    },
    counts: { supportedStorageKeys: SUPPORTED_BACKUP_KEYS.length, exportedStorageKeys: exportedKeys.length, missingStorageKeys: missingKeys.length, excludedStorageKeys: excludedKeys.length, unresolvedStorageKeys: 0 },
    integrity, warnings: [],
  };
}

function makeMp4(size: number, fill: number): Buffer {
  const bytes = Buffer.alloc(size, fill);
  Buffer.from("ftypisom").copy(bytes, 4);
  return bytes;
}
function sanitizedAltText(value: string) {
  return Array.from(value.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")).slice(0, 500).join("");
}
function makeJpeg(size = 64) {
  const bytes = Buffer.alloc(size, 0x45);
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]).copy(bytes);
  return bytes;
}
function verifiedPhase1Result() {
  return { imported: 183, skipped: 0, conflicting: 18, unsupported: 8, verification: { ...phase1Verification } };
}

test("PostgreSQL Phase 2 safely attaches existing Lookbook videos, creates new entries, verifies bytes, rolls back, and remains idempotent", { skip: !testDatabaseUrl }, async (t) => {
  const prisma = await createPrismaClient(testDatabaseUrl!) as PrismaClientLike;
  const suffix = randomBytes(8).toString("hex");
  const adminUsername = `ci-phase2-${suffix}`;
  const adminPassword = `Phase2-${randomBytes(32).toString("hex")}!`;
  const categoryId = `ci-phase2-category-${suffix}`;
  const lookbookIds = [`ci-phase2-lookbook-a-${suffix}`, `ci-phase2-lookbook-b-${suffix}`];
  const normalLookbookIds = Array.from({ length: 3 }, (_, index) => `ci-phase1-normal-lookbook-${index + 1}-${suffix}`);
  const recoveryLookbookIds = [...lookbookIds, ...normalLookbookIds];
  const originalVideoPaths = ["/videos/synthetic-original-a.mp4", "/videos/synthetic-original-b.mp4"];
  const backupShaRows: string[] = [];
  let adminId: string | undefined;
  let directory: string | undefined;
  let sourceVideoRoot: string | undefined;
  let overLimitRoot: string | undefined;
  let app: ReturnType<typeof buildApp> | undefined;
  let seedMediaId: string | undefined;
  let seedUsageId: string | undefined;
  const objectKeys = new Set<string>();
  const ordinaryStorageKeys: string[] = [];

  const rawStorage = new LocalMediaStorageService(await mkdtemp(join(tmpdir(), "salon-phase2-pg-")));
  directory = (rawStorage as any).root as string;
  const originalGet = rawStorage.get.bind(rawStorage);
  const originalPut = rawStorage.put.bind(rawStorage);
  let failNextRead = false;
  let readsAfterArmedFailure = 0;
  (rawStorage as any).get = async (key: string) => {
    if (failNextRead && ++readsAfterArmedFailure === 2) { failNextRead = false; throw new Error("synthetic transient readback interruption after transaction commit"); }
    return originalGet(key);
  };

  sourceVideoRoot = await mkdtemp(join(tmpdir(), "salon-phase2-source-videos-"));
  await mkdir(join(sourceVideoRoot, "videos"), { recursive: true });
  const syntheticSourceVideos = originalVideoPaths.map((path, index) => ({ path, bytes: makeMp4((37 + index) * 1024 * 1024 + 17 * (index + 1), 0x41 + index) }));
  for (const item of syntheticSourceVideos) await writeFile(join(sourceVideoRoot, item.path.slice(1)), item.bytes);
  const publicResolver = new PublicStaticAssetResolver(sourceVideoRoot);
  const sourceSnapshots = new Map<string, ResolvedPublicAsset>();
  for (const path of originalVideoPaths) {
    const asset = await publicResolver.read(path);
    assert.ok(asset, `synthetic CI fixture must be readable: ${path}`);
    sourceSnapshots.set(path, asset);
  }
  assert.deepEqual(originalVideoPaths.map((path) => ({ byteSize: sourceSnapshots.get(path)!.byteSize, sha256: sourceSnapshots.get(path)!.sha256 })), syntheticSourceVideos.map((item) => ({ byteSize: item.bytes.length, sha256: sha256(item.bytes) })), "the generated test sources must resolve byte-for-byte");
  overLimitRoot = await mkdtemp(join(tmpdir(), "salon-phase2-overlimit-source-"));
  const oversizePath = "/legacy/over-limit.jpg";
  const oversizeFile = join(overLimitRoot, "legacy", "over-limit.jpg");
  await mkdir(join(overLimitRoot, "legacy"), { recursive: true });
  await writeFile(oversizeFile, Buffer.from([0xff]));
  await truncate(oversizeFile, MAX_MEDIA_BYTES + 1);
  const overLimitResolver = new PublicStaticAssetResolver(overLimitRoot);
  assert.deepEqual(await overLimitResolver.stat(oversizePath), { byteSize: MAX_MEDIA_BYTES + 1 });
  assert.equal(await overLimitResolver.read(oversizePath), null, "oversize source bytes must not be loaded into memory");
  const ordinaryVideoPaths = normalLookbookIds.map((_, index) => `/ci-phase1-normal/${suffix}/ordinary-${index + 1}.mp4`);
  const ordinaryVideoAssets = new Map<string, ResolvedPublicAsset>();
  const ordinaryVideoRows = ordinaryVideoPaths.map((videoUrl, index) => {
    const bytes = makeMp4((index + 3) * 1024 * 1024, 0x51 + index);
    const asset: ResolvedPublicAsset = { bytes, mimeType: "video/mp4", byteSize: bytes.length, sha256: sha256(bytes), filename: `ordinary-${index + 1}.mp4` };
    ordinaryVideoAssets.set(videoUrl, asset);
    return { id: normalLookbookIds[index], videoUrl, videoMediaId: staticMediaId(staticReferenceKey(videoUrl), asset.sha256), asset };
  });
  const fourDataUrls = Array.from({ length: 4 }, (_, index) => `data:image/jpeg;base64,${makeJpeg(80 + index).toString("base64")}`);
  const backup = createBackup({ categoryId, lookbookIds, videoPaths: originalVideoPaths, ordinaryVideos: ordinaryVideoRows, mediaUrls: [...fourDataUrls, oversizePath], suffix });
  const backupDigest = parseBrowserBackupForImport(backup).backupSha256;
  backupShaRows.push(backupDigest);
  const mediaStorage = rawStorage;
  const staticAssets = {
    read: async (path: unknown) => path === oversizePath ? overLimitResolver.read(path) : ordinaryVideoAssets.get(String(path)) ?? publicResolver.read(path),
    stat: async (path: unknown) => path === oversizePath ? overLimitResolver.stat(path) : publicResolver.stat(path),
  };

  t.after(async () => {
    await app?.close();
    const quarantineRows = await prisma.quarantinedMediaAsset.findMany({ where: { sourceBackupSha256: { in: backupShaRows } }, select: { storageKey: true } }).catch(() => []);
    for (const row of quarantineRows as any[]) if (row.storageKey) objectKeys.add(row.storageKey);
    const mediaRows = await prisma.mediaAsset.findMany({ where: { id: { in: [...originalVideoPaths.map((path) => staticMediaId(staticReferenceKey(path), sourceSnapshots.get(path)!.sha256)), ...ordinaryVideoRows.map((row) => row.videoMediaId), ...(seedMediaId ? [seedMediaId] : [])] } }, select: { storageKey: true } }).catch(() => []);
    for (const row of mediaRows as any[]) if (row.storageKey) objectKeys.add(row.storageKey);
    if (seedUsageId) await prisma.mediaUsage.deleteMany({ where: { id: seedUsageId } });
    await prisma.mediaUsage.deleteMany({ where: { entityId: { in: recoveryLookbookIds } } });
    await prisma.lookbookEntry.deleteMany({ where: { id: { in: recoveryLookbookIds } } });
    await prisma.quarantinedMediaAsset.deleteMany({ where: { sourceBackupSha256: { in: backupShaRows } } });
    if (backupShaRows.length) {
      await prisma.mediaRecoveryImport.deleteMany({ where: { sourceBackupSha256: { in: backupShaRows } } });
      await prisma.browserDataImport.deleteMany({ where: { backupSha256: { in: backupShaRows } } });
    }
    const managedVideoMediaIds = [...originalVideoPaths.map((path) => staticMediaId(staticReferenceKey(path), sourceSnapshots.get(path)!.sha256)), ...ordinaryVideoRows.map((row) => row.videoMediaId), ...(seedMediaId ? [seedMediaId] : [])];
    await prisma.mediaUsage.deleteMany({ where: { mediaId: { in: managedVideoMediaIds } } });
    await prisma.mediaAsset.deleteMany({ where: { id: { in: managedVideoMediaIds } } });
    await prisma.serviceCategory.deleteMany({ where: { id: categoryId } });
    if (adminId) {
      await prisma.adminSession.deleteMany({ where: { adminId } });
      await prisma.activityLog.deleteMany({ where: { actorAdminId: adminId } });
      await prisma.adminAccount.deleteMany({ where: { id: adminId } });
    }
    for (const key of objectKeys) await rawStorage.remove(key).catch(() => undefined);
    await prisma.$disconnect();
    if (directory) await rm(directory, { recursive: true, force: true });
    if (sourceVideoRoot) await rm(sourceVideoRoot, { recursive: true, force: true });
    if (overLimitRoot) await rm(overLimitRoot, { recursive: true, force: true });
  });

  const adminAuth = new AdminAuthService(new PrismaAdminAuthRepository(prisma));
  assert.equal(await adminAuth.bootstrap(adminUsername, adminPassword), true);
  adminId = (await prisma.adminAccount.findUnique({ where: { username: adminUsername }, select: { id: true } }))?.id;
  assert.ok(adminId);
  await prisma.serviceCategory.create({ data: { id: categoryId, slug: categoryId, nameFa: "Phase 2 CI", nameEn: "Phase 2 CI" } });
  for (const [index, ordinary] of ordinaryVideoRows.entries()) {
    const stored = await originalPut(ordinary.asset.bytes);
    objectKeys.add(stored.storageKey);
    ordinaryStorageKeys.push(stored.storageKey);
    await prisma.mediaAsset.create({ data: { id: ordinary.videoMediaId, ...stored, originalName: ordinary.asset.filename, mimeType: ordinary.asset.mimeType, altText: "Phase 1 ordinary fixture", isPublic: true, everPublic: true, uploadedByAdminId: adminId } });
    await prisma.lookbookEntry.create({ data: { id: ordinary.id, titleFa: `نمونه عادی ${index + 1}`, titleEn: `Ordinary example ${index + 1}`, description: `Phase 1 ordinary video ${index + 1}`, categoryId, subCategoryId: null, mediaType: "video", videoUrl: null, videoMediaId: ordinary.videoMediaId, featured: false, isActive: true, sortOrder: lookbookIds.length + index + 1 } });
    await prisma.mediaUsage.create({ data: { mediaId: ordinary.videoMediaId, entityType: "lookbook", entityId: ordinary.id, field: "video" } });
  }
  await prisma.browserDataImport.create({ data: { backupSha256: backupDigest, schemaVersion: 1, exportedAt: new Date("2036-01-01T00:00:00.000Z"), adminId, result: verifiedPhase1Result() } });
  let phase1Before = await prisma.browserDataImport.findUnique({ where: { backupSha256: backupDigest } });
  assert.equal((phase1Before?.result as any).imported, 183, "the Phase 1 ledger reports the original 183 imported records");
  const ordinaryPhase1Before = {
    media: await prisma.mediaAsset.findMany({ where: { id: { in: ordinaryVideoRows.map((row) => row.videoMediaId) } }, orderBy: { id: "asc" } }),
    lookbook: await prisma.lookbookEntry.findMany({ where: { id: { in: normalLookbookIds } }, orderBy: { id: "asc" } }),
    usages: await prisma.mediaUsage.findMany({ where: { entityId: { in: normalLookbookIds } }, orderBy: [{ entityId: "asc" }, { field: "asc" }] }),
  };
  const phase1Service = new BrowserBackupMediaRecoveryService(prisma, mediaStorage, staticAssets);
  const adminRoutes = phase1Service;
  const persistentData = new PersistentDataService(prisma, mediaStorage);
  app = buildApp(new SalonService({} as never), {
    adminAuth, persistentData, browserBackupMediaRecovery: adminRoutes,
    allowedAdminOrigins: [origin], production: true,
  });
  await app.ready();

  const nonAdminList = await app.inject({ method: "GET", url: "/api/admin/quarantined-media", headers: { cookie: "linda_customer_session=not-an-admin-session" } });
  assert.equal(nonAdminList.statusCode, 401, "customer/non-admin cookies must not authorize quarantine listing");
  const adminListUnauthenticated = await app.inject({ method: "GET", url: "/api/admin/quarantined-media" });
  assert.equal(adminListUnauthenticated.statusCode, 401);
  const login = await app.inject({ method: "POST", url: "/api/admin/auth/login", headers: { origin }, payload: { username: adminUsername, password: adminPassword } });
  assert.equal(login.statusCode, 200);
  const adminCookie = (login.headers["set-cookie"] as string).split(";")[0];
  const csrf = login.json().data.csrfToken as string;
  const headers = { origin, cookie: adminCookie, "x-csrf-token": csrf, "content-type": "application/json" };
  const planUrl = "/api/admin/media-recovery/plan", commitUrl = "/api/admin/media-recovery/commit";
  const noCsrfPlan = await app.inject({ method: "POST", url: planUrl, headers: { origin, cookie: adminCookie }, payload: { backup } });
  assert.equal(noCsrfPlan.statusCode, 403, "Plan is authenticated and CSRF protected");

  await prisma.browserDataImport.update({ where: { backupSha256: backupDigest }, data: { result: { verification: { ...phase1Verification, status: "pending", checksPassed: 12, failedCheckGroups: ["synthetic-phase1-pending"] } } } });
  const phase1PendingPlan = await app.inject({ method: "POST", url: planUrl, headers, payload: { backup } });
  assert.equal(phase1PendingPlan.statusCode, 409);
  assert.equal(phase1PendingPlan.json().error.code, "PHASE1_IMPORT_NOT_VERIFIED");
  await prisma.browserDataImport.update({ where: { backupSha256: backupDigest }, data: { result: verifiedPhase1Result() } });
  phase1Before = await prisma.browserDataImport.findUnique({ where: { backupSha256: backupDigest } });

  const sourceSeed = sourceSnapshots.get(originalVideoPaths[0])!;
  seedMediaId = staticMediaId(staticReferenceKey(originalVideoPaths[0]), sourceSeed.sha256);
  const seedObject = await originalPut(sourceSeed.bytes); objectKeys.add(seedObject.storageKey);
  await prisma.mediaAsset.create({ data: { id: seedMediaId, ...seedObject, originalName: sourceSeed.filename, mimeType: sourceSeed.mimeType, altText: "", isPublic: true, everPublic: true, createdAt: new Date("2036-01-01T00:00:00.000Z"), uploadedByAdminId: adminId } });
  const sourceExistingLookbook = JSON.parse(backup.data.localStorage[BACKUP_KEYS.lookbook])[0];
  await prisma.lookbookEntry.create({ data: { ...mapLookbook(sourceExistingLookbook), videoUrl: null, videoMediaId: null, createdAt: new Date("2035-06-07T08:09:10.000Z"), updatedAt: new Date("2036-01-01T00:00:00.000Z") } });
  const lookbookBeforeAttach = await prisma.lookbookEntry.findUnique({ where: { id: lookbookIds[0] } });
  assert.ok(lookbookBeforeAttach);

  const planResponse = await app.inject({ method: "POST", url: planUrl, headers, payload: { backup } });
  assert.equal(planResponse.statusCode, 200, planResponse.body);
  const plan = planResponse.json().data;
  assert.equal(plan.eligibleLookbookVideoCount, 2);
  assert.equal(plan.outcomeCounts["safe-attach-existing"], 1);
  assert.equal(plan.outcomeCounts["create-new"], 1);
  assert.equal(plan.items.find((item: any) => item.sourceRef === "lookbook-001").action, "safe-attach-existing");
  assert.equal(plan.quarantineRecordCount, 5);
  assert.equal(plan.canCommit, true, "the 50 MiB + 1 byte quarantine row is metadata-only and does not block other media");
  assert.ok(plan.totalPlanBytes <= MAX_PLAN_STATIC_BYTES);
  assert.equal(plan.items.length, 7);
  assert.equal(plan.eligibleLookbookVideoCount, 2, "ordinary Phase 1 videos are excluded from the Phase 2 plan");
  assert.deepEqual(plan.items.filter((item: any) => item.kind === "lookbook-video").map((item: any) => item.sourceRef), ["lookbook-001", "lookbook-002"]);
  assert.ok(plan.items.filter((item: any) => item.kind === "unknown-visibility-quarantine").every((item: any) => /^legacy-.*\.jpg$/.test(item.filename)), "the Plan shows safe original filenames, not media reference IDs");
  const expectedInitialPlanBytes = sourceSnapshots.get(originalVideoPaths[1])!.byteSize + fourDataUrls.reduce((sum, url) => sum + Buffer.from(url.split(",")[1], "base64").length, 0);
  assert.equal(plan.totalPlanBytes, expectedInitialPlanBytes, "the initial plan total includes only Phase 2 files not already stored");
  const overLimitPlan = plan.items.find((item: any) => item.status === "overLimit");
  assert.ok(overLimitPlan);
  assert.equal(overLimitPlan.bytesAvailable, false);
  assert.equal(overLimitPlan.sourceBytesAvailable, true);
  assert.equal(overLimitPlan.reasonCode, "bytes-over-limit");
  const videoPlanItems = plan.items.filter((item: any) => item.kind === "lookbook-video");
  assert.ok(videoPlanItems.every((item: any) => item.sourceBytesAvailable === true));
  assert.equal(videoPlanItems.find((item: any) => item.sourceRef === "lookbook-001").bytesAvailable, true, "the already stored and verified exact asset is available");
  assert.equal(videoPlanItems.find((item: any) => item.sourceRef === "lookbook-002").bytesAvailable, false, "the not-yet-copied source is available but not stored");
  assert.equal(await prisma.mediaRecoveryImport.count({ where: { sourceBackupSha256: backupDigest } }), 0, "Plan performs no database writes");

  const preexistingUse = await app.inject({ method: "GET", url: "/api/admin/quarantined-media", headers: { cookie: adminCookie } });
  assert.equal(preexistingUse.statusCode, 200);
  const rollbackFixtureDigest = sha256(`phase2-rollback-fixture-${suffix}`);
  backupShaRows.push(rollbackFixtureDigest);
  const rollbackFixtureRecovery = await prisma.mediaRecoveryImport.create({ data: { sourceBackupSha256: rollbackFixtureDigest, recoveryStage: `rollback-fixture-${suffix}`, adminId, status: "verified", result: { synthetic: true } } });
  const rollbackFixtureQuarantine = await prisma.quarantinedMediaAsset.create({ data: {
    originalSourceId: `rollback-fixture-${suffix}`, sourceBackupSha256: backupDigest, sourceOrdinal: 1, originalFilename: "rollback-fixture.jpg",
    mimeType: "image/jpeg", byteSize: 1, sha256: sha256("x"), storageKey: null, sourceReferenceHash: sha256("rollback-ref"), sourceReferenceKind: "synthetic",
    originalMetadata: {}, legacyUsedIn: [], visibilityStatus: "unknown", bytesStatus: "unavailable", recoveryImportId: rollbackFixtureRecovery.id,
  } });
  const failedRollback = await app.inject({ method: "POST", url: commitUrl, headers, payload: { backup, planToken: plan.planToken, confirmation: plan.confirmationPhrase } });
  assert.equal(failedRollback.statusCode, 503, "a genuine PostgreSQL ordinal uniqueness conflict rolls back the batch");
  assert.equal(await prisma.mediaRecoveryImport.count({ where: { sourceBackupSha256: backupDigest } }), 0);
  assert.equal(await prisma.lookbookEntry.count({ where: { id: lookbookIds[1] } }), 0);
  assert.equal(await prisma.quarantinedMediaAsset.count({ where: { sourceBackupSha256: backupDigest } }), 1, "the only remaining row is the deliberate conflicting fixture");
  assert.equal(await prisma.mediaAsset.count({ where: { id: { in: [staticMediaId(staticReferenceKey(originalVideoPaths[1]), sourceSnapshots.get(originalVideoPaths[1])!.sha256)] } } }), 0);
  const afterRollbackFiles = await readdir(directory);
  assert.deepEqual(afterRollbackFiles.sort(), [...ordinaryStorageKeys, seedObject.storageKey].sort(), "new objects staged before a rolled-back transaction are removed; existing public media is preserved");
  await prisma.quarantinedMediaAsset.delete({ where: { id: rollbackFixtureQuarantine.id } });
  await prisma.mediaRecoveryImport.delete({ where: { id: rollbackFixtureRecovery.id } });
  const freshPlanResponse = await app.inject({ method: "POST", url: planUrl, headers, payload: { backup } });
  assert.equal(freshPlanResponse.statusCode, 200);
  const freshPlan = freshPlanResponse.json().data;
  const expectedFreshPlanBytes = syntheticSourceVideos[1].bytes.length + fourDataUrls.reduce((sum, url) => sum + Buffer.from(url.split(",")[1], "base64").length, 0);
  assert.equal(freshPlan.eligibleLookbookVideoCount, 2);
  assert.equal(freshPlan.quarantineRecordCount, 5);
  assert.equal(freshPlan.items.length, 7);
  assert.equal(freshPlan.totalPlanBytes, expectedFreshPlanBytes);

  let putCount = 0;
  (rawStorage as any).put = async (bytes: Buffer) => {
    const object = await originalPut(bytes);
    objectKeys.add(object.storageKey);
    putCount++;
    if (putCount === 5) { failNextRead = true; readsAfterArmedFailure = 0; }
    return object;
  };
  const commitPending = await app.inject({ method: "POST", url: commitUrl, headers, payload: { backup, planToken: freshPlan.planToken, confirmation: freshPlan.confirmationPhrase } });
  assert.equal(commitPending.statusCode, 200, commitPending.body);
  assert.equal(commitPending.json().data.verification.status, "pending", "transient post-commit readback issue is durably recorded as pending");
  assert.ok(commitPending.json().data.verification.failedCheckGroups.includes("lookbook-public-media-exact-bytes"));
  assert.equal(await prisma.lookbookEntry.count({ where: { id: { in: lookbookIds } } }), 2);
  assert.equal(await prisma.quarantinedMediaAsset.count({ where: { sourceBackupSha256: backupDigest } }), 5);
  const ledgerPending = await prisma.mediaRecoveryImport.findUnique({ where: { sourceBackupSha256_recoveryStage: { sourceBackupSha256: backupDigest, recoveryStage: MEDIA_RECOVERY_STAGE } } });
  assert.equal(ledgerPending?.status, "pending");

  const pendingPlanResponse = await app.inject({ method: "POST", url: planUrl, headers, payload: { backup } });
  assert.equal(pendingPlanResponse.statusCode, 200, pendingPlanResponse.body);
  const pendingPlan = pendingPlanResponse.json().data;
  assert.equal(pendingPlan.alreadyCommitted, true);
  assert.equal(pendingPlan.recoveryStatus, "pending");
  assert.equal(pendingPlan.canCommit, true);
  assert.equal(Array.isArray(pendingPlan.items), true);
  assert.equal(pendingPlan.items.length, 7);
  assert.equal(pendingPlan.eligibleLookbookVideoCount, 2);
  assert.equal(pendingPlan.quarantineRecordCount, 5);
  assert.equal(pendingPlan.totalPlanBytes, freshPlan.totalPlanBytes);
  assert.deepEqual(pendingPlan.items.filter((item: any) => item.kind === "lookbook-video").map((item: any) => item.sourceRef), ["lookbook-001", "lookbook-002"]);
  const writesBeforeResume = putCount;
  const resumed = await app.inject({ method: "POST", url: commitUrl, headers, payload: { backup, planToken: pendingPlan.planToken, confirmation: pendingPlan.confirmationPhrase } });
  assert.equal(resumed.statusCode, 200, resumed.body);
  assert.equal(resumed.json().data.alreadyCommitted, true);
  assert.equal(resumed.json().data.verification.status, "verified", `pending verification groups: ${JSON.stringify(resumed.json().data.verification.failedCheckGroups)}`);
  assert.equal(resumed.json().data.verification.checksPassed, resumed.json().data.verification.checksTotal);
  assert.equal(putCount, writesBeforeResume, "pending verification retry must not create objects again");
  assert.equal(await prisma.lookbookEntry.count({ where: { id: { in: lookbookIds } } }), 2);
  assert.equal(await prisma.quarantinedMediaAsset.count({ where: { sourceBackupSha256: backupDigest } }), 5);

  const finalPlanResponse = await app.inject({ method: "POST", url: planUrl, headers, payload: { backup } });
  assert.equal(finalPlanResponse.statusCode, 200);
  const finalPlan = finalPlanResponse.json().data;
  assert.equal(finalPlan.alreadyCommitted, true);
  assert.equal(finalPlan.recoveryStatus, "verified");
  assert.equal(finalPlan.canCommit, false);
  assert.equal(Array.isArray(finalPlan.items), true);
  assert.equal(finalPlan.items.length, 7);
  assert.equal(finalPlan.eligibleLookbookVideoCount, 2);
  assert.equal(finalPlan.quarantineRecordCount, 5);
  assert.equal(finalPlan.totalPlanBytes, freshPlan.totalPlanBytes);
  assert.deepEqual(finalPlan.items.filter((item: any) => item.kind === "lookbook-video").map((item: any) => item.sourceRef), ["lookbook-001", "lookbook-002"]);
  assert.equal(finalPlan.items.filter((item: any) => item.kind === "unknown-visibility-quarantine" && item.bytesAvailable).length, 4);
  assert.equal(finalPlan.items.filter((item: any) => item.status === "overLimit" && item.bytesAvailable === false).length, 1);
  const repeatedCommit = await app.inject({ method: "POST", url: commitUrl, headers, payload: { backup, planToken: pendingPlan.planToken, confirmation: pendingPlan.confirmationPhrase } });
  assert.equal(repeatedCommit.statusCode, 200);
  assert.equal(repeatedCommit.json().data.alreadyCommitted, true);
  assert.equal(putCount, writesBeforeResume);

  const quarantineRows = await prisma.quarantinedMediaAsset.findMany({ where: { sourceBackupSha256: backupDigest }, orderBy: { sourceOrdinal: "asc" } });
  assert.equal(quarantineRows.length, 5);
  assert.equal(quarantineRows.filter((row: any) => row.visibilityStatus === "unknown").length, 5);
  const sourceMediaRows = JSON.parse(backup.data.localStorage[BACKUP_KEYS.media]);
  for (const row of quarantineRows) {
    const sourceRow = sourceMediaRows[row.sourceOrdinal - 1];
    assert.equal((row.originalMetadata as any).altText, sanitizedAltText(sourceRow.altText), `altText from source media ordinal ${row.sourceOrdinal} remains recoverable after commit`);
    assert.ok((row.originalMetadata as any).altText.length <= 500);
  }
  assert.equal(quarantineRows.filter((row: any) => row.bytesStatus === "stored").length, 4);
  const overLimitRow = quarantineRows.find((row: any) => row.bytesStatus === "overLimit");
  assert.ok(overLimitRow);
  assert.equal(Number(overLimitRow.byteSize), MAX_MEDIA_BYTES + 1);
  assert.equal(overLimitRow.storageKey, null);
  assert.equal((overLimitRow.originalMetadata as any).bytesStatusReason, "source-bytes-exceed-50-mib-cap");
  const storedQuarantine = quarantineRows.filter((row: any) => row.bytesStatus === "stored");
  for (const row of storedQuarantine) {
    const bytes = await originalGet(row.storageKey);
    assert.equal(bytes.length, Number(row.byteSize));
    assert.equal(sha256(bytes), row.sha256);
  }
  assert.equal(await prisma.mediaAsset.count({ where: { id: { in: quarantineRows.map((row: any) => row.id) } } }), 0);
  assert.equal(await prisma.mediaUsage.count({ where: { mediaId: { in: quarantineRows.map((row: any) => row.id) } } }), 0);
  const adminQuarantineList = await app.inject({ method: "GET", url: "/api/admin/quarantined-media?page=1&pageSize=20", headers: { cookie: adminCookie } });
  assert.equal(adminQuarantineList.statusCode, 200);
  assert.equal(adminQuarantineList.json().data.data.filter((row: any) => row.bytesAvailable).length, 4);
  assert.equal(JSON.stringify(adminQuarantineList.json()).includes("Synthetic alt"), false, "quarantine list responses do not expose stored altText metadata");
  const oneSaved = storedQuarantine[0];
  const adminContent = await app.inject({ method: "GET", url: `/api/admin/quarantined-media/${oneSaved.id}/content`, headers: { cookie: adminCookie } });
  assert.equal(adminContent.statusCode, 200);
  const sourceRow = JSON.parse(backup.data.localStorage[BACKUP_KEYS.media])[oneSaved.sourceOrdinal - 1];
  const sourceBytes = Buffer.from(sourceRow.url.split(",")[1], "base64");
  assert.deepEqual(adminContent.rawPayload, sourceBytes);
  assert.equal((await app.inject({ method: "GET", url: `/api/admin/quarantined-media/${oneSaved.id}/content` })).statusCode, 401);
  assert.equal((await app.inject({ method: "GET", url: `/api/media/${oneSaved.id}` })).statusCode, 404, "unknown visibility quarantine IDs are never publicly served");

  const recoveredVideos = await prisma.lookbookEntry.findMany({ where: { id: { in: lookbookIds } }, select: { id: true, videoMediaId: true, videoUrl: true, mediaType: true } });
  assert.equal(recoveredVideos.length, 2);
  assert.ok(recoveredVideos.every((row: any) => row.mediaType === "video" && row.videoMediaId));
  assert.equal(recoveredVideos.find((row: any) => row.id === lookbookIds[0])?.videoUrl, originalVideoPaths[0], "safe attach may set only the source video URL and media ID");
  assert.equal(recoveredVideos.find((row: any) => row.id === lookbookIds[1])?.videoUrl, null, "create-new retains its existing Phase 2 video URL behavior");
  const lookbookAfterAttach = await prisma.lookbookEntry.findUnique({ where: { id: lookbookIds[0] } });
  assert.ok(lookbookAfterAttach);
  for (const [field, value] of Object.entries(lookbookBeforeAttach!)) {
    if (field === "videoMediaId" || field === "videoUrl") continue;
    assert.deepEqual((lookbookAfterAttach as any)[field], value, `safe attachment preserves Lookbook field ${field}`);
  }
  assert.equal(await prisma.mediaUsage.count({ where: { entityType: "lookbook", entityId: { in: lookbookIds }, field: "video" } }), 2);
  const videoAssets = await prisma.mediaAsset.findMany({ where: { id: { in: recoveredVideos.map((row: any) => row.videoMediaId) } }, select: { id: true, storageKey: true, byteSize: true, sha256: true, mimeType: true, isPublic: true, everPublic: true } });
  assert.equal(videoAssets.length, 2);
  for (const asset of videoAssets) {
    const source = sourceSnapshots.get(originalVideoPaths.find((path) => staticMediaId(staticReferenceKey(path), sourceSnapshots.get(path)!.sha256) === asset.id)!);
    assert.ok(source);
    const bytes = await originalGet(asset.storageKey);
    assert.equal(bytes.length, source.byteSize);
    assert.equal(Number(asset.byteSize), source.byteSize);
    assert.equal(asset.sha256, source.sha256);
    assert.equal(sha256(bytes), source.sha256);
    assert.equal(asset.isPublic, true);
    assert.equal(asset.everPublic, true);
  }
  const phase1After = await prisma.browserDataImport.findUnique({ where: { backupSha256: backupDigest } });
  assert.deepEqual(phase1After, phase1Before, "Phase 2 leaves the entire verified Phase 1 row unchanged");
  const ordinaryPhase1After = {
    media: await prisma.mediaAsset.findMany({ where: { id: { in: ordinaryVideoRows.map((row) => row.videoMediaId) } }, orderBy: { id: "asc" } }),
    lookbook: await prisma.lookbookEntry.findMany({ where: { id: { in: normalLookbookIds } }, orderBy: { id: "asc" } }),
    usages: await prisma.mediaUsage.findMany({ where: { entityId: { in: normalLookbookIds } }, orderBy: [{ entityId: "asc" }, { field: "asc" }] }),
  };
  assert.deepEqual(ordinaryPhase1After, ordinaryPhase1Before, "ordinary Phase 1 video assets, Lookbook entries and usages are unchanged by Phase 2");
  const sourcesAfter = await Promise.all(originalVideoPaths.map((path) => publicResolver.read(path)));
  assert.deepEqual(sourcesAfter.map((asset) => ({ byteSize: asset?.byteSize, sha256: asset?.sha256 })), originalVideoPaths.map((path) => ({ byteSize: sourceSnapshots.get(path)!.byteSize, sha256: sourceSnapshots.get(path)!.sha256 })), "public originals are read-only and hash/size-identical before and after");

  const budgetPaths = Array.from({ length: 4 }, (_, index) => `/ci-budget/${suffix}/media-${index + 1}.jpg`);
  const budgetOverLimitPath = `/ci-budget/${suffix}/over-limit.jpg`;
  const budgetLookbookIds = [`ci-phase2-budget-a-${suffix}`, `ci-phase2-budget-b-${suffix}`];
  const budgetVideoPaths = [`/ci-budget/${suffix}/video-a.mp4`, `/ci-budget/${suffix}/video-b.mp4`];
  const budgetBackup = createBackup({ categoryId, lookbookIds: budgetLookbookIds, videoPaths: budgetVideoPaths, mediaUrls: [...budgetPaths, budgetOverLimitPath], suffix: `budget-${suffix}` });
  const budgetDigest = parseBrowserBackupForImport(budgetBackup).backupSha256;
  backupShaRows.push(budgetDigest);
  await prisma.browserDataImport.create({ data: { backupSha256: budgetDigest, schemaVersion: 1, exportedAt: new Date("2036-01-01T00:00:00.000Z"), adminId, result: verifiedPhase1Result() } });
  const fullAssets = new Map<string, ResolvedPublicAsset>();
  for (const [index, path] of budgetVideoPaths.entries()) fullAssets.set(path, sourceSnapshots.get(originalVideoPaths[index])!);
  const budgetJpegs = budgetPaths.map((path) => {
    const bytes = makeJpeg(14 * 1024 * 1024);
    const asset: ResolvedPublicAsset = { bytes, mimeType: "image/jpeg", byteSize: bytes.length, sha256: sha256(bytes), filename: "budget.jpg" };
    fullAssets.set(path, asset); return asset;
  });
  const expectedBudgetAggregateBytes = syntheticSourceVideos.reduce((sum, video) => sum + video.bytes.length, 0) + budgetJpegs.reduce((sum, asset) => sum + asset.bytes.length, 0);
  assert.ok(budgetJpegs.every((asset) => asset.byteSize <= MAX_MEDIA_BYTES));
  assert.ok(syntheticSourceVideos.every((video) => video.bytes.length <= MAX_MEDIA_BYTES));
  assert.ok(expectedBudgetAggregateBytes > MAX_PLAN_STATIC_BYTES, `synthetic budget fixture must exceed the fixed 128 MiB aggregate cap: ${expectedBudgetAggregateBytes} > ${MAX_PLAN_STATIC_BYTES}`);
  assert.equal(MAX_PLAN_STATIC_BYTES, 128 * 1024 * 1024, "the configured aggregate cap remains 128 MiB");
  const budgetVideoMediaIds = budgetVideoPaths.map((path, index) => staticMediaId(staticReferenceKey(path), sourceSnapshots.get(originalVideoPaths[index])!.sha256));
  const budgetPhase1Before = await prisma.browserDataImport.findUnique({ where: { backupSha256: budgetDigest } });
  const budgetDbBefore = {
    lookbook: await prisma.lookbookEntry.count({ where: { id: { in: budgetLookbookIds } } }),
    media: await prisma.mediaAsset.count({ where: { id: { in: budgetVideoMediaIds } } }),
    usages: await prisma.mediaUsage.count({ where: { entityId: { in: budgetLookbookIds } } }),
    quarantine: await prisma.quarantinedMediaAsset.count({ where: { sourceBackupSha256: budgetDigest } }),
    recovery: await prisma.mediaRecoveryImport.count({ where: { sourceBackupSha256: budgetDigest } }),
  };
  const budgetService = new BrowserBackupMediaRecoveryService(prisma, mediaStorage, {
    read: async (path: unknown) => fullAssets.get(String(path)) ?? publicResolver.read(path),
    stat: async (path: unknown) => path === budgetOverLimitPath ? { byteSize: MAX_MEDIA_BYTES + 1 } : publicResolver.stat(path),
  });
  const budgetPlan = await budgetService.createPlan(budgetBackup, adminId);
  assert.equal(budgetPlan.canCommit, false);
  assert.equal(budgetPlan.aggregateWithinLimit, false);
  assert.equal(budgetPlan.totalPlanBytes, expectedBudgetAggregateBytes, "Plan total matches the independently counted synthetic media bytes");
  assert.ok(budgetPlan.totalPlanBytes > MAX_PLAN_STATIC_BYTES);
  assert.equal(budgetPlan.aggregateLimitBytes, 128 * 1024 * 1024);
  assert.equal(budgetPlan.planToken, null);
  assert.deepEqual({
    lookbook: await prisma.lookbookEntry.count({ where: { id: { in: budgetLookbookIds } } }),
    media: await prisma.mediaAsset.count({ where: { id: { in: budgetVideoMediaIds } } }),
    usages: await prisma.mediaUsage.count({ where: { entityId: { in: budgetLookbookIds } } }),
    quarantine: await prisma.quarantinedMediaAsset.count({ where: { sourceBackupSha256: budgetDigest } }),
    recovery: await prisma.mediaRecoveryImport.count({ where: { sourceBackupSha256: budgetDigest } }),
  }, budgetDbBefore, "over-budget Plan must not write or alter Phase 1/Phase 2 records");
  assert.deepEqual(await prisma.browserDataImport.findUnique({ where: { backupSha256: budgetDigest } }), budgetPhase1Before, "Plan must preserve the Phase 1 ledger unchanged");
  assert.equal(budgetJpegs.length, 4);
});
