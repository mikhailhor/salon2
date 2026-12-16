import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { ApiError } from "../domain/errors.js";
import type { PrismaClientLike } from "../repositories/prismaTypes.js";
import { BACKUP_KEYS, parseBrowserBackupForImport, PreviewInputError } from "./browserBackupPreviewService.js";
import { MAX_MEDIA_BYTES, safeOriginalFilename, verifyMediaSignature, type LocalMediaStorageService, type StoredObject } from "./mediaStorageService.js";
import { findValidPhase1NoopAttestation, MAX_PLAN_STATIC_BYTES, staticMediaId, staticReferenceKey } from "./browserBackupImportService.js";
import { mapLookbook } from "./browserBackupImportMappings.js";
import { PublicStaticAssetResolver, type ResolvedPublicAsset } from "./publicStaticAssetResolver.js";

export const MEDIA_RECOVERY_STAGE = "phase2-media-preservation-v1";
export const MEDIA_RECOVERY_TTL_MS = 10 * 60 * 1000;
export const PRE_PHASE2_MEDIA_LIMIT_BYTES = 25 * 1024 * 1024;
const PHASE1_VERIFY_LIMIT = 50 * 1024 * 1024;
const mediaIdPattern = /^[A-Za-z0-9_-]{1,200}$/;
type Row = Record<string, any>;
type VideoPlanItem = { action: "create-new" | "safe-attach-existing" | "already-attached"; snapshot?: Row; sourceIndex: number; source: Row; sourceRef: string; sourcePath: string; mediaId: string; bytes: Buffer; mimeType: string; byteSize: number; sha256: string; lookbookData: Row; reusedAsset: boolean };
type QuarantinePlanItem = { sourceIndex: number; source: Row; sourceRef: string; originalSourceId: string; filename: string; sourceReferenceKind: string; sourceReferenceHash: string | null; metadata: Record<string, unknown>; usedIn: string[]; bytes: Buffer | null; mimeType: string | null; sha256: string | null; byteSize: number | null; bytesStatus: "stored" | "unavailable" | "overLimit"; reason: string | null };
type ManualReviewItem = { sourceRef: string; reasonCode: string };
type PlanInternal = { backupSha256: string; adminId: string; token: string; expiresAt: number; videos: VideoPlanItem[]; manualReviews: ManualReviewItem[]; quarantine: QuarantinePlanItem[]; totalBytes: number; budgetExceeded: boolean };
type LegacyBytesInfo = { bytes: Buffer | null; byteSize: number; sha256: string | null; mimeType: string | null; overLimit: boolean };
export type MediaRecoveryVerification = { status: "verified" | "pending"; checksPassed: number; checksTotal: number; failedCheckGroups: string[]; verifiedAt: string | null };
export type MediaRecoveryResult = { recoveryOutcome?: "complete" | "partial-manual-review"; manualReviewCount?: number; outcomeCounts?: Record<string, number>; manualReviews?: ManualReviewItem[]; sourceBackupSha256: string; recoveryStage: string; preservedLookbookVideos: number; quarantinedRecords: number; bytesStored: number; plannedBytes?: number; committedAt: string; verification: MediaRecoveryVerification; alreadyCommitted?: boolean };

const sha256 = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const isRecord = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (isRecord(value)) return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  return JSON.stringify(value) ?? "undefined";
}
function lookbookSnapshotUnchanged(current: Row, snapshot: Row) {
  const keys = new Set([...Object.keys(current), ...Object.keys(snapshot)]);
  return [...keys].every((key) => {
    const left = current[key], right = snapshot[key];
    if (left instanceof Date && right instanceof Date) return left.getTime() === right.getTime();
    return canonicalJson(left) === canonicalJson(right);
  });
}
function phase1LedgerEligible(ledger: Row | null, digest: string, now: Date) {
  const verification = ledger && isRecord(ledger.result) ? ledger.result.verification : null;
  const verified = isRecord(verification) && verification.status === "verified" && Number.isInteger(verification.checksTotal) && verification.checksTotal > 0 && verification.checksPassed === verification.checksTotal && Array.isArray(verification.failedCheckGroups) && verification.failedCheckGroups.length === 0 && typeof verification.verifiedAt === "string" && Number.isFinite(Date.parse(verification.verifiedAt));
  return verified || Boolean(ledger && findValidPhase1NoopAttestation(ledger, digest, now));
}
const isLocalPath = (value: unknown): value is string => typeof value === "string" && (value.startsWith("/") || value.startsWith("./")) && !value.startsWith("//") && !value.startsWith("/api/");
const parseDataUrl = (value: unknown) => {
  if (typeof value !== "string") return null;
  const match = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(value);
  if (!match) return null;
  const bytes = Buffer.from(match[2], "base64");
  if (!bytes.length || bytes.toString("base64") !== match[2]) return null;
  return { bytes, mimeType: match[1].toLowerCase() };
};
const isVideoMime = (mime: string) => ["video/mp4", "video/quicktime", "video/webm"].includes(mime);
const confirmationFor = (digest: string) => `RECOVER MEDIA ${digest.slice(0, 12)}`;
function pathKind(reference: string) {
  if (reference.startsWith("data:")) return "data-url";
  if (/^https?:\/\//i.test(reference) || reference.startsWith("//")) return "external-reference-not-fetched";
  if (/^\/api\/(?:admin\/)?media\/[A-Za-z0-9_-]{1,200}(?:\/content)?$/.test(reference)) return "server-media-reference";
  if (isLocalPath(reference)) return "public-static-path";
  return "unresolved-reference";
}
function safeReferenceHash(reference: string) { return sha256(reference); }
function normalizeCategoryPair(categoryId: unknown, subCategoryId: unknown, rows: Map<string, Row>) {
  if (typeof categoryId !== "string" || !mediaIdPattern.test(categoryId)) return false;
  const root = rows.get(categoryId);
  if (!root || root.parentId != null) return false;
  if (subCategoryId == null) return true;
  return typeof subCategoryId === "string" && rows.get(subCategoryId)?.parentId === categoryId;
}
function decodeSourceMetadata(row: Row) {
  const uploadedAt = typeof row.uploadedAt === "string" && /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z)?$/.test(row.uploadedAt) ? row.uploadedAt : "";
  const sourceMimeType = typeof row.mimeType === "string" && /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(row.mimeType) ? row.mimeType.toLowerCase() : "";
  const sizeLabel = typeof row.sizeLabel === "string" && /^\d+(?:\.\d+)?\s*(?:B|KB|MB|GB|بایت|کیلوبایت|مگابایت)$/i.test(row.sizeLabel.trim()) ? row.sizeLabel.trim().slice(0, 40) : "";
  // Missing altText is represented as null; empty strings are preserved. Controls become spaces, and text is capped at 500 code points.
  const altText = typeof row.altText === "string" ? Array.from(row.altText.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")).slice(0, 500).join("") : null;
  return { uploadedAt, sizeLabel, sourceMimeType, altText };
}

/** Phase 2 is a distinct digest-bound recovery lane; it never calls the Phase 1 importer. */
export class BrowserBackupMediaRecoveryService {
  private readonly plans = new Map<string, PlanInternal>();
  private readonly key = randomBytes(32);

  constructor(
    private readonly prisma: PrismaClientLike,
    private readonly mediaStorage: LocalMediaStorageService,
    private readonly staticAssets: Pick<PublicStaticAssetResolver, "read"> & Partial<Pick<PublicStaticAssetResolver, "stat">> = new PublicStaticAssetResolver(),
    private readonly now: () => Date = () => new Date(),
  ) {}

  private issueToken(digest: string, adminId: string, expiresAt: number) {
    const payload = `${digest}\n${MEDIA_RECOVERY_STAGE}\n${adminId}\n${expiresAt}`;
    return `${Buffer.from(payload).toString("base64url")}.${createHmac("sha256", this.key).update(payload).digest("base64url")}`;
  }
  private verifyToken(token: string, digest: string, adminId: string) {
    try {
      const [encoded, signature] = token.split(".");
      const payload = Buffer.from(encoded, "base64url").toString("utf8");
      const expected = createHmac("sha256", this.key).update(payload).digest();
      const supplied = Buffer.from(signature, "base64url");
      if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return false;
      const [signedDigest, stage, signedAdmin, expiresAt] = payload.split("\n");
      return signedDigest === digest && stage === MEDIA_RECOVERY_STAGE && signedAdmin === adminId && Number(expiresAt) > this.now().getTime();
    } catch { return false; }
  }

  private async bytesForLegacyRow(row: Row): Promise<LegacyBytesInfo | null> {
    const url = row.url;
    let bytes: Buffer | null = null;
    let claimedMime: string | null = typeof row.mimeType === "string" ? row.mimeType.toLowerCase() : null;
    if (typeof url !== "string") return null;
    const dataUrl = parseDataUrl(url);
    if (dataUrl) { bytes = dataUrl.bytes; claimedMime = dataUrl.mimeType; }
    else if (isLocalPath(url)) {
      const asset = await this.staticAssets.read(url);
      if (asset) { bytes = asset.bytes; claimedMime = asset.mimeType; }
      else {
        const stat = await this.staticAssets.stat?.(url);
        if (stat && stat.byteSize > MAX_MEDIA_BYTES) return { bytes: null, byteSize: stat.byteSize, sha256: null, mimeType: null, overLimit: true };
      }
    } else {
      const id = /^\/api\/(?:admin\/)?media\/([A-Za-z0-9_-]{1,200})(?:\/content)?$/.exec(url)?.[1];
      if (id) {
        const existing = await this.prisma.mediaAsset.findUnique({ where: { id }, select: { storageKey: true, mimeType: true } });
        if (existing?.storageKey) {
          bytes = await this.mediaStorage.get(existing.storageKey).catch(() => null);
          claimedMime = typeof existing.mimeType === "string" ? existing.mimeType : claimedMime;
        }
      }
      // External URLs are intentionally not fetched.
    }
    if (!bytes || !bytes.length) return null;
    const actualSha256 = sha256(bytes);
    if (bytes.length > MAX_MEDIA_BYTES) return { bytes: null, byteSize: bytes.length, sha256: actualSha256, mimeType: null, overLimit: true };
    const verifiedMime = Boolean(claimedMime && verifyMediaSignature(bytes, claimedMime));
    return { bytes, byteSize: bytes.length, sha256: actualSha256, mimeType: verifiedMime ? claimedMime : null, overLimit: false };
  }

  async createPlan(backupInput: unknown, adminId: string) {
    const parsed = parseBrowserBackupForImport(backupInput);
    const phase1 = await this.prisma.browserDataImport.findUnique({ where: { backupSha256: parsed.backupSha256 }, select: { backupSha256: true, result: true } });
    if (!phase1LedgerEligible(phase1, parsed.backupSha256, this.now())) throw new ApiError(409, "PHASE1_IMPORT_NOT_VERIFIED", "Phase 2 نیازمند Phase 1 با verified کامل یا attestation معتبر و منقضی‌نشدهٔ no-op است.");
    const existingLedger = await this.prisma.mediaRecoveryImport.findUnique({ where: { sourceBackupSha256_recoveryStage: { sourceBackupSha256: parsed.backupSha256, recoveryStage: MEDIA_RECOVERY_STAGE } } });
    if (existingLedger) {
      if (existingLedger.status === "verified") return await this.persistedPlanResponse(parsed, existingLedger, adminId, null);
      if (["pending", "committed-pending-verification"].includes(existingLedger.status)) {
        const expiresAt = this.now().getTime() + MEDIA_RECOVERY_TTL_MS;
        const token = this.issueToken(parsed.backupSha256, adminId, expiresAt);
        return await this.persistedPlanResponse(parsed, existingLedger, adminId, { token, expiresAt });
      }
      throw new ApiError(409, "MEDIA_RECOVERY_STATUS_UNSUPPORTED", "وضعیت ثبت‌شدهٔ بازیابی قابل ادامه نیست؛ هیچ داده‌ای تغییر نکرد.");
    }
    const lookbookRows: Row[] = Array.isArray(parsed.data[BACKUP_KEYS.lookbook]) ? parsed.data[BACKUP_KEYS.lookbook] as Row[] : [];
    const mediaRows: Row[] = Array.isArray(parsed.data[BACKUP_KEYS.media]) ? parsed.data[BACKUP_KEYS.media] as Row[] : [];
    const legacyUnknown = mediaRows.map((row, index) => ({ row, index })).filter(({ row }) => row.isPublic === undefined && row.everPublic === undefined);

    const categories = parsed.records.categories;
    const categoryIds = [...new Set(lookbookRows.flatMap((row) => [row.categoryId, row.subCategoryId]).filter((id): id is string => typeof id === "string"))];
    const categoryDb = categoryIds.length ? await this.prisma.serviceCategory.findMany({ where: { id: { in: categoryIds } }, select: { id: true, parentId: true } }) : [];
    const categoryMap = new Map<string, Row>(categoryDb.map((row: Row) => [row.id, row]));
    for (const row of categories) if (typeof row.id === "string" && !categoryMap.has(row.id)) categoryMap.set(row.id, row);

    const staticVideos: VideoPlanItem[] = [];
    const manualReviews: ManualReviewItem[] = [];
    const videoSources = lookbookRows.map((source, sourceIndex) => ({ source, sourceIndex })).filter(({ source }) => source.mediaType === "video" && isLocalPath(source.videoUrl));
    for (const { source, sourceIndex } of videoSources) {
      const sourceRef = `lookbook-${String(sourceIndex + 1).padStart(3, "0")}`;
      const asset = await this.staticAssets.read(source.videoUrl);
      if (!asset) {
        const stat = await this.staticAssets.stat?.(source.videoUrl);
        if (stat && stat.byteSize <= PRE_PHASE2_MEDIA_LIMIT_BYTES) continue;
        manualReviews.push({ sourceRef, reasonCode: !stat ? "source-bytes-unavailable" : stat.byteSize > PHASE1_VERIFY_LIMIT ? "source-video-over-limit" : "source-bytes-unavailable" });
        continue;
      }
      if (asset.byteSize <= PRE_PHASE2_MEDIA_LIMIT_BYTES) continue;
      if (!mediaIdPattern.test(String(source.id)) || !isVideoMime(asset.mimeType) || !verifyMediaSignature(asset.bytes, asset.mimeType)) {
        manualReviews.push({ sourceRef, reasonCode: "source-media-signature-or-id-invalid" }); continue;
      }
      if (asset.byteSize > PHASE1_VERIFY_LIMIT) { manualReviews.push({ sourceRef, reasonCode: "source-video-over-limit" }); continue; }
      if (!normalizeCategoryPair(source.categoryId, source.subCategoryId, categoryMap)) { manualReviews.push({ sourceRef, reasonCode: "category-relation-invalid" }); continue; }
      const urlKey = staticReferenceKey(source.videoUrl);
      const mediaId = staticMediaId(urlKey, asset.sha256);
      if (source.videoMediaId != null && source.videoMediaId !== mediaId) { manualReviews.push({ sourceRef, reasonCode: "source-media-id-mismatch" }); continue; }
      const mapped = mapLookbook(source as Row & { id: string });
      const lookbookData = { ...mapped, videoUrl: null, videoMediaId: mediaId };
      staticVideos.push({ action: "create-new", sourceIndex, source, sourceRef, sourcePath: source.videoUrl, mediaId, bytes: asset.bytes, mimeType: asset.mimeType, byteSize: asset.byteSize, sha256: asset.sha256, lookbookData, reusedAsset: false });
    }
    const duplicateLookbookIds = new Set(lookbookRows.map((row) => row.id).filter((id, _, all) => all.filter((value) => value === id).length > 1));
    for (const item of staticVideos) if (duplicateLookbookIds.has(item.source.id)) manualReviews.push({ sourceRef: item.sourceRef, reasonCode: "duplicate-source-lookbook-id" });
    const occupiedLookbook = await this.prisma.lookbookEntry.findMany({ where: { id: { in: staticVideos.map((item) => item.source.id) } } });
    const occupiedMap = new Map<string, Row>(occupiedLookbook.map((row: Row) => [row.id, row]));
    const assets = await this.prisma.mediaAsset.findMany({ where: { id: { in: staticVideos.map((item) => item.mediaId) } }, select: { id: true, storageKey: true, byteSize: true, sha256: true, mimeType: true, isPublic: true, everPublic: true } });
    for (const item of staticVideos) {
      const existing = assets.find((asset: Row) => asset.id === item.mediaId);
      if (existing) {
        if (existing.sha256 !== item.sha256 || Number(existing.byteSize) !== item.byteSize || existing.mimeType !== item.mimeType || existing.isPublic !== true || existing.everPublic !== true || !existing.storageKey) {
          manualReviews.push({ sourceRef: item.sourceRef, reasonCode: "existing-media-metadata-or-visibility-mismatch" }); continue;
        }
        const storedBytes = await this.mediaStorage.get(existing.storageKey).catch(() => null);
        if (!storedBytes || storedBytes.length !== item.byteSize || sha256(storedBytes) !== item.sha256 || !verifyMediaSignature(storedBytes, item.mimeType)) {
          manualReviews.push({ sourceRef: item.sourceRef, reasonCode: "existing-media-bytes-mismatch" }); continue;
        }
        item.reusedAsset = true;
      }
      const usages: Row[] = await this.prisma.mediaUsage.findMany({ where: { entityType: "lookbook", entityId: item.source.id, field: "video" } });
      if (usages.some((usage) => usage.mediaId !== item.mediaId)) { manualReviews.push({ sourceRef: item.sourceRef, reasonCode: "conflicting-video-usage" }); continue; }
      const entry = occupiedMap.get(item.source.id);
      if (!entry) { item.action = "create-new"; continue; }
      if (entry.videoMediaId === item.mediaId && !existing) { manualReviews.push({ sourceRef: item.sourceRef, reasonCode: "attached-media-asset-missing" }); continue; }
      const expected = item.lookbookData;
      const matches = Object.entries(expected).every(([field, value]) => {
        if (field === "videoMediaId") return entry.videoMediaId == null || entry.videoMediaId === "" || entry.videoMediaId === item.mediaId;
        if (field === "videoUrl") return entry.videoUrl == null || entry.videoUrl === "" || entry.videoUrl === item.source.videoUrl;
        if (field === "createdAt") return value instanceof Date && entry.createdAt instanceof Date && value.getTime() === entry.createdAt.getTime();
        return entry[field] === value;
      });
      if (!matches) { manualReviews.push({ sourceRef: item.sourceRef, reasonCode: "existing-lookbook-fields-differ" }); continue; }
      item.snapshot = structuredClone(entry);
      item.action = entry.videoMediaId === item.mediaId && entry.videoUrl === item.source.videoUrl && usages.some((usage) => usage.mediaId === item.mediaId)
        ? "already-attached" : "safe-attach-existing";
    }

    const quarantine: QuarantinePlanItem[] = [];
    for (const { row, index } of legacyUnknown) {
      if (!mediaIdPattern.test(String(row.id))) throw new ApiError(409, "QUARANTINE_SOURCE_ID_INVALID", "A quarantine source identifier is invalid.");
      const reference = typeof row.url === "string" ? row.url : "";
      const bytesInfo = reference ? await this.bytesForLegacyRow(row) : null;
      const overLimit = Boolean(bytesInfo?.overLimit || (bytesInfo && bytesInfo.byteSize > MAX_MEDIA_BYTES));
      const bytesStatus: QuarantinePlanItem["bytesStatus"] = overLimit ? "overLimit" : bytesInfo?.bytes ? "stored" : "unavailable";
      const bytes = bytesStatus === "stored" ? bytesInfo!.bytes : null;
      const sourceByteSize = bytesInfo?.byteSize ?? null;
      const sourceSha256 = bytesInfo?.sha256 ?? null;
      const filename = safeOriginalFilename(typeof row.filename === "string" ? row.filename : "legacy-media");
      quarantine.push({
        sourceIndex: index, source: { id: row.id, url: row.url, mimeType: row.mimeType }, sourceRef: `media-${String(index + 1).padStart(3, "0")}`,
        originalSourceId: row.id, filename, sourceReferenceKind: pathKind(reference), sourceReferenceHash: reference ? safeReferenceHash(reference) : null,
        metadata: { ...decodeSourceMetadata(row), bytesStatusReason: overLimit ? "source-bytes-exceed-50-mib-cap" : bytesInfo ? null : "source-bytes-not-locally-available" },
        usedIn: Array.isArray(row.usedIn) ? row.usedIn.filter((value: unknown): value is string => typeof value === "string") : [],
        bytes, mimeType: bytesInfo?.mimeType ?? null, sha256: sourceSha256, byteSize: sourceByteSize, bytesStatus,
        reason: overLimit ? "bytes-over-limit" : bytesInfo ? null : "bytes-unavailable",
      });
    }

    const manualRefs = new Set(manualReviews.map((item) => item.sourceRef));
    const classifiableVideos = staticVideos.filter((item) => !manualRefs.has(item.sourceRef));
    const commitVideos = classifiableVideos.filter((item) => item.action !== "already-attached");
    const uniqueVideoBytes = new Map<string, VideoPlanItem>();
    for (const item of commitVideos) if (!item.reusedAsset && !uniqueVideoBytes.has(item.mediaId)) uniqueVideoBytes.set(item.mediaId, item);
    const totalBytes = [...uniqueVideoBytes.values()].reduce((sum, item) => sum + item.byteSize, 0) + quarantine.filter((item) => item.bytesStatus === "stored").reduce((sum, item) => sum + (item.byteSize ?? 0), 0);
    const budgetExceeded = totalBytes > MAX_PLAN_STATIC_BYTES;
    const hasCandidates = classifiableVideos.length > 0 || manualReviews.length > 0 || quarantine.length > 0;
    const hasCommitTargets = commitVideos.length > 0 || quarantine.length > 0;
    const canCommit = !budgetExceeded && hasCommitTargets;
    const expiresAt = this.now().getTime() + MEDIA_RECOVERY_TTL_MS;
    const token = canCommit ? this.issueToken(parsed.backupSha256, adminId, expiresAt) : "";
    if (canCommit) {
      const internal: PlanInternal = { backupSha256: parsed.backupSha256, adminId, token, expiresAt, videos: classifiableVideos, manualReviews, quarantine, totalBytes, budgetExceeded };
      this.plans.set(parsed.backupSha256, internal);
    }
    return {
      sourceBackupSha256: parsed.backupSha256,
      recoveryStage: MEDIA_RECOVERY_STAGE,
      expiresAt: canCommit ? new Date(expiresAt).toISOString() : null,
      planToken: canCommit ? token : null,
      confirmationPhrase: confirmationFor(parsed.backupSha256),
      eligibleLookbookVideoCount: classifiableVideos.length + manualReviews.length,
      outcomeCounts: { "create-new": classifiableVideos.filter((item) => item.action === "create-new").length, "safe-attach-existing": classifiableVideos.filter((item) => item.action === "safe-attach-existing").length, "already-attached": classifiableVideos.filter((item) => item.action === "already-attached").length, "manual-review": manualReviews.length },
      manualReviews,
      quarantineRecordCount: quarantine.length,
      totalPlanBytes: totalBytes,
      aggregateLimitBytes: MAX_PLAN_STATIC_BYTES,
      aggregateWithinLimit: !budgetExceeded,
      canCommit,
      noRecoveryItems: !hasCandidates,
      recoveryStatus: !hasCandidates ? "not-applicable" : null,
      blockedReason: budgetExceeded ? "aggregate-128-mib-budget-exceeded" : !hasCandidates ? "no-phase2-candidates" : !hasCommitTargets ? "no-commit-required-items" : null,
      stagedStrategy: budgetExceeded ? [
        { stage: "lookbook-video-preservation", reason: "Keep the existing 128 MiB cap and plan videos as their own bounded stage." },
        { stage: "unknown-visibility-quarantine", reason: "Plan quarantine rows separately; keep unknown visibility and avoid public relations." },
      ] : [],
      items: [
        ...classifiableVideos.map((item) => ({ sourceRef: item.sourceRef, kind: "lookbook-video", action: item.action, status: item.reusedAsset ? "verified-existing-public-asset" : "eligible-for-exact-byte-copy", bytesAvailable: item.reusedAsset, sourceBytesAvailable: true, byteSize: item.byteSize, sha256: item.sha256 })),
        ...manualReviews.map((item) => ({ sourceRef: item.sourceRef, kind: "lookbook-video", action: "manual-review", status: "manual-review", reasonCode: item.reasonCode, bytesAvailable: false, sourceBytesAvailable: false, byteSize: null, sha256: null })),
        ...quarantine.map((item) => ({ sourceRef: item.sourceRef, kind: "unknown-visibility-quarantine", filename: item.filename, mimeType: item.mimeType, status: item.bytesStatus === "stored" ? "bytes-ready-for-quarantine" : item.bytesStatus === "overLimit" ? "overLimit" : "bytesUnavailable", reasonCode: item.reason, bytesAvailable: false, sourceBytesAvailable: item.bytesStatus !== "unavailable", byteSize: item.byteSize, sha256: item.sha256, usedInCount: item.usedIn.length })),
      ],
      noRawUrlsReturned: true,
      noDatabaseWritesPerformed: true,
      noLocalStorageChanged: true,
    };
  }

  private async verificationInputs(parsed: ReturnType<typeof parseBrowserBackupForImport>) {
    const lookbookRows: Row[] = Array.isArray(parsed.data[BACKUP_KEYS.lookbook]) ? parsed.data[BACKUP_KEYS.lookbook] as Row[] : [];
    const videoItems: VideoPlanItem[] = [];
    const existingRows: Row[] = lookbookRows.length ? await this.prisma.lookbookEntry.findMany({ where: { id: { in: lookbookRows.map((row) => row.id) } } }) : [];
    const existingById = new Map(existingRows.map((row) => [row.id, row]));
    for (const { source, sourceIndex } of lookbookRows.map((source, sourceIndex) => ({ source, sourceIndex })).filter(({ source }) => source.mediaType === "video" && isLocalPath(source.videoUrl))) {
      const asset = await this.staticAssets.read(source.videoUrl);
      if (!asset || asset.byteSize <= PRE_PHASE2_MEDIA_LIMIT_BYTES || asset.byteSize > PHASE1_VERIFY_LIMIT || !isVideoMime(asset.mimeType) || !verifyMediaSignature(asset.bytes, asset.mimeType)) continue;
      const mediaId = staticMediaId(staticReferenceKey(source.videoUrl), asset.sha256);
      const lookbookData = { ...mapLookbook(source as Row & { id: string }), videoUrl: null, videoMediaId: mediaId };
      const storedEntry = existingById.get(source.id);
      if (!storedEntry || storedEntry.videoMediaId !== mediaId || storedEntry.videoUrl !== null && storedEntry.videoUrl !== source.videoUrl) continue;
      const action: VideoPlanItem["action"] = storedEntry.videoUrl === source.videoUrl ? "already-attached" : "create-new";
      videoItems.push({ action, snapshot: storedEntry ? structuredClone(storedEntry) : undefined, sourceIndex, source, sourceRef: `lookbook-${String(sourceIndex + 1).padStart(3, "0")}`, sourcePath: source.videoUrl, mediaId, bytes: asset.bytes, mimeType: asset.mimeType, byteSize: asset.byteSize, sha256: asset.sha256, lookbookData, reusedAsset: true });
    }
    const mediaRows: Row[] = Array.isArray(parsed.data[BACKUP_KEYS.media]) ? parsed.data[BACKUP_KEYS.media] as Row[] : [];
    const quarantineItems: QuarantinePlanItem[] = [];
    for (const { row, index } of mediaRows.map((row, index) => ({ row, index })).filter(({ row }) => row.isPublic === undefined && row.everPublic === undefined)) {
      const reference = typeof row.url === "string" ? row.url : "";
      const bytesInfo = reference ? await this.bytesForLegacyRow(row) : null;
      const overLimit = Boolean(bytesInfo?.overLimit || (bytesInfo && bytesInfo.byteSize > MAX_MEDIA_BYTES));
      const bytesStatus: QuarantinePlanItem["bytesStatus"] = overLimit ? "overLimit" : bytesInfo?.bytes ? "stored" : "unavailable";
      quarantineItems.push({
        sourceIndex: index, source: { id: row.id, url: row.url, mimeType: row.mimeType }, sourceRef: `media-${String(index + 1).padStart(3, "0")}`,
        originalSourceId: row.id, filename: safeOriginalFilename(typeof row.filename === "string" ? row.filename : "legacy-media"),
        sourceReferenceKind: pathKind(reference), sourceReferenceHash: reference ? safeReferenceHash(reference) : null,
        metadata: { ...decodeSourceMetadata(row), bytesStatusReason: overLimit ? "source-bytes-exceed-50-mib-cap" : bytesInfo ? null : "source-bytes-not-locally-available" },
        usedIn: Array.isArray(row.usedIn) ? row.usedIn.filter((value: unknown): value is string => typeof value === "string") : [],
        bytes: bytesStatus === "stored" ? bytesInfo!.bytes : null, mimeType: bytesInfo?.mimeType ?? null,
        sha256: bytesInfo?.sha256 ?? null, byteSize: bytesInfo?.byteSize ?? null, bytesStatus,
        reason: overLimit ? "bytes-over-limit" : bytesInfo ? null : "bytes-unavailable",
      });
    }
    return { videoItems, quarantineItems };
  }

  private async resumePendingVerification(parsed: ReturnType<typeof parseBrowserBackupForImport>, prior: Row): Promise<MediaRecoveryResult> {
    const phase1 = await this.prisma.browserDataImport.findUnique({ where: { backupSha256: parsed.backupSha256 }, select: { backupSha256: true, result: true } });
    if (!phase1LedgerEligible(phase1, parsed.backupSha256, this.now())) throw new ApiError(409, "PHASE1_IMPORT_NOT_VERIFIED", "Phase 1 must remain fully verified or have a valid, unexpired no-op attestation for Phase 2.");
    const { videoItems, quarantineItems } = await this.verificationInputs(parsed);
    const expectedVideos = Number(prior.result?.preservedLookbookVideos);
    const expectedQuarantine = Number(prior.result?.quarantinedRecords);
    const verification = await this.verifyCommitted(parsed.backupSha256, videoItems, quarantineItems, expectedVideos, expectedQuarantine);
    const result = { ...(isRecord(prior.result) ? prior.result as unknown as MediaRecoveryResult : {}), sourceBackupSha256: parsed.backupSha256, recoveryStage: MEDIA_RECOVERY_STAGE, verification } as MediaRecoveryResult;
    await this.prisma.mediaRecoveryImport.update({ where: { sourceBackupSha256_recoveryStage: { sourceBackupSha256: parsed.backupSha256, recoveryStage: MEDIA_RECOVERY_STAGE } }, data: { status: verification.status, result } });
    this.plans.delete(parsed.backupSha256);
    return { ...result, alreadyCommitted: true };
  }

  private async persistedPlanResponse(parsed: ReturnType<typeof parseBrowserBackupForImport>, ledger: Row, _adminId: string, retry: { token: string; expiresAt: number } | null) {
    const sourceLookbook: Row[] = Array.isArray(parsed.data[BACKUP_KEYS.lookbook]) ? parsed.data[BACKUP_KEYS.lookbook] as Row[] : [];
    const sourceVideos = sourceLookbook.map((source, sourceIndex) => ({ source, sourceIndex })).filter(({ source }) => source.mediaType === "video" && isLocalPath(source.videoUrl));
    const priorResult = isRecord(ledger.result) ? ledger.result as unknown as MediaRecoveryResult : null;
    const persistedManualReviews: ManualReviewItem[] = Array.isArray(priorResult?.manualReviews) ? priorResult.manualReviews : [];
    const manualSourceRefs = new Set(persistedManualReviews.map((item) => item.sourceRef));
    const lookbookIds = sourceVideos.map(({ source }) => source.id);
    const entries: Row[] = lookbookIds.length ? await this.prisma.lookbookEntry.findMany({ where: { id: { in: lookbookIds } }, select: { id: true, videoMediaId: true, videoUrl: true } }) : [];
    const entryMap = new Map<string, Row>(entries.map((row: Row) => [row.id, row]));
    const mediaIds = [...new Set(entries.map((row) => row.videoMediaId).filter((id): id is string => typeof id === "string"))];
    const assets: Row[] = mediaIds.length ? await this.prisma.mediaAsset.findMany({ where: { id: { in: mediaIds } }, select: { id: true, originalName: true, storageKey: true, byteSize: true, sha256: true, mimeType: true, isPublic: true, everPublic: true } }) : [];
    const assetMap = new Map<string, Row>(assets.map((row: Row) => [row.id, row]));
    let storedVideoBytes = 0;
    const verifiedMediaIds = new Set<string>();
    const videoItems: Row[] = [];
    for (const { source, sourceIndex } of sourceVideos) {
      const mediaId = entryMap.get(source.id)?.videoMediaId;
      const asset = typeof mediaId === "string" ? assetMap.get(mediaId) : null;
      const byteSize = asset?.byteSize == null ? null : Number(asset.byteSize);
      const sourceRef = `lookbook-${String(sourceIndex + 1).padStart(3, "0")}`;
      if (manualSourceRefs.has(sourceRef)) continue;
      // Phase 2 owns only validated local video candidates above the original 25 MiB Phase 1 threshold.
      // Ordinary Phase 1 videos remain omitted from this response, even when they are local files.
      if (!asset || !mediaId || !mediaIdPattern.test(String(source.id)) || byteSize === null || byteSize <= PRE_PHASE2_MEDIA_LIMIT_BYTES || byteSize > PHASE1_VERIFY_LIMIT || !isVideoMime(asset.mimeType) || staticMediaId(staticReferenceKey(source.videoUrl), asset.sha256) !== mediaId) continue;
      let bytesAvailable = false;
      if (asset.storageKey && typeof asset.sha256 === "string") {
        const bytes = await this.mediaStorage.get(asset.storageKey).catch(() => null);
        bytesAvailable = Boolean(bytes && bytes.length === byteSize && sha256(bytes) === asset.sha256 && verifyMediaSignature(bytes, asset.mimeType) && asset.isPublic === true && asset.everPublic === true);
      }
      if (bytesAvailable && !verifiedMediaIds.has(mediaId)) {
        verifiedMediaIds.add(mediaId);
        storedVideoBytes += byteSize;
      }
      videoItems.push({ sourceRef, kind: "lookbook-video", filename: asset.originalName, action: entryMap.get(source.id)?.videoUrl === source.videoUrl ? "already-attached" : "create-new", status: bytesAvailable ? "verified" : "pending", bytesAvailable, sourceBytesAvailable: true, byteSize, sha256: asset.sha256 });
    }
    const quarantineRows: Row[] = await this.prisma.quarantinedMediaAsset.findMany({ where: { sourceBackupSha256: parsed.backupSha256 }, orderBy: { sourceOrdinal: "asc" }, select: { id: true, sourceOrdinal: true, originalFilename: true, mimeType: true, byteSize: true, sha256: true, storageKey: true, visibilityStatus: true, bytesStatus: true, originalMetadata: true, legacyUsedIn: true } });
    const quarantineItems = await Promise.all(quarantineRows.map(async (row) => {
      let bytesAvailable = false;
      if (row.bytesStatus === "stored" && row.storageKey) {
        const bytes = await this.mediaStorage.get(row.storageKey).catch(() => null);
        bytesAvailable = Boolean(bytes && bytes.length === Number(row.byteSize) && sha256(bytes) === row.sha256);
      }
      return {
        sourceRef: `media-${String(row.sourceOrdinal).padStart(3, "0")}`, kind: "unknown-visibility-quarantine", filename: row.originalFilename,
        mimeType: row.mimeType, status: bytesAvailable ? "stored-and-verified" : row.bytesStatus === "overLimit" ? "overLimit" : row.bytesStatus === "unavailable" ? "bytesUnavailable" : "pending-verification",
        reasonCode: isRecord(row.originalMetadata) ? row.originalMetadata.bytesStatusReason ?? null : null,
        bytesAvailable, sourceBytesAvailable: row.bytesStatus === "stored" || row.bytesStatus === "overLimit", byteSize: row.byteSize == null ? null : Number(row.byteSize), sha256: row.sha256,
        usedInCount: Array.isArray(row.legacyUsedIn) ? row.legacyUsedIn.length : 0, visibilityStatus: row.visibilityStatus,
      };
    }));
    const fallbackPlannedBytes = storedVideoBytes + quarantineItems.reduce((sum, item) => sum + (item.bytesAvailable && typeof item.byteSize === "number" ? item.byteSize : 0), 0);
    const totalPlanBytes = typeof priorResult?.plannedBytes === "number" && Number.isFinite(priorResult.plannedBytes) && priorResult.plannedBytes >= 0
      ? priorResult.plannedBytes
      : typeof priorResult?.bytesStored === "number" && Number.isFinite(priorResult.bytesStored) && priorResult.bytesStored >= 0
        ? priorResult.bytesStored
        : fallbackPlannedBytes;
    const recoveryStatus = ledger.status === "committed-pending-verification" ? "pending" : ledger.status;
    return {
      sourceBackupSha256: parsed.backupSha256, recoveryStage: MEDIA_RECOVERY_STAGE,
      expiresAt: retry ? new Date(retry.expiresAt).toISOString() : null, planToken: retry?.token ?? null,
      confirmationPhrase: confirmationFor(parsed.backupSha256), eligibleLookbookVideoCount: videoItems.length + persistedManualReviews.length, outcomeCounts: priorResult?.outcomeCounts ?? {}, manualReviews: persistedManualReviews, quarantineRecordCount: quarantineRows.length,
      totalPlanBytes, aggregateLimitBytes: MAX_PLAN_STATIC_BYTES, aggregateWithinLimit: totalPlanBytes <= MAX_PLAN_STATIC_BYTES,
      canCommit: Boolean(retry), blockedReason: null, alreadyCommitted: true, recoveryStatus,
      recoveryResult: priorResult ? { ...priorResult, alreadyCommitted: true } : null,
      items: [...videoItems, ...persistedManualReviews.map((item) => ({ sourceRef: item.sourceRef, kind: "lookbook-video", action: "manual-review", status: "manual-review", reasonCode: item.reasonCode, bytesAvailable: false, sourceBytesAvailable: false, byteSize: null, sha256: null })), ...quarantineItems], noRawUrlsReturned: true, noDatabaseWritesPerformed: true, noLocalStorageChanged: true,
    };
  }

  async commit(backupInput: unknown, adminId: string, planToken: string, confirmation: string, acknowledgeManualReview = false): Promise<MediaRecoveryResult> {
    const parsed = parseBrowserBackupForImport(backupInput);
    const phase1 = await this.prisma.browserDataImport.findUnique({ where: { backupSha256: parsed.backupSha256 }, select: { backupSha256: true, result: true } });
    if (!phase1LedgerEligible(phase1, parsed.backupSha256, this.now())) throw new ApiError(409, "PHASE1_IMPORT_NOT_VERIFIED", "Phase 2 نیازمند Phase 1 با verified کامل یا attestation معتبر و منقضی‌نشدهٔ no-op است.");
    const prior = await this.prisma.mediaRecoveryImport.findUnique({ where: { sourceBackupSha256_recoveryStage: { sourceBackupSha256: parsed.backupSha256, recoveryStage: MEDIA_RECOVERY_STAGE } } });
    if (prior) {
      if (prior.status === "verified") return { ...(prior.result as MediaRecoveryResult), alreadyCommitted: true };
      if (["pending", "committed-pending-verification"].includes(prior.status)) {
        if (!this.verifyToken(planToken, parsed.backupSha256, adminId) || confirmation !== confirmationFor(parsed.backupSha256)) throw new ApiError(409, "MEDIA_RECOVERY_PENDING_REVIEW_REQUIRED", "برای بررسی مجدد، ابتدا Plan تازه بگیرید و عبارت تأیید دقیق را وارد کنید.");
        return await this.resumePendingVerification(parsed, prior);
      }
      throw new ApiError(409, "MEDIA_RECOVERY_STATUS_UNSUPPORTED", "وضعیت ثبت‌شدهٔ بازیابی قابل ادامه نیست.");
    }
    const plan = this.plans.get(parsed.backupSha256);
    if (!plan || plan.adminId !== adminId || !this.verifyToken(planToken, parsed.backupSha256, adminId) || plan.token !== planToken || plan.expiresAt <= this.now().getTime()) throw new ApiError(409, "MEDIA_RECOVERY_PLAN_EXPIRED", "A fresh Phase 2 media recovery plan is required.");
    if (plan.budgetExceeded) throw new ApiError(413, "MEDIA_RECOVERY_BUDGET_EXCEEDED", "The aggregate media recovery plan exceeds the existing 128 MiB cap.");
    if (confirmation !== confirmationFor(parsed.backupSha256)) throw new ApiError(409, "MEDIA_RECOVERY_CONFIRMATION_REQUIRED", "The exact displayed Phase 2 confirmation phrase is required.");
    if (plan.manualReviews.length && acknowledgeManualReview !== true) throw new ApiError(409, "MEDIA_RECOVERY_MANUAL_REVIEW_ACK_REQUIRED", "Explicitly acknowledge that manual-review items will be left untouched.");
    if (sha256(JSON.stringify(parsed.backup)) !== parsed.backupSha256) throw new PreviewInputError("BACKUP_TAMPERED");

    const freshVideos: VideoPlanItem[] = [];
    const changedBeforeTransaction: ManualReviewItem[] = [];
    for (const item of plan.videos) {
      const asset = await this.staticAssets.read(item.sourcePath).catch(() => null);
      if (!asset || asset.byteSize !== item.byteSize || asset.sha256 !== item.sha256 || asset.mimeType !== item.mimeType || !verifyMediaSignature(asset.bytes, asset.mimeType)) {
        changedBeforeTransaction.push({ sourceRef: item.sourceRef, reasonCode: "source-bytes-changed-after-plan" }); continue;
      }
      freshVideos.push({ ...item, bytes: asset.bytes });
    }
    const freshQuarantine: QuarantinePlanItem[] = [];
    for (const item of plan.quarantine) {
      const reference = typeof item.source.url === "string" ? item.source.url : "";
      const bytesInfo = reference ? await this.bytesForLegacyRow(item.source) : null;
      if (item.bytesStatus === "stored" && (!bytesInfo?.bytes || bytesInfo.byteSize !== item.byteSize || bytesInfo.sha256 !== item.sha256)) throw new ApiError(409, "MEDIA_RECOVERY_SOURCE_CHANGED", "A quarantine source changed after planning; no data was stored.");
      if (item.bytesStatus === "overLimit" && (!bytesInfo || bytesInfo.byteSize !== item.byteSize || item.sha256 !== null && bytesInfo.sha256 !== item.sha256 || !(bytesInfo.overLimit || bytesInfo.byteSize > MAX_MEDIA_BYTES))) throw new ApiError(409, "MEDIA_RECOVERY_SOURCE_CHANGED", "An over-limit quarantine source changed after planning.");
      if (item.bytesStatus === "unavailable" && bytesInfo) throw new ApiError(409, "MEDIA_RECOVERY_SOURCE_CHANGED", "A previously unavailable quarantine source changed after planning.");
      freshQuarantine.push({ ...item, bytes: item.bytesStatus === "stored" ? bytesInfo!.bytes : null });
    }

    const objects: StoredObject[] = [];
    let transactionCommitted = false;
    const videoStored = new Map<string, StoredObject>();
    const quarantineStored = new Map<string, StoredObject>();
    try {
      for (const item of freshVideos) {
        if (item.action === "already-attached" || item.reusedAsset || videoStored.has(item.mediaId)) continue;
        const stored = await this.mediaStorage.put(item.bytes);
        objects.push(stored);
        if (stored.byteSize !== item.byteSize || stored.sha256 !== item.sha256 || sha256(item.bytes) !== stored.sha256) throw new ApiError(500, "MEDIA_RECOVERY_STORAGE_MISMATCH", "Stored video bytes failed exact size/SHA-256 verification.");
        videoStored.set(item.mediaId, stored);
      }
      for (const item of freshQuarantine) if (item.bytes && !quarantineStored.has(item.sourceRef)) {
        const stored = await this.mediaStorage.put(item.bytes);
        objects.push(stored);
        if (stored.byteSize !== item.byteSize || stored.sha256 !== item.sha256 || sha256(item.bytes) !== stored.sha256) throw new ApiError(500, "MEDIA_RECOVERY_STORAGE_MISMATCH", "Stored quarantine bytes failed exact size/SHA-256 verification.");
        quarantineStored.set(item.sourceRef, stored);
      }

      let initialResult: MediaRecoveryResult | null = null;
      const committedVideos: VideoPlanItem[] = [];
      const commitManualReviews: ManualReviewItem[] = [...changedBeforeTransaction];
      await this.prisma.$transaction(async (tx) => {
        const phase1 = await tx.browserDataImport.findUnique({ where: { backupSha256: parsed.backupSha256 }, select: { backupSha256: true, result: true } });
        if (!phase1LedgerEligible(phase1, parsed.backupSha256, this.now())) throw new ApiError(409, "PHASE1_IMPORT_NOT_VERIFIED", "The Phase 1 ledger must remain fully verified or have a valid, unexpired no-op attestation for Phase 2 recovery.");
        const existingRecovery = await tx.mediaRecoveryImport.findUnique({ where: { sourceBackupSha256_recoveryStage: { sourceBackupSha256: parsed.backupSha256, recoveryStage: MEDIA_RECOVERY_STAGE } } });
        if (existingRecovery) throw new ApiError(409, "MEDIA_RECOVERY_ALREADY_COMMITTED", "This recovery stage already has a result.");

        const categoryIds = [...new Set(freshVideos.flatMap((item) => [item.source.categoryId, item.source.subCategoryId]).filter((id): id is string => typeof id === "string"))];
        for (const id of [...categoryIds].sort()) await tx.$queryRaw`SELECT "id" FROM "ServiceCategory" WHERE "id" = ${id} FOR UPDATE`;
        const currentCategories = categoryIds.length ? await tx.serviceCategory.findMany({ where: { id: { in: categoryIds } }, select: { id: true, parentId: true } }) : [];
        const categoryMap = new Map<string, Row>(currentCategories.map((row: Row) => [row.id, row]));

        for (const item of freshVideos) {
          if (!normalizeCategoryPair(item.source.categoryId, item.source.subCategoryId, categoryMap)) {
            commitManualReviews.push({ sourceRef: item.sourceRef, reasonCode: "category-relation-changed-after-plan" }); continue;
          }
          await tx.$queryRaw`SELECT "id" FROM "LookbookEntry" WHERE "id" = ${item.source.id} FOR UPDATE`;
          const entry = await tx.lookbookEntry.findUnique({ where: { id: item.source.id } });
          const currentVideoUsages: Row[] = await tx.mediaUsage.findMany({ where: { entityType: "lookbook", entityId: item.source.id, field: "video" } });
          if (currentVideoUsages.some((usage) => usage.mediaId !== item.mediaId)) {
            commitManualReviews.push({ sourceRef: item.sourceRef, reasonCode: "conflicting-video-usage-after-plan" }); continue;
          }
          if (item.action === "create-new" && entry) {
            commitManualReviews.push({ sourceRef: item.sourceRef, reasonCode: "lookbook-id-appeared-after-plan" }); continue;
          }
          if (item.action !== "create-new" && (!entry || !item.snapshot || !lookbookSnapshotUnchanged(entry, item.snapshot))) {
            commitManualReviews.push({ sourceRef: item.sourceRef, reasonCode: "existing-lookbook-changed-after-plan" }); continue;
          }

          await tx.$queryRaw`SELECT "id" FROM "MediaAsset" WHERE "id" = ${item.mediaId} FOR UPDATE`;
          const existing = await tx.mediaAsset.findUnique({ where: { id: item.mediaId }, select: { id: true, storageKey: true, byteSize: true, sha256: true, mimeType: true, isPublic: true, everPublic: true } });
          let createdMediaAsset = false;
          if (existing) {
            if (existing.sha256 !== item.sha256 || Number(existing.byteSize) !== item.byteSize || existing.mimeType !== item.mimeType || existing.isPublic !== true || existing.everPublic !== true || !existing.storageKey) {
              commitManualReviews.push({ sourceRef: item.sourceRef, reasonCode: "existing-media-metadata-or-visibility-changed" }); continue;
            }
            const storedBytes = await this.mediaStorage.get(existing.storageKey).catch(() => null);
            if (!storedBytes || storedBytes.length !== item.byteSize || sha256(storedBytes) !== item.sha256 || !verifyMediaSignature(storedBytes, item.mimeType)) {
              commitManualReviews.push({ sourceRef: item.sourceRef, reasonCode: "existing-media-bytes-changed" }); continue;
            }
          } else {
            const stored = videoStored.get(item.mediaId);
            if (!stored) throw new ApiError(500, "MEDIA_RECOVERY_STORAGE_MISSING", "A required video object was not stored.");
            await tx.mediaAsset.create({ data: { id: item.mediaId, ...stored, originalName: safeOriginalFilename(item.sourcePath.split("/").at(-1) ?? "lookbook-video"), mimeType: item.mimeType, altText: "", isPublic: true, everPublic: true, createdAt: new Date(parsed.backup.metadata.exportedAt), uploadedByAdminId: adminId } });
            createdMediaAsset = true;
          }

          if (item.action === "safe-attach-existing") {
            const snapshot = item.snapshot!;
            const count = await tx.$executeRaw`UPDATE "LookbookEntry" SET "videoMediaId" = ${item.mediaId}, "videoUrl" = ${item.source.videoUrl} WHERE "id" = ${item.source.id} AND "titleFa" IS NOT DISTINCT FROM ${snapshot.titleFa} AND "titleEn" IS NOT DISTINCT FROM ${snapshot.titleEn} AND "description" IS NOT DISTINCT FROM ${snapshot.description} AND "categoryId" IS NOT DISTINCT FROM ${snapshot.categoryId} AND "subCategoryId" IS NOT DISTINCT FROM ${snapshot.subCategoryId} AND "mediaType" IS NOT DISTINCT FROM ${snapshot.mediaType} AND "imageUrl" IS NOT DISTINCT FROM ${snapshot.imageUrl} AND "beforeImageUrl" IS NOT DISTINCT FROM ${snapshot.beforeImageUrl} AND "afterImageUrl" IS NOT DISTINCT FROM ${snapshot.afterImageUrl} AND "videoThumbnailUrl" IS NOT DISTINCT FROM ${snapshot.videoThumbnailUrl} AND "imageMediaId" IS NOT DISTINCT FROM ${snapshot.imageMediaId} AND "beforeMediaId" IS NOT DISTINCT FROM ${snapshot.beforeMediaId} AND "afterMediaId" IS NOT DISTINCT FROM ${snapshot.afterMediaId} AND "thumbnailMediaId" IS NOT DISTINCT FROM ${snapshot.thumbnailMediaId} AND "featured" IS NOT DISTINCT FROM ${snapshot.featured} AND "isActive" IS NOT DISTINCT FROM ${snapshot.isActive} AND "sortOrder" IS NOT DISTINCT FROM ${snapshot.sortOrder} AND "createdAt" IS NOT DISTINCT FROM ${snapshot.createdAt} AND "updatedAt" IS NOT DISTINCT FROM ${snapshot.updatedAt} AND ("videoMediaId" IS NULL OR "videoMediaId" = '' OR "videoMediaId" = ${item.mediaId}) AND ("videoUrl" IS NULL OR "videoUrl" = '' OR "videoUrl" = ${item.source.videoUrl})`;
            if (count !== 1) {
              if (createdMediaAsset) await tx.mediaAsset.delete({ where: { id: item.mediaId } });
              commitManualReviews.push({ sourceRef: item.sourceRef, reasonCode: "lookbook-conditional-attach-conflict" }); continue;
            }
          }
          if (item.action === "create-new") await tx.lookbookEntry.create({ data: item.lookbookData });
          if (!currentVideoUsages.some((usage) => usage.mediaId === item.mediaId)) await tx.mediaUsage.create({ data: { mediaId: item.mediaId, entityType: "lookbook", entityId: item.source.id, field: "video" } });
          committedVideos.push(item);
        }

        if (commitManualReviews.length) throw new ApiError(409, "MEDIA_RECOVERY_MANUAL_REVIEW_ACK_REQUIRED", "A new item requires manual review after planning. No Phase 2 changes were committed; build a fresh Plan and explicitly acknowledge its displayed manual-review items before retrying.");
        const allManualReviews = [...plan.manualReviews, ...commitManualReviews];
        const acceptedMediaIds = new Set(committedVideos.map((item) => item.mediaId));
        const retainedObjectKeys = new Set([...acceptedMediaIds].map((id) => videoStored.get(id)?.storageKey).filter((key): key is string => Boolean(key)));
        for (const stored of quarantineStored.values()) retainedObjectKeys.add(stored.storageKey);
        const bytesStored = objects.filter((stored) => retainedObjectKeys.has(stored.storageKey)).reduce((sum, stored) => sum + stored.byteSize, 0);
        const outcomes = {
          "create-new": committedVideos.filter((item) => item.action === "create-new").length,
          "safe-attach-existing": committedVideos.filter((item) => item.action === "safe-attach-existing").length,
          "already-attached": committedVideos.filter((item) => item.action === "already-attached").length,
          "manual-review": allManualReviews.length,
        };
        initialResult = {
          sourceBackupSha256: parsed.backupSha256, recoveryStage: MEDIA_RECOVERY_STAGE,
          preservedLookbookVideos: committedVideos.length, manualReviewCount: allManualReviews.length, outcomeCounts: outcomes, manualReviews: allManualReviews,
          quarantinedRecords: freshQuarantine.length, plannedBytes: plan.totalBytes, bytesStored, committedAt: this.now().toISOString(),
          verification: { status: "pending", checksPassed: 0, checksTotal: 10, failedCheckGroups: [], verifiedAt: null },
        };
        const recovery = await tx.mediaRecoveryImport.create({ data: { sourceBackupSha256: parsed.backupSha256, recoveryStage: MEDIA_RECOVERY_STAGE, adminId, status: "committed-pending-verification", result: initialResult } });
        for (const item of freshQuarantine) {
          const stored = quarantineStored.get(item.sourceRef);
          await tx.quarantinedMediaAsset.create({ data: {
            originalSourceId: item.originalSourceId, sourceBackupSha256: parsed.backupSha256, sourceOrdinal: item.sourceIndex + 1,
            originalFilename: item.filename, mimeType: item.mimeType, byteSize: stored?.byteSize ?? (item.bytesStatus === "overLimit" ? item.byteSize : null), sha256: stored?.sha256 ?? (item.bytesStatus === "overLimit" ? item.sha256 : null),
            storageKey: stored?.storageKey ?? null, sourceReferenceHash: item.sourceReferenceHash, sourceReferenceKind: item.sourceReferenceKind,
            originalMetadata: item.metadata, legacyUsedIn: item.usedIn, visibilityStatus: "unknown", bytesStatus: stored ? "stored" : item.bytesStatus === "overLimit" ? "overLimit" : "unavailable", recoveryImportId: recovery.id,
          } });
        }
      }, { maxWait: 5000, timeout: 60_000, isolationLevel: "Serializable" });
      transactionCommitted = true;
      if (!initialResult) throw new Error("Recovery transaction did not produce a result.");
      const acceptedMediaIds = new Set(committedVideos.map((item) => item.mediaId));
      const retainedObjectKeys = new Set([...acceptedMediaIds].map((id) => videoStored.get(id)?.storageKey).filter((key): key is string => Boolean(key)));
      for (const stored of quarantineStored.values()) retainedObjectKeys.add(stored.storageKey);
      await Promise.all(objects.filter((stored) => !retainedObjectKeys.has(stored.storageKey)).map((stored) => this.mediaStorage.remove(stored.storageKey).catch(() => undefined)));
      const committedResult = initialResult as MediaRecoveryResult;
      const verification = await this.verifyCommitted(parsed.backupSha256, committedVideos, freshQuarantine, committedVideos.length, plan.quarantine.length);
      const result: MediaRecoveryResult = { ...committedResult, recoveryOutcome: (committedResult.manualReviewCount ?? 0) ? "partial-manual-review" : "complete", verification };
      await this.prisma.mediaRecoveryImport.update({ where: { sourceBackupSha256_recoveryStage: { sourceBackupSha256: parsed.backupSha256, recoveryStage: MEDIA_RECOVERY_STAGE } }, data: { status: verification.status, result } });
      this.plans.delete(parsed.backupSha256);
      return result;
    } catch (error) {
      if (!transactionCommitted) await Promise.all(objects.map((stored) => this.mediaStorage.remove(stored.storageKey).catch(() => undefined)));
      if (error instanceof ApiError || error instanceof PreviewInputError) throw error;
      const raced = await this.prisma.mediaRecoveryImport.findUnique({ where: { sourceBackupSha256_recoveryStage: { sourceBackupSha256: parsed.backupSha256, recoveryStage: MEDIA_RECOVERY_STAGE } } }).catch(() => null);
      if (raced) return { ...(raced.result as MediaRecoveryResult), alreadyCommitted: true };
      throw new ApiError(503, "MEDIA_RECOVERY_COMMIT_FAILED", "Media recovery failed; no untracked stored objects were retained.");
    }
  }

  private async verifyCommitted(digest: string, videos: VideoPlanItem[], quarantine: QuarantinePlanItem[], expectedVideoCount: number, expectedQuarantineCount: number): Promise<MediaRecoveryVerification> {
    const checks: Array<[string, boolean]> = [];
    checks.push(["phase2-source-candidate-cardinality", Number.isInteger(expectedVideoCount) && Number.isInteger(expectedQuarantineCount) && videos.length === expectedVideoCount && quarantine.length === expectedQuarantineCount]);
    const mediaIds = [...new Set(videos.map((item) => item.mediaId))];
    const storedMedia = mediaIds.length ? await this.prisma.mediaAsset.findMany({ where: { id: { in: mediaIds } }, select: { id: true, storageKey: true, byteSize: true, sha256: true, mimeType: true, originalName: true, altText: true, isPublic: true, everPublic: true } }) : [];
    const mediaMap = new Map<string, Row>(storedMedia.map((row: Row) => [row.id, row]));
    let mediaBytesOkay = true;
    for (const item of videos) {
      const media = mediaMap.get(item.mediaId);
      if (!media || Number(media.byteSize) !== item.byteSize || media.sha256 !== item.sha256 || media.mimeType !== item.mimeType || media.originalName !== safeOriginalFilename(item.sourcePath.split("/").at(-1) ?? "lookbook-video") || media.altText !== "" || media.isPublic !== true || media.everPublic !== true) { mediaBytesOkay = false; continue; }
      const bytes = await this.mediaStorage.get(media.storageKey).catch(() => null);
      if (!bytes || bytes.length !== item.byteSize || sha256(bytes) !== item.sha256) mediaBytesOkay = false;
    }
    checks.push(["lookbook-public-media-exact-bytes", mediaBytesOkay]);
    const sourceIds = videos.map((item) => item.source.id);
    const readLookbook = sourceIds.length ? await this.prisma.lookbookEntry.findMany({ where: { id: { in: sourceIds } }, select: { id: true, titleFa: true, titleEn: true, description: true, categoryId: true, subCategoryId: true, mediaType: true, imageUrl: true, beforeImageUrl: true, afterImageUrl: true, videoUrl: true, videoThumbnailUrl: true, imageMediaId: true, beforeMediaId: true, afterMediaId: true, thumbnailMediaId: true, videoMediaId: true, featured: true, isActive: true, sortOrder: true, createdAt: true, updatedAt: true } }) : [];
    const lookbookMap = new Map<string, Row>(readLookbook.map((row: Row) => [row.id, row]));
    const lookbookOkay = videos.every((item) => {
      const row = lookbookMap.get(item.source.id), expected = item.lookbookData;
      const expectedVideoUrl = item.action === "create-new" ? null : item.source.videoUrl;
      if (!row || row.videoMediaId !== item.mediaId || row.videoUrl !== expectedVideoUrl) return false;
      if (item.action !== "create-new" && item.snapshot) {
        const unchanged = Object.entries(item.snapshot).every(([field, value]) => {
          if (field === "videoMediaId" || field === "videoUrl") return true;
          const actual = row[field];
          if (actual instanceof Date && value instanceof Date) return actual.getTime() === value.getTime();
          return canonicalJson(actual) === canonicalJson(value);
        });
        if (!unchanged) return false;
      }
      return Object.entries(expected).every(([field, value]) => field === "videoUrl" ? true : field === "createdAt"
        ? value instanceof Date && row.createdAt instanceof Date && row.createdAt.getTime() === value.getTime()
        : row[field] === value);
    });
    checks.push(["lookbook-source-fields-and-media-reference", lookbookOkay]);
    const lookbookUsages = sourceIds.length ? await this.prisma.mediaUsage.findMany({ where: { entityType: "lookbook", entityId: { in: sourceIds }, field: "video" }, select: { mediaId: true, entityId: true, field: true } }) : [];
    const usageOkay = lookbookUsages.length === videos.length && videos.every((item) => lookbookUsages.some((usage: Row) => usage.mediaId === item.mediaId && usage.entityId === item.source.id && usage.field === "video"));
    checks.push(["lookbook-media-usage-relations", usageOkay]);
    const quarantineRows = await this.prisma.quarantinedMediaAsset.findMany({ where: { sourceBackupSha256: digest }, select: { id: true, originalSourceId: true, sourceBackupSha256: true, sourceOrdinal: true, originalFilename: true, mimeType: true, byteSize: true, sha256: true, storageKey: true, originalMetadata: true, legacyUsedIn: true, visibilityStatus: true, bytesStatus: true, sourceReferenceHash: true, sourceReferenceKind: true } });
    const quarantineOkay = quarantineRows.length === expectedQuarantineCount && quarantineRows.length === quarantine.length && quarantine.every((item) => {
      const row = quarantineRows.find((entry: Row) => entry.sourceOrdinal === item.sourceIndex + 1);
      return Boolean(row && row.originalSourceId === item.originalSourceId && row.sourceBackupSha256 === digest && row.originalFilename === item.filename && row.mimeType === item.mimeType && (item.byteSize == null ? row.byteSize == null : Number(row.byteSize) === item.byteSize) && row.sha256 === item.sha256 && row.sourceReferenceHash === item.sourceReferenceHash && row.sourceReferenceKind === item.sourceReferenceKind && canonicalJson(row.originalMetadata) === canonicalJson(item.metadata) && canonicalJson(row.legacyUsedIn) === canonicalJson(item.usedIn) && row.visibilityStatus === "unknown" && (item.bytesStatus === "stored" ? row.bytesStatus === "stored" && row.storageKey != null : row.bytesStatus === item.bytesStatus && row.storageKey == null));
    });
    checks.push(["quarantine-metadata-and-unknown-visibility", quarantineOkay]);
    let quarantineBytesOkay = true;
    for (const row of quarantineRows as Row[]) {
      if (row.bytesStatus !== "stored") continue;
      const bytes = await this.mediaStorage.get(row.storageKey).catch(() => null);
      if (!bytes || bytes.length !== Number(row.byteSize) || sha256(bytes) !== row.sha256) quarantineBytesOkay = false;
    }
    checks.push(["quarantine-exact-stored-bytes", quarantineBytesOkay]);
    const quarantineIds = quarantineRows.map((row: Row) => row.id);
    const publicAssetRows = quarantineIds.length ? await this.prisma.mediaAsset.findMany({ where: { id: { in: quarantineIds } }, select: { id: true } }) : [];
    const publicUsageRows = quarantineIds.length ? await this.prisma.mediaUsage.findMany({ where: { mediaId: { in: quarantineIds } }, select: { id: true } }) : [];
    checks.push(["unknown-visibility-has-no-public-or-private-usage", publicAssetRows.length === 0 && publicUsageRows.length === 0]);
    checks.push(["quarantine-cardinality-and-source-provenance", quarantineRows.length === expectedQuarantineCount && quarantineRows.every((row: Row) => row.sourceBackupSha256 === digest)]);
    checks.push(["lookbook-cardinality", readLookbook.length === expectedVideoCount]);
    const ledger = await this.prisma.mediaRecoveryImport.findUnique({ where: { sourceBackupSha256_recoveryStage: { sourceBackupSha256: digest, recoveryStage: MEDIA_RECOVERY_STAGE } }, select: { sourceBackupSha256: true, recoveryStage: true } });
    checks.push(["phase2-idempotency-ledger", ledger?.sourceBackupSha256 === digest && ledger.recoveryStage === MEDIA_RECOVERY_STAGE]);
    const failed = checks.filter(([, passed]) => !passed).map(([name]) => name);
    return { status: failed.length ? "pending" : "verified", checksPassed: checks.length - failed.length, checksTotal: checks.length, failedCheckGroups: failed, verifiedAt: failed.length ? null : this.now().toISOString() };
  }

  async listQuarantined(page = 1, pageSize = 50) {
    const rows = await this.prisma.quarantinedMediaAsset.findMany({ orderBy: [{ createdAt: "desc" }, { sourceOrdinal: "asc" }], skip: (page - 1) * pageSize, take: pageSize, select: { id: true, sourceOrdinal: true, originalFilename: true, mimeType: true, byteSize: true, sha256: true, storageKey: true, visibilityStatus: true, bytesStatus: true, sourceBackupSha256: true, createdAt: true, originalMetadata: true } });
    const total = await this.prisma.quarantinedMediaAsset.count();
    const data = await Promise.all(rows.map(async (row: Row) => {
      let bytesSaved = false;
      if (row.bytesStatus === "stored" && row.storageKey) {
        const bytes = await this.mediaStorage.get(row.storageKey).catch(() => null);
        bytesSaved = Boolean(bytes && bytes.length === Number(row.byteSize) && sha256(bytes) === row.sha256);
      }
      return { id: row.id, sourceRef: `media-${String(row.sourceOrdinal).padStart(3, "0")}`, filename: row.originalFilename, mimeType: row.mimeType, byteSize: row.byteSize == null ? null : Number(row.byteSize), sha256: row.sha256, visibilityStatus: "unknown" as const, bytesStatus: bytesSaved ? "stored" : row.bytesStatus === "stored" ? "integrityPending" : row.bytesStatus, bytesSaved, bytesAvailable: bytesSaved, sourceBackupSha256: row.sourceBackupSha256, createdAt: row.createdAt, reasonCode: isRecord(row.originalMetadata) ? row.originalMetadata.bytesStatusReason ?? null : null };
    }));
    return { data, total, page, pageSize, cacheControl: "no-store" as const };
  }

  async quarantinedMediaForAdmin(id: string) {
    const row = await this.prisma.quarantinedMediaAsset.findUnique({ where: { id }, select: { storageKey: true, mimeType: true, byteSize: true, sha256: true, bytesStatus: true } });
    if (!row || row.bytesStatus !== "stored" || !row.storageKey) throw new ApiError(404, "QUARANTINED_MEDIA_NOT_FOUND", "Quarantined file not found.");
    const bytes = await this.mediaStorage.get(row.storageKey);
    if (bytes.length !== Number(row.byteSize) || sha256(bytes) !== row.sha256) throw new ApiError(503, "QUARANTINED_MEDIA_INTEGRITY_FAILED", "Quarantined bytes failed integrity verification.");
    return { bytes, mimeType: row.mimeType && verifyMediaSignature(bytes, row.mimeType) ? row.mimeType : "application/octet-stream", byteSize: bytes.length };
  }
}
