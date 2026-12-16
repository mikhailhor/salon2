import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { ApiError } from "../domain/errors.js";
import type { PrismaClientLike } from "../repositories/prismaTypes.js";
import { BACKUP_KEYS, parseBrowserBackupForImport, PreviewInputError } from "./browserBackupPreviewService.js";
import { MAX_MEDIA_BYTES, safeOriginalFilename, verifyMediaSignature, type LocalMediaStorageService, type StoredObject } from "./mediaStorageService.js";
import { insertSettingsParts, mapBooking, mapHero, mapHistory, mapLegacyActivity, mapLegacyService, mapLookbook, mapNotification, mapSection, mapSpecialist } from "./browserBackupImportMappings.js";
import { PublicStaticAssetResolver, type ResolvedPublicAsset } from "./publicStaticAssetResolver.js";
import { hashLegacyCustomerPassword, verifyCustomerPasswordHash } from "./customerAuthService.js";
import { settingsPhoneKey, settingsSocialKey, strictSettingsDate, validSettingsSalonDeposit, validSettingsPhone, validSettingsSocialLink } from "./browserBackupSettingsPolicy.js";

const PLAN_TTL_MS = 10 * 60 * 1000;
export const NOOP_ATTESTATION_TTL_MS = 24 * 60 * 60 * 1000;
export const PHASE1_PLAN_FINGERPRINT_VERSION = "phase1-noop-plan-v1";
export const MAX_PLAN_STATIC_BYTES = 128 * 1024 * 1024;
const entityKeys = ["categories", "services", "customers", "specialists", "bookings", "history", "lookbook", "media", "sections", "settings", "hero", "notifications", "audit"] as const;
type Entity = typeof entityKeys[number];
type Row = Record<string, any> & { id: string };
type Counts = { importable: number; imported: number; skipped: number; conflicting: number; unsupported: number };
type NoopAcceptance = { conflicts: true; unsupported: true; skipped: boolean };
type NoopAttestation = { status: "no-op-attested"; backupSha256: string; planFingerprint: string; policyVersion: string; attestationHash: string; attestedBy: string; attestedAt: string; expiresAt: string; counts: Record<Entity, Counts>; acceptance: NoopAcceptance };
type PlanInternal = { backupSha256: string; adminId: string; expiresAt: number; token: string; fingerprint: string; candidates: Record<string, Row[]>; byEntity: Record<Entity, Counts>; exportedAt: string; noOpAccountingComplete: boolean; reviewRecordOmitted: number };
export type ImportVerification = { status: "verified" | "pending" | "not-applicable"; checksPassed: number; checksTotal: number; failedCheckGroups: string[]; verifiedAt: string | null };
export type ImportResult = { backupSha256: string; imported: number; skipped: number; conflicting: number; unsupported: number; byEntity: Record<Entity, Counts>; committedAt: string; verification?: ImportVerification; alreadyImported?: boolean; phase1PlanFingerprint?: string; phase1NoopAttestation?: NoopAttestation };

function count(): Counts { return { importable: 0, imported: 0, skipped: 0, conflicting: 0, unsupported: 0 }; }
function validId(value: unknown): value is string { return typeof value === "string" && value.length >= 1 && value.length <= 200 && /^[A-Za-z0-9_-]+$/.test(value); }
function safeText(value: unknown, max = 4000): value is string { return typeof value === "string" && value.length <= max; }
function isObject(value: unknown): value is Record<string, any> { return typeof value === "object" && value !== null && !Array.isArray(value); }
function strictDate(value: unknown): boolean { return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00.000Z`)) && new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value; }
function strictDateTime(value: unknown): boolean { return typeof value === "string" && Number.isFinite(Date.parse(value)); }
function dateOnly(value: string): Date { return new Date(`${value}T00:00:00.000Z`); }
function minute(value: unknown): number | null { if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null; const [h, m] = value.split(":").map(Number); return h * 60 + m; }
function validWorkingHour(hour: any): boolean {
  if (!hour || !Number.isInteger(hour.dayOfWeek) || hour.dayOfWeek < 0 || hour.dayOfWeek > 6 || typeof hour.isWorking !== "boolean") return false;
  const start = minute(hour.start), end = minute(hour.end);
  if (start === null || end === null || start >= end || !Array.isArray(hour.breaks ?? [])) return false;
  const breaks = (hour.breaks ?? []).map((item: any) => ({ start: minute(item?.start), end: minute(item?.end) }));
  if (breaks.some((item: any) => item.start === null || item.end === null || item.start >= item.end || item.start < start || item.end > end)) return false;
  breaks.sort((a: any, b: any) => a.start - b.start);
  return breaks.every((item: any, index: number) => index === 0 || breaks[index - 1].end <= item.start);
}
function parseDataUrl(value: unknown): { bytes: Buffer; mimeType: string } | null {
  if (typeof value !== "string") return null;
  const match = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(value);
  if (!match) return null;
  const bytes = Buffer.from(match[2], "base64");
  if (!bytes.length || bytes.toString("base64") !== match[2]) return null;
  return { bytes, mimeType: match[1].toLowerCase() };
}
function mediaIdFromStoredPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = /^\/api\/(?:admin\/)?media\/([A-Za-z0-9_-]{1,200})(?:\/content)?$/.exec(value);
  return match?.[1] ?? null;
}
function isLocalPublicPath(value: unknown): value is string {
  return typeof value === "string" && (value.startsWith("/") || value.startsWith("./")) && !value.startsWith("//") && !value.startsWith("/api/");
}
export function staticMediaId(path: string, sha256: string): string {
  return `public-${createHash("sha256").update(`${path}\n${sha256}`).digest("hex").slice(0, 40)}`;
}
export function staticReferenceKey(path: string): string {
  let decoded = path;
  try { decoded = decodeURIComponent(path); } catch { return path; }
  return decoded.startsWith("/") ? decoded.slice(1) : decoded.startsWith("./") ? decoded.slice(2) : decoded;
}
function publicAssetKindMatches(field: string, mimeType: string): boolean {
  const expectsVideo = field === "videoUrl" || field === "video";
  return expectsVideo ? mimeType.startsWith("video/") : mimeType.startsWith("image/");
}
function assetErrorCode(value: unknown): string {
  if (typeof value !== "string") return "asset-reference-missing";
  if (/^https?:\/\//i.test(value) || value.startsWith("//")) return "external-url-not-fetched";
  if (value.startsWith("data:")) return "data-url-not-accepted-for-public-path";
  if (value.includes("..") || value.includes("\\") || value.includes("%2e")) return "unsafe-path-rejected";
  return "public-file-missing-or-invalid";
}
function safeBundledImage(value: unknown): boolean { return value == null || value === "" || typeof value === "string" && value.length <= 2048 && /^\/images\/[A-Za-z0-9._/-]+$/.test(value) && !value.split("/").includes(".."); }
function unique(rows: Row[], field: string) { const seen = new Set<string>(), duplicates = new Set<string>(); for (const row of rows) { const value = row[field]; if (typeof value !== "string" || !value) continue; if (seen.has(value)) duplicates.add(value); else seen.add(value); } return duplicates; }
function parseClock(value: unknown): number | null { return minute(value); }
type CategoryRef = { id: string; parentId: string | null };
function categoryPairMatches(categoryId: unknown, subCategoryId: unknown, categories: Map<string, CategoryRef>): boolean {
  if (!validId(categoryId)) return false;
  const category = categories.get(categoryId);
  if (!category || category.parentId !== null) return false;
  if (subCategoryId == null) return true;
  if (!validId(subCategoryId)) return false;
  return categories.get(subCategoryId)?.parentId === categoryId;
}
function dateKey(value: unknown): string | null {
  if (value instanceof Date && Number.isFinite(value.getTime())) return value.toISOString().slice(0, 10);
  return strictDate(value) ? value as string : null;
}
function historyMatchesBooking(history: Row, booking: any): boolean {
  return Boolean(booking && booking.customerProfileId === history.customerId && dateKey(booking.date) === history.date
    && (history.specialistId == null || booking.specialistId === history.specialistId)
    && [booking.categoryId, booking.subCategoryId, booking.serviceId].includes(history.categoryId));
}
function sourceArrays(data: Record<string, unknown>) {
  const rows = (key: string): Row[] => Array.isArray(data[key]) ? (data[key] as unknown[]).map((row, index) => isObject(row) ? row as Row : { id: `invalid-${key}-${index}`, __invalidRecord: true } as Row) : [];
  const cms = data[BACKUP_KEYS.cmsContent] && typeof data[BACKUP_KEYS.cmsContent] === "object" && !Array.isArray(data[BACKUP_KEYS.cmsContent]) ? data[BACKUP_KEYS.cmsContent] as Record<string, any> : {};
  const cmsSections = Array.isArray(cms.sections) ? cms.sections.map((row: unknown, index: number) => isObject(row) ? row as Row : { id: `invalid-cms-section-${index}` } as Row) : [];
  const mergedSections = [...rows(BACKUP_KEYS.sections), ...cmsSections];
  const seen = new Map<string, string>();
  const sections = mergedSections.filter((row) => { const key = typeof row.id === "string" ? `id:${row.id}` : `key:${String(row.key)}`; const serialized = JSON.stringify(row); if (seen.get(key) === serialized) return false; seen.set(key, serialized); return true; });
  const rawSettings = data[BACKUP_KEYS.settings];
  const cmsSettings = cms.settings;
  const settings = isObject(rawSettings) ? [rawSettings as Row] : rawSettings !== undefined ? [{ __invalidSettingsSource: true } as unknown as Row] : isObject(cmsSettings) ? [cmsSettings as Row] : cmsSettings !== undefined ? [{ __invalidSettingsSource: true } as unknown as Row] : [];
  return {
    categories: rows(BACKUP_KEYS.categories), services: rows(BACKUP_KEYS.services), customers: rows(BACKUP_KEYS.customers), specialists: rows(BACKUP_KEYS.specialists), bookings: rows(BACKUP_KEYS.bookings),
    history: rows(BACKUP_KEYS.history), lookbook: rows(BACKUP_KEYS.lookbook), media: rows(BACKUP_KEYS.media), sections, settings,
    hero: isObject(cms.hero) ? [cms.hero as Row] : cms.hero !== undefined ? [{ __invalidHeroSource: true } as unknown as Row] : [], notifications: rows(BACKUP_KEYS.notifications), audit: rows(BACKUP_KEYS.audit),
    duplicateSectionConflict: mergedSections.some((row) => seen.get(typeof row.id === "string" ? `id:${row.id}` : `key:${String(row.key)}`) !== JSON.stringify(row)),
    duplicateSettingsConflict: Boolean(rawSettings && cmsSettings && JSON.stringify(rawSettings) !== JSON.stringify(cmsSettings)),
  };
}
function safeTotals(byEntity: Record<Entity, Counts>) { return entityKeys.reduce((sum, key) => ({ importable: sum.importable + byEntity[key].importable, imported: sum.imported + byEntity[key].imported, skipped: sum.skipped + byEntity[key].skipped, conflicting: sum.conflicting + byEntity[key].conflicting, unsupported: sum.unsupported + byEntity[key].unsupported }), { importable: 0, imported: 0, skipped: 0, conflicting: 0, unsupported: 0 }); }
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (isObject(value)) return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  return JSON.stringify(value) ?? "undefined";
}
function attestationHash(attestation: Omit<NoopAttestation, "attestationHash">): string {
  return createHash("sha256").update(canonicalJson(attestation)).digest("hex");
}
function validNoopCounts(value: unknown): value is Record<Entity, Counts> {
  if (!isObject(value)) return false;
  return entityKeys.every((entity) => isObject(value[entity]) && ["importable", "imported", "skipped", "conflicting", "unsupported"].every((key) => Number.isSafeInteger(value[entity][key]) && value[entity][key] >= 0));
}
export function findValidPhase1NoopAttestation(ledger: unknown, backupSha256: string, now: Date, expectedFingerprint?: string): NoopAttestation | null {
  if (!isObject(ledger) || ledger.backupSha256 !== backupSha256 || !isObject(ledger.result)) return null;
  const result = ledger.result;
  if (result.backupSha256 !== backupSha256 || !isObject(result.verification) || result.verification.status !== "not-applicable"
    || result.verification.checksPassed !== 0 || result.verification.checksTotal !== 0 || !Array.isArray(result.verification.failedCheckGroups) || result.verification.failedCheckGroups.length !== 0 || result.verification.verifiedAt !== null
    || result.imported !== 0 || !validNoopCounts(result.byEntity)) return null;
  const resultCounts = result.byEntity;
  if (entityKeys.some((entity) => resultCounts[entity].importable !== 0 || resultCounts[entity].imported !== 0)) return null;
  const raw = result.phase1NoopAttestation;
  if (!isObject(raw) || raw.status !== "no-op-attested" || raw.backupSha256 !== backupSha256 || raw.policyVersion !== PHASE1_PLAN_FINGERPRINT_VERSION
    || typeof raw.planFingerprint !== "string" || !/^[a-f0-9]{64}$/.test(raw.planFingerprint)
    || expectedFingerprint !== undefined && raw.planFingerprint !== expectedFingerprint
    || typeof raw.attestedBy !== "string" || !raw.attestedBy
    || typeof raw.attestedAt !== "string" || !Number.isFinite(Date.parse(raw.attestedAt)) || Date.parse(raw.attestedAt) > now.getTime()
    || typeof raw.expiresAt !== "string" || !Number.isFinite(Date.parse(raw.expiresAt)) || Date.parse(raw.expiresAt) <= now.getTime() || Date.parse(raw.expiresAt) <= Date.parse(raw.attestedAt) || Date.parse(raw.expiresAt) > Date.parse(raw.attestedAt) + NOOP_ATTESTATION_TTL_MS
    || !isObject(raw.acceptance) || raw.acceptance.conflicts !== true || raw.acceptance.unsupported !== true
    || typeof raw.acceptance.skipped !== "boolean" || !validNoopCounts(raw.counts)) return null;
  if (canonicalJson(raw.counts) !== canonicalJson(resultCounts)) return null;
  if (typeof ledger.result.phase1PlanFingerprint !== "string" || raw.planFingerprint !== ledger.result.phase1PlanFingerprint || raw.acceptance.skipped !== false) return null;
  const totals = safeTotals(raw.counts);
  if (totals.importable !== 0 || totals.imported !== 0 || totals.skipped !== 0
    || result.skipped !== totals.skipped || result.conflicting !== totals.conflicting || result.unsupported !== totals.unsupported) return null;
  const { attestationHash: suppliedHash, ...payload } = raw;
  if (typeof suppliedHash !== "string" || suppliedHash !== attestationHash(payload as Omit<NoopAttestation, "attestationHash">)) return null;
  return raw as unknown as NoopAttestation;
}
function noOpReviewAccountingComplete(byEntity: Record<Entity, Counts>, records: Array<{ sourceRef: string; entity: Entity; status: string; reasonCode: string; fields: string[] }>, settings: Record<string, { source: number; importable: number; conflicting: number; unsupported: number; skipped: number; reasonCodes: string[] }>) {
  const statuses = ["importable", "conflicting", "unsupported", "skipped"] as const;
  for (const entity of entityKeys) {
    if (entity === "settings") continue;
    const entityRecords = records.filter((record) => record.entity === entity);
    for (const status of statuses) if (entityRecords.filter((record) => record.status === status).length !== byEntity[entity][status]) return false;
  }
  for (const status of statuses) {
    const components = Object.values(settings).reduce((sum, component) => sum + component[status], 0);
    if (components !== byEntity.settings[status]) return false;
  }
  return true;
}
function allowedKeys(entity: Entity): Set<string> {
  const values: Record<Entity, string> = {
    categories: "id slug nameFa nameEn descriptionFa descriptionEn image icon parentId order isActive color price priceMax durationMinutes depositEnabled depositType depositValue",
    services: "id name nameFa nameEn categoryId price durationMinutes",
    customers: "id fullName name familyName phone email password role createdAt avatar notes",
    specialists: "id name nameEn role bio image phone categoryIds isActive capacityPerSlot workingHours daysOff",
    bookings: "id customerId categoryId subCategoryId serviceId specialistId date jalaliDate timeSlot durationMinutes status totalPrice depositAmount remainingAmount paymentStatus notes customerName customerPhone customerEmail createdAt updatedAt",
    history: "id customerId bookingId categoryId specialistId date jalaliDate specialistName serviceName description pricePaid status beforeImage afterImage beforeMediaId afterMediaId",
    lookbook: "id titleFa titleEn description categoryId subCategoryId mediaType image beforeImage afterImage videoUrl videoThumbnail imageMediaId beforeMediaId afterMediaId videoMediaId thumbnailMediaId featured isActive order createdAt",
    media: "id url filename altText mimeType uploadedAt usedIn sizeLabel isPublic everPublic",
    sections: "id key titleFa titleEn subtitle description image video imageMediaId videoMediaId buttonText buttonLink order isActive mode bgColor",
    settings: "brandName brandShort tagline statement city location locationShort phones whatsapp whatsappDisplay mapsQuery socialLinks currency depositGlobalEnabled depositGlobalType depositGlobalValue workingHoursNote holidays seoTitle seoDescription",
    hero: "titleFa titleEn subtitle description image video imageMediaId videoMediaId ctaPrimary ctaSecondary",
    notifications: "id customerId title message read createdAt type",
    audit: "id userId action entity entityId detail timestamp",
  };
  return new Set(values[entity].split(" "));
}
function isValidHero(row: Row): boolean {
  return ["titleFa", "subtitle", "description", "image", "video", "ctaPrimary", "ctaSecondary"].every((key) => safeText(row[key], 20_000) && !row[key].startsWith("data:")) && (row.titleEn === undefined || safeText(row.titleEn, 2000)) && ["imageMediaId", "videoMediaId"].every((key) => row[key] == null || validId(row[key])) && Object.keys(row).every((key) => allowedKeys("hero").has(key));
}
function apiError(code: string, message: string, status = 409) { return new ApiError(status, code, message); }

export class BrowserBackupImportService {
  private readonly key = randomBytes(32);
  private readonly plans = new Map<string, PlanInternal>();
  constructor(
    private readonly prisma: PrismaClientLike,
    private readonly now: () => Date = () => new Date(),
    private readonly mediaStorage?: LocalMediaStorageService,
    private readonly staticAssets: Pick<PublicStaticAssetResolver, "read"> = new PublicStaticAssetResolver(),
  ) {}

  private issueToken(digest: string, adminId: string, expiry: number, fingerprint: string) {
    const payload = `${digest}\n${adminId}\n${expiry}\n${fingerprint}`;
    return `${Buffer.from(payload).toString("base64url")}.${createHmac("sha256", this.key).update(payload).digest("base64url")}`;
  }
  private checkToken(token: string, digest: string, adminId: string, fingerprint: string) {
    try {
      const [encoded, signature] = token.split("."); const payload = Buffer.from(encoded, "base64url").toString("utf8");
      const supplied = Buffer.from(signature, "base64url"), expected = createHmac("sha256", this.key).update(payload).digest();
      if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return false;
      const [signedDigest, signedAdmin, expiry, signedFingerprint] = payload.split("\n");
      return signedDigest === digest && signedAdmin === adminId && signedFingerprint === fingerprint && Number(expiry) > this.now().getTime();
    } catch { return false; }
  }

  async createPlan(input: unknown, adminId: string): Promise<any> {
    let parsed: ReturnType<typeof parseBrowserBackupForImport>;
    try { parsed = parseBrowserBackupForImport(input); }
    catch (error) { if (error instanceof PreviewInputError) throw error; throw new PreviewInputError("INVALID_BACKUP"); }
    const arrays = sourceArrays(parsed.data as Record<string, unknown>);
    const reviewSourceRows = Object.fromEntries(entityKeys.map((entity) => [entity, [...arrays[entity]]])) as Record<Entity, Row[]>;
    const prior = await this.prisma.browserDataImport.findUnique({ where: { backupSha256: parsed.backupSha256 } });
    const byEntity = Object.fromEntries(entityKeys.map((entity) => [entity, count()])) as Record<Entity, Counts>;
    const priorResult = prior && isObject(prior.result) ? prior.result as ImportResult : null;
    const priorNoopCanBeReattested = Boolean(priorResult && priorResult.verification?.status === "not-applicable" && priorResult.imported === 0 && priorResult.skipped === 0);
    const priorNoopIsValid = prior && findValidPhase1NoopAttestation(prior, parsed.backupSha256, this.now());
    if (prior && (!priorNoopCanBeReattested || priorNoopIsValid)) return { backupSha256: parsed.backupSha256, exportedAt: parsed.backup.metadata.exportedAt, byEntity, counts: byEntity, totals: safeTotals(byEntity), planToken: "", expiresAt: this.now().toISOString(), alreadyImported: true, existingResult: { ...(priorResult as ImportResult), alreadyImported: true } };

    const sourceFieldFilter = (entity: Entity, rows: Row[]) => {
      const accepted: Row[] = [];
      const allowed = allowedKeys(entity);
      for (const row of rows) {
        const unsupported = Object.keys(row).filter((field) => !allowed.has(field));
        if (unsupported.length && (entity === "categories" || entity === "specialists")) { accepted.push(row); continue; }
        if (unsupported.length && entity === "settings") {
          // Keep independently supported settings components; unknown values are discarded and never returned.
          byEntity.settings.unsupported++;
          accepted.push(Object.fromEntries(Object.entries(row).filter(([field]) => allowed.has(field))) as Row);
          continue;
        }
        if (entity === "customers") { accepted.push(row); continue; }
        if (unsupported.length) { byEntity[entity].unsupported++; continue; }
        accepted.push(row);
      }
      return accepted;
    };
    for (const entity of entityKeys) arrays[entity] = sourceFieldFilter(entity, arrays[entity]);
    if (arrays.duplicateSectionConflict) byEntity.sections.conflicting++;
    if (arrays.duplicateSettingsConflict) byEntity.settings.conflicting++;

    const candidates: Record<string, Row[]> = {};
    const dbIds = async (delegateName: string, rows: Row[]): Promise<Set<string> | null> => {
      const delegate = (this.prisma as any)[delegateName];
      if (!delegate || !rows.length) return null;
      const found = await delegate.findMany({ where: { id: { in: rows.map((row) => row.id).filter(validId) } }, select: { id: true } });
      return new Set(found.map((row: any) => row.id as string));
    };
    const categoryRows = arrays.categories;
    const duplicateCategoryIds = unique(categoryRows, "id"), duplicateSlugs = unique(categoryRows, "slug");
    const referencedCategoryIds = [
      ...categoryRows.flatMap((row) => [row.id, row.parentId]),
      ...arrays.services.map((row) => row.categoryId),
      ...arrays.bookings.flatMap((row) => [row.categoryId, row.subCategoryId, row.serviceId]),
      ...arrays.history.map((row) => row.categoryId),
      ...arrays.lookbook.flatMap((row) => [row.categoryId, row.subCategoryId]),
    ].filter(validId);
    const categoryDb = await (this.prisma as any).serviceCategory.findMany({ where: { OR: [
      { id: { in: [...new Set(referencedCategoryIds)] } },
      { slug: { in: categoryRows.map((row) => row.slug).filter((value) => typeof value === "string") } },
    ] }, select: { id: true, slug: true, parentId: true } });
    const dbCategoryById = new Map<string, CategoryRef>(categoryDb.map((row: any) => [row.id, { id: row.id, parentId: row.parentId ?? null }]));
    const dbCategoryIds = new Set(dbCategoryById.keys()); const dbCategorySlugs = new Set(categoryDb.map((row: any) => row.slug));
    const structurallyValidCategories: Row[] = [];
    for (const row of categoryRows) {
      // Preserve existing records first; incomplete source fields or image references do not change conflict classification.
      if (validId(row.id) && (dbCategoryIds.has(row.id) || duplicateCategoryIds.has(row.id)) || typeof row.slug === "string" && (dbCategorySlugs.has(row.slug) || duplicateSlugs.has(row.slug))) { byEntity.categories.conflicting++; continue; }
      if (Object.keys(row).some((key) => !allowedKeys("categories").has(key))) { byEntity.categories.unsupported++; continue; }
      if (!validId(row.id) || !safeText(row.slug, 80) || !/^[a-z0-9][a-z0-9_-]{1,79}$/.test(row.slug) || !safeText(row.nameFa, 120) || !row.nameFa || !safeText(row.nameEn, 120) || !row.nameEn) { byEntity.categories.skipped++; continue; }
      if (!safeBundledImage(row.image)) { byEntity.categories.unsupported++; continue; }
      structurallyValidCategories.push(row);
    }
    const parentLookup = new Map(dbCategoryById);
    for (const row of structurallyValidCategories) parentLookup.set(row.id, { id: row.id, parentId: row.parentId ?? null });
    const categoryCandidates: Row[] = [];
    for (const row of structurallyValidCategories) {
      if (row.parentId != null && (!validId(row.parentId) || parentLookup.get(row.parentId)?.parentId !== null)) { byEntity.categories.skipped++; continue; }
      categoryCandidates.push(row);
    }
    const sourceCategories = new Set(categoryCandidates.map((row) => row.id));
    const categoryLookup = new Map(dbCategoryById);
    for (const row of categoryCandidates) categoryLookup.set(row.id, { id: row.id, parentId: row.parentId ?? null });
    candidates.categories = categoryCandidates;
    byEntity.categories.importable = candidates.categories.length;

    const customerRows = arrays.customers;
    const duplicateCustomerIds = unique(customerRows, "id"), duplicatePhones = unique(customerRows, "phone"), duplicateEmails = unique(customerRows.filter((row) => row.email), "email");
    const customerReferenceIds = [...new Set([
      ...customerRows.map((row) => row.id), ...arrays.bookings.map((row) => row.customerId),
      ...arrays.history.map((row) => row.customerId), ...arrays.notifications.map((row) => row.customerId),
    ].filter(validId))];
    const dbCustomers = await (this.prisma as any).customerProfile.findMany({ where: { OR: [{ id: { in: customerReferenceIds } }, { phone: { in: customerRows.map((row) => row.phone).filter((value) => typeof value === "string") } }, { email: { in: customerRows.map((row) => row.email).filter((value) => typeof value === "string") } }] }, select: { id: true, phone: true, email: true } });
    const dbCustomerIds = new Set(dbCustomers.map((row: any) => row.id)); const dbPhones = new Set(dbCustomers.map((row: any) => row.phone)); const dbEmails = new Set(dbCustomers.map((row: any) => row.email).filter(Boolean));
    const customerCandidates: Row[] = [];
    const customerReviewByIndex = new Map<number, { status: "importable" | "skipped" | "conflicting" | "unsupported"; reasonCode: string; fields: string[] }>();
    const classifyCustomer = (index: number, status: "importable" | "skipped" | "conflicting" | "unsupported", reasonCode: string, fields: string[] = []) => {
      byEntity.customers[status]++;
      customerReviewByIndex.set(index, { status, reasonCode, fields });
    };
    for (const [index, row] of customerRows.entries()) {
      const unknownFields = Object.keys(row).filter((field) => !allowedKeys("customers").has(field)).map((field) => /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(field) ? field : "unknown-field");
      if (unknownFields.length) { classifyCustomer(index, "unsupported", "unknown-customer-fields-not-imported", unknownFields); continue; }
      if (row.role !== undefined && row.role !== "customer") { classifyCustomer(index, "unsupported", "untrusted-role-not-imported", ["role"]); continue; }
      if (typeof row.password !== "string" || row.password.length < 1 || row.password.length > 1024) { classifyCustomer(index, "unsupported", "customer-credential-missing-or-invalid-length", ["password"]); continue; }
      const invalidFields: string[] = [];
      if (!validId(row.id)) invalidFields.push("id");
      if (!safeText(row.fullName, 200) || typeof row.fullName === "string" && row.fullName.trim().length < 2) invalidFields.push("fullName");
      if (!safeText(row.name, 200)) invalidFields.push("name");
      if (!safeText(row.familyName ?? "", 200)) invalidFields.push("familyName");
      if (!safeText(row.phone, 40) || typeof row.phone === "string" && !/^\+?[0-9.]+$/.test(row.phone.replace(/[\s()-]/g, ""))) invalidFields.push("phone");
      if (row.email != null && (!safeText(row.email, 254) || typeof row.email === "string" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email))) invalidFields.push("email");
      if (!strictDateTime(row.createdAt)) invalidFields.push("createdAt");
      if (invalidFields.length) { classifyCustomer(index, "skipped", "required-customer-profile-fields-invalid", [...new Set(invalidFields)]); continue; }
      if (!safeBundledImage(row.avatar)) { classifyCustomer(index, "unsupported", "customer-avatar-path-unsupported", ["avatar"]); continue; }
      if (duplicateCustomerIds.has(row.id)) { classifyCustomer(index, "conflicting", "duplicate-source-customer-id", ["id"]); continue; }
      if (dbCustomerIds.has(row.id)) { classifyCustomer(index, "conflicting", "existing-database-customer-id", ["id"]); continue; }
      if (duplicatePhones.has(row.phone)) { classifyCustomer(index, "conflicting", "duplicate-source-customer-phone", ["phone"]); continue; }
      if (dbPhones.has(row.phone)) { classifyCustomer(index, "conflicting", "existing-database-customer-phone", ["phone"]); continue; }
      if (row.email && duplicateEmails.has(row.email)) { classifyCustomer(index, "conflicting", "duplicate-source-customer-email", ["email"]); continue; }
      if (row.email && dbEmails.has(row.email)) { classifyCustomer(index, "conflicting", "existing-database-customer-email", ["email"]); continue; }
      customerCandidates.push(row);
      classifyCustomer(index, "importable", "customer-profile-and-credential-importable-scrypt-hash", ["password"]);
    }
    candidates.customers = customerCandidates;
    const sourceCustomerIds = new Set([...dbCustomerIds, ...customerCandidates.map((row) => row.id)]);

    const specialistRows = arrays.specialists;
    const specialistReferenceIds = [...new Set([
      ...specialistRows.map((row) => row.id), ...arrays.bookings.map((row) => row.specialistId), ...arrays.history.map((row) => row.specialistId),
    ].filter(validId))];
    const specialistDbRows = specialistReferenceIds.length ? await (this.prisma as any).specialist.findMany({ where: { id: { in: specialistReferenceIds } }, select: { id: true } }) : [];
    const specialistIdsInDb = new Set<string>(specialistDbRows.map((row: any) => row.id));
    const specialistCandidates: Row[] = [];
    const duplicateSpecialistIds = unique(specialistRows, "id");
    for (const row of specialistRows) {
      // Existing IDs are preserved and classified as conflicts even if other source fields are incomplete.
      if (validId(row.id) && (specialistIdsInDb.has(row.id) || duplicateSpecialistIds.has(row.id))) { byEntity.specialists.conflicting++; continue; }
      if (Object.keys(row).some((key) => !allowedKeys("specialists").has(key))) { byEntity.specialists.unsupported++; continue; }
      if (!validId(row.id) || !safeText(row.name, 120) || !row.name.trim() || !safeText(row.nameEn ?? "", 120) || !safeText(row.role, 160) || !safeText(row.bio, 4000) || !safeBundledImage(row.image) || !safeText(row.image, 2048) || row.phone != null && !safeText(row.phone, 40) || !Array.isArray(row.categoryIds) || row.categoryIds.some((id: unknown) => !validId(id) || !sourceCategories.has(id) && !dbCategoryIds.has(id)) || new Set(row.categoryIds).size !== row.categoryIds.length || !Array.isArray(row.workingHours) || row.workingHours.length !== 7 || new Set(row.workingHours.map((hour: any) => hour.dayOfWeek)).size !== 7 || !row.workingHours.every(validWorkingHour) || row.daysOff !== undefined && (!Array.isArray(row.daysOff) || row.daysOff.some((date: unknown) => !strictDate(date)) || new Set(row.daysOff).size !== row.daysOff.length)) { byEntity.specialists.skipped++; continue; }
      specialistCandidates.push(row);
    }
    candidates.specialists = specialistCandidates; byEntity.specialists.importable = specialistCandidates.length;
    const sourceSpecialists = new Set([...specialistIdsInDb, ...specialistCandidates.map((row) => row.id)]);

    const serviceRows = arrays.services;
    const serviceIdsDb = await dbIds("legacyService", serviceRows) ?? new Set<string>();
    const serviceDuplicates = unique(serviceRows, "id");
    candidates.services = [];
    for (const row of serviceRows) {
      const allowed = allowedKeys("services");
      if (!validId(row.id) || Object.keys(row).some((key) => !allowed.has(key)) || !["name", "nameFa", "nameEn"].every((key) => row[key] === undefined || safeText(row[key], 1000)) || ["price", "durationMinutes"].some((key) => row[key] != null && !Number.isSafeInteger(row[key])) || row.categoryId != null && (!validId(row.categoryId) || !sourceCategories.has(row.categoryId) && !dbCategoryIds.has(row.categoryId))) { byEntity.services.skipped++; continue; }
      if (serviceIdsDb.has(row.id) || serviceDuplicates.has(row.id)) { byEntity.services.conflicting++; continue; }
      candidates.services.push(row);
    }
    byEntity.services.importable = candidates.services.length;

    const bookingRows = arrays.bookings, duplicateBookingIds = unique(bookingRows, "id");
    const historyRows = arrays.history;
    const bookingReferenceIds = [...new Set([...bookingRows.map((row) => row.id), ...historyRows.map((row) => row.bookingId)].filter(validId))];
    const dbBookingRows = bookingReferenceIds.length ? await (this.prisma as any).booking.findMany({ where: { id: { in: bookingReferenceIds } }, select: { id: true, customerProfileId: true, categoryId: true, subCategoryId: true, serviceId: true, specialistId: true, date: true } }) : [];
    const dbBookingById = new Map<string, any>(dbBookingRows.map((row: any) => [row.id, row]));
    const bookingDbIds = new Set(dbBookingById.keys());
    candidates.bookings = [];
    for (const row of bookingRows) {
      if (!validId(row.id) || !validId(row.categoryId) || !validId(row.serviceId) || !validId(row.specialistId) || !categoryPairMatches(row.categoryId, row.subCategoryId, categoryLookup) || row.serviceId !== (row.subCategoryId ?? row.categoryId) || !sourceSpecialists.has(row.specialistId) || !strictDate(row.date) || !safeText(row.jalaliDate, 20) || !safeText(row.timeSlot, 5) || parseClock(row.timeSlot) === null || !safeText(row.customerName, 500) || !safeText(row.customerPhone, 100) || !safeText(row.status, 30) || !Number.isSafeInteger(row.totalPrice) || !Number.isSafeInteger(row.depositAmount) || !Number.isSafeInteger(row.remainingAmount) || row.totalPrice < 0 || row.depositAmount < 0 || row.remainingAmount !== row.totalPrice - row.depositAmount || !Number.isInteger(row.durationMinutes) || row.durationMinutes <= 0 || row.paymentStatus !== undefined && !["unpaid", "deposit_paid", "paid", "refunded"].includes(row.paymentStatus) || !["customerEmail", "notes"].every((key) => row[key] == null || safeText(row[key], 4000))) { byEntity.bookings.skipped++; continue; }
      if (bookingDbIds.has(row.id) || duplicateBookingIds.has(row.id)) { byEntity.bookings.conflicting++; continue; }
      candidates.bookings.push(row);
    }
    byEntity.bookings.importable = candidates.bookings.length;
    const plannedBookingById = new Map<string, any>(dbBookingById);
    for (const row of candidates.bookings) plannedBookingById.set(row.id, {
      id: row.id,
      customerProfileId: validId(row.customerId) && sourceCustomerIds.has(row.customerId) ? row.customerId : null,
      categoryId: row.categoryId, subCategoryId: row.subCategoryId ?? null, serviceId: row.serviceId,
      specialistId: row.specialistId, date: row.date,
    });

    const historyDbIds = await dbIds("customerServiceHistory", historyRows) ?? new Set<string>(), duplicateHistoryIds = unique(historyRows, "id");
    candidates.history = [];
    for (const row of historyRows) {
      if (!validId(row.id) || !sourceCustomerIds.has(row.customerId) || !categoryLookup.has(row.categoryId) || row.specialistId != null && !sourceSpecialists.has(row.specialistId) || !strictDate(row.date) || !safeText(row.jalaliDate, 20) || !safeText(row.specialistName, 500) || !safeText(row.serviceName, 500) || !Number.isSafeInteger(row.pricePaid ?? 0) || row.pricePaid < 0 || ![undefined, "completed", "in_progress"].includes(row.status) || ["beforeImage", "afterImage"].some((key) => row[key] != null && (!safeText(row[key], 2048) || row[key].startsWith("data:"))) || ["beforeMediaId", "afterMediaId"].some((key) => row[key] != null && !validId(row[key]))) { byEntity.history.skipped++; continue; }
      if (historyDbIds.has(row.id) || duplicateHistoryIds.has(row.id)) { byEntity.history.conflicting++; continue; }
      if (row.bookingId != null && !historyMatchesBooking(row, plannedBookingById.get(row.bookingId))) { byEntity.history.skipped++; continue; }
      candidates.history.push(row);
    }
    byEntity.history.importable = candidates.history.length;

    const lookbookRows = arrays.lookbook, lookbookDbIds = await dbIds("lookbookEntry", lookbookRows) ?? new Set<string>(), duplicateLookbookIds = unique(lookbookRows, "id");
    candidates.lookbook = [];
    for (const row of lookbookRows) {
      if (!validId(row.id) || !safeText(row.titleFa, 1000) || !row.titleFa.trim() || !safeText(row.titleEn ?? "", 1000) || !safeText(row.description ?? "", 20_000) || !categoryPairMatches(row.categoryId, row.subCategoryId, categoryLookup) || !["single", "beforeAfter", "video"].includes(row.mediaType) || ["image", "beforeImage", "afterImage", "videoUrl", "videoThumbnail"].some((key) => row[key] != null && (!safeText(row[key], 2048) || row[key].startsWith("data:"))) || ["imageMediaId", "beforeMediaId", "afterMediaId", "videoMediaId", "thumbnailMediaId"].some((key) => row[key] != null && !validId(row[key])) || row.createdAt != null && !strictDateTime(row.createdAt)) { byEntity.lookbook.skipped++; continue; }
      if (lookbookDbIds.has(row.id) || duplicateLookbookIds.has(row.id)) { byEntity.lookbook.conflicting++; continue; }
      candidates.lookbook.push(row);
    }
    byEntity.lookbook.importable = candidates.lookbook.length;

    const staticReadCache = new Map<string, Promise<ResolvedPublicAsset | null>>();
    const staticBudgetRejected = new Set<string>();
    const privateStaticSourcePaths = new Set<string>();
    let staticBytesPlanned = 0;
    const readStaticOnce = (path: string) => {
      const cacheKey = staticReferenceKey(path);
      let pending = staticReadCache.get(cacheKey);
      if (!pending) {
        pending = this.staticAssets.read(path).then((asset) => {
          if (!asset) return null;
          if (staticBytesPlanned + asset.byteSize > MAX_PLAN_STATIC_BYTES) { staticBudgetRejected.add(cacheKey); return null; }
          staticBytesPlanned += asset.byteSize;
          return asset;
        });
        staticReadCache.set(cacheKey, pending);
      }
      return pending;
    };
    const mediaRows = arrays.media, mediaDelegate = (this.prisma as any).mediaAsset;
    for (const row of mediaRows) if (isLocalPublicPath(row.url) && (row.isPublic === false || row.everPublic === false)) privateStaticSourcePaths.add(staticReferenceKey(row.url));
    const mediaDatabaseIds = new Set<string>();
    candidates.media = [];
    if (mediaRows.length && (!this.mediaStorage || !mediaDelegate)) byEntity.media.unsupported += mediaRows.length;
    else if (mediaRows.length) {
      // Check occupied source IDs before inspecting references so conflicts are not mislabeled as path failures.
      const existing = await mediaDelegate.findMany({ where: { id: { in: mediaRows.map((row) => row.id).filter(validId) } }, select: { id: true } });
      const occupied = new Set(existing.map((row: any) => row.id));
      for (const id of occupied) if (typeof id === "string") mediaDatabaseIds.add(id);
      const duplicateMediaIds = unique(mediaRows, "id");
      const allowed = allowedKeys("media");
      for (const row of mediaRows) {
        if (validId(row.id) && (occupied.has(row.id) || duplicateMediaIds.has(row.id))) { byEntity.media.conflicting++; continue; }
        let decoded = parseDataUrl(row.url);
        let localAsset: ResolvedPublicAsset | null = null;
        if (!decoded && isLocalPublicPath(row.url)) {
          // Explicit private flags block path-only public entity promotion and avoid reading the bytes.
          if (row.isPublic !== false && row.everPublic !== false) {
            localAsset = await readStaticOnce(row.url);
            if (localAsset && row.isPublic === true && row.everPublic === true) decoded = { bytes: localAsset.bytes, mimeType: localAsset.mimeType };
          }
        }
        if (!validId(row.id) || Object.keys(row).some((key) => !allowed.has(key)) || !safeText(row.filename || localAsset?.filename, 180) || !safeText(row.altText ?? "", 500) || row.uploadedAt != null && !strictDateTime(row.uploadedAt) || !Array.isArray(row.usedIn ?? []) || (row.usedIn ?? []).some((item: unknown) => !safeText(item, 1000)) || row.sizeLabel != null && !safeText(row.sizeLabel, 1000) || typeof row.isPublic !== "boolean" || typeof row.everPublic !== "boolean" || row.isPublic && !row.everPublic || !decoded || row.mimeType != null && decoded.mimeType !== row.mimeType || decoded.bytes.length > MAX_MEDIA_BYTES || !verifyMediaSignature(decoded.bytes, decoded.mimeType)) { byEntity.media.unsupported++; continue; }
        if (localAsset && (row.isPublic !== true || row.everPublic !== true)) { byEntity.media.unsupported++; continue; }
        candidates.media.push({ ...row, filename: row.filename || localAsset?.filename || "uploaded-asset", uploadedAt: row.uploadedAt ?? parsed.backup.metadata.exportedAt, __bytes: decoded.bytes, __mimeType: decoded.mimeType, ...(localAsset ? { __staticAsset: true, __sourcePath: row.url, __sha256: localAsset.sha256 } : {}) });
      }
    }
    byEntity.media.importable = candidates.media.length;

    const sectionRows = arrays.sections, sectionDb = (this.prisma as any).cmsSection;
    const occupiedSectionKeys = new Set<string>();
    const existingSectionIds = new Set<string>();
    const duplicateSectionKeys = unique(sectionRows, "key");
    candidates.sections = [];
    if (sectionRows.length && !sectionDb) byEntity.sections.unsupported += sectionRows.length;
    else if (sectionRows.length) {
      for (const row of await sectionDb.findMany({ where: { key: { in: sectionRows.map((row) => row.key).filter((key) => typeof key === "string") } }, select: { key: true } })) occupiedSectionKeys.add(row.key);
      const foundSectionIds = await dbIds("cmsSection", sectionRows);
      if (foundSectionIds) for (const id of foundSectionIds) existingSectionIds.add(id);
      const duplicateKeys = duplicateSectionKeys, sectionDbIds = existingSectionIds, duplicateIds = unique(sectionRows, "id");
      for (const row of sectionRows) {
        if (!validId(row.id) || !safeText(row.key, 200) || !row.key || !safeText(row.titleFa, 1000) || !row.titleFa || !safeText(row.titleEn ?? "", 1000) || !safeText(row.subtitle ?? "", 2000) || !safeText(row.description ?? "", 8000) || !["image", "video"].every((key) => row[key] == null || safeText(row[key], 2048) && !row[key].startsWith("data:")) || !["imageMediaId", "videoMediaId"].every((key) => row[key] == null || validId(row[key])) || !Number.isInteger(row.order ?? 0) || row.mode !== undefined && !["both", "cinematic", "standard"].includes(row.mode)) { byEntity.sections.skipped++; continue; }
        if (occupiedSectionKeys.has(row.key) || duplicateKeys.has(row.key) || sectionDbIds.has(row.id) || duplicateIds.has(row.id)) { byEntity.sections.conflicting++; continue; }
        candidates.sections.push(row);
      }
    }
    byEntity.sections.importable = candidates.sections.length;

    const settingsBreakdown: Record<string, { source: number; importable: number; conflicting: number; unsupported: number; skipped: number; reasonCodes: string[] }> = Object.fromEntries(["siteConfiguration", "phones", "socialLinks", "salonSettings", "holidays"].map((key) => [key, { source: 0, importable: 0, conflicting: 0, unsupported: 0, skipped: 0, reasonCodes: [] }]));
    const settingsRecordReviews: Array<{ sourceRef: string; entity: "settings"; status: "importable" | "conflicting" | "unsupported" | "skipped"; reasonCode: string; fields: string[] }> = [];
    const settingsSource = arrays.settings[0];
    if (arrays.duplicateSettingsConflict) {
      byEntity.settings.conflicting++;
      for (const component of Object.values(settingsBreakdown)) { component.source = 1; component.conflicting = 1; component.reasonCodes.push("duplicate-source-settings-disagree"); }
    } else if (settingsSource && Object.keys(settingsSource).length) {
      const configDelegate = (this.prisma as any).siteConfiguration;
      const [config, salon] = await Promise.all([
        configDelegate.findUnique({ where: { id: "site" } }),
        (this.prisma as any).salonSettings.findUnique({ where: { id: "salon" } }),
      ]);
      const siteKeys = ["brandName", "brandShort", "tagline", "statement", "city", "location", "locationShort", "whatsapp", "whatsappDisplay", "mapsQuery", "currency", "workingHoursNote", "seoTitle", "seoDescription"];
      const siteSource = Object.fromEntries(siteKeys.filter((key) => Object.hasOwn(settingsSource, key)).map((key) => [key, settingsSource[key]]));
      const siteFieldsPresent = Object.keys(siteSource).length > 0;
      const siteInvalidFields = Object.keys(siteSource).filter((key) => !safeText(siteSource[key], 10_000));
      const siteData = Object.fromEntries(siteKeys.map((key) => [key, siteSource[key] ?? (key === "currency" ? "TOMAN" : "")]));
      let createSite = false;
      const phonePropertyPresent = Object.hasOwn(settingsSource, "phones");
      const socialPropertyPresent = Object.hasOwn(settingsSource, "socialLinks");
      const holidayPropertyPresent = Object.hasOwn(settingsSource, "holidays");
      const phoneSource = Array.isArray(settingsSource.phones) ? settingsSource.phones : [];
      const socialSource = Array.isArray(settingsSource.socialLinks) ? settingsSource.socialLinks : [];
      const holidaySource = Array.isArray(settingsSource.holidays) ? settingsSource.holidays : [];
      const phoneDb = (this.prisma as any).sitePhone;
      const socialDb = (this.prisma as any).siteSocialLink;
      const [existingPhones, existingSocials] = await Promise.all([
        config && phoneDb ? phoneDb.findMany({ where: { siteConfigurationId: "site" } }) : Promise.resolve([]),
        config && socialDb ? socialDb.findMany({ where: { siteConfigurationId: "site" } }) : Promise.resolve([]),
      ]);
      const phoneList = Array.isArray(existingPhones) ? existingPhones : [];
      const socialList = Array.isArray(existingSocials) ? existingSocials : [];
      const phoneKey = settingsPhoneKey;
      const socialKey = settingsSocialKey;
      const phoneSeen = new Set<string>(), socialSeen = new Set<string>();
      const phoneCandidates: Array<{ label: string; value: string; telephone: string; whatsapp: string | null; sortOrder: number }> = [];
      const socialCandidates: Array<{ platform: string; url: string; icon: string; sortOrder: number }> = [];
      const existingPhoneKeys = new Set(phoneList.map(phoneKey));
      const existingSocialKeys = new Set(socialList.map(socialKey));
      const phoneOrderStart = Math.max(-1, ...phoneList.map((phone: any) => Number.isInteger(phone.sortOrder) ? phone.sortOrder : -1)) + 1;
      const socialOrderStart = Math.max(-1, ...socialList.map((link: any) => Number.isInteger(link.sortOrder) ? link.sortOrder : -1)) + 1;

      settingsBreakdown.siteConfiguration.source = Number(siteFieldsPresent);
      if (siteFieldsPresent && config) { settingsBreakdown.siteConfiguration.conflicting++; settingsBreakdown.siteConfiguration.reasonCodes.push("site-configuration-exists-preserved"); }
      else if (siteFieldsPresent && siteInvalidFields.length) { settingsBreakdown.siteConfiguration.unsupported++; settingsBreakdown.siteConfiguration.reasonCodes.push("invalid-site-field-types"); }
      else if (siteFieldsPresent) createSite = true;

      settingsBreakdown.phones.source = phonePropertyPresent ? (Array.isArray(settingsSource.phones) ? phoneSource.length : 1) : 0;
      if (phonePropertyPresent && !Array.isArray(settingsSource.phones)) { settingsBreakdown.phones.unsupported++; settingsBreakdown.phones.reasonCodes.push("phones-not-an-array"); }
      for (const phone of phoneSource) {
        const valid = validSettingsPhone(phone);
        if (!valid) { settingsBreakdown.phones.unsupported++; continue; }
        const key = phoneKey(phone);
        if (existingPhoneKeys.has(key) || phoneSeen.has(key)) { settingsBreakdown.phones.conflicting++; continue; }
        phoneSeen.add(key);
        phoneCandidates.push({ label: phone.label, value: phone.value, telephone: phone.tel, whatsapp: phone.wa ?? null, sortOrder: phoneOrderStart + phoneCandidates.length });
      }
      settingsBreakdown.socialLinks.source = socialPropertyPresent ? (Array.isArray(settingsSource.socialLinks) ? socialSource.length : 1) : 0;
      if (socialPropertyPresent && !Array.isArray(settingsSource.socialLinks)) { settingsBreakdown.socialLinks.unsupported++; settingsBreakdown.socialLinks.reasonCodes.push("social-links-not-an-array"); }
      for (const link of socialSource) {
        const valid = validSettingsSocialLink(link);
        if (!valid) { settingsBreakdown.socialLinks.unsupported++; continue; }
        const key = socialKey(link);
        if (existingSocialKeys.has(key) || socialSeen.has(key)) { settingsBreakdown.socialLinks.conflicting++; continue; }
        socialSeen.add(key);
        socialCandidates.push({ platform: link.platform, url: link.url, icon: link.icon, sortOrder: socialOrderStart + socialCandidates.length });
      }
      const depositPresent = ["depositGlobalEnabled", "depositGlobalType", "depositGlobalValue"].some((key) => Object.hasOwn(settingsSource, key));
      settingsBreakdown.salonSettings.source = Number(depositPresent);
      let salonCandidate: { depositGlobalEnabled: boolean; depositGlobalType: "fixed" | "percent"; depositGlobalValue: number } | null = null;
      if (depositPresent && salon) { settingsBreakdown.salonSettings.conflicting++; settingsBreakdown.salonSettings.reasonCodes.push("salon-settings-exists-preserved"); }
      else if (depositPresent && !validSettingsSalonDeposit(settingsSource)) {
        settingsBreakdown.salonSettings.unsupported++; settingsBreakdown.salonSettings.reasonCodes.push("invalid-deposit-fields");
      } else if (depositPresent) salonCandidate = { depositGlobalEnabled: settingsSource.depositGlobalEnabled ?? false, depositGlobalType: settingsSource.depositGlobalType ?? "percent", depositGlobalValue: settingsSource.depositGlobalValue ?? 0 };

      const holidayDates = holidaySource.filter(strictSettingsDate);
      settingsBreakdown.holidays.source = holidayPropertyPresent ? (Array.isArray(settingsSource.holidays) ? holidaySource.length : 1) : 0;
      settingsBreakdown.holidays.unsupported += Array.isArray(settingsSource.holidays) ? holidaySource.length - holidayDates.length : Number(holidayPropertyPresent);
      if (holidayPropertyPresent && !Array.isArray(settingsSource.holidays)) settingsBreakdown.holidays.reasonCodes.push("holidays-not-an-array");
      const uniqueHolidayDates = [...new Set(holidayDates)];
      const duplicateHolidayCount = holidayDates.length - uniqueHolidayDates.length;
      const incomingDates = uniqueHolidayDates.map(dateOnly);
      const existingHolidayRows = incomingDates.length ? await (this.prisma as any).holiday.findMany({ where: { date: { in: incomingDates } }, select: { date: true } }) : [];
      const holidayDateKey = (date: any) => date instanceof Date ? date.toISOString().slice(0, 10) : String(date).slice(0, 10);
      const existingHolidayDates = new Set(existingHolidayRows.map((row: any) => holidayDateKey(row.date)));
      const holidayCandidates = uniqueHolidayDates.filter((date) => !existingHolidayDates.has(date));
      settingsBreakdown.holidays.conflicting += uniqueHolidayDates.filter((date) => existingHolidayDates.has(date)).length + duplicateHolidayCount;
      if (duplicateHolidayCount) settingsBreakdown.holidays.reasonCodes.push("duplicate-source-holiday-date");
      if (existingHolidayDates.size) settingsBreakdown.holidays.reasonCodes.push("holiday-already-exists-preserved");

      const needsSiteParent = phoneCandidates.length > 0 || socialCandidates.length > 0;
      if (!config && !createSite && needsSiteParent) createSite = true;
      if (needsSiteParent && !config && !siteFieldsPresent) settingsBreakdown.siteConfiguration.source = 1;
      if (createSite && siteInvalidFields.length) {
        // Preserve valid independent children by creating only the empty parent row they require.
        settingsBreakdown.siteConfiguration.unsupported++;
        settingsBreakdown.siteConfiguration.reasonCodes.push("invalid-site-values-omitted");
      }
      const siteToCreate = createSite ? siteInvalidFields.length ? Object.fromEntries(siteKeys.map((key) => [key, key === "currency" ? "TOMAN" : ""])) : siteData : {};
      const parts = { createSite, site: siteToCreate, phones: phoneCandidates, socialLinks: socialCandidates, salon: salonCandidate, holidays: holidayCandidates };
      const record = (reasonCode: string, status: "importable" | "conflicting" | "unsupported" | "skipped", fields: string[] = []) => settingsRecordReviews.push({ sourceRef: `settings-part-${String(settingsRecordReviews.length + 1).padStart(4, "0")}`, entity: "settings", status, reasonCode, fields });
      for (const field of siteInvalidFields) record("invalid-site-field", "unsupported", [field]);
      const reviewPhoneSeen = new Set<string>();
      const reviewSocialSeen = new Set<string>();
      for (const phone of phoneSource) {
        const valid = isObject(phone) && safeText(phone.label, 500) && safeText(phone.value, 500) && safeText(phone.tel, 500) && (phone.wa === undefined || safeText(phone.wa, 500)) && Object.keys(phone).every((key) => ["label", "value", "tel", "wa"].includes(key));
        const fields = isObject(phone) ? Object.keys(phone).filter((key) => !["label", "value", "tel", "wa"].includes(key) || !safeText(phone[key], 500)) : ["phones"];
        if (!valid) record("invalid-phone-fields", "unsupported", fields.length ? fields : ["phones"]);
        else { const key = phoneKey(phone); record(existingPhoneKeys.has(key) || reviewPhoneSeen.has(key) ? "phone-already-exists-or-duplicates" : "phone-will-insert", existingPhoneKeys.has(key) || reviewPhoneSeen.has(key) ? "conflicting" : "importable"); reviewPhoneSeen.add(key); }
      }
      for (const link of socialSource) {
        const valid = isObject(link) && safeText(link.platform, 200) && safeText(link.url, 2048) && safeText(link.icon, 200) && Object.keys(link).every((key) => ["platform", "url", "icon"].includes(key));
        const fields = isObject(link) ? Object.keys(link).filter((key) => !["platform", "url", "icon"].includes(key) || !safeText(link[key], key === "url" ? 2048 : 200)) : ["socialLinks"];
        if (!valid) record("invalid-social-link-fields", "unsupported", fields.length ? fields : ["socialLinks"]);
        else { const key = socialKey(link); record(existingSocialKeys.has(key) || reviewSocialSeen.has(key) ? "social-link-already-exists-or-duplicates" : "social-link-will-insert", existingSocialKeys.has(key) || reviewSocialSeen.has(key) ? "conflicting" : "importable"); reviewSocialSeen.add(key); }
      }
      if (config && siteFieldsPresent) record("site-configuration-exists-preserved", "conflicting");
      else if (createSite && siteFieldsPresent && siteInvalidFields.length === 0) record("site-configuration-will-insert", "importable");
      if (depositPresent && salon) record("salon-settings-exists-preserved", "conflicting");
      else if (depositPresent && !salonCandidate) record("invalid-deposit-fields", "unsupported", ["depositGlobalEnabled", "depositGlobalType", "depositGlobalValue"]);
      else if (salonCandidate) record("salon-settings-will-insert", "importable");
      const reviewHolidaySeen = new Set<string>();
      for (const date of holidayDates) {
        if (reviewHolidaySeen.has(date)) record("duplicate-source-holiday-date", "conflicting", ["holidays"]);
        else if (existingHolidayDates.has(date)) record("holiday-already-exists-preserved", "conflicting", ["holidays"]);
        else record("holiday-will-insert", "importable");
        reviewHolidaySeen.add(date);
      }
      if (holidayPropertyPresent && !Array.isArray(settingsSource.holidays)) record("holidays-not-an-array", "unsupported", ["holidays"]);
      for (const date of Array.isArray(settingsSource.holidays) ? settingsSource.holidays : []) if (!strictSettingsDate(date)) record("invalid-holiday-date", "unsupported", ["holidays"]);
      if (phonePropertyPresent && !Array.isArray(settingsSource.phones)) record("phones-not-an-array", "unsupported", ["phones"]);
      if (socialPropertyPresent && !Array.isArray(settingsSource.socialLinks)) record("social-links-not-an-array", "unsupported", ["socialLinks"]);
      settingsBreakdown.siteConfiguration.importable = Number(createSite && (siteFieldsPresent || needsSiteParent));
      settingsBreakdown.phones.importable = phoneCandidates.length;
      settingsBreakdown.socialLinks.importable = socialCandidates.length;
      settingsBreakdown.salonSettings.importable = Number(Boolean(salonCandidate));
      settingsBreakdown.holidays.importable = holidayCandidates.length;
      const settingsImportable = settingsBreakdown.siteConfiguration.importable + settingsBreakdown.phones.importable + settingsBreakdown.socialLinks.importable + settingsBreakdown.salonSettings.importable + settingsBreakdown.holidays.importable;
      byEntity.settings.conflicting += Object.values(settingsBreakdown).reduce((sum, item) => sum + item.conflicting, 0);
      byEntity.settings.unsupported += Object.values(settingsBreakdown).reduce((sum, item) => sum + item.unsupported, 0);
      if (settingsImportable > 0) { candidates.settings = [{ __parts: parts } as unknown as Row]; byEntity.settings.importable = settingsImportable; }
    }

    if (arrays.hero.length) {
      const hero = arrays.hero[0];
      const existing = await (this.prisma as any).cmsHero.findUnique({ where: { id: "hero" } });
      if (existing) byEntity.hero.conflicting++;
      else if (!isValidHero(hero)) byEntity.hero.unsupported++;
      else { candidates.hero = [hero]; byEntity.hero.importable = 1; }
    }

    const notificationRows = arrays.notifications, notificationDbIds = await dbIds("customerNotification", notificationRows) ?? new Set<string>(), duplicateNotificationIds = unique(notificationRows, "id");
    candidates.notifications = [];
    for (const row of notificationRows) {
      if (!validId(row.id) || !sourceCustomerIds.has(row.customerId) || !safeText(row.title, 2000) || !safeText(row.message, 4000) || !strictDateTime(row.createdAt) || typeof row.read !== "boolean" || row.type !== undefined && !["booking", "system", "promotion"].includes(row.type)) { byEntity.notifications.skipped++; continue; }
      if (notificationDbIds.has(row.id) || duplicateNotificationIds.has(row.id)) { byEntity.notifications.conflicting++; continue; }
      candidates.notifications.push(row);
    }
    byEntity.notifications.importable = candidates.notifications.length;

    const auditRows = arrays.audit, auditDbIds = await dbIds("activityLog", auditRows) ?? new Set<string>(), duplicateAuditIds = unique(auditRows, "id");
    candidates.audit = [];
    for (const row of auditRows) {
      if (!validId(row.id) || !safeText(row.action, 200) || !safeText(row.entity, 200) || !safeText(row.entityId, 2000) || !safeText(row.detail ?? "", 20_000) || row.timestamp != null && !strictDateTime(row.timestamp) || row.userId != null && !safeText(row.userId, 200)) { byEntity.audit.skipped++; continue; }
      if (auditDbIds.has(row.id) || duplicateAuditIds.has(row.id)) { byEntity.audit.conflicting++; continue; }
      candidates.audit.push(row);
    }
    byEntity.audit.importable = candidates.audit.length;

    // Resolve only static public files that are referenced by public-facing entities. No fetch/network path exists here.
    const descriptors = [
      ["history", "beforeImage", "beforeMediaId", "private"], ["history", "afterImage", "afterMediaId", "private"],
      ["lookbook", "image", "imageMediaId", "public"], ["lookbook", "beforeImage", "beforeMediaId", "public"], ["lookbook", "afterImage", "afterMediaId", "public"], ["lookbook", "videoUrl", "videoMediaId", "public"], ["lookbook", "videoThumbnail", "thumbnailMediaId", "public"],
      ["sections", "image", "imageMediaId", "public"], ["sections", "video", "videoMediaId", "public"], ["hero", "image", "imageMediaId", "public"], ["hero", "video", "videoMediaId", "public"],
    ] as const;
    const entityRows: Array<{ entity: "history" | "lookbook" | "sections" | "hero"; row: Row }> = [];
    for (const entity of ["history", "lookbook", "sections", "hero"] as const) for (const row of candidates[entity] ?? []) entityRows.push({ entity, row });
    const importedMedia = new Map<string, Row>((candidates.media ?? []).map((row) => [row.id, row]));
    const localSourceMedia = new Map<string, Row>();
    for (const row of candidates.media ?? []) if (typeof row.__sourcePath === "string") localSourceMedia.set(staticReferenceKey(row.__sourcePath), row);
    const generatedStatic = new Map<string, Row>();
    const staticExistingCandidates: Row[] = [];
    const failedRows = new Map<string, Set<Row>>();
    const staticFailureReasons = new Map<Row, string>();
    for (const { entity, row } of entityRows) {
      let failed = false;
      let failureReason = "media-reference-or-policy-invalid";
      for (const [kind, urlKey, idKey, visibility] of descriptors) if (kind === entity) {
        const url = row[urlKey];
        const pathId = mediaIdFromStoredPath(url);
        let id = row[idKey] ?? pathId;
        if (row[idKey] != null && !validId(row[idKey]) || pathId && row[idKey] != null && pathId !== row[idKey]) { failureReason = "invalid-or-mismatched-media-id"; failed = true; break; }
        if (url != null && url !== "" && isLocalPublicPath(url)) {
          // A public-directory file is intrinsically public. It can only serve Lookbook/CMS/Hero, never private history.
          if (visibility !== "public") { failureReason = "public-static-file-not-private-history-media"; failed = true; break; }
          const staticPathKey = staticReferenceKey(url);
          if (privateStaticSourcePaths.has(staticPathKey)) { failureReason = "static-source-media-explicitly-private"; failed = true; break; }
          const asset = await readStaticOnce(url);
          if (!asset) { failureReason = staticBudgetRejected.has(staticPathKey) ? "static-plan-total-byte-budget-exceeded" : "public-file-missing-invalid-or-too-large"; failed = true; break; }
          if (!publicAssetKindMatches(urlKey, asset.mimeType)) { failureReason = "file-signature-does-not-match-media-field"; failed = true; break; }
          if (!this.mediaStorage || !mediaDelegate) { failureReason = "persistent-media-storage-unavailable"; failed = true; break; }
          const sourceMedia = localSourceMedia.get(staticPathKey);
          const expectedId = sourceMedia?.id ?? staticMediaId(staticPathKey, asset.sha256);
          if (id && id !== expectedId) { failureReason = "static-file-media-id-mismatch"; failed = true; break; }
          id = expectedId;
          const explicitImported = importedMedia.get(id);
          if (explicitImported) {
            const explicitBytes = explicitImported.__bytes as Buffer | undefined;
            const explicitSha = typeof explicitImported.__sha256 === "string" ? explicitImported.__sha256 : explicitBytes ? createHash("sha256").update(explicitBytes).digest("hex") : null;
            if (explicitSha !== asset.sha256 || explicitImported.__mimeType !== asset.mimeType || explicitImported.isPublic !== true || explicitImported.everPublic !== true) { failureReason = "static-file-source-media-content-or-policy-mismatch"; failed = true; break; }
          }
          row[idKey] = id;
          row[urlKey] = null;
          if (!importedMedia.has(id)) {
            const generated = generatedStatic.get(id);
            if (generated) {
              if (generated.__sha256 !== asset.sha256 || generated.__mimeType !== asset.mimeType) { failureReason = "static-file-source-media-content-mismatch"; failed = true; break; }
            } else if (sourceMedia) {
              if (sourceMedia.__sha256 !== asset.sha256 || sourceMedia.__mimeType !== asset.mimeType || sourceMedia.isPublic !== true || sourceMedia.everPublic !== true) { failureReason = "static-file-source-media-content-or-policy-mismatch"; failed = true; break; }
              generatedStatic.set(id, sourceMedia);
            } else {
              const generatedRow: Row = { id, filename: asset.filename, altText: "", mimeType: asset.mimeType, uploadedAt: parsed.backup.metadata.exportedAt, usedIn: [], isPublic: true, everPublic: true, __bytes: asset.bytes, __mimeType: asset.mimeType, __sha256: asset.sha256, __sourcePath: staticPathKey, __staticAsset: true };
              generatedStatic.set(id, generatedRow);
              staticExistingCandidates.push(generatedRow);
            }
          }
        } else if (url != null && url !== "") {
          // URL-only/external values are never fetched; only an exact existing/imported media ID may replace them.
          const exactApiId = mediaIdFromStoredPath(url);
          if (!exactApiId || id !== exactApiId) { failureReason = /^https?:\/\//i.test(url) || url.startsWith("//") ? "external-url-not-fetched" : assetErrorCode(url); failed = true; break; }
          id = exactApiId;
          row[urlKey] = null;
        }
        if (!id) continue;
        const asset = importedMedia.get(id) ?? generatedStatic.get(id);
        const existing = asset ?? null;
        if (visibility === "public") {
          if (existing ? existing.isPublic !== true || existing.everPublic !== true : false) { failureReason = "media-not-explicitly-public-and-ever-public"; failed = true; break; }
        } else if (existing ? existing.isPublic !== false || existing.everPublic !== false : true) { failureReason = "private-media-not-explicitly-private-or-missing"; failed = true; break; }
        row[idKey] = id;
        row[urlKey] = null;
      }
      if (failed) {
        staticFailureReasons.set(row, failureReason);
        if (!failedRows.has(entity)) failedRows.set(entity, new Set());
        failedRows.get(entity)!.add(row);
      }
    }
    if (staticExistingCandidates.length && mediaDelegate) {
      const found = await mediaDelegate.findMany({ where: { id: { in: staticExistingCandidates.map((row) => row.id) } }, select: { id: true, sha256: true, byteSize: true, mimeType: true, isPublic: true, everPublic: true } });
      const known = new Map<string, any>(found.map((row: any) => [row.id as string, row]));
      for (const row of staticExistingCandidates) {
        const existing = known.get(row.id);
        if (existing) {
          if (existing.sha256 !== row.__sha256 || existing.byteSize !== row.__bytes.length || existing.mimeType !== row.__mimeType || existing.isPublic !== true || existing.everPublic !== true) {
            for (const { entity, row: sourceRow } of entityRows) if (descriptors.some(([kind, , idKey]) => kind === entity && sourceRow[idKey] === row.id)) {
              staticFailureReasons.set(sourceRow, "existing-static-media-id-has-different-bytes-or-policy");
              if (!failedRows.has(entity)) failedRows.set(entity, new Set());
              failedRows.get(entity)!.add(sourceRow);
            }
          } else generatedStatic.delete(row.id); // exact content/policy match; reuse without rewriting it.
        } else generatedStatic.set(row.id, row);
      }
    }
    for (const [entity, failed] of failedRows) {
      candidates[entity] = (candidates[entity] ?? []).filter((row) => !failed.has(row));
      byEntity[entity as Entity].importable = Math.max(0, byEntity[entity as Entity].importable - failed.size);
      byEntity[entity as Entity].unsupported += failed.size;
    }
    const survivingPublicReferences = new Set<string>();
    for (const entity of ["lookbook", "sections", "hero"] as const) for (const row of candidates[entity] ?? []) for (const [kind, , idKey] of descriptors) if (kind === entity && validId(row[idKey])) survivingPublicReferences.add(row[idKey]);
    for (const [id, row] of generatedStatic) if (!importedMedia.has(id) && survivingPublicReferences.has(id)) { candidates.media.push(row); importedMedia.set(id, row); }
    byEntity.media.importable = candidates.media.length;

    const referenced = new Set<string>();
    for (const { entity, row } of entityRows) if (!failedRows.get(entity)?.has(row)) for (const [kind, , idKey] of descriptors) if (kind === entity && validId(row[idKey])) referenced.add(row[idKey]);
    const existingMedia = new Map<string, any>();
    if (referenced.size && mediaDelegate) for (const row of await mediaDelegate.findMany({ where: { id: { in: [...referenced] } }, select: { id: true, isPublic: true, everPublic: true } })) existingMedia.set(row.id, row);
    for (const entity of ["history", "lookbook", "sections", "hero"] as const) {
      const rows = candidates[entity] ?? []; const kept: Row[] = [];
      for (const row of rows) {
        let supported = true;
        for (const [kind, , idKey, visibility] of descriptors) if (kind === entity) {
          const id = row[idKey]; if (!id) continue;
          const asset = importedMedia.get(id) ?? existingMedia.get(id);
          if (!asset || visibility === "public" ? !asset || asset.isPublic !== true || asset.everPublic !== true : !asset || asset.isPublic !== false || asset.everPublic !== false) { supported = false; break; }
        }
        if (supported) kept.push(row);
        else { byEntity[entity].importable = Math.max(0, byEntity[entity].importable - 1); byEntity[entity].unsupported++; }
      }
      candidates[entity] = kept;
    }
    const reviewRecords: Array<{ sourceRef: string; entity: Entity; status: "importable" | "conflicting" | "unsupported" | "skipped"; reasonCode: string; fields: string[] }> = [...settingsRecordReviews];
    for (const entity of entityKeys) {
      const sourceRows = reviewSourceRows[entity];
      const candidatesForEntity = candidates[entity] ?? [];
      const candidateIds = new Set(candidatesForEntity.map((row) => row.id).filter((id): id is string => typeof id === "string"));
      const duplicateIds = unique(sourceRows, "id");
      for (const [index, row] of sourceRows.entries()) {
        const sourceRef = `${entity}-${String(index + 1).padStart(4, "0")}`;
        if (entity === "settings") {
          const components = Object.entries(settingsBreakdown).filter(([, detail]) => detail.source > 0);
          const reasonCodes = [...new Set(components.flatMap(([, detail]) => detail.reasonCodes))];
          const importableParts = components.reduce((sum, [, detail]) => sum + detail.importable, 0);
          const rejectedParts = components.reduce((sum, [, detail]) => sum + detail.conflicting + detail.unsupported + detail.skipped, 0);
          const unknownSettingFields = Object.keys(row).filter((field) => !allowedKeys("settings").has(field)).map((field) => /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(field) ? field : "unknown-field");
          reviewRecords.push({ sourceRef, entity, status: importableParts ? "importable" : rejectedParts ? (components.some(([, detail]) => detail.conflicting > 0) ? "conflicting" : "unsupported") : "skipped", reasonCode: unknownSettingFields.length ? "unknown-settings-fields-discarded" : reasonCodes[0] ?? (importableParts ? "independent-settings-components-planned" : "no-settings-components"), fields: unknownSettingFields });
          continue;
        }
        if (entity === "customers") {
          const classification = customerReviewByIndex.get(index);
          reviewRecords.push({
            sourceRef, entity,
            status: classification?.status ?? "unsupported",
            reasonCode: classification?.reasonCode ?? "customer-classification-internal-error",
            fields: classification?.fields ?? [],
          });
          continue;
        }
        if (typeof row.id === "string" && candidateIds.has(row.id)) {
          reviewRecords.push({ sourceRef, entity, status: "importable", reasonCode: "validated-insert-only", fields: [] });
          continue;
        }
        const unknownFields = Object.keys(row).filter((field) => !allowedKeys(entity).has(field)).map((field) => /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(field) ? field : "unknown-field");
        let status: "conflicting" | "unsupported" | "skipped" = "skipped";
        let reasonCode = "record-validation-or-relation-failed";
        let fields: string[] = [];
        if (entity === "categories" && validId(row.id) && dbCategoryIds.has(row.id) || entity === "specialists" && validId(row.id) && specialistIdsInDb.has(row.id) || entity === "lookbook" && validId(row.id) && lookbookDbIds.has(row.id)) {
          status = "conflicting"; reasonCode = "existing-id-preserved";
        } else if (entity === "sections" && (validId(row.id) && existingSectionIds.has(row.id) || typeof row.key === "string" && occupiedSectionKeys.has(row.key))) {
          status = "conflicting"; reasonCode = "existing-cms-section-preserved"; fields = ["id", "key"].filter((field) => Object.hasOwn(row, field));
        } else if (duplicateIds.has(row.id)) { status = "conflicting"; reasonCode = "duplicate-source-id"; }
        else if (entity === "sections" && typeof row.key === "string" && duplicateSectionKeys.has(row.key)) { status = "conflicting"; reasonCode = "duplicate-source-cms-section-key"; fields = ["key"]; }
        else if (entity === "categories" && typeof row.slug === "string" && dbCategorySlugs.has(row.slug)) { status = "conflicting"; reasonCode = "existing-slug-preserved"; fields = ["slug"]; }
        else if (staticFailureReasons.has(row)) { status = "unsupported"; reasonCode = staticFailureReasons.get(row)!; fields = ["image", "beforeImage", "afterImage", "videoUrl", "videoThumbnail", "video", "imageMediaId", "beforeMediaId", "afterMediaId", "videoMediaId", "thumbnailMediaId"].filter((field) => Object.hasOwn(row, field)); }
        else if (unknownFields.length) {
          status = "unsupported"; reasonCode = "unknown-fields-not-imported";
          const required = entity === "categories" ? ["id", "slug", "nameFa", "nameEn"] : entity === "specialists" ? ["id", "name", "role", "bio", "image", "categoryIds", "workingHours"] : [];
          const missing = required.filter((field) => row[field] == null || typeof row[field] === "string" && !row[field].trim());
          fields = [...new Set([...unknownFields, ...missing])];
        }
        else if (entity === "media") {
          const mediaFields = ["url", "mimeType", "filename", "altText", "isPublic", "everPublic"];
          fields = mediaFields.filter((field) => Object.hasOwn(row, field));
          if (validId(row.id) && (mediaDatabaseIds.has(row.id) || duplicateIds.has(row.id))) { status = "conflicting"; reasonCode = "existing-or-duplicate-media-id-preserved"; fields = ["id"]; }
          else if (Object.keys(row).some((field) => !allowedKeys("media").has(field))) { status = "unsupported"; reasonCode = "unknown-media-fields-not-imported"; fields = Object.keys(row).filter((field) => !allowedKeys("media").has(field)); }
          else if (row.url == null || row.url === "") { status = "unsupported"; reasonCode = "media-bytes-missing"; fields = ["url"]; }
          else if (typeof row.url === "string" && (/^https?:\/\//i.test(row.url) || row.url.startsWith("//"))) { status = "unsupported"; reasonCode = "external-url-not-fetched"; fields = ["url"]; }
          else if (typeof row.isPublic !== "boolean" || typeof row.everPublic !== "boolean") { status = "unsupported"; reasonCode = "media-visibility-not-explicit"; fields = ["isPublic", "everPublic"]; }
          else if (row.isPublic && !row.everPublic) { status = "unsupported"; reasonCode = "public-media-must-be-ever-public"; fields = ["isPublic", "everPublic"]; }
          else if (isLocalPublicPath(row.url) && (row.isPublic === false || row.everPublic === false)) { status = "unsupported"; reasonCode = "static-source-media-explicitly-private"; fields = ["url", "isPublic", "everPublic"]; }
          else if (isLocalPublicPath(row.url)) { status = "unsupported"; reasonCode = staticBudgetRejected.has(staticReferenceKey(row.url)) ? "static-plan-total-byte-budget-exceeded" : "public-static-media-not-resolved-or-incompatible"; fields = ["url"]; }
          else if (typeof row.url === "string" && row.url.startsWith("data:")) {
            const decoded = parseDataUrl(row.url);
            if (!decoded) { status = "unsupported"; reasonCode = "data-url-malformed-or-mime-signature-invalid"; fields = ["url"]; }
            else if (decoded.bytes.length > MAX_MEDIA_BYTES) { status = "unsupported"; reasonCode = "media-size-limit-exceeded"; fields = ["url"]; }
            else if (row.mimeType != null && row.mimeType !== decoded.mimeType) { status = "unsupported"; reasonCode = "declared-mime-does-not-match-bytes"; fields = ["mimeType"]; }
            else { status = "unsupported"; reasonCode = "media-reference-or-record-validation-failed"; fields = fields.length ? fields : ["id"]; }
          } else { status = "unsupported"; reasonCode = "unsupported-media-reference-format"; fields = ["url"]; }
        }
        else if (entity === "categories") {
          fields = ["id", "slug", "nameFa", "nameEn"].filter((field) => !row[field]);
          if (!safeBundledImage(row.image)) { status = "unsupported"; reasonCode = assetErrorCode(row.image); fields = ["image"]; }
          else if (fields.length) reasonCode = "required-category-fields-incomplete";
          else if (row.parentId != null && (!validId(row.parentId) || categoryLookup.get(row.parentId)?.parentId !== null)) { reasonCode = "category-parentage-invalid"; fields = ["parentId"]; }
          else reasonCode = "category-validation-failed";
        } else if (entity === "specialists") {
          fields = ["name", "role", "bio", "image", "categoryIds", "workingHours"].filter((field) => row[field] == null || field === "workingHours" && (!Array.isArray(row[field]) || row[field].length !== 7) || field === "categoryIds" && !Array.isArray(row[field]));
          if (!safeBundledImage(row.image)) { status = "unsupported"; reasonCode = assetErrorCode(row.image); fields = ["image"]; }
          else if (fields.length) reasonCode = "required-specialist-fields-incomplete";
          else if ((row.categoryIds as string[]).some((id) => !categoryLookup.has(id))) { reasonCode = "specialist-category-reference-unresolved"; fields = ["categoryIds"]; }
          else if (!Array.isArray(row.workingHours) || row.workingHours.length !== 7 || !row.workingHours.every(validWorkingHour)) { reasonCode = "specialist-schedule-invalid"; fields = ["workingHours"]; }
          else reasonCode = "specialist-validation-failed";
        } else if (["lookbook", "sections", "hero", "history"].includes(entity)) {
          const assetFields = ["image", "beforeImage", "afterImage", "videoUrl", "videoThumbnail", "video", "beforeMediaId", "afterMediaId", "imageMediaId", "videoMediaId", "thumbnailMediaId"];
          const candidateField = assetFields.find((field) => typeof row[field] === "string" && row[field] !== "");
          if (entity === "lookbook" && !categoryPairMatches(row.categoryId, row.subCategoryId, categoryLookup)) { status = "skipped"; reasonCode = "category-parentage-invalid"; fields = ["categoryId", "subCategoryId"]; }
          else if (entity === "sections" && !Number.isInteger(row.order ?? 0)) { status = "skipped"; reasonCode = "invalid-cms-section-order"; fields = ["order"]; }
          else if (entity === "history" && ["beforeImage", "afterImage"].some((field) => isLocalPublicPath(row[field]))) { status = "unsupported"; reasonCode = "public-static-file-not-private-history-media"; fields = ["beforeImage", "afterImage"].filter((field) => isLocalPublicPath(row[field])); }
          else if (candidateField && typeof row[candidateField] === "string" && (/^https?:\/\//i.test(row[candidateField]) || row[candidateField].startsWith("//"))) { status = "unsupported"; reasonCode = "external-url-not-fetched"; fields = [candidateField]; }
          else if (candidateField && ["beforeMediaId", "afterMediaId"].includes(candidateField) || candidateField && ["imageMediaId", "videoMediaId", "thumbnailMediaId"].includes(candidateField)) { status = "unsupported"; reasonCode = "media-visibility-policy-mismatch-or-missing"; fields = [candidateField]; }
          else if (candidateField && entity === "history" && isLocalPublicPath(row[candidateField])) { status = "unsupported"; reasonCode = "public-static-file-not-private-history-media"; fields = [candidateField]; }
          else if (candidateField && isLocalPublicPath(row[candidateField])) { status = "unsupported"; reasonCode = staticBudgetRejected.has(row[candidateField]) ? "static-plan-total-byte-budget-exceeded" : assetErrorCode(row[candidateField]); fields = [candidateField]; }
          else { status = "unsupported"; reasonCode = entity === "history" ? "history-relationship-or-private-media-unverified" : "media-reference-or-entity-fields-unverified"; fields = candidateField ? [candidateField] : []; }
        } else if (entity === "bookings") {
          if (!categoryPairMatches(row.categoryId, row.subCategoryId, categoryLookup)) { reasonCode = "booking-category-parentage-invalid"; fields = ["categoryId", "subCategoryId"]; }
          else if (row.serviceId !== (row.subCategoryId ?? row.categoryId)) { reasonCode = "booking-service-does-not-match-category"; fields = ["serviceId", "categoryId", "subCategoryId"]; }
          else if (!sourceSpecialists.has(row.specialistId)) { reasonCode = "booking-specialist-reference-unresolved"; fields = ["specialistId"]; }
          else if (!strictDate(row.date)) { reasonCode = "booking-date-invalid"; fields = ["date"]; }
          else reasonCode = "booking-field-validation-failed";
        }
        reviewRecords.push({ sourceRef, entity, status, reasonCode, fields });
      }
    }
    const recordLimit = 2000;
    const review = {
      insertOnly: true, existingRowsOverwritten: 0, rowsDeleted: 0, guestBookingIdentityInference: false,
      passwordFieldsImported: false, authenticatedCustomerCredentialCreated: candidates.customers.some((row) => typeof row.password === "string"),
      credentialPolicy: "Eligible customer passwords are converted to the login-compatible salted scrypt hash during Commit; plaintext is never persisted or returned.",
      supportedEntityGroups: entityKeys.filter((entity) => byEntity[entity].importable > 0),
      unsupportedReason: "فقط داده‌های نگاشت‌شده با شناسه دقیق و رسانهٔ دارای بایت و سیاست قابل‌تأیید منتقل می‌شوند؛ موارد دیگر در شمارندهٔ پشتیبانی‌نشده باقی می‌مانند.",
      records: reviewRecords.slice(0, recordLimit), recordReviewOmitted: Math.max(0, reviewRecords.length - recordLimit),
      settings: settingsBreakdown,
    };
    const totals = safeTotals(byEntity);
    const plannedAt = this.now().getTime();
    for (const [key, existingPlan] of this.plans) if (existingPlan.expiresAt <= plannedAt) this.plans.delete(key);
    while (this.plans.size >= 20) this.plans.delete(this.plans.keys().next().value as string);
    const expiry = plannedAt + PLAN_TTL_MS;
    const fingerprintRecords = reviewRecords.map(({ sourceRef, entity, status, reasonCode, fields }) => ({
      sourceRef, entity, status, reasonCode,
      fields: [...new Set(fields.map((field) => allowedKeys(entity).has(field) ? field : "unknown-field"))].sort(),
    })).sort((a, b) => `${a.entity}:${a.sourceRef}`.localeCompare(`${b.entity}:${b.sourceRef}`));
    const candidateReferences = Object.fromEntries(Object.entries(candidates).map(([entity, rows]) => [entity, rows.map((row) => createHash("sha256").update(String(row.id)).digest("hex")).sort()]));
    const fingerprint = createHash("sha256").update(canonicalJson({ policyVersion: PHASE1_PLAN_FINGERPRINT_VERSION, byEntity, totals, candidateReferences, records: fingerprintRecords, settings: settingsBreakdown })).digest("hex");
    const noOpAccountingComplete = noOpReviewAccountingComplete(byEntity, reviewRecords, settingsBreakdown);
    const token = this.issueToken(parsed.backupSha256, adminId, expiry, fingerprint);
    const internal: PlanInternal = { backupSha256: parsed.backupSha256, adminId, expiresAt: expiry, token, fingerprint, candidates, byEntity, exportedAt: parsed.backup.metadata.exportedAt, noOpAccountingComplete, reviewRecordOmitted: Math.max(0, reviewRecords.length - recordLimit) };
    this.plans.set(token, internal);
    const plan: any = { backupSha256: parsed.backupSha256, exportedAt: internal.exportedAt, byEntity, counts: byEntity, totals, planToken: token, expiresAt: new Date(expiry).toISOString(), alreadyImported: false,
      phase1AlreadyCommitted: Boolean(prior), noOpEligible: totals.importable === 0 && totals.skipped === 0 && internal.noOpAccountingComplete && internal.reviewRecordOmitted === 0,
      existingResult: priorNoopCanBeReattested ? { ...priorResult, phase1NoopAttestation: undefined } : undefined, review };
    return plan;
  }

  private async lockImportRows(tx: PrismaClientLike, table: "ServiceCategory" | "Specialist" | "CustomerProfile" | "Booking", ids: string[]) {
    const values = [...new Set(ids.filter(validId))].sort();
    if (!values.length) return;
    if (table === "ServiceCategory") await tx.$queryRaw`SELECT "id" FROM "ServiceCategory" WHERE "id" = ANY(${values}::text[]) FOR UPDATE`;
    else if (table === "Specialist") await tx.$queryRaw`SELECT "id" FROM "Specialist" WHERE "id" = ANY(${values}::text[]) FOR UPDATE`;
    else if (table === "CustomerProfile") await tx.$queryRaw`SELECT "id" FROM "CustomerProfile" WHERE "id" = ANY(${values}::text[]) FOR UPDATE`;
    else await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ANY(${values}::text[]) FOR UPDATE`;
  }

  private async validateCommitSettings(tx: PrismaClientLike, rows: Record<string, Row[]>) {
    const parts = rows.settings?.[0]?.__parts;
    if (!parts) return;
    await tx.$queryRaw`SELECT "id" FROM "SiteConfiguration" WHERE "id" = 'site' FOR UPDATE`;
    await tx.$queryRaw`SELECT "id" FROM "SalonSettings" WHERE "id" = 'salon' FOR UPDATE`;
    if (parts.createSite && await tx.siteConfiguration.findUnique({ where: { id: "site" } })) throw apiError("IMPORT_RELATION_CHANGED", "SiteConfiguration پیش از ثبت ایجاد شده و حفظ شد.");
    if (parts.salon && await tx.salonSettings.findUnique({ where: { id: "salon" } })) throw apiError("IMPORT_RELATION_CHANGED", "SalonSettings پیش از ثبت ایجاد شده و حفظ شد.");
    const [phones, socials] = await Promise.all([
      tx.sitePhone.findMany({ where: { siteConfigurationId: "site" } }),
      tx.siteSocialLink.findMany({ where: { siteConfigurationId: "site" } }),
    ]);
    const phoneKey = settingsPhoneKey;
    const socialKey = settingsSocialKey;
    const phoneExisting = new Set(phones.map(phoneKey));
    const socialExisting = new Set(socials.map(socialKey));
    if (parts.phones.some((row: any) => phoneExisting.has(phoneKey(row))) || parts.socialLinks.some((row: any) => socialExisting.has(socialKey(row)))) throw apiError("IMPORT_RELATION_CHANGED", "تلفن یا شبکه اجتماعی پیش از ثبت اضافه شده و حفظ شد.");
    const holidays = parts.holidays.map(dateOnly);
    if (holidays.length) {
      await tx.$queryRaw`SELECT "date" FROM "Holiday" WHERE "date" = ANY(${holidays}::date[]) FOR UPDATE`;
      const existing = await tx.holiday.findMany({ where: { date: { in: holidays } }, select: { date: true } });
      if (existing.length) throw apiError("IMPORT_RELATION_CHANGED", "تعطیلی پیش از ثبت اضافه شده و حفظ شد.");
    }
  }

  private async validateCommitRelationships(tx: PrismaClientLike, rows: Record<string, Row[]>) {
    const categoryRows = rows.categories ?? [];
    const bookingRows = rows.bookings ?? [];
    const historyRows = rows.history ?? [];
    const lookbookRows = rows.lookbook ?? [];
    const customerRows = rows.customers ?? [];
    const specialistRows = rows.specialists ?? [];
    const categoryIds = [...new Set([
      ...categoryRows.flatMap((row) => [row.id, row.parentId]),
      ...bookingRows.flatMap((row) => [row.categoryId, row.subCategoryId, row.serviceId]),
      ...historyRows.map((row) => row.categoryId),
      ...lookbookRows.flatMap((row) => [row.categoryId, row.subCategoryId]),
      ...(rows.services ?? []).map((row) => row.categoryId),
    ].filter(validId))];
    const specialistIds = [...new Set([...specialistRows.map((row) => row.id), ...bookingRows.map((row) => row.specialistId), ...historyRows.map((row) => row.specialistId)].filter(validId))];
    const customerIds = [...new Set([...customerRows.map((row) => row.id), ...bookingRows.map((row) => row.customerId), ...historyRows.map((row) => row.customerId), ...(rows.notifications ?? []).map((row) => row.customerId)].filter(validId))];
    const existingBookingIds = [...new Set([...bookingRows.map((row) => row.id), ...historyRows.map((row) => row.bookingId)].filter(validId))];
    await this.lockImportRows(tx, "ServiceCategory", categoryIds);
    await this.lockImportRows(tx, "Specialist", specialistIds);
    await this.lockImportRows(tx, "CustomerProfile", customerIds);
    await this.lockImportRows(tx, "Booking", existingBookingIds);

    const [dbCategories, dbSpecialists, dbCustomers, dbBookings] = await Promise.all([
      categoryIds.length ? tx.serviceCategory.findMany({ where: { id: { in: categoryIds } }, select: { id: true, parentId: true } }) : [],
      specialistIds.length ? tx.specialist.findMany({ where: { id: { in: specialistIds } }, select: { id: true } }) : [],
      customerIds.length ? tx.customerProfile.findMany({ where: { id: { in: customerIds } }, select: { id: true } }) : [],
      existingBookingIds.length ? tx.booking.findMany({ where: { id: { in: existingBookingIds } }, select: { id: true, customerProfileId: true, categoryId: true, subCategoryId: true, serviceId: true, specialistId: true, date: true } }) : [],
    ]);
    const dbCategoryById = new Map<string, CategoryRef>(dbCategories.map((row: any) => [row.id, { id: row.id, parentId: row.parentId ?? null }]));
    const importedCategoryIds = new Set(categoryRows.map((row) => row.id));
    if (categoryRows.some((row) => dbCategoryById.has(row.id))) throw apiError("IMPORT_RELATION_CHANGED", "دسته‌بندی واردشونده پس از تهیه طرح ایجاد شده است.");
    const categoryById = new Map(dbCategoryById);
    for (const row of categoryRows) categoryById.set(row.id, { id: row.id, parentId: row.parentId ?? null });
    for (const row of categoryRows) if (row.parentId != null && categoryById.get(row.parentId)?.parentId !== null) throw apiError("IMPORT_RELATION_CHANGED", "والد دسته‌بندی پس از تهیه طرح تغییر کرده است.");

    const dbSpecialistIds = new Set<string>(dbSpecialists.map((row: any) => row.id));
    if (specialistRows.some((row) => dbSpecialistIds.has(row.id))) throw apiError("IMPORT_RELATION_CHANGED", "متخصص واردشونده پس از تهیه طرح ایجاد شده است.");
    const specialistIdSet = new Set([...dbSpecialistIds, ...specialistRows.map((row) => row.id)]);
    for (const row of specialistRows) if (!Array.isArray(row.categoryIds) || row.categoryIds.some((id: string) => !categoryById.has(id))) throw apiError("IMPORT_RELATION_CHANGED", "ارتباط دسته‌بندی متخصص پس از تهیه طرح تغییر کرده است.");

    const dbCustomerIds = new Set<string>(dbCustomers.map((row: any) => row.id));
    if (customerRows.some((row) => dbCustomerIds.has(row.id))) throw apiError("IMPORT_RELATION_CHANGED", "مشتری واردشونده پس از تهیه طرح ایجاد شده است.");
    const customerIdSet = new Set([...dbCustomerIds, ...customerRows.map((row) => row.id)]);
    const bookingById = new Map<string, any>(dbBookings.map((row: any) => [row.id, row]));
    if (bookingRows.some((row) => bookingById.has(row.id))) throw apiError("IMPORT_RELATION_CHANGED", "رزرو واردشونده پس از تهیه طرح ایجاد شده است.");
    for (const row of bookingRows) {
      if (!categoryPairMatches(row.categoryId, row.subCategoryId, categoryById) || row.serviceId !== (row.subCategoryId ?? row.categoryId) || !specialistIdSet.has(row.specialistId)) throw apiError("IMPORT_RELATION_CHANGED", "ارتباط دسته، زیردسته یا متخصص رزرو پس از تهیه طرح تغییر کرده است.");
      bookingById.set(row.id, {
        id: row.id,
        customerProfileId: validId(row.customerId) && customerIdSet.has(row.customerId) ? row.customerId : null,
        categoryId: row.categoryId, subCategoryId: row.subCategoryId ?? null, serviceId: row.serviceId,
        specialistId: row.specialistId, date: row.date,
      });
    }
    for (const row of bookingById.values()) if (!categoryPairMatches(row.categoryId, row.subCategoryId, categoryById) || row.serviceId !== (row.subCategoryId ?? row.categoryId)) throw apiError("IMPORT_RELATION_CHANGED", "رابطهٔ دسته و خدمت رزرو مرتبط پس از تهیه طرح تغییر کرده است.");
    for (const row of lookbookRows) if (!categoryPairMatches(row.categoryId, row.subCategoryId, categoryById)) throw apiError("IMPORT_RELATION_CHANGED", "ارتباط دسته و زیردستهٔ Lookbook پس از تهیه طرح تغییر کرده است.");
    for (const row of historyRows) {
      if (!customerIdSet.has(row.customerId) || !categoryById.has(row.categoryId) || row.specialistId != null && !specialistIdSet.has(row.specialistId)) throw apiError("IMPORT_RELATION_CHANGED", "ارجاع مشتری، دسته یا متخصص سابقه پس از تهیه طرح تغییر کرده است.");
      if (row.bookingId != null && !historyMatchesBooking(row, bookingById.get(row.bookingId))) throw apiError("IMPORT_RELATION_CHANGED", "رزرو مرتبط با سابقه پس از تهیه طرح تغییر کرده یا با آن سازگار نیست.");
    }
  }

  private async verifyCommittedTargets(rows: Record<string, Row[]>, importedCount: number): Promise<ImportVerification> {
    if (importedCount === 0) return { status: "not-applicable", checksPassed: 0, checksTotal: 0, failedCheckGroups: [], verifiedAt: null };
    let checksTotal = 0;
    let checksPassed = 0;
    const failedCheckGroups: string[] = [];
    const check = async (group: string, run: () => Promise<boolean>) => {
      checksTotal++;
      try {
        if (await run()) checksPassed++;
        else failedCheckGroups.push(group);
      } catch {
        failedCheckGroups.push(group);
      }
    };
    const delegates: Record<string, string> = {
      categories: "serviceCategory", services: "legacyService", customers: "customerProfile", specialists: "specialist",
      bookings: "booking", history: "customerServiceHistory", lookbook: "lookbookEntry", media: "mediaAsset",
      sections: "cmsSection", hero: "cmsHero", notifications: "customerNotification", audit: "activityLog",
    };
    for (const [entity, delegateName] of Object.entries(delegates)) {
      const targets = rows[entity] ?? [];
      if (!targets.length) continue;
      await check(entity, async () => {
        const targetIds = targets.map((row) => entity === "hero" ? "hero" : row.id);
        const found = await (this.prisma as any)[delegateName].findMany({ where: { id: { in: targetIds } }, select: { id: true } });
        return found.length === targetIds.length && targetIds.every((id) => found.filter((row: any) => row.id === id).length === 1);
      });
    }
    const customers = rows.customers ?? [];
    if (customers.length) {
      await check("customer-profile-fields", async () => {
        const found = await (this.prisma as any).customerProfile.findMany({ where: { id: { in: customers.map((row) => row.id) } }, select: { id: true, fullName: true, name: true, familyName: true, phone: true, email: true, avatarUrl: true, notes: true, isActive: true, createdAt: true } });
        return customers.every((expected) => {
          const actual = found.find((row: any) => row.id === expected.id);
          return Boolean(actual && actual.fullName === expected.fullName.trim().replace(/\s+/g, " ")
            && actual.name === (expected.name || expected.fullName.trim().split(/\s+/)[0])
            && actual.familyName === (expected.familyName ?? expected.fullName.trim().split(/\s+/).slice(1).join(" "))
            && actual.phone === expected.phone && actual.email === (expected.email ?? null)
            && actual.avatarUrl === (expected.avatar ?? null) && actual.notes === (expected.notes ?? null)
            && actual.isActive === true && new Date(actual.createdAt).getTime() === new Date(expected.createdAt).getTime());
        });
      });
      await check("customer-credentials-scrypt", async () => {
        const credentials = await (this.prisma as any).customerCredential.findMany({ where: { customerId: { in: customers.map((row) => row.id) } }, select: { customerId: true, passwordHash: true } });
        if (credentials.length !== customers.length) return false;
        for (const expected of customers) {
          const matches = credentials.filter((credential: any) => credential.customerId === expected.id);
          if (matches.length !== 1 || !await verifyCustomerPasswordHash(expected.password, matches[0].passwordHash)) return false;
        }
        return true;
      });
    }
    const media = rows.media ?? [];
    if (media.length) {
      await check("media-metadata-integrity-and-visibility", async () => {
        const found = await (this.prisma as any).mediaAsset.findMany({ where: { id: { in: media.map((row) => row.id) } }, select: { id: true, sha256: true, byteSize: true, mimeType: true, isPublic: true, everPublic: true, originalName: true, altText: true } });
        return media.every((expected) => {
          const actual = found.find((row: any) => row.id === expected.id);
          const bytes = expected.__bytes as Buffer;
          return Boolean(actual && actual.sha256 === createHash("sha256").update(bytes).digest("hex")
            && Number(actual.byteSize) === bytes.length && actual.mimeType === expected.__mimeType
            && actual.isPublic === expected.isPublic && actual.everPublic === expected.everPublic
            && actual.originalName === safeOriginalFilename(expected.filename) && actual.altText === expected.altText);
        });
      });
    }
    const expectedUsages: Array<{ mediaId: string; entityType: string; entityId: string; field: string }> = [];
    for (const row of rows.history ?? []) for (const [field, mediaId] of [["before", row.beforeMediaId], ["after", row.afterMediaId]]) if (mediaId) expectedUsages.push({ mediaId, entityType: "customerHistory", entityId: row.id, field });
    for (const row of rows.lookbook ?? []) for (const [field, mediaId] of [["image", row.imageMediaId], ["before", row.beforeMediaId], ["after", row.afterMediaId], ["thumbnail", row.thumbnailMediaId], ["video", row.videoMediaId]]) if (mediaId) expectedUsages.push({ mediaId, entityType: "lookbook", entityId: row.id, field });
    for (const row of rows.sections ?? []) for (const [field, mediaId] of [["image", row.imageMediaId], ["video", row.videoMediaId]]) if (mediaId) expectedUsages.push({ mediaId, entityType: "cmsSection", entityId: row.id, field });
    for (const row of rows.hero ?? []) for (const [field, mediaId] of [["image", row.imageMediaId], ["video", row.videoMediaId]]) if (mediaId) expectedUsages.push({ mediaId, entityType: "cmsHero", entityId: "hero", field });
    const usageTargetEntityIds = [...new Set([...(rows.history ?? []).map((row) => row.id), ...(rows.lookbook ?? []).map((row) => row.id), ...(rows.sections ?? []).map((row) => row.id), ...(rows.hero ?? []).map(() => "hero")])];
    if (usageTargetEntityIds.length) {
      await check("media-usage-tuples", async () => {
        const entityIds = usageTargetEntityIds;
        const found = await (this.prisma as any).mediaUsage.findMany({ where: { entityId: { in: entityIds } }, select: { mediaId: true, entityType: true, entityId: true, field: true } });
        const key = (item: any) => JSON.stringify([item.mediaId, item.entityType, item.entityId, item.field]);
        const expectedKeys = expectedUsages.map(key).sort(); const foundKeys = found.map(key).sort();
        return expectedKeys.length === foundKeys.length && expectedKeys.every((value, index) => value === foundKeys[index]);
      });
    }
    const linkedBookings = rows.bookings ?? [];
    if (linkedBookings.length) await check("booking-customer-relations", async () => {
      const referencedIds = [...new Set(linkedBookings.map((row) => row.customerId).filter(validId))];
      const profiles = referencedIds.length ? await (this.prisma as any).customerProfile.findMany({ where: { id: { in: referencedIds } }, select: { id: true } }) : [];
      const existingIds = new Set(profiles.map((row: any) => row.id));
      const found = await (this.prisma as any).booking.findMany({ where: { id: { in: linkedBookings.map((row) => row.id) } }, select: { id: true, customerProfileId: true, categoryId: true, subCategoryId: true, serviceId: true, specialistId: true, date: true } });
      return linkedBookings.every((expected) => {
        const actual = found.find((row: any) => row.id === expected.id);
        const shouldLink = validId(expected.customerId) && existingIds.has(expected.customerId) ? expected.customerId : null;
        return Boolean(actual && actual.customerProfileId === shouldLink && actual.categoryId === expected.categoryId
          && actual.subCategoryId === (expected.subCategoryId ?? null) && actual.serviceId === expected.serviceId
          && actual.specialistId === expected.specialistId && new Date(actual.date).toISOString().slice(0, 10) === expected.date);
      });
    });
    const histories = rows.history ?? [];
    if (histories.length) await check("history-customer-media-relations", async () => {
      const found = await (this.prisma as any).customerServiceHistory.findMany({ where: { id: { in: histories.map((row) => row.id) } }, select: { id: true, customerId: true, bookingId: true, categoryId: true, specialistId: true, date: true, beforeMediaId: true, afterMediaId: true } });
      const ids = [...new Set(histories.flatMap((row) => [row.beforeMediaId, row.afterMediaId]).filter(Boolean))];
      const assets = ids.length ? await (this.prisma as any).mediaAsset.findMany({ where: { id: { in: ids } }, select: { id: true, isPublic: true, everPublic: true } }) : [];
      return histories.every((expected) => {
        const actual = found.find((row: any) => row.id === expected.id);
        return Boolean(actual && actual.customerId === expected.customerId && actual.bookingId === (expected.bookingId ?? null)
          && actual.categoryId === expected.categoryId && actual.specialistId === (expected.specialistId ?? null)
          && new Date(actual.date).toISOString().slice(0, 10) === expected.date
          && actual.beforeMediaId === (expected.beforeMediaId ?? null) && actual.afterMediaId === (expected.afterMediaId ?? null)
          && [expected.beforeMediaId, expected.afterMediaId].filter(Boolean).every((id) => assets.some((asset: any) => asset.id === id && asset.isPublic === false && asset.everPublic === false)));
      });
    });
    for (const [entity, delegateName, mediaFields] of [
      ["lookbook", "lookbookEntry", ["imageMediaId", "beforeMediaId", "afterMediaId", "thumbnailMediaId", "videoMediaId"]],
      ["sections", "cmsSection", ["imageMediaId", "videoMediaId"]], ["hero", "cmsHero", ["imageMediaId", "videoMediaId"]],
    ] as Array<[string, string, string[]]>) {
      const targets = rows[entity] ?? [];
      if (targets.length) await check(`${entity}-media-relations-and-visibility`, async () => {
        const ids = targets.map((row) => entity === "hero" ? "hero" : row.id);
        const found = await (this.prisma as any)[delegateName].findMany({ where: { id: { in: ids } }, select: { id: true, ...(entity === "lookbook" ? { categoryId: true, subCategoryId: true } : {}), ...Object.fromEntries(mediaFields.map((field) => [field, true])) } });
        const assetMap = new Map<string, any>();
        const referencedIds = [...new Set(targets.flatMap((row) => mediaFields.map((field) => row[field]).filter(Boolean)))];
        const assets = referencedIds.length ? await (this.prisma as any).mediaAsset.findMany({ where: { id: { in: referencedIds } }, select: { id: true, isPublic: true, everPublic: true } }) : [];
        for (const asset of assets) assetMap.set(asset.id, asset);
        return targets.every((expected) => {
          const actual = found.find((row: any) => row.id === (entity === "hero" ? "hero" : expected.id));
          return Boolean(actual && (entity !== "lookbook" || actual.categoryId === expected.categoryId && actual.subCategoryId === (expected.subCategoryId ?? null)) && mediaFields.every((field) => {
            const id = expected[field] ?? null;
            if ((actual[field] ?? null) !== id) return false;
            if (!id) return true;
            const asset = assetMap.get(id);
            const isPrivate = entity === "history";
            return Boolean(asset && (isPrivate ? asset.isPublic === false && asset.everPublic === false : asset.isPublic === true && asset.everPublic === true));
          }));
        });
      });
    }
    const settingsParts = rows.settings?.[0]?.__parts;
    if (settingsParts?.createSite) await check("siteConfiguration", async () => Boolean(await (this.prisma as any).siteConfiguration.findUnique({ where: { id: "site" } })));
    if (settingsParts?.phones?.length) await check("sitePhones", async () => {
      const found = await (this.prisma as any).sitePhone.findMany({ where: { siteConfigurationId: "site" } });
      return settingsParts.phones.every((expected: any) => found.some((actual: any) => actual.label === expected.label && actual.value === expected.value && actual.telephone === expected.telephone && actual.whatsapp === expected.whatsapp && actual.sortOrder === expected.sortOrder));
    });
    if (settingsParts?.socialLinks?.length) await check("siteSocialLinks", async () => {
      const found = await (this.prisma as any).siteSocialLink.findMany({ where: { siteConfigurationId: "site" } });
      return settingsParts.socialLinks.every((expected: any) => found.some((actual: any) => actual.platform === expected.platform && actual.url === expected.url && actual.icon === expected.icon && actual.sortOrder === expected.sortOrder));
    });
    if (settingsParts?.salon) await check("salonSettings", async () => {
      const actual = await (this.prisma as any).salonSettings.findUnique({ where: { id: "salon" } });
      return Boolean(actual && actual.depositGlobalEnabled === settingsParts.salon.depositGlobalEnabled && actual.depositGlobalType === settingsParts.salon.depositGlobalType && actual.depositGlobalValue === settingsParts.salon.depositGlobalValue);
    });
    if (settingsParts?.holidays?.length) await check("holidays", async () => {
      const expectedDates = settingsParts.holidays.map(dateOnly);
      const found = await (this.prisma as any).holiday.findMany({ where: { date: { in: expectedDates } }, select: { date: true } });
      return found.length === expectedDates.length;
    });
    return { status: checksTotal > 0 && checksPassed === checksTotal ? "verified" : "pending", checksPassed, checksTotal, failedCheckGroups, verifiedAt: checksTotal > 0 && checksPassed === checksTotal ? this.now().toISOString() : null };
  }

  async attestNoop(input: unknown, adminId: string, planToken: string, confirmation: string, acceptance: { conflicts: boolean; unsupported: boolean }): Promise<ImportResult> {
    let parsed: ReturnType<typeof parseBrowserBackupForImport>;
    try { parsed = parseBrowserBackupForImport(input); }
    catch (error) { if (error instanceof PreviewInputError) throw error; throw new PreviewInputError("INVALID_BACKUP"); }
    const plan = this.plans.get(planToken);
    if (!plan || plan.adminId !== adminId || plan.backupSha256 !== parsed.backupSha256 || plan.expiresAt <= this.now().getTime() || !this.checkToken(planToken, parsed.backupSha256, adminId, plan.fingerprint)) throw apiError("IMPORT_PLAN_INVALID", "طرح واردسازی معتبر نیست یا منقضی شده است.", 409);
    const totals = safeTotals(plan.byEntity);
    if (totals.importable !== 0 || totals.skipped !== 0 || !plan.noOpAccountingComplete || plan.reviewRecordOmitted !== 0) throw apiError("NOOP_ATTESTATION_INELIGIBLE", "فقط طرح صفر-درجِ کامل و بدون مورد ردشده قابل تأیید است.", 409);
    if (acceptance.conflicts !== true || acceptance.unsupported !== true) throw apiError("NOOP_ACCEPTANCE_REQUIRED", "پذیرش صریح تعارض‌ها و موارد پشتیبانی‌نشده الزامی است.", 400);
    if (confirmation !== `ATTEST NO-OP ${parsed.backupSha256.slice(0, 12)}`) throw apiError("NOOP_CONFIRMATION_REQUIRED", "عبارت تأیید no-op درست نیست.", 400);

    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`WITH lock AS MATERIALIZED (SELECT pg_advisory_xact_lock(hashtextextended(${parsed.backupSha256}, 0))) SELECT 1::integer FROM lock`;
      const ledger = await tx.browserDataImport.findUnique({ where: { backupSha256: parsed.backupSha256 } });
      if (!ledger || !isObject(ledger.result)) throw apiError("PHASE1_IMPORT_NOT_RECORDED", "ابتدا Phase 1 را با وضعیت not-applicable ثبت کنید.", 409);
      const current = ledger.result as ImportResult;
      const verification = current.verification;
      const planTotals = safeTotals(plan.byEntity);
      if (current.backupSha256 !== parsed.backupSha256 || !verification || verification.status !== "not-applicable" || verification.checksPassed !== 0 || verification.checksTotal !== 0 || !Array.isArray(verification.failedCheckGroups) || verification.failedCheckGroups.length !== 0 || verification.verifiedAt !== null || current.imported !== 0 || current.skipped !== planTotals.skipped || current.conflicting !== planTotals.conflicting || current.unsupported !== planTotals.unsupported || !validNoopCounts(current.byEntity)
        || canonicalJson(current.byEntity) !== canonicalJson(plan.byEntity) || current.phase1PlanFingerprint !== undefined && current.phase1PlanFingerprint !== plan.fingerprint
        || (current.phase1NoopAttestation && findValidPhase1NoopAttestation(ledger, parsed.backupSha256, this.now(), plan.fingerprint))) {
        throw apiError("PHASE1_NOOP_STATE_MISMATCH", "وضعیت Phase 1 با طرح صفر-درج جاری منطبق نیست یا قبلاً تأیید شده است.", 409);
      }
      if (entityKeys.some((entity) => current.byEntity[entity].importable !== 0 || current.byEntity[entity].imported !== 0 || current.byEntity[entity].skipped !== 0)) throw apiError("NOOP_ATTESTATION_INELIGIBLE", "طرح شامل درج یا ردیف ردشده است.", 409);
      const attestedAt = this.now();
      const payload: Omit<NoopAttestation, "attestationHash"> = {
        status: "no-op-attested", backupSha256: parsed.backupSha256, planFingerprint: plan.fingerprint,
        policyVersion: PHASE1_PLAN_FINGERPRINT_VERSION, attestedBy: adminId, attestedAt: attestedAt.toISOString(),
        expiresAt: new Date(attestedAt.getTime() + NOOP_ATTESTATION_TTL_MS).toISOString(),
        counts: structuredClone(plan.byEntity), acceptance: { conflicts: true, unsupported: true, skipped: false },
      };
      const attestation: NoopAttestation = { ...payload, attestationHash: attestationHash(payload) };
      const result: ImportResult = { ...current, phase1PlanFingerprint: plan.fingerprint, phase1NoopAttestation: attestation };
      await tx.browserDataImport.update({ where: { backupSha256: parsed.backupSha256 }, data: { result } });
      await tx.activityLog.create({ data: {
        actorType: "admin", actorAdminId: adminId, action: "browserBackupNoopAttestation", entity: "browserBackup", entityId: parsed.backupSha256,
        detail: JSON.stringify({ status: attestation.status, backupSha256: parsed.backupSha256, planFingerprint: plan.fingerprint, attestedAt: attestation.attestedAt, expiresAt: attestation.expiresAt, policyVersion: PHASE1_PLAN_FINGERPRINT_VERSION, counts: attestation.counts, acceptance: attestation.acceptance }),
      } });
      return result;
    }, { maxWait: 5000, timeout: 10_000, isolationLevel: "Serializable" });
  }

  async commit(input: unknown, adminId: string, planToken: string, confirmation: string): Promise<ImportResult> {
    let parsed: ReturnType<typeof parseBrowserBackupForImport>;
    try { parsed = parseBrowserBackupForImport(input); }
    catch (error) { if (error instanceof PreviewInputError) throw error; throw new PreviewInputError("INVALID_BACKUP"); }
    const prior = await this.prisma.browserDataImport.findUnique({ where: { backupSha256: parsed.backupSha256 } });
    if (prior) return { ...(prior.result as ImportResult), alreadyImported: true };
    const plan = this.plans.get(planToken);
    if (!plan || plan.adminId !== adminId || plan.backupSha256 !== parsed.backupSha256 || plan.expiresAt <= this.now().getTime() || !this.checkToken(planToken, parsed.backupSha256, adminId, plan.fingerprint)) throw apiError("IMPORT_PLAN_INVALID", "طرح واردسازی معتبر نیست یا منقضی شده است.", 409);
    if (confirmation !== `IMPORT ${parsed.backupSha256.slice(0, 12)}`) throw apiError("IMPORT_CONFIRMATION_REQUIRED", "عبارت تأیید واردسازی درست نیست.", 400);
    const storedObjects: StoredObject[] = [];
    let committedResult: ImportResult;
    try {
      committedResult = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`WITH lock AS MATERIALIZED (SELECT pg_advisory_xact_lock(hashtextextended(${parsed.backupSha256}, 0))) SELECT 1::integer FROM lock`;
        const repeated = await tx.browserDataImport.findUnique({ where: { backupSha256: parsed.backupSha256 } });
        if (repeated) return { ...(repeated.result as ImportResult), alreadyImported: true };
        const rows = plan.candidates;
        await this.validateCommitRelationships(tx, rows);
        await this.validateCommitSettings(tx, rows);
        const importedMediaIds = new Set((rows.media ?? []).map((row) => row.id));
        const policy = new Map<string, "public" | "private">();
        const addPolicy = (id: unknown, type: "public" | "private") => { if (validId(id) && !importedMediaIds.has(id)) policy.set(id, type); };
        for (const row of rows.history ?? []) { addPolicy(row.beforeMediaId, "private"); addPolicy(row.afterMediaId, "private"); }
        for (const row of rows.lookbook ?? []) for (const key of ["imageMediaId", "beforeMediaId", "afterMediaId", "thumbnailMediaId", "videoMediaId"]) addPolicy(row[key], "public");
        for (const row of rows.sections ?? []) { addPolicy(row.imageMediaId, "public"); addPolicy(row.videoMediaId, "public"); }
        for (const row of rows.hero ?? []) { addPolicy(row.imageMediaId, "public"); addPolicy(row.videoMediaId, "public"); }
        for (const id of [...policy.keys()].sort()) await tx.$queryRaw`SELECT "id" FROM "MediaAsset" WHERE "id" = ${id} FOR UPDATE`;
        if (policy.size) {
          const locked = await tx.mediaAsset.findMany({ where: { id: { in: [...policy.keys()] } }, select: { id: true, isPublic: true, everPublic: true } });
          if (locked.length !== policy.size || locked.some((asset: any) => policy.get(asset.id) === "public" ? !asset.isPublic || !asset.everPublic : asset.isPublic || asset.everPublic)) throw apiError("IMPORT_MEDIA_POLICY_CHANGED", "سیاست رسانه مرتبط پس از تهیه طرح تغییر کرده است.");
        }
        const pending = new Map((rows.categories ?? []).map((row) => [row.id, row]));
        while (pending.size) {
          let progressed = false;
          for (const [id, row] of pending) {
            if (row.parentId != null && pending.has(row.parentId)) continue;
            await tx.serviceCategory.create({ data: { id: row.id, slug: row.slug, nameFa: row.nameFa, nameEn: row.nameEn, descriptionFa: row.descriptionFa ?? "", descriptionEn: row.descriptionEn ?? "", image: row.image ?? null, icon: row.icon ?? null, parentId: row.parentId ?? null, sortOrder: row.order ?? 0, isActive: row.isActive ?? true, color: row.color ?? null, priceToman: row.price ?? null, priceMaxToman: row.priceMax ?? null, durationMinutes: row.durationMinutes ?? null, depositEnabled: row.depositEnabled ?? false, depositType: row.depositType === "fixed" ? "fixed" : "percent", depositValue: row.depositValue ?? 0 } });
            pending.delete(id); progressed = true;
          }
          if (!progressed) throw apiError("IMPORT_RELATION_CHANGED", "رابطه دسته‌بندی‌ها پس از تهیه طرح تغییر کرده است.");
        }
        for (const row of rows.services ?? []) await tx.legacyService.create({ data: mapLegacyService(row) });
        for (const row of rows.customers ?? []) {
          const [first, ...rest] = row.fullName.trim().split(/\s+/);
          const passwordHash = await hashLegacyCustomerPassword(row.password);
          await tx.customerProfile.create({ data: {
            id: row.id, fullName: row.fullName.trim().replace(/\s+/g, " "), name: row.name || first,
            familyName: row.familyName ?? rest.join(" "), phone: row.phone, email: row.email ?? null,
            avatarUrl: row.avatar ?? null, notes: row.notes ?? null, isActive: true, createdAt: new Date(row.createdAt),
            credential: { create: { passwordHash } },
          } });
        }
        for (const row of rows.specialists ?? []) await tx.specialist.create({ data: mapSpecialist(row) });
        for (const row of rows.bookings ?? []) { const linkedCustomer = row.customerId ? await tx.customerProfile.findUnique({ where: { id: row.customerId }, select: { id: true } }) : null; await tx.booking.create({ data: mapBooking(row, linkedCustomer?.id ?? null) }); }
        for (const row of rows.media ?? []) {
          if (!this.mediaStorage) throw apiError("IMPORT_MEDIA_STORAGE_UNAVAILABLE", "فضای پایدار رسانه در دسترس نیست.");
          const bytes = row.__bytes as Buffer; const actualSha = createHash("sha256").update(bytes).digest("hex");
          const stored = await this.mediaStorage.put(bytes); storedObjects.push(stored);
          if (stored.sha256 !== actualSha || stored.byteSize !== bytes.length) throw apiError("IMPORT_MEDIA_DIGEST_MISMATCH", "SHA-256 بایت رسانه با فایل ذخیره‌شده تطبیق ندارد.");
          await tx.mediaAsset.create({ data: { id: row.id, ...stored, originalName: safeOriginalFilename(row.filename), mimeType: row.__mimeType, altText: row.altText, createdAt: new Date(row.uploadedAt), isPublic: row.isPublic, everPublic: row.everPublic, legacyUsedIn: row.usedIn ?? [], legacySizeLabel: row.sizeLabel ?? null, uploadedByAdminId: adminId } });
        }
        const mediaUsages: Array<{ mediaId: string; entityType: "lookbook" | "cmsSection" | "cmsHero" | "customerHistory"; entityId: string; field: string }> = [];
        for (const row of rows.history ?? []) { await tx.customerServiceHistory.create({ data: mapHistory(row) }); if (row.beforeMediaId) mediaUsages.push({ mediaId: row.beforeMediaId, entityType: "customerHistory", entityId: row.id, field: "before" }); if (row.afterMediaId) mediaUsages.push({ mediaId: row.afterMediaId, entityType: "customerHistory", entityId: row.id, field: "after" }); }
        for (const row of rows.lookbook ?? []) { await tx.lookbookEntry.create({ data: mapLookbook(row) }); for (const [field, id] of [["image", row.imageMediaId], ["before", row.beforeMediaId], ["after", row.afterMediaId], ["thumbnail", row.thumbnailMediaId], ["video", row.videoMediaId]] as const) if (id) mediaUsages.push({ mediaId: id, entityType: "lookbook", entityId: row.id, field }); }
        for (const row of rows.sections ?? []) { await tx.cmsSection.create({ data: mapSection(row) }); if (row.imageMediaId) mediaUsages.push({ mediaId: row.imageMediaId, entityType: "cmsSection", entityId: row.id, field: "image" }); if (row.videoMediaId) mediaUsages.push({ mediaId: row.videoMediaId, entityType: "cmsSection", entityId: row.id, field: "video" }); }
        if (rows.settings?.length) await insertSettingsParts(tx, rows.settings[0]);
        if (rows.hero?.length) { await tx.cmsHero.create({ data: mapHero(rows.hero[0]) }); if (rows.hero[0].imageMediaId) mediaUsages.push({ mediaId: rows.hero[0].imageMediaId, entityType: "cmsHero", entityId: "hero", field: "image" }); if (rows.hero[0].videoMediaId) mediaUsages.push({ mediaId: rows.hero[0].videoMediaId, entityType: "cmsHero", entityId: "hero", field: "video" }); }
        if (mediaUsages.length) await tx.mediaUsage.createMany({ data: mediaUsages });
        for (const row of rows.notifications ?? []) await tx.customerNotification.create({ data: mapNotification(row) });
        for (const row of rows.audit ?? []) await tx.activityLog.create({ data: mapLegacyActivity(row) });
        const result: ImportResult = { backupSha256: parsed.backupSha256, imported: safeTotals(plan.byEntity).importable, skipped: safeTotals(plan.byEntity).skipped, conflicting: safeTotals(plan.byEntity).conflicting, unsupported: safeTotals(plan.byEntity).unsupported, byEntity: structuredClone(plan.byEntity), committedAt: this.now().toISOString(), phase1PlanFingerprint: plan.fingerprint, verification: { status: "pending", checksPassed: 0, checksTotal: 0, failedCheckGroups: [], verifiedAt: null } };
        for (const entity of entityKeys) result.byEntity[entity].imported = result.byEntity[entity].importable;
        await tx.browserDataImport.create({ data: { backupSha256: result.backupSha256, schemaVersion: 1, exportedAt: new Date(plan.exportedAt), adminId, result } });
        await tx.activityLog.create({ data: { actorType: "admin", actorAdminId: adminId, action: "browserDataImport", entity: "browserBackup", entityId: result.backupSha256, detail: JSON.stringify({ imported: result.imported, skipped: result.skipped, conflicting: result.conflicting, unsupported: result.unsupported }) } });
        return result;
      }, { maxWait: 5000, timeout: 30_000, isolationLevel: "Serializable" });
    } catch (error) {
      if (this.mediaStorage) await Promise.all(storedObjects.map((stored) => this.mediaStorage!.remove(stored.storageKey).catch(() => undefined)));
      if (error instanceof ApiError) throw error;
      throw apiError("IMPORT_TRANSACTION_FAILED", "تراکنش واردسازی انجام نشد؛ هیچ تغییری ثبت نشد.");
    }

    const verification = await this.verifyCommittedTargets(plan.candidates, committedResult.imported);
    const verifiedResult: ImportResult = { ...committedResult, verification };
    try {
      await (this.prisma as any).browserDataImport.update({ where: { backupSha256: parsed.backupSha256 }, data: { result: verifiedResult } });
    } catch {
      // The transaction is already committed. Keep the durable ledger's pending status;
      // callers must not interpret the insert as complete until verification is stored.
      return { ...committedResult, verification: { status: "pending", checksPassed: verification.checksPassed, checksTotal: verification.checksTotal, failedCheckGroups: [...verification.failedCheckGroups, "ledger-status-update-failed"], verifiedAt: null } };
    }
    return verifiedResult;
  }
}
