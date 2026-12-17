import { createHash } from "node:crypto";
import type { PrismaClientLike } from "../repositories/prismaTypes.js";
import { parseBrowserBackupForImport, BACKUP_KEYS } from "./browserBackupPreviewService.js";
import { MAX_MEDIA_BYTES, verifyMediaSignature } from "./mediaStorageService.js";
import { PublicStaticAssetResolver, type ResolvedPublicAsset } from "./publicStaticAssetResolver.js";

export const MEDIA_AUDIT_MAX_REFERENCES = 500;
const MEDIA_AUDIT_MAX_ASSETS = 500;
const MEDIA_AUDIT_MAX_SCAN_BYTES = 512 * 1024 * 1024;
const MEDIA_AUDIT_MAX_SOURCE_BYTES = 512 * 1024 * 1024;
const MIME_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif", "image/heic", "video/quicktime", "video/mp4", "video/webm"] as const;
export const MEDIA_AUDIT_STATUSES = [
  "exact-match-already-linked", "exact-match-safe-link-candidate", "source-file-missing", "asset-record-missing",
  "stored-bytes-missing", "hash-mismatch", "metadata-mismatch", "multiple-exact-candidates", "existing-relation-conflict",
  "external-url-not-verified", "visibility-unknown", "manual-review-required",
] as const;
export type MediaAuditStatus = typeof MEDIA_AUDIT_STATUSES[number];
type Ref = { collection: "lookbook" | "cmsSection" | "cmsHero"; field: string; sourceField: string; fkField: string; recordId: string; recordKey?: string; entityType: "lookbook" | "cmsSection" | "cmsHero"; sourceUrl: string; sourceMediaId?: string; legacyMediaIds?: string[] };
type DbRow = Record<string, any>;
type HydratedAsset = { id: string; sha256: string; byteSize: number; mimeType: string; storedBytesStatus: "available" | "missing" | "unavailable"; storedHash?: string; storedByteSize?: number; storedMimeType?: string; visibilityFlagsPresent: boolean };
type AuditSnapshot = { lookbook: DbRow[]; sections: DbRow[]; hero: DbRow | null; assets: DbRow[]; usages: DbRow[]; assetTotalCount: number; assetScanComplete: boolean; assetScanReason: string | null };
export interface MediaAuditRepository { readSnapshot(refs: Ref[], sourceHashes: string[]): Promise<AuditSnapshot> }
export interface AuditSourceReader { read(reference: unknown): Promise<ResolvedPublicAsset | null>; stat?(reference: unknown): Promise<{ byteSize: number } | null> }
export interface AuditMediaStorage { get(storageKey: string): Promise<Buffer>; getForAudit?(storageKey: string): Promise<Buffer> }

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isExternal = (value: string) => /^https?:\/\//i.test(value) || value.startsWith("//") || (/^[a-z][a-z0-9+.-]*:/i.test(value) && !/^data:/i.test(value));
const isLocal = (value: string) => (value.startsWith("/") || value.startsWith("./")) && !value.startsWith("//") && !value.startsWith("/api/") && !value.includes("\\") && !value.includes("\0");
const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
function actualMime(bytes: Buffer): string | null { return MIME_TYPES.find((mime) => verifyMediaSignature(bytes, mime)) ?? null; }
function safeRecordId(value: unknown, fallback: string) { return typeof value === "string" && /^[A-Za-z0-9_-]{1,200}$/.test(value) ? value : fallback; }

function collectRefs(data: Record<string, unknown>): Ref[] {
  const refs: Ref[] = [];
  const mediaValue = data[BACKUP_KEYS.media];
  const legacyMedia: Array<Record<string, unknown>> = Array.isArray(mediaValue) ? mediaValue.filter(isObject) : [];
  const add = (collection: Ref["collection"], entityType: Ref["entityType"], rows: unknown, mapping: Array<[string, string, string]>) => {
    if (!Array.isArray(rows)) return;
    rows.forEach((raw, index) => {
      if (!isObject(raw)) return;
      const recordId = safeRecordId(raw.id, `${collection}-${index + 1}`);
      for (const [sourceField, field, fkField] of mapping) {
        const sourceUrl = raw[sourceField];
        if (typeof sourceUrl !== "string" || sourceUrl.trim() === "") continue;
        const ref: Ref = { collection, entityType, field, sourceField, fkField, recordId, sourceUrl };
        if (typeof raw[fkField] === "string" && raw[fkField]) ref.sourceMediaId = raw[fkField] as string;
        const legacyIds: string[] = legacyMedia.flatMap((media) => media.url === sourceUrl && typeof media.id === "string" ? [media.id] : []);
        if (legacyIds.length) ref.legacyMediaIds = [...new Set(legacyIds)];
        if (collection === "cmsSection" && typeof raw.key === "string") ref.recordKey = raw.key;
        refs.push(ref);
      }
    });
  };
  add("lookbook", "lookbook", data[BACKUP_KEYS.lookbook], [
    ["image", "image", "imageMediaId"], ["beforeImage", "before", "beforeMediaId"], ["afterImage", "after", "afterMediaId"],
    ["videoUrl", "video", "videoMediaId"], ["videoThumbnail", "thumbnail", "thumbnailMediaId"],
  ]);
  add("cmsSection", "cmsSection", data[BACKUP_KEYS.sections], [["image", "image", "imageMediaId"], ["video", "video", "videoMediaId"]]);
  const cmsValue = data[BACKUP_KEYS.cmsContent];
  const cms: Record<string, unknown> = isObject(cmsValue) ? cmsValue : {};
  add("cmsSection", "cmsSection", cms.sections, [["image", "image", "imageMediaId"], ["video", "video", "videoMediaId"]]);
  if (isObject(cms.hero)) add("cmsHero", "cmsHero", [{ ...cms.hero, id: "hero" }], [["image", "image", "imageMediaId"], ["video", "video", "videoMediaId"]]);
  return refs;
}

export function classifyMediaAuditReference(input: {
  source: { sha256: string; byteSize: number; mimeType: string } | null;
  sourceMissing?: boolean;
  candidates: Array<{ id: string; sha256: string; byteSize: number; mimeType: string; storedBytesStatus: "available" | "missing" | "unavailable"; storedHash?: string; storedByteSize?: number; storedMimeType?: string; visibilityFlagsPresent: boolean }>;
  currentFk: string | null;
  usageMediaIds: string[];
  external?: boolean;
  manual?: boolean;
}): { status: MediaAuditStatus; exactCandidateIds: string[]; conflict: boolean } {
  if (input.external) return { status: "external-url-not-verified", exactCandidateIds: [], conflict: false };
  if (input.manual) return { status: "manual-review-required", exactCandidateIds: [], conflict: false };
  if (input.sourceMissing || !input.source) return { status: "source-file-missing", exactCandidateIds: [], conflict: false };
  if (!input.candidates.length) return { status: "asset-record-missing", exactCandidateIds: [], conflict: false };
  const bytesAvailable = input.candidates.filter((candidate) => candidate.storedBytesStatus === "available");
  if (!bytesAvailable.length) return { status: input.candidates.some((candidate) => candidate.storedBytesStatus === "unavailable") ? "manual-review-required" : "stored-bytes-missing", exactCandidateIds: [], conflict: false };
  const metadataMatches: string[] = [];
  const exact: string[] = [];
  let hashMismatch = false;
  for (const candidate of bytesAvailable) {
    const actualHash = candidate.storedHash ?? "";
    if (actualHash !== input.source.sha256) { hashMismatch = true; continue; }
    if ((candidate.storedByteSize ?? -1) !== input.source.byteSize || candidate.storedMimeType !== input.source.mimeType) continue;
    if (candidate.sha256 !== actualHash || candidate.byteSize !== input.source.byteSize || candidate.mimeType !== input.source.mimeType) {
      metadataMatches.push(candidate.id);
      continue;
    }
    exact.push(candidate.id);
  }
  const relationConflict = input.currentFk !== null && !exact.includes(input.currentFk)
    || input.usageMediaIds.length > 0 && (input.currentFk === null || input.usageMediaIds.some((usageId) => !exact.includes(usageId)));
  if (relationConflict) return { status: "existing-relation-conflict", exactCandidateIds: exact, conflict: true };
  if (!exact.length) {
    if (metadataMatches.length) return { status: "metadata-mismatch", exactCandidateIds: metadataMatches, conflict: false };
    return { status: hashMismatch ? "hash-mismatch" : "metadata-mismatch", exactCandidateIds: [], conflict: false };
  }
  if (exact.length > 1) return { status: "multiple-exact-candidates", exactCandidateIds: exact, conflict: false };
  const id = exact[0];
  const selected = bytesAvailable.find((candidate) => candidate.id === id)!;
  if (!selected.visibilityFlagsPresent) return { status: "visibility-unknown", exactCandidateIds: exact, conflict: false };
  return { status: input.currentFk === id ? "exact-match-already-linked" : "exact-match-safe-link-candidate", exactCandidateIds: exact, conflict: false };
}

export class PrismaBrowserBackupMediaAuditRepository implements MediaAuditRepository {
  constructor(private readonly prisma: PrismaClientLike) {}
  async readSnapshot(refs: Ref[], sourceHashes: string[]): Promise<AuditSnapshot> {
    const unique = (values: string[]) => [...new Set(values)];
    const lookbookRefs = refs.filter((ref) => ref.collection === "lookbook");
    const sectionRefs = refs.filter((ref) => ref.collection === "cmsSection");
    const fkIds = refs.flatMap((ref) => [ref.sourceMediaId, ...(ref.legacyMediaIds ?? [])]).filter((id): id is string => Boolean(id));
    const assetCount = refs.length ? await this.prisma.mediaAsset.count() : 0;
    const targetedWhere = { OR: [...(fkIds.length ? [{ id: { in: unique(fkIds) } }] : []), ...(sourceHashes.length ? [{ sha256: { in: unique(sourceHashes) } }] : [])] };
    const [lookbook, sections, hero, targetedAssets] = await Promise.all([
      lookbookRefs.length ? this.prisma.lookbookEntry.findMany({ where: { id: { in: unique(lookbookRefs.map((ref) => ref.recordId)) } }, select: { id: true, imageMediaId: true, beforeMediaId: true, afterMediaId: true, videoMediaId: true, thumbnailMediaId: true } }) : Promise.resolve([]),
      sectionRefs.length ? this.prisma.cmsSection.findMany({ where: { OR: [{ id: { in: unique(sectionRefs.map((ref) => ref.recordId)) } }, { key: { in: unique(sectionRefs.map((ref) => ref.recordKey).filter((key): key is string => Boolean(key))) } }] }, select: { id: true, key: true, imageMediaId: true, videoMediaId: true } }) : Promise.resolve([]),
      refs.some((ref) => ref.collection === "cmsHero") ? this.prisma.cmsHero.findUnique({ where: { id: "hero" }, select: { id: true, imageMediaId: true, videoMediaId: true } }) : Promise.resolve(null),
      refs.length ? this.prisma.mediaAsset.findMany({ where: targetedWhere, select: { id: true, storageKey: true, sha256: true, byteSize: true, mimeType: true, isPublic: true, everPublic: true } }) : Promise.resolve([]),
    ]);
    let assets = refs.length ? targetedAssets : [];
    let assetScanComplete = refs.length === 0;
    let assetScanReason: string | null = refs.length ? "asset-count-exceeds-safe-audit-limit" : null;
    if (refs.length > 0 && assetCount <= MEDIA_AUDIT_MAX_ASSETS) {
      const all = await this.prisma.mediaAsset.findMany({ select: { id: true, storageKey: true, sha256: true, byteSize: true, mimeType: true, isPublic: true, everPublic: true } });
      const totalDeclaredBytes = all.reduce((sum: number, asset: DbRow) => sum + Math.max(0, Number(asset.byteSize) || 0), 0);
      if (totalDeclaredBytes <= MEDIA_AUDIT_MAX_SCAN_BYTES) {
        assets = all;
        assetScanComplete = true;
        assetScanReason = null;
      } else assetScanReason = "declared-asset-bytes-exceed-safe-audit-limit";
    }
    if (!assetScanComplete) {
      const currentIds = [...lookbook, ...sections, ...(hero ? [hero] : [])].flatMap((row: DbRow) => [row.imageMediaId, row.beforeMediaId, row.afterMediaId, row.videoMediaId, row.thumbnailMediaId]).filter((id): id is string => typeof id === "string" && Boolean(id));
      if (currentIds.length) {
        const currentAssets = await this.prisma.mediaAsset.findMany({ where: { id: { in: unique(currentIds) } }, select: { id: true, storageKey: true, sha256: true, byteSize: true, mimeType: true, isPublic: true, everPublic: true } });
        const merged = new Map<string, DbRow>(assets.map((asset: DbRow) => [String(asset.id), asset]));
        for (const asset of currentAssets) merged.set(String(asset.id), asset);
        assets = [...merged.values()];
      }
    }
    const dbEntityIds = [
      ...lookbook.map((row: DbRow) => ({ entityType: "lookbook", entityId: row.id })),
      ...sections.map((row: DbRow) => ({ entityType: "cmsSection", entityId: row.id })),
      ...(hero ? [{ entityType: "cmsHero", entityId: hero.id }] : []),
    ];
    const usages = dbEntityIds.length ? await this.prisma.mediaUsage.findMany({ where: { OR: dbEntityIds }, select: { mediaId: true, entityType: true, entityId: true, field: true } }) : [];
    return { lookbook, sections, hero, assets, usages, assetTotalCount: assetCount, assetScanComplete, assetScanReason };
  }
}

export class BrowserBackupMediaAuditService {
  constructor(
    private readonly repository: MediaAuditRepository,
    private readonly storage: AuditMediaStorage,
    private readonly sourceReader: AuditSourceReader = new PublicStaticAssetResolver(),
  ) {}

  async audit(input: unknown) {
    const parsed = parseBrowserBackupForImport(input);
    const refs = collectRefs(parsed.data as Record<string, unknown>);
    const inspected = refs.slice(0, MEDIA_AUDIT_MAX_REFERENCES);
    const localBytes = new Map<number, { sha256: string; byteSize: number; mimeType: string }>();
    const externalRefs = new Set<number>();
    const missingRefs = new Set<number>();
    const manualRefs = new Set<number>();
    const sourceSizesUnverified = new Map<number, number>();
    let sourceBytesRead = 0;
    let sourceScanComplete = true;
    for (let index = 0; index < inspected.length; index++) {
      const ref = inspected[index];
      if (sourceBytesRead >= MEDIA_AUDIT_MAX_SOURCE_BYTES) { manualRefs.add(index); sourceScanComplete = false; continue; }
      if (isExternal(ref.sourceUrl)) { externalRefs.add(index); continue; }
      if (!isLocal(ref.sourceUrl)) { manualRefs.add(index); continue; }
      let file: ResolvedPublicAsset | null = null;
      try { file = await this.sourceReader.read(ref.sourceUrl); } catch { /* Report only safe status. */ }
      if (!file) {
        const stat = await this.sourceReader.stat?.(ref.sourceUrl).catch(() => null);
        if (stat) { sourceSizesUnverified.set(index, stat.byteSize); manualRefs.add(index); sourceScanComplete = false; }
        else missingRefs.add(index);
        continue;
      }
      if (file.byteSize <= 0 || file.byteSize > MAX_MEDIA_BYTES) { sourceSizesUnverified.set(index, file.byteSize); manualRefs.add(index); sourceScanComplete = false; continue; }
      if (sourceBytesRead + file.byteSize > MEDIA_AUDIT_MAX_SOURCE_BYTES) { sourceSizesUnverified.set(index, file.byteSize); manualRefs.add(index); sourceScanComplete = false; continue; }
      sourceBytesRead += file.byteSize;
      localBytes.set(index, { sha256: file.sha256, byteSize: file.byteSize, mimeType: file.mimeType });
    }
    const snapshot = await this.repository.readSnapshot(inspected, [...localBytes.values()].map((file) => file.sha256));
    const allAssets = snapshot.assets as DbRow[];
    const hydratedById = new Map<string, HydratedAsset>();
    const hydrateAsset = async (asset: DbRow) => {
      const id = String(asset.id);
      const cached = hydratedById.get(id);
      if (cached) return cached;
      let bytes: Buffer | null = null;
      let unavailable = false;
      let missing = false;
      try { bytes = this.storage.getForAudit ? await this.storage.getForAudit(String(asset.storageKey)) : await this.storage.get(String(asset.storageKey)); }
      catch (error) {
        const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
        missing = code === "ENOENT" || code === "MEDIA_NOT_FOUND";
        unavailable = !missing;
      }
      if (bytes && bytes.length === 0) unavailable = true;
      const storedMime = bytes && bytes.length > 0 ? actualMime(bytes) : null;
      const hydrated = {
        id, sha256: String(asset.sha256 ?? ""), byteSize: Number(asset.byteSize), mimeType: String(asset.mimeType ?? ""),
        storedBytesStatus: bytes && bytes.length > 0 ? "available" as const : unavailable ? "unavailable" as const : missing ? "missing" as const : "unavailable" as const,
        ...(bytes && bytes.length > 0 ? { storedHash: digest(bytes), storedByteSize: bytes.length, storedMimeType: storedMime ?? "" } : {}),
        visibilityFlagsPresent: typeof asset.isPublic === "boolean" && typeof asset.everPublic === "boolean",
      };
      hydratedById.set(id, hydrated);
      return hydrated;
    };
    if (snapshot.assetScanComplete) for (const asset of allAssets) await hydrateAsset(asset);
    const rows: any[] = [];
    const statusCounts = Object.fromEntries(MEDIA_AUDIT_STATUSES.map((status) => [status, 0])) as Record<MediaAuditStatus, number>;
    const getRecords = (ref: Ref) => ref.collection === "lookbook" ? snapshot.lookbook.filter((row) => row.id === ref.recordId)
      : ref.collection === "cmsSection" ? snapshot.sections.filter((row) => row.id === ref.recordId || row.key === ref.recordKey)
        : snapshot.hero ? [snapshot.hero] : [];
    for (let index = 0; index < inspected.length; index++) {
      const ref = inspected[index];
      const recordMatches = getRecords(ref);
      const record = recordMatches[0];
      const currentValue = record?.[ref.fkField];
      const currentFk = typeof currentValue === "string" && currentValue ? currentValue : null;
      const source = localBytes.get(index) ?? null;
      const sourceIdCandidates = [ref.sourceMediaId, ...(ref.legacyMediaIds ?? [])];
      const candidateRows = allAssets.filter((asset) => (source && asset.sha256 === source.sha256)
        || (typeof asset.id === "string" && sourceIdCandidates.includes(asset.id)) || (currentFk && asset.id === currentFk)
        || (snapshot.assetScanComplete && source && hydratedById.get(String(asset.id))?.storedHash === source.sha256));
      const hydrated = await Promise.all(candidateRows.map(hydrateAsset));
      const usageEntityId = record?.id ?? ref.recordId;
      const usageMediaIds = snapshot.usages.filter((usage) => usage.entityType === ref.entityType && usage.entityId === usageEntityId && usage.field === ref.field).map((usage) => String(usage.mediaId));
      const classification = classifyMediaAuditReference({
        source, sourceMissing: missingRefs.has(index), candidates: hydrated, currentFk, usageMediaIds,
        external: externalRefs.has(index), manual: manualRefs.has(index) || recordMatches.length !== 1,
      });
      if (!snapshot.assetScanComplete && ["exact-match-safe-link-candidate", "asset-record-missing", "stored-bytes-missing", "hash-mismatch", "metadata-mismatch", "visibility-unknown"].includes(classification.status)) {
        classification.status = "manual-review-required";
      }
      statusCounts[classification.status]++;
      rows.push({
        collection: ref.collection, field: ref.field, recordId: ref.recordId, databaseRecordId: record?.id ?? null,
        sourceFile: { status: source ? "present" : externalRefs.has(index) ? "not-fetched" : sourceSizesUnverified.has(index) ? "present-bytes-unverified" : missingRefs.has(index) ? "missing-or-unreadable" : "not-inspected", ...(source ?? {}), ...(sourceSizesUnverified.has(index) ? { byteSize: sourceSizesUnverified.get(index) } : {}) },
        mediaAssets: hydrated.map((asset) => ({ id: asset.id, recordedSha256: asset.sha256, recordedByteSize: asset.byteSize, recordedMimeType: asset.mimeType, storedBytesStatus: asset.storedBytesStatus, actualSha256: asset.storedHash ?? null, actualByteSize: asset.storedByteSize ?? null, actualMimeType: asset.storedMimeType || null, visibilityEvidence: asset.visibilityFlagsPresent ? "explicit-database-flags-present-not-inferred" : "unknown" })),
        currentForeignKey: currentFk, mediaUsage: { count: usageMediaIds.length, conflict: classification.status === "existing-relation-conflict", mediaIds: usageMediaIds },
        status: classification.status, exactCandidateIds: classification.exactCandidateIds,
      });
    }
    return {
      readOnly: true,
      externalNetworkRequestsMade: 0,
      databaseWritesPerformed: false,
      sourceBackupStored: false,
      sourceScan: { complete: sourceScanComplete, sourceBytesRead },
      assetScan: { complete: snapshot.assetScanComplete, assetsRead: hydratedById.size, assetsTotalConsidered: snapshot.assetTotalCount, reason: snapshot.assetScanReason },
      totalReferences: refs.length,
      inspectedReferences: inspected.length,
      omittedReferences: Math.max(0, refs.length - inspected.length),
      counts: { total: inspected.length, byStatus: statusCounts },
      details: rows,
    };
  }
}
