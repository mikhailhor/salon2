import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { ApiError } from "../domain/errors.js";
import type { PrismaClientLike } from "../repositories/prismaTypes.js";
import { BACKUP_KEYS, parseBrowserBackupForImport, PreviewInputError } from "./browserBackupPreviewService.js";
import { MAX_MEDIA_BYTES, safeOriginalFilename, verifyMediaSignature, type LocalMediaStorageService, type StoredObject } from "./mediaStorageService.js";
import { insertSettings, mapBooking, mapHero, mapHistory, mapLegacyActivity, mapLegacyService, mapLookbook, mapNotification, mapSection, mapSpecialist } from "./browserBackupImportMappings.js";

const PLAN_TTL_MS = 10 * 60 * 1000;
const entityKeys = ["categories", "services", "customers", "specialists", "bookings", "history", "lookbook", "media", "sections", "settings", "hero", "notifications", "audit"] as const;
type Entity = typeof entityKeys[number];
type Row = Record<string, any> & { id: string };
type Counts = { importable: number; imported: number; skipped: number; conflicting: number; unsupported: number };
type PlanInternal = { backupSha256: string; adminId: string; expiresAt: number; token: string; candidates: Record<string, Row[]>; byEntity: Record<Entity, Counts>; exportedAt: string };
export type ImportResult = { backupSha256: string; imported: number; skipped: number; conflicting: number; unsupported: number; byEntity: Record<Entity, Counts>; committedAt: string; alreadyImported?: boolean };

function count(): Counts { return { importable: 0, imported: 0, skipped: 0, conflicting: 0, unsupported: 0 }; }
function validId(value: unknown): value is string { return typeof value === "string" && value.length >= 1 && value.length <= 200 && /^[A-Za-z0-9_-]+$/.test(value); }
function safeText(value: unknown, max = 4000): value is string { return typeof value === "string" && value.length <= max; }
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
  const rows = (key: string): Row[] => Array.isArray(data[key]) ? (data[key] as Row[]) : [];
  const cms = data[BACKUP_KEYS.cmsContent] && typeof data[BACKUP_KEYS.cmsContent] === "object" ? data[BACKUP_KEYS.cmsContent] as Record<string, any> : {};
  const mergedSections = [...rows(BACKUP_KEYS.sections), ...(Array.isArray(cms.sections) ? cms.sections as Row[] : [])];
  const seen = new Map<string, string>();
  const sections = mergedSections.filter((row) => { const key = typeof row.id === "string" ? `id:${row.id}` : `key:${String(row.key)}`; const serialized = JSON.stringify(row); if (seen.get(key) === serialized) return false; seen.set(key, serialized); return true; });
  const rawSettings = data[BACKUP_KEYS.settings];
  const cmsSettings = cms.settings;
  const settings = rawSettings && typeof rawSettings === "object" ? [rawSettings as Row] : cmsSettings && typeof cmsSettings === "object" ? [cmsSettings as Row] : [];
  return {
    categories: rows(BACKUP_KEYS.categories), services: rows(BACKUP_KEYS.services), customers: rows(BACKUP_KEYS.customers), specialists: rows(BACKUP_KEYS.specialists), bookings: rows(BACKUP_KEYS.bookings),
    history: rows(BACKUP_KEYS.history), lookbook: rows(BACKUP_KEYS.lookbook), media: rows(BACKUP_KEYS.media), sections, settings,
    hero: cms.hero && typeof cms.hero === "object" ? [cms.hero as Row] : [], notifications: rows(BACKUP_KEYS.notifications), audit: rows(BACKUP_KEYS.audit),
    duplicateSectionConflict: mergedSections.some((row) => seen.get(typeof row.id === "string" ? `id:${row.id}` : `key:${String(row.key)}`) !== JSON.stringify(row)),
    duplicateSettingsConflict: Boolean(rawSettings && cmsSettings && JSON.stringify(rawSettings) !== JSON.stringify(cmsSettings)),
  };
}
function safeTotals(byEntity: Record<Entity, Counts>) { return entityKeys.reduce((sum, key) => ({ importable: sum.importable + byEntity[key].importable, imported: sum.imported + byEntity[key].imported, skipped: sum.skipped + byEntity[key].skipped, conflicting: sum.conflicting + byEntity[key].conflicting, unsupported: sum.unsupported + byEntity[key].unsupported }), { importable: 0, imported: 0, skipped: 0, conflicting: 0, unsupported: 0 }); }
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
function isValidSettings(row: Row): boolean {
  const allowed = allowedKeys("settings");
  if (Object.keys(row).some((key) => !allowed.has(key))) return false;
  for (const key of ["brandName", "brandShort", "tagline", "statement", "city", "location", "locationShort", "whatsapp", "whatsappDisplay", "mapsQuery", "currency", "workingHoursNote", "seoTitle", "seoDescription"]) if (row[key] !== undefined && !safeText(row[key], 10_000)) return false;
  if (row.phones !== undefined && (!Array.isArray(row.phones) || row.phones.length > 50 || row.phones.some((item: any) => !item || !safeText(item.label, 500) || !safeText(item.value, 500) || !safeText(item.tel, 500) || item.wa !== undefined && !safeText(item.wa, 500) || Object.keys(item).some((key) => !["label", "value", "tel", "wa"].includes(key))))) return false;
  if (row.socialLinks !== undefined && (!Array.isArray(row.socialLinks) || row.socialLinks.length > 100 || row.socialLinks.some((item: any) => !item || !safeText(item.platform, 200) || !safeText(item.url, 2048) || !safeText(item.icon, 200) || Object.keys(item).some((key) => !["platform", "url", "icon"].includes(key))))) return false;
  if (row.holidays !== undefined && (!Array.isArray(row.holidays) || row.holidays.length > 5000 || row.holidays.some((date: unknown) => !strictDate(date)) || new Set(row.holidays).size !== row.holidays.length)) return false;
  if (row.depositGlobalEnabled !== undefined && typeof row.depositGlobalEnabled !== "boolean") return false;
  if (row.depositGlobalType !== undefined && !["fixed", "percent"].includes(row.depositGlobalType)) return false;
  return row.depositGlobalValue === undefined || Number.isSafeInteger(row.depositGlobalValue) && row.depositGlobalValue >= 0;
}
function isValidHero(row: Row): boolean {
  return ["titleFa", "subtitle", "description", "image", "video", "ctaPrimary", "ctaSecondary"].every((key) => safeText(row[key], 20_000) && !row[key].startsWith("data:")) && (row.titleEn === undefined || safeText(row.titleEn, 2000)) && ["imageMediaId", "videoMediaId"].every((key) => row[key] == null || validId(row[key])) && Object.keys(row).every((key) => allowedKeys("hero").has(key));
}
function apiError(code: string, message: string, status = 409) { return new ApiError(status, code, message); }

export class BrowserBackupImportService {
  private readonly key = randomBytes(32);
  private readonly plans = new Map<string, PlanInternal>();
  constructor(private readonly prisma: PrismaClientLike, private readonly now: () => Date = () => new Date(), private readonly mediaStorage?: LocalMediaStorageService) {}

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
    const prior = await this.prisma.browserDataImport.findUnique({ where: { backupSha256: parsed.backupSha256 } });
    const byEntity = Object.fromEntries(entityKeys.map((entity) => [entity, count()])) as Record<Entity, Counts>;
    if (prior) return { backupSha256: parsed.backupSha256, exportedAt: parsed.backup.metadata.exportedAt, byEntity, counts: byEntity, totals: safeTotals(byEntity), planToken: "", expiresAt: this.now().toISOString(), alreadyImported: true, existingResult: { ...(prior.result as ImportResult), alreadyImported: true } };

    const sourceFieldFilter = (entity: Entity, rows: Row[]) => {
      const accepted: Row[] = [];
      const allowed = allowedKeys(entity);
      for (const row of rows) {
        const unsupported = Object.keys(row).filter((field) => !allowed.has(field));
        if (unsupported.length) { byEntity[entity].unsupported++; continue; }
        // Legacy passwords are deliberately ignored; no credential value reaches the database.
        if (entity === "customers" && row.role !== undefined && row.role !== "customer") { byEntity.customers.unsupported++; continue; }
        accepted.push(row);
      }
      return accepted;
    };
    for (const entity of entityKeys) arrays[entity] = sourceFieldFilter(entity, arrays[entity]);
    if (arrays.duplicateSectionConflict) byEntity.sections.conflicting++;
    if (arrays.duplicateSettingsConflict) byEntity.settings.conflicting++;

    const candidates: Record<string, Row[]> = {};
    const dbIds = async (delegateName: string, rows: Row[]) => {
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
      if (!validId(row.id) || !safeText(row.slug, 80) || !/^[a-z0-9][a-z0-9_-]{1,79}$/.test(row.slug) || !safeText(row.nameFa, 120) || !row.nameFa || !safeText(row.nameEn, 120) || !row.nameEn) { byEntity.categories.skipped++; continue; }
      if (!safeBundledImage(row.image)) { byEntity.categories.unsupported++; continue; }
      if (duplicateCategoryIds.has(row.id) || duplicateSlugs.has(row.slug) || dbCategoryIds.has(row.id) || dbCategorySlugs.has(row.slug)) { byEntity.categories.conflicting++; continue; }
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
    for (const row of customerRows) {
      if (!validId(row.id) || !safeText(row.fullName, 200) || row.fullName.trim().length < 2 || !safeText(row.name, 200) || !safeText(row.familyName ?? "", 200) || !safeText(row.phone, 40) || !/^\+?[0-9.]+$/.test(row.phone.replace(/[\s()-]/g, "")) || row.email != null && (!safeText(row.email, 254) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email)) || !strictDateTime(row.createdAt)) { byEntity.customers.skipped++; continue; }
      if (!safeBundledImage(row.avatar)) { byEntity.customers.unsupported++; continue; }
      if (duplicateCustomerIds.has(row.id) || duplicatePhones.has(row.phone) || row.email && duplicateEmails.has(row.email) || dbCustomerIds.has(row.id) || dbPhones.has(row.phone) || row.email && dbEmails.has(row.email)) { byEntity.customers.conflicting++; continue; }
      customerCandidates.push(row);
    }
    candidates.customers = customerCandidates; byEntity.customers.importable = customerCandidates.length;
    const sourceCustomerIds = new Set([...dbCustomerIds, ...customerCandidates.map((row) => row.id)]);

    const specialistRows = arrays.specialists;
    const specialistReferenceIds = [...new Set([
      ...specialistRows.map((row) => row.id), ...arrays.bookings.map((row) => row.specialistId), ...arrays.history.map((row) => row.specialistId),
    ].filter(validId))];
    const specialistDbRows = specialistReferenceIds.length ? await (this.prisma as any).specialist.findMany({ where: { id: { in: specialistReferenceIds } }, select: { id: true } }) : [];
    const specialistIdsInDb = new Set<string>(specialistDbRows.map((row: any) => row.id));
    const specialistCandidates: Row[] = [];
    for (const row of specialistRows) {
      if (!validId(row.id) || !safeText(row.name, 120) || !row.name.trim() || !safeText(row.nameEn ?? "", 120) || !safeText(row.role, 160) || !safeText(row.bio, 4000) || !safeBundledImage(row.image) || !safeText(row.image, 2048) || row.phone != null && !safeText(row.phone, 40) || !Array.isArray(row.categoryIds) || row.categoryIds.some((id: unknown) => !validId(id) || !sourceCategories.has(id) && !dbCategoryIds.has(id)) || new Set(row.categoryIds).size !== row.categoryIds.length || !Array.isArray(row.workingHours) || row.workingHours.length !== 7 || new Set(row.workingHours.map((hour: any) => hour.dayOfWeek)).size !== 7 || !row.workingHours.every(validWorkingHour) || row.daysOff !== undefined && (!Array.isArray(row.daysOff) || row.daysOff.some((date: unknown) => !strictDate(date)) || new Set(row.daysOff).size !== row.daysOff.length)) { byEntity.specialists.skipped++; continue; }
      if (specialistIdsInDb.has(row.id) || unique(specialistRows, "id").has(row.id)) { byEntity.specialists.conflicting++; continue; }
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

    const mediaRows = arrays.media, mediaDelegate = (this.prisma as any).mediaAsset;
    candidates.media = [];
    if (mediaRows.length && (!this.mediaStorage || !mediaDelegate)) byEntity.media.unsupported += mediaRows.length;
    else if (mediaRows.length) {
      const existing = await mediaDelegate.findMany({ where: { id: { in: mediaRows.map((row) => row.id).filter(validId) } }, select: { id: true } });
      const occupied = new Set(existing.map((row: any) => row.id)); const duplicateMediaIds = unique(mediaRows, "id");
      const allowed = allowedKeys("media");
      for (const row of mediaRows) {
        const decoded = parseDataUrl(row.url);
        if (!validId(row.id) || Object.keys(row).some((key) => !allowed.has(key)) || !safeText(row.filename, 180) || !safeText(row.altText, 500) || !strictDateTime(row.uploadedAt) || !Array.isArray(row.usedIn ?? []) || (row.usedIn ?? []).some((item: unknown) => !safeText(item, 1000)) || row.sizeLabel != null && !safeText(row.sizeLabel, 1000) || typeof row.isPublic !== "boolean" || typeof row.everPublic !== "boolean" || row.isPublic && !row.everPublic || !decoded || decoded.mimeType !== row.mimeType || decoded.bytes.length > MAX_MEDIA_BYTES || !verifyMediaSignature(decoded.bytes, decoded.mimeType)) { byEntity.media.unsupported++; continue; }
        if (occupied.has(row.id) || duplicateMediaIds.has(row.id)) { byEntity.media.conflicting++; continue; }
        candidates.media.push({ ...row, __bytes: decoded.bytes, __mimeType: decoded.mimeType });
      }
    }
    byEntity.media.importable = candidates.media.length;

    const sectionRows = arrays.sections, sectionDb = (this.prisma as any).cmsSection;
    candidates.sections = [];
    if (sectionRows.length && !sectionDb) byEntity.sections.unsupported += sectionRows.length;
    else if (sectionRows.length) {
      const occupiedKeys = new Set((await sectionDb.findMany({ where: { key: { in: sectionRows.map((row) => row.key).filter((key) => typeof key === "string") } }, select: { key: true } })).map((row: any) => row.key));
      const duplicateKeys = unique(sectionRows, "key"), sectionDbIds = await dbIds("cmsSection", sectionRows) ?? new Set<string>(), duplicateIds = unique(sectionRows, "id");
      for (const row of sectionRows) {
        if (!validId(row.id) || !safeText(row.key, 200) || !row.key || !safeText(row.titleFa, 1000) || !row.titleFa || !safeText(row.titleEn ?? "", 1000) || !safeText(row.subtitle ?? "", 2000) || !safeText(row.description ?? "", 8000) || !["image", "video"].every((key) => row[key] == null || safeText(row[key], 2048) && !row[key].startsWith("data:")) || !["imageMediaId", "videoMediaId"].every((key) => row[key] == null || validId(row[key])) || !Number.isInteger(row.order ?? 0) || row.mode !== undefined && !["both", "cinematic", "standard"].includes(row.mode)) { byEntity.sections.skipped++; continue; }
        if (occupiedKeys.has(row.key) || duplicateKeys.has(row.key) || sectionDbIds.has(row.id) || duplicateIds.has(row.id)) { byEntity.sections.conflicting++; continue; }
        candidates.sections.push(row);
      }
    }
    byEntity.sections.importable = candidates.sections.length;

    const settingsSource = arrays.settings[0];
    if (arrays.duplicateSettingsConflict) { byEntity.settings.conflicting++; }
    else if (settingsSource && Object.keys(settingsSource).length) {
      const config = await (this.prisma as any).siteConfiguration.findUnique({ where: { id: "site" } });
      const salon = await (this.prisma as any).salonSettings.findUnique({ where: { id: "salon" } });
      const incomingHolidays = Array.isArray(settingsSource.holidays) ? settingsSource.holidays.map(dateOnly) : [];
      const occupiedHolidays = incomingHolidays.length ? await (this.prisma as any).holiday.findMany({ where: { date: { in: incomingHolidays } }, select: { date: true } }) : [];
      if (config || salon || occupiedHolidays.length) byEntity.settings.conflicting++;
      else if (!isValidSettings(settingsSource)) byEntity.settings.unsupported++;
      else { candidates.settings = [settingsSource]; byEntity.settings.importable = 1; }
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

    // Link media only via exact identifiers. A URL is not a byte transfer or an inferred relationship.
    const descriptors = [
      ["history", "beforeImage", "beforeMediaId", "private"], ["history", "afterImage", "afterMediaId", "private"],
      ["lookbook", "image", "imageMediaId", "public"], ["lookbook", "beforeImage", "beforeMediaId", "public"], ["lookbook", "afterImage", "afterMediaId", "public"], ["lookbook", "videoUrl", "videoMediaId", "public"], ["lookbook", "videoThumbnail", "thumbnailMediaId", "public"],
      ["sections", "image", "imageMediaId", "public"], ["sections", "video", "videoMediaId", "public"], ["hero", "image", "imageMediaId", "public"], ["hero", "video", "videoMediaId", "public"],
    ] as const;
    const entityRows: Array<{ entity: "history" | "lookbook" | "sections" | "hero"; row: Row }> = [];
    for (const entity of ["history", "lookbook", "sections", "hero"] as const) for (const row of candidates[entity] ?? []) entityRows.push({ entity, row });
    const referenced = new Set<string>();
    for (const { entity, row } of entityRows) for (const [kind, , idKey] of descriptors) if (kind === entity && validId(row[idKey])) referenced.add(row[idKey]);
    const importedMedia = new Map<string, Row>((candidates.media ?? []).map((row) => [row.id, row]));
    const existingMedia = new Map<string, any>();
    if (referenced.size && mediaDelegate) for (const row of await mediaDelegate.findMany({ where: { id: { in: [...referenced] } }, select: { id: true, isPublic: true, everPublic: true } })) existingMedia.set(row.id, row);
    for (const entity of ["history", "lookbook", "sections", "hero"] as const) {
      const rows = candidates[entity] ?? []; const kept: Row[] = [];
      for (const row of rows) {
        let supported = true;
        for (const [kind, urlKey, idKey, visibility] of descriptors) if (kind === entity) {
          const url = row[urlKey]; const pathId = mediaIdFromStoredPath(url); const id = row[idKey] ?? pathId;
          if (row[idKey] != null && !validId(row[idKey]) || pathId && row[idKey] != null && pathId !== row[idKey]) { supported = false; break; }
          if (url != null && url !== "" && !id) { supported = false; break; }
          if (!id) continue;
          const asset = importedMedia.get(id) ?? existingMedia.get(id);
          if (!asset || visibility === "public" ? !asset || asset.isPublic !== true || asset.everPublic !== true : asset.isPublic === true || asset.everPublic === true) { supported = false; break; }
          row[idKey] = id; row[urlKey] = null;
        }
        if (supported) kept.push(row);
        else { byEntity[entity].importable = Math.max(0, byEntity[entity].importable - 1); byEntity[entity].unsupported++; }
      }
      candidates[entity] = kept;
    }
    const totals = safeTotals(byEntity);
    const expiry = this.now().getTime() + PLAN_TTL_MS;
    const fingerprint = createHash("sha256").update(JSON.stringify({ byEntity, candidateIds: Object.fromEntries(Object.entries(candidates).map(([key, rows]) => [key, rows.map((row) => row.id).sort()])) })).digest("hex");
    const token = this.issueToken(parsed.backupSha256, adminId, expiry, fingerprint);
    const internal: PlanInternal = { backupSha256: parsed.backupSha256, adminId, expiresAt: expiry, token, candidates, byEntity, exportedAt: parsed.backup.metadata.exportedAt };
    this.plans.set(token, internal);
    const plan: any = { backupSha256: parsed.backupSha256, exportedAt: internal.exportedAt, byEntity, counts: byEntity, totals, planToken: token, expiresAt: new Date(expiry).toISOString(), alreadyImported: false,
      review: { insertOnly: true, existingRowsOverwritten: 0, rowsDeleted: 0, guestBookingIdentityInference: false, passwordFieldsImported: false, authenticatedCustomerCredentialCreated: false, supportedEntityGroups: entityKeys.filter((entity) => byEntity[entity].importable > 0), unsupportedReason: "فقط داده‌های نگاشت‌شده با شناسه دقیق و رسانهٔ دارای بایت و سیاست قابل‌تأیید منتقل می‌شوند؛ موارد دیگر در شمارندهٔ پشتیبانی‌نشده باقی می‌مانند." } };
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

  async commit(input: unknown, adminId: string, planToken: string, confirmation: string): Promise<ImportResult> {
    let parsed: ReturnType<typeof parseBrowserBackupForImport>;
    try { parsed = parseBrowserBackupForImport(input); }
    catch (error) { if (error instanceof PreviewInputError) throw error; throw new PreviewInputError("INVALID_BACKUP"); }
    const prior = await this.prisma.browserDataImport.findUnique({ where: { backupSha256: parsed.backupSha256 } });
    if (prior) return { ...(prior.result as ImportResult), alreadyImported: true };
    const plan = this.plans.get(planToken);
    if (!plan || plan.adminId !== adminId || plan.backupSha256 !== parsed.backupSha256 || plan.expiresAt <= this.now().getTime() || !this.checkToken(planToken, parsed.backupSha256, adminId, createHash("sha256").update(JSON.stringify({ byEntity: plan.byEntity, candidateIds: Object.fromEntries(Object.entries(plan.candidates).map(([key, rows]) => [key, rows.map((row) => row.id).sort()])) })).digest("hex"))) throw apiError("IMPORT_PLAN_INVALID", "طرح واردسازی معتبر نیست یا منقضی شده است.", 409);
    if (confirmation !== `IMPORT ${parsed.backupSha256.slice(0, 12)}`) throw apiError("IMPORT_CONFIRMATION_REQUIRED", "عبارت تأیید واردسازی درست نیست.", 400);
    const storedObjects: StoredObject[] = [];
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`WITH lock AS MATERIALIZED (SELECT pg_advisory_xact_lock(hashtextextended(${parsed.backupSha256}, 0))) SELECT 1::integer FROM lock`;
        const repeated = await tx.browserDataImport.findUnique({ where: { backupSha256: parsed.backupSha256 } });
        if (repeated) return { ...(repeated.result as ImportResult), alreadyImported: true };
        const rows = plan.candidates;
        await this.validateCommitRelationships(tx, rows);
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
        for (const row of rows.customers ?? []) { const [first, ...rest] = row.fullName.trim().split(/\s+/); await tx.customerProfile.create({ data: { id: row.id, fullName: row.fullName.trim().replace(/\s+/g, " "), name: row.name || first, familyName: row.familyName ?? rest.join(" "), phone: row.phone, email: row.email ?? null, avatarUrl: row.avatar ?? null, notes: row.notes ?? null, isActive: true } }); }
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
        if (rows.settings?.length) await insertSettings(tx, rows.settings[0]);
        if (rows.hero?.length) { await tx.cmsHero.create({ data: mapHero(rows.hero[0]) }); if (rows.hero[0].imageMediaId) mediaUsages.push({ mediaId: rows.hero[0].imageMediaId, entityType: "cmsHero", entityId: "hero", field: "image" }); if (rows.hero[0].videoMediaId) mediaUsages.push({ mediaId: rows.hero[0].videoMediaId, entityType: "cmsHero", entityId: "hero", field: "video" }); }
        if (mediaUsages.length) await tx.mediaUsage.createMany({ data: mediaUsages });
        for (const row of rows.notifications ?? []) await tx.customerNotification.create({ data: mapNotification(row) });
        for (const row of rows.audit ?? []) await tx.activityLog.create({ data: mapLegacyActivity(row) });
        const result: ImportResult = { backupSha256: parsed.backupSha256, imported: safeTotals(plan.byEntity).importable, skipped: safeTotals(plan.byEntity).skipped, conflicting: safeTotals(plan.byEntity).conflicting, unsupported: safeTotals(plan.byEntity).unsupported, byEntity: structuredClone(plan.byEntity), committedAt: this.now().toISOString() };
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
  }
}
