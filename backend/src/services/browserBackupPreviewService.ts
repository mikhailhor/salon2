import { createHash, randomBytes } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import { dirname, relative, resolve, sep } from "node:path";
import { MAX_MEDIA_BYTES, verifyMediaSignature } from "./mediaStorageService.js";
import { fileURLToPath } from "node:url";
import type { PrismaClientLike } from "../repositories/prismaTypes.js";
import { planHolidaySettings, planPhoneSettings, planSocialLinkSettings, validSettingsSalonDeposit } from "./browserBackupSettingsPolicy.js";

export const BROWSER_BACKUP_MAX_BYTES = 8 * 1024 * 1024;
export const BROWSER_BACKUP_FORMAT = "salon2-browser-data-backup";
export const BROWSER_BACKUP_SCHEMA_VERSION = 1;

export const BACKUP_KEYS = {
  categories: "salon_categories_v2", services: "salon_services_v2", specialists: "salon_specialists_v2",
  lookbook: "salon_lookbook_v2", bookings: "salon_bookings_v2", customers: "salon_customers_v2",
  history: "salon_history_v2", media: "salon_media_v2", sections: "salon_sections_v2",
  settings: "salon_settings_v2", notifications: "salon_notifications_v2", audit: "salon_audit_v2",
  auth: "salon_auth_v2", cmsContent: "salon_cms_v2", cleanupMarker: "salon_non_brow_subs_cleanup_v1",
} as const;
export const SUPPORTED_BACKUP_KEYS = Object.values(BACKUP_KEYS).filter((key) => key !== BACKUP_KEYS.auth);
const EXCLUDED_KEYS = [BACKUP_KEYS.auth, "salon-quality", "solene-cinematic"] as const;
const ENTITY_KEYS = {
  categories: BACKUP_KEYS.categories, specialists: BACKUP_KEYS.specialists, lookbook: BACKUP_KEYS.lookbook,
  bookings: BACKUP_KEYS.bookings, customers: BACKUP_KEYS.customers, history: BACKUP_KEYS.history,
  media: BACKUP_KEYS.media, sections: BACKUP_KEYS.sections, notifications: BACKUP_KEYS.notifications,
  audit: BACKUP_KEYS.audit,
} as const;

type JsonRecord = Record<string, unknown>;
type SourceRecord = JsonRecord & { id: string };
type SourceData = Record<string, unknown>;
type RecordEntity = keyof typeof ENTITY_KEYS;
type DbRecord = Record<string, any>;

export interface BrowserBackupPreviewQuery {
  categoryIds: string[]; categorySlugs: string[]; specialistIds: string[]; customerIds: string[];
  customerPhones: string[]; customerEmails: string[]; bookingIds: string[]; historyIds: string[];
  lookbookIds: string[]; mediaIds: string[]; sectionIds: string[]; sectionKeys: string[];
  notificationIds: string[]; auditIds: string[]; categoryReferenceIds: string[];
  specialistReferenceIds: string[]; customerReferenceIds: string[]; bookingReferenceIds: string[];
  mediaReferenceIds: string[]; legacyServiceIds: string[]; holidayDates: string[];
}

export interface BrowserBackupPreviewSnapshot {
  counts: Record<string, number>;
  categories: DbRecord[]; specialists: DbRecord[]; customers: DbRecord[];
  bookings: DbRecord[]; history: DbRecord[]; lookbook: DbRecord[]; media: DbRecord[]; sections: DbRecord[];
  notifications: DbRecord[]; audit: DbRecord[]; siteConfiguration: DbRecord | null; salonSettings: DbRecord | null;
  phones: DbRecord[]; socialLinks: DbRecord[]; holidays: DbRecord[]; cmsHero: DbRecord | null;
  categoryReferenceIds: string[]; specialistReferenceIds: string[]; customerReferenceIds: string[];
  bookingReferenceIds: string[]; mediaReferenceIds: string[]; legacyServiceIds?: string[];
}
export interface BrowserBackupPreviewRepository { readSnapshot(query: BrowserBackupPreviewQuery): Promise<BrowserBackupPreviewSnapshot> }
export class PreviewInputError extends Error {
  constructor(readonly code: "INVALID_BACKUP" | "UNSUPPORTED_BACKUP" | "BACKUP_TAMPERED" | "BACKUP_TOO_LARGE") { super(code); this.name = "PreviewInputError"; }
}
function invalid(code: PreviewInputError["code"] = "INVALID_BACKUP"): never { throw new PreviewInputError(code); }
const isObject = (value: unknown): value is JsonRecord => typeof value === "object" && value !== null && !Array.isArray(value);
const exactKeys = (value: JsonRecord, expected: string[]) => Object.keys(value).length === expected.length && expected.every((key) => Object.hasOwn(value, key));
const isString = (value: unknown): value is string => typeof value === "string";
const isFiniteNumber = (value: unknown) => typeof value === "number" && Number.isFinite(value);
const safeProperty = (key: string) => /^[A-Za-z][A-Za-z0-9_]{0,59}$/.test(key) ? key : "<unrecognized-field>";
const sha256 = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");
const utf8Bytes = (value: string) => Buffer.byteLength(value, "utf8");
function requireObject(value: unknown): JsonRecord { if (!isObject(value)) invalid(); return value; }
function requireString(value: unknown, max = 20_000): string { if (!isString(value) || value.length > max) invalid(); return value; }
function requireStringArray(value: unknown, maxItems = 20_000): string[] {
  if (!Array.isArray(value) || value.length > maxItems || value.some((item) => !isString(item) || item.length > 1000)) invalid();
  return value as string[];
}
function requireArray(value: unknown, maxItems = 20_000): JsonRecord[] {
  if (!Array.isArray(value) || value.length > maxItems || value.some((item) => !isObject(item))) invalid();
  return value as JsonRecord[];
}
function requireBoolean(value: unknown) { if (typeof value !== "boolean") invalid(); return value; }
function requireOptionalString(value: unknown, max = 20_000) { if (value !== undefined && value !== null && (!isString(value) || value.length > max)) invalid(); }

const SITE_SETTING_KEYS = new Set([
  "brandName", "brandShort", "tagline", "statement", "city", "location", "locationShort", "phones", "whatsapp", "whatsappDisplay", "mapsQuery", "socialLinks", "currency", "depositGlobalEnabled", "depositGlobalType", "depositGlobalValue", "workingHoursNote", "holidays", "seoTitle", "seoDescription",
]);
function validateSiteSettings(value: unknown): JsonRecord {
  const settings = requireObject(value);
  for (const [key, field] of Object.entries(settings)) {
    if (!SITE_SETTING_KEYS.has(key)) continue;
    if (["phones", "socialLinks", "holidays"].includes(key)) {
      if (!Array.isArray(field) || field.length > 10_000) invalid();
      if (key === "holidays") requireStringArray(field, 10_000);
      if (key === "phones") for (const entry of field) {
        const phone = requireObject(entry); requireString(phone.label, 200); requireString(phone.value, 300); requireString(phone.tel, 300); requireOptionalString(phone.wa, 300);
      }
      if (key === "socialLinks") for (const entry of field) {
        const link = requireObject(entry); requireString(link.platform, 100); requireString(link.url, 2000); requireString(link.icon, 100);
      }
    } else if (key === "depositGlobalEnabled") requireBoolean(field);
    else if (key === "depositGlobalValue") { if (!isFiniteNumber(field)) invalid(); }
    else if (key === "depositGlobalType") { if (field !== "fixed" && field !== "percent") invalid(); }
    else requireString(field, 10_000);
  }
  return settings;
}

function validateRecords(data: SourceData, strictEntityFields = true) {
  const records = {} as Record<RecordEntity, SourceRecord[]>;
  for (const entity of Object.keys(ENTITY_KEYS) as RecordEntity[]) {
    const key = ENTITY_KEYS[entity];
    let rows: JsonRecord[];
    if (!Object.hasOwn(data, key)) rows = [];
    else if (strictEntityFields) rows = requireArray(data[key]);
    else {
      if (!Array.isArray(data[key]) || data[key].length > 20_000) invalid();
      rows = (data[key] as unknown[]).map((row, index) => isObject(row) ? row : { id: `invalid-${entity}-${index}`, __invalidRecord: true });
    }
    records[entity] = rows.map((row) => {
      if (!isObject(row)) invalid();
      if (strictEntityFields && (!isString(row.id) || row.id.length < 1 || row.id.length > 200)) invalid();
      return row as SourceRecord;
    });
  }
  if (!strictEntityFields) return records;
  for (const row of records.categories) {
    for (const field of ["slug", "nameFa", "nameEn"]) requireString(row[field], 1000);
    if (row.parentId !== undefined && row.parentId !== null) requireString(row.parentId, 200);
    if (row.order !== undefined && !Number.isInteger(row.order)) invalid();
    if (row.isActive !== undefined) requireBoolean(row.isActive);
    for (const field of ["descriptionFa", "descriptionEn", "image", "icon", "color"]) requireOptionalString(row[field]);
    for (const field of ["price", "priceMax", "durationMinutes", "depositValue"]) if (row[field] !== undefined && row[field] !== null && !isFiniteNumber(row[field])) invalid();
    if (row.depositEnabled !== undefined) requireBoolean(row.depositEnabled);
    requireOptionalString(row.depositType, 30);
  }
  for (const row of records.specialists) {
    for (const field of ["name", "role", "bio", "image"]) requireString(row[field], 10_000);
    requireOptionalString(row.nameEn, 1000); requireOptionalString(row.phone, 200);
    if (row.isActive !== undefined) requireBoolean(row.isActive);
    if (row.capacityPerSlot !== undefined && !Number.isInteger(row.capacityPerSlot)) invalid();
    requireStringArray(row.categoryIds, 1000);
    if (!Array.isArray(row.workingHours) || row.workingHours.length > 20) invalid();
    for (const value of row.workingHours) {
      const hour = requireObject(value); if (hour.dayOfWeek !== undefined && !Number.isInteger(hour.dayOfWeek)) invalid();
      if (hour.isWorking !== undefined) requireBoolean(hour.isWorking); requireOptionalString(hour.start, 50); requireOptionalString(hour.end, 50);
      if (hour.breaks !== undefined) {
        if (!Array.isArray(hour.breaks) || hour.breaks.length > 30) invalid();
        for (const breakValue of hour.breaks) { const item = requireObject(breakValue); requireOptionalString(item.start, 50); requireOptionalString(item.end, 50); }
      }
    }
    if (row.daysOff !== undefined) requireStringArray(row.daysOff, 1000);
  }
  for (const row of records.lookbook) {
    for (const field of ["titleFa", "categoryId"]) requireString(row[field], 2000);
    if (!["single", "beforeAfter", "video"].includes(requireString(row.mediaType, 100))) invalid();
    requireOptionalString(row.subCategoryId, 200); requireOptionalString(row.titleEn, 2000); requireOptionalString(row.description, 20_000);
    for (const field of ["image", "beforeImage", "afterImage", "videoUrl", "videoThumbnail"]) requireOptionalString(row[field]);
    for (const field of ["featured", "isActive"]) if (row[field] !== undefined) requireBoolean(row[field]);
    if (row.order !== undefined && !Number.isInteger(row.order)) invalid(); requireOptionalString(row.createdAt, 200);
  }
  const bookingStates = ["pending", "awaiting_payment", "confirmed", "completed", "cancelled", "rejected", "no_show"];
  for (const row of records.bookings) {
    for (const field of ["customerId", "categoryId", "specialistId", "date", "jalaliDate", "timeSlot", "customerName", "customerPhone"]) requireString(row[field], 10_000);
    requireOptionalString(row.subCategoryId, 200); requireOptionalString(row.serviceId, 200); requireOptionalString(row.customerEmail, 1000); requireOptionalString(row.notes, 10_000);
    if (!bookingStates.includes(requireString(row.status, 100))) invalid();
    for (const field of ["totalPrice", "depositAmount", "remainingAmount", "durationMinutes"]) if (row[field] !== undefined && !isFiniteNumber(row[field])) invalid();
    if (row.paymentStatus !== undefined && !["unpaid", "deposit_paid", "paid", "refunded"].includes(String(row.paymentStatus))) invalid();
  }
  for (const row of records.customers) {
    for (const field of ["name", "fullName", "phone", "createdAt"]) requireString(row[field], 10_000);
    if (row.role !== undefined && !["customer", "admin"].includes(String(row.role))) invalid();
    for (const field of ["familyName", "email", "password", "avatar", "notes"]) requireOptionalString(row[field], 20_000);
  }
  for (const row of records.history) {
    for (const field of ["customerId", "categoryId", "date", "jalaliDate", "specialistName", "serviceName"]) requireString(row[field], 10_000);
    for (const field of ["bookingId", "specialistId", "beforeImage", "afterImage", "description"]) requireOptionalString(row[field], 20_000);
    if (row.pricePaid !== undefined && !isFiniteNumber(row.pricePaid)) invalid();
    if (row.status !== undefined && !["completed", "in_progress"].includes(String(row.status))) invalid();
  }
  for (const row of records.media) {
    for (const field of ["url", "filename", "altText", "mimeType", "uploadedAt"]) requireString(row[field], 20_000);
    requireStringArray(row.usedIn ?? [], 1000); requireOptionalString(row.sizeLabel, 1000);
  }
  for (const row of records.sections) {
    for (const field of ["key", "titleFa"]) requireString(row[field], 2000);
    for (const field of ["titleEn", "subtitle", "description", "image", "video", "buttonText", "buttonLink", "bgColor"]) requireOptionalString(row[field]);
    if (row.order !== undefined && !Number.isInteger(row.order)) invalid(); if (row.isActive !== undefined) requireBoolean(row.isActive);
    if (row.mode !== undefined && !["both", "cinematic", "standard"].includes(String(row.mode))) invalid();
  }
  for (const row of records.notifications) {
    for (const field of ["customerId", "title", "message", "createdAt"]) requireString(row[field], 20_000);
    if (row.type !== undefined && !["booking", "system", "promotion"].includes(String(row.type))) invalid(); if (row.read !== undefined) requireBoolean(row.read);
  }
  for (const row of records.audit) {
    for (const field of ["action", "entity", "entityId"]) requireString(row[field], 20_000);
    requireOptionalString(row.userId, 200); requireOptionalString(row.detail, 20_000); requireOptionalString(row.timestamp, 200);
  }

  const services = data[BACKUP_KEYS.services] === undefined ? [] : data[BACKUP_KEYS.services];
  if (!Array.isArray(services) || services.length > 20_000 || services.some((row) => !isObject(row))) invalid();
  const cms = data[BACKUP_KEYS.cmsContent] === undefined ? {} : requireObject(data[BACKUP_KEYS.cmsContent]);
  if (cms.sections !== undefined) {
    const legacySections = requireArray(cms.sections);
    for (const section of legacySections) {
      requireOptionalString(section.id, 200); requireString(section.key, 2000); requireString(section.titleFa, 2000);
      for (const field of ["titleEn", "subtitle", "description", "image", "video", "buttonText", "buttonLink", "bgColor"]) requireOptionalString(section[field]);
    }
  }
  if (cms.settings !== undefined) validateSiteSettings(cms.settings);
  if (cms.hero !== undefined) {
    const hero = requireObject(cms.hero);
    for (const field of ["titleFa", "subtitle", "description", "image", "video", "ctaPrimary", "ctaSecondary"]) requireString(hero[field], 20_000);
    requireOptionalString(hero.titleEn, 2000);
  }
  if (data[BACKUP_KEYS.settings] !== undefined) validateSiteSettings(data[BACKUP_KEYS.settings]);
  if (Object.hasOwn(data, BACKUP_KEYS.cleanupMarker)) requireBoolean(data[BACKUP_KEYS.cleanupMarker]);
  return records;
}

function validateBackup(value: unknown, tolerateEntityFields = false) {
  const backup = requireObject(value);
  if (!exactKeys(backup, ["format", "schemaVersion", "metadata", "data", "inventory", "counts", "integrity", "warnings"])) invalid();
  if (backup.format !== BROWSER_BACKUP_FORMAT || backup.schemaVersion !== BROWSER_BACKUP_SCHEMA_VERSION) invalid("UNSUPPORTED_BACKUP");
  const metadata = requireObject(backup.metadata);
  if (!exactKeys(metadata, ["application", "exportedAt", "applicationVersion", "commitId", "readOnly"]) || metadata.application !== "salon2" || metadata.readOnly !== true) invalid();
  if (!isString(metadata.exportedAt) || !Number.isFinite(Date.parse(metadata.exportedAt))) invalid();
  for (const field of ["applicationVersion", "commitId"]) requireOptionalString(metadata[field], 200);
  const dataEnvelope = requireObject(backup.data);
  if (!exactKeys(dataEnvelope, ["localStorage"])) invalid();
  const rawData = requireObject(dataEnvelope.localStorage);
  const supported = new Set<string>(SUPPORTED_BACKUP_KEYS);
  if (Object.keys(rawData).some((key) => !supported.has(key))) invalid();
  for (const [key, raw] of Object.entries(rawData)) {
    requireString(raw, BROWSER_BACKUP_MAX_BYTES);
    if (!SUPPORTED_BACKUP_KEYS.includes(key as typeof SUPPORTED_BACKUP_KEYS[number])) invalid();
    try { JSON.parse(raw as string); } catch { invalid(); }
  }

  const inventory = requireObject(backup.inventory);
  if (!exactKeys(inventory, ["localStorage", "sessionStorage", "indexedDB", "otherBrowserSources"])) invalid();
  const local = requireObject(inventory.localStorage);
  if (!exactKeys(local, ["supportedKeys", "exportedKeys", "missingKeys", "excludedKeys", "unresolvedKeys"])) invalid();
  const supportedKeys = requireStringArray(local.supportedKeys, 100);
  if (supportedKeys.length !== SUPPORTED_BACKUP_KEYS.length || new Set(supportedKeys).size !== supportedKeys.length || SUPPORTED_BACKUP_KEYS.some((key) => !supportedKeys.includes(key))) invalid();
  const exportedKeys = requireStringArray(local.exportedKeys, 100), missingKeys = requireStringArray(local.missingKeys, 100);
  if (new Set(exportedKeys).size !== exportedKeys.length || new Set(missingKeys).size !== missingKeys.length) invalid();
  if (exportedKeys.length !== Object.keys(rawData).length || exportedKeys.some((key) => !Object.hasOwn(rawData, key))) invalid();
  if (missingKeys.length + exportedKeys.length !== supportedKeys.length || missingKeys.some((key) => !supportedKeys.includes(key) || Object.hasOwn(rawData, key))) invalid();
  if (!Array.isArray(local.excludedKeys) || local.excludedKeys.length !== EXCLUDED_KEYS.length) invalid();
  const excludedKeys = local.excludedKeys as unknown[];
  for (const item of excludedKeys) {
    const entry = requireObject(item);
    if (!exactKeys(entry, ["key", "present", "reason"]) || !EXCLUDED_KEYS.includes(entry.key as typeof EXCLUDED_KEYS[number]) || typeof entry.present !== "boolean" || !isString(entry.reason)) invalid();
  }
  if (EXCLUDED_KEYS.some((key) => !excludedKeys.some((item) => (item as JsonRecord).key === key))) invalid();
  if (!Array.isArray(local.unresolvedKeys) || local.unresolvedKeys.length > 1000) invalid();
  for (const item of local.unresolvedKeys) { const entry = requireObject(item); if (!exactKeys(entry, ["key", "reason"]) || !isString(entry.key) || !isString(entry.reason)) invalid(); }

  const session = requireObject(inventory.sessionStorage);
  if (!exactKeys(session, ["inspected", "observedKeyNames", "excludedValuesReason"]) || typeof session.inspected !== "boolean" || !isString(session.excludedValuesReason)) invalid();
  requireStringArray(session.observedKeyNames, 1000);
  const indexed = requireObject(inventory.indexedDB);
  if (!exactKeys(indexed, ["status", "databaseNames", "excludedDataReason"]) || !["not-present", "enumerated", "enumeration-unsupported", "enumeration-failed"].includes(indexed.status as string) || !isString(indexed.excludedDataReason)) invalid();
  requireStringArray(indexed.databaseNames, 1000);
  if (!Array.isArray(inventory.otherBrowserSources) || inventory.otherBrowserSources.length > 20) invalid();
  for (const item of inventory.otherBrowserSources) { const entry = requireObject(item); if (!exactKeys(entry, ["source", "status", "reason"]) || !isString(entry.source) || !isString(entry.status) || !isString(entry.reason)) invalid(); }

  const counts = requireObject(backup.counts);
  if (!exactKeys(counts, ["supportedStorageKeys", "exportedStorageKeys", "missingStorageKeys", "excludedStorageKeys", "unresolvedStorageKeys"])) invalid();
  if (counts.supportedStorageKeys !== supportedKeys.length || counts.exportedStorageKeys !== exportedKeys.length || counts.missingStorageKeys !== missingKeys.length || counts.excludedStorageKeys !== EXCLUDED_KEYS.length || counts.unresolvedStorageKeys !== local.unresolvedKeys.length) invalid();
  const integrity = requireObject(backup.integrity);
  if (Object.keys(integrity).length !== exportedKeys.length || Object.keys(integrity).some((key) => !Object.hasOwn(rawData, key))) invalid();
  let verifiedDigests = 0, unavailableDigests = 0;
  for (const key of exportedKeys) {
    const entry = requireObject(integrity[key]);
    if (!exactKeys(entry, ["byteLength", "topLevelArrayCount", "sha256"])) invalid();
    const raw = rawData[key] as string;
    if (entry.byteLength !== utf8Bytes(raw)) invalid("BACKUP_TAMPERED");
    const parsedValue = JSON.parse(raw);
    const arrayCount = Array.isArray(parsedValue) ? parsedValue.length : null;
    if (entry.topLevelArrayCount !== arrayCount) invalid("BACKUP_TAMPERED");
    if (entry.sha256 === null) unavailableDigests++;
    else if (!isString(entry.sha256) || !/^[a-f0-9]{64}$/.test(entry.sha256)) invalid();
    else if (sha256(raw) !== entry.sha256) invalid("BACKUP_TAMPERED");
    else verifiedDigests++;
  }
  if (!Array.isArray(backup.warnings) || backup.warnings.length > 1000 || backup.warnings.some((warning) => !isString(warning))) invalid();
  const parsedData: SourceData = {};
  for (const [key, raw] of Object.entries(rawData)) parsedData[key] = JSON.parse(raw as string);
  const records = validateRecords(parsedData, !tolerateEntityFields);
  return { backup, data: parsedData, records, verifiedDigests, unavailableDigests };
}

export function parseBrowserBackupForImport(input: unknown) {
  let parsed: ReturnType<typeof validateBackup>;
  try { parsed = validateBackup(input, true); } catch (error) { if (error instanceof PreviewInputError) throw error; throw new PreviewInputError("INVALID_BACKUP"); }
  const backup = parsed.backup as { metadata: { exportedAt: string }; data: { localStorage: Record<string, string> } };
  if (parsed.unavailableDigests !== 0 || parsed.verifiedDigests !== Object.keys(backup.data.localStorage).length) {
    throw new PreviewInputError("BACKUP_TAMPERED");
  }
  return { ...parsed, backup, backupSha256: sha256(JSON.stringify(backup)) };
}

type FieldMapping = {
  source: string;
  database?: string;
  normalize?: "date" | "instant";
  verification?: "direct" | "reference-only" | "unmapped";
  compare?: (sourceValue: unknown, db: DbRecord) => boolean;
};
const mappings = (pairs: Array<[string, string]>): FieldMapping[] => pairs.map(([source, database]) => ({ source, database }));
const CATEGORY_FIELDS: FieldMapping[] = [
  ...mappings([["slug", "slug"], ["nameFa", "nameFa"], ["nameEn", "nameEn"], ["descriptionFa", "descriptionFa"], ["descriptionEn", "descriptionEn"], ["icon", "icon"], ["parentId", "parentId"], ["order", "sortOrder"], ["isActive", "isActive"], ["color", "color"], ["price", "priceToman"], ["priceMax", "priceMaxToman"], ["durationMinutes", "durationMinutes"], ["depositEnabled", "depositEnabled"], ["depositType", "depositType"], ["depositValue", "depositValue"]]),
  { source: "image", database: "image", verification: "reference-only" },
];
const SPECIALIST_FIELDS: FieldMapping[] = [
  ...mappings([["name", "name"], ["nameEn", "nameEn"], ["role", "role"], ["bio", "bio"], ["phone", "phone"], ["isActive", "isActive"], ["capacityPerSlot", "capacityPerSlot"]]),
  { source: "image", database: "image", verification: "reference-only" },
  { source: "categoryIds", compare: (value, db) => normalized([...(value as string[])].sort()) === normalized((db.categoryLinks ?? []).map((link: DbRecord) => String(link.categoryId)).sort()) },
  { source: "workingHours", compare: (value, db) => {
    const sourceHours = (value as JsonRecord[]).map((hour) => [hour.dayOfWeek, hour.isWorking, normalizeClock(hour.start), normalizeClock(hour.end), ((hour.breaks as JsonRecord[] | undefined) ?? []).map((item) => [normalizeClock(item.start), normalizeClock(item.end)]).sort((a, b) => normalized(a).localeCompare(normalized(b)))]).sort((a, b) => Number(a[0]) - Number(b[0]));
    const dbHours = (db.workingHours ?? []).map((hour: DbRecord) => [hour.dayOfWeek, hour.isWorking, hour.startMinute, hour.endMinute, (hour.breaks ?? []).map((item: DbRecord) => [item.startMinute, item.endMinute]).sort((a: number[], b: number[]) => a[0] - b[0])]).sort((a: any[], b: any[]) => Number(a[0]) - Number(b[0]));
    return normalized(sourceHours) === normalized(dbHours);
  } },
  { source: "daysOff", compare: (value, db) => normalized([...(value as string[])].sort()) === normalized((db.daysOff ?? []).map((item: DbRecord) => new Date(item.date).toISOString().slice(0, 10)).sort()) },
];
const LOOKBOOK_FIELDS: FieldMapping[] = [
  ...mappings([["titleFa", "titleFa"], ["titleEn", "titleEn"], ["description", "description"], ["categoryId", "categoryId"], ["subCategoryId", "subCategoryId"], ["mediaType", "mediaType"], ["imageMediaId", "imageMediaId"], ["beforeMediaId", "beforeMediaId"], ["afterMediaId", "afterMediaId"], ["thumbnailMediaId", "thumbnailMediaId"], ["videoMediaId", "videoMediaId"], ["featured", "featured"], ["isActive", "isActive"], ["order", "sortOrder"]]),
  ...[["image", "imageUrl"], ["beforeImage", "beforeImageUrl"], ["afterImage", "afterImageUrl"], ["videoUrl", "videoUrl"], ["videoThumbnail", "videoThumbnailUrl"]].map(([source, database]) => ({ source, database, verification: "reference-only" as const })),
  { source: "createdAt", database: "createdAt", normalize: "instant" },
];
const SECTION_FIELDS: FieldMapping[] = [
  ...mappings([["key", "key"], ["titleFa", "titleFa"], ["titleEn", "titleEn"], ["subtitle", "subtitle"], ["description", "description"], ["buttonText", "buttonText"], ["buttonLink", "buttonLink"], ["order", "sortOrder"], ["isActive", "isActive"], ["mode", "mode"], ["bgColor", "bgColor"], ["imageMediaId", "imageMediaId"], ["videoMediaId", "videoMediaId"]]),
  { source: "image", database: "imageUrl", verification: "reference-only" },
  { source: "video", database: "videoUrl", verification: "reference-only" },
];
const CUSTOMER_FIELDS: FieldMapping[] = [
  ...mappings([["fullName", "fullName"], ["name", "name"], ["familyName", "familyName"], ["phone", "phone"], ["email", "email"], ["notes", "notes"]]),
  { source: "avatar", database: "avatarUrl", verification: "reference-only" },
  { source: "createdAt", database: "createdAt", normalize: "instant" },
  { source: "role", verification: "unmapped" },
  { source: "password", verification: "unmapped" },
];
const BOOKING_FIELDS: FieldMapping[] = [
  ...mappings([["customerId", "customerId"], ["categoryId", "categoryId"], ["subCategoryId", "subCategoryId"], ["serviceId", "serviceId"], ["specialistId", "specialistId"], ["jalaliDate", "jalaliDate"], ["timeSlot", "timeSlot"], ["durationMinutes", "durationMinutes"], ["status", "status"], ["totalPrice", "totalPriceToman"], ["depositAmount", "depositAmountToman"], ["remainingAmount", "remainingToman"], ["paymentStatus", "paymentStatus"], ["customerName", "customerName"], ["customerPhone", "customerPhone"], ["customerEmail", "customerEmail"], ["notes", "notes"]]),
  { source: "date", database: "date", normalize: "date" },
  { source: "createdAt", database: "createdAt", normalize: "instant" },
  { source: "updatedAt", database: "updatedAt", normalize: "instant" },
];
const HISTORY_FIELDS: FieldMapping[] = [
  ...mappings([["customerId", "customerId"], ["bookingId", "bookingId"], ["categoryId", "categoryId"], ["jalaliDate", "jalaliDate"], ["specialistId", "specialistId"], ["specialistName", "specialistName"], ["serviceName", "serviceName"], ["description", "description"], ["pricePaid", "pricePaidToman"], ["status", "status"], ["beforeMediaId", "beforeMediaId"], ["afterMediaId", "afterMediaId"]]),
  { source: "date", database: "date", normalize: "date" },
  { source: "beforeImage", database: "beforeImageUrl", verification: "reference-only" },
  { source: "afterImage", database: "afterImageUrl", verification: "reference-only" },
];
const MEDIA_FIELDS: FieldMapping[] = [
  ...mappings([["filename", "originalName"], ["mimeType", "mimeType"], ["altText", "altText"], ["isPublic", "isPublic"], ["everPublic", "everPublic"]]),
  { source: "uploadedAt", database: "createdAt", normalize: "instant" },
  { source: "url", verification: "unmapped" },
  { source: "sizeLabel", verification: "unmapped" },
  { source: "usedIn", verification: "unmapped" },
];
const NOTIFICATION_FIELDS: FieldMapping[] = [
  ...mappings([["customerId", "customerId"], ["title", "title"], ["message", "message"], ["read", "read"], ["type", "type"]]),
  { source: "createdAt", database: "createdAt", normalize: "instant" },
];
const AUDIT_FIELDS: FieldMapping[] = [
  ...mappings([["action", "action"], ["entity", "entity"], ["entityId", "entityId"], ["detail", "detail"]]),
  { source: "timestamp", database: "createdAt", normalize: "instant" },
  { source: "userId", verification: "unmapped" },
];
const knownFields: Record<string, Set<string>> = {
  categories: new Set(["id", ...CATEGORY_FIELDS.map((field) => field.source)]),
  specialists: new Set(["id", ...SPECIALIST_FIELDS.map((field) => field.source)]),
  lookbook: new Set(["id", ...LOOKBOOK_FIELDS.map((field) => field.source)]),
  bookings: new Set(["id", ...BOOKING_FIELDS.map((field) => field.source), "customerId"]),
  customers: new Set(["id", ...CUSTOMER_FIELDS.map((field) => field.source)]),
  history: new Set(["id", ...HISTORY_FIELDS.map((field) => field.source)]),
  media: new Set(["id", ...MEDIA_FIELDS.map((field) => field.source)]),
  sections: new Set(["id", ...SECTION_FIELDS.map((field) => field.source)]),
  notifications: new Set(["id", ...NOTIFICATION_FIELDS.map((field) => field.source), "customerId", "createdAt"]),
  audit: new Set(["id", ...AUDIT_FIELDS.map((field) => field.source)]),
};
const getString = (obj: JsonRecord, key: string) => isString(obj[key]) ? obj[key] as string : "";
const normalized = (value: unknown): string => JSON.stringify(value ?? null);
const normalizeClock = (value: unknown): number | null => {
  if (typeof value !== "string" || !/^\d{1,2}:\d{2}$/.test(value)) return null;
  const [hour, minute] = value.split(":").map(Number); return hour <= 24 && minute <= 59 ? hour * 60 + minute : null;
};
function normalizeDateOnly(value: unknown): string | null {
  if (value instanceof Date && Number.isFinite(value.getTime())) return value.toISOString().slice(0, 10);
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    if (Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value) return value;
  }
  return null;
}
function normalizeInstant(value: unknown): string | null {
  const date = value instanceof Date ? value : typeof value === "string" ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? date.toISOString() : null;
}
function fieldValuesEqual(sourceValue: unknown, databaseValue: unknown, mapping: FieldMapping) {
  if (mapping.normalize === "date") return normalizeDateOnly(sourceValue) === normalizeDateOnly(databaseValue) && normalizeDateOnly(sourceValue) !== null;
  if (mapping.normalize === "instant") return normalizeInstant(sourceValue) === normalizeInstant(databaseValue) && normalizeInstant(sourceValue) !== null;
  return normalized(sourceValue) === normalized(databaseValue);
}
function recordDifferences(source: JsonRecord, db: DbRecord, fields: FieldMapping[]) {
  return fields.filter((mapping) => Object.hasOwn(source, mapping.source) && mapping.verification !== "unmapped" && (mapping.compare ? !mapping.compare(source[mapping.source], db) : mapping.database ? !fieldValuesEqual(source[mapping.source], db[mapping.database], mapping) : false)).map((mapping) => safeProperty(mapping.source));
}
function safeRef(index: number) { return `record-${String(index + 1).padStart(3, "0")}`; }
function uniqueCounts(rows: SourceRecord[]) {
  const totals = new Map<string, number>(); for (const row of rows) totals.set(row.id, (totals.get(row.id) ?? 0) + 1);
  return { duplicates: [...totals.values()].filter((count) => count > 1).reduce((sum, count) => sum + count - 1, 0), duplicateIds: new Set([...totals].filter(([, count]) => count > 1).map(([id]) => id)) };
}
function collectUnknownFields(entity: string, rows: JsonRecord[], known: Set<string>, output: Record<string, string[]>) {
  const fields = new Set<string>(); for (const row of rows) for (const key of Object.keys(row)) if (!known.has(key)) fields.add(safeProperty(key));
  if (fields.size) output[entity] = [...fields].sort();
}
function summarizeEntity(source: SourceRecord[], dbRows: DbRecord[], existingCount: number, fields: FieldMapping[], sourceCount = source.length) {
  const duplicates = uniqueCounts(source), dbById = new Map(dbRows.map((row) => [String(row.id), row]));
  const idMatches: string[] = [], missing: string[] = [], fieldConflicts: Array<{ ref: string; fields: string[] }> = [], incompleteComparisons: Array<{ ref: string; fields: string[] }> = [];
  let exactFieldMatches = 0, conflictAndIncompleteCount = 0;
  source.forEach((record, index) => {
    if (duplicates.duplicateIds.has(record.id)) return;
    const db = dbById.get(record.id);
    if (!db) { missing.push(safeRef(index)); return; }
    idMatches.push(safeRef(index));
    const differences = recordDifferences(record, db, fields);
    const mappedNames = new Set(fields.map((field) => field.source));
    const unverified = new Set<string>();
    for (const mapping of fields) {
      if (!Object.hasOwn(record, mapping.source)) unverified.add(safeProperty(mapping.source));
      else if (mapping.verification === "unmapped") unverified.add(safeProperty(mapping.source));
      else if (mapping.verification === "reference-only" && record[mapping.source] !== null && record[mapping.source] !== undefined && record[mapping.source] !== "") unverified.add(safeProperty(`${mapping.source}AssetBytes`));
    }
    for (const key of Object.keys(record)) if (key !== "id" && !mappedNames.has(key)) unverified.add(safeProperty(key));
    if (differences.length) fieldConflicts.push({ ref: safeRef(index), fields: differences });
    if (unverified.size) incompleteComparisons.push({ ref: safeRef(index), fields: [...unverified].sort() });
    if (differences.length && unverified.size) conflictAndIncompleteCount++;
    if (!differences.length && !unverified.size) exactFieldMatches++;
  });
  const collectionUnverified = new Set<string>();
  const mappedNames = new Set(fields.map((field) => field.source));
  for (const record of source) {
    for (const mapping of fields) {
      if (!Object.hasOwn(record, mapping.source)) collectionUnverified.add(safeProperty(mapping.source));
      else if (mapping.verification === "unmapped") collectionUnverified.add(safeProperty(mapping.source));
      else if (mapping.verification === "reference-only" && record[mapping.source] !== null && record[mapping.source] !== undefined && record[mapping.source] !== "") collectionUnverified.add(safeProperty(`${mapping.source}AssetBytes`));
    }
    for (const key of Object.keys(record)) if (key !== "id" && !mappedNames.has(key)) collectionUnverified.add(safeProperty(key));
  }
  const conflictCount = fieldConflicts.length, incompleteCount = incompleteComparisons.length;
  return {
    sourceCount, existingPostgresCount: existingCount, idMatchCount: idMatches.length,
    exactFieldMatchCount: exactFieldMatches, fieldConflictCount: conflictCount,
    idMatchWithFieldConflictsCount: conflictCount, idMatchIncompleteCount: incompleteCount,
    idMatchConflictAndIncompleteCount: conflictAndIncompleteCount,
    comparisonStatusCounts: { exactAcrossVerifiableFields: exactFieldMatches, fieldConflicts: conflictCount - conflictAndIncompleteCount, incomplete: incompleteCount - conflictAndIncompleteCount, conflictAndIncomplete: conflictAndIncompleteCount },
    missingIdCount: missing.length, duplicateIdentifierCount: duplicates.duplicates,
    idMatchRefs: idMatches.slice(0, 100), missingRefs: missing.slice(0, 100),
    fieldConflicts: fieldConflicts.slice(0, 100), fieldConflictRefsOmitted: Math.max(0, fieldConflicts.length - 100),
    incompleteComparisons: incompleteComparisons.slice(0, 100), incompleteComparisonRefsOmitted: Math.max(0, incompleteComparisons.length - 100),
    unverifiedFields: [...new Set([...collectionUnverified, ...incompleteComparisons.flatMap((entry) => entry.fields)])].sort(),
    noImportProposed: true, emptySource: sourceCount === 0, emptySourceIsNotDeleteInstruction: sourceCount === 0, importability: "not-assessed",
  };
}

export type AssetDiagnostic = { status: "available" | "unresolved"; reasonCode: string };
export interface AssetReferenceResolver { check(path: string): Promise<boolean>; diagnose?(path: string, expectedKind: "image" | "video"): Promise<AssetDiagnostic> }
export class PublicStaticAssetResolver implements AssetReferenceResolver {
  private readonly publicRoot: string;
  constructor(publicRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../public")) { this.publicRoot = resolve(publicRoot); }
  async check(assetPath: string): Promise<boolean> {
    let decoded: string; try { decoded = decodeURIComponent(assetPath); } catch { return false; }
    if (decoded.includes("\\") || decoded.includes("\0") || decoded.split("/").some((part) => part === ".." || part === ".")) return false;
    const relativePath = decoded.replace(/^\.\//, "").replace(/^\/+/, "");
    const target = resolve(this.publicRoot, relativePath);
    if (!target.startsWith(`${this.publicRoot}${sep}`)) return false;
    try { const [realRoot, realTarget] = await Promise.all([realpath(this.publicRoot), realpath(target)]); return realTarget.startsWith(`${realRoot}${sep}`); } catch { return false; }
  }
  /** Read-only, bounded header inspection for local public assets; never fetches a URL or returns a path. */
  async diagnose(assetPath: string, expectedKind: "image" | "video"): Promise<AssetDiagnostic> {
    if (typeof assetPath !== "string" || !assetPath) return { status: "unresolved", reasonCode: "asset-reference-missing" };
    if (/^https?:\/\//i.test(assetPath) || assetPath.startsWith("//")) return { status: "unresolved", reasonCode: "external-url-not-fetched" };
    if (/^data:/i.test(assetPath)) return { status: "unresolved", reasonCode: "data-url-not-inspected-in-preview" };
    if (classifyAssetPath(assetPath) === "unsafe") return { status: "unresolved", reasonCode: "unsafe-path-rejected" };
    let decoded: string;
    try { decoded = decodeURIComponent(assetPath); } catch { return { status: "unresolved", reasonCode: "unsafe-path-rejected" }; }
    if (decoded.includes("\\") || decoded.includes("\0") || decoded.includes("?") || decoded.includes("#")) return { status: "unresolved", reasonCode: "unsafe-path-rejected" };
    const relativePath = decoded.startsWith("/") ? decoded.slice(1) : decoded.startsWith("./") ? decoded.slice(2) : "";
    if (!relativePath || relativePath.startsWith("/") || relativePath.split("/").some((part) => !part || part === "." || part === "..")) return { status: "unresolved", reasonCode: "not-a-local-public-path" };
    let handle: Awaited<ReturnType<typeof open>> | undefined;
    try {
      const rootPath = await realpath(this.publicRoot);
      const lexicalTarget = resolve(rootPath, relativePath);
      const lexicalRelative = relative(rootPath, lexicalTarget);
      if (!lexicalRelative || lexicalRelative === ".." || lexicalRelative.startsWith(`..${sep}`)) return { status: "unresolved", reasonCode: "unsafe-path-rejected" };
      const targetPath = await realpath(lexicalTarget);
      const targetRelative = relative(rootPath, targetPath);
      if (!targetRelative || targetRelative === ".." || targetRelative.startsWith(`..${sep}`)) return { status: "unresolved", reasonCode: "unsafe-path-rejected" };
      handle = await open(targetPath, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
      const stat = await handle.stat();
      if (!stat.isFile()) return { status: "unresolved", reasonCode: "public-static-target-not-file" };
      if (stat.size <= 0) return { status: "unresolved", reasonCode: "public-static-file-empty" };
      if (stat.size > MAX_MEDIA_BYTES) return { status: "unresolved", reasonCode: "media-exceeds-size-limit" };
      const header = Buffer.alloc(12);
      const { bytesRead } = await handle.read(header, 0, header.length, 0);
      const sample = header.subarray(0, bytesRead);
      const matches = ["video/mp4", "video/quicktime", "video/webm", "image/jpeg", "image/png", "image/webp", "image/avif", "image/heic"].filter((mime) => verifyMediaSignature(sample, mime));
      if (!matches.length) return { status: "unresolved", reasonCode: "media-signature-invalid" };
      if (!matches.some((mime) => mime.startsWith(`${expectedKind}/`))) return { status: "unresolved", reasonCode: `media-kind-mismatch-${expectedKind}-expected` };
      return { status: "available", reasonCode: "local-public-media-header-valid" };
    } catch (error) {
      return { status: "unresolved", reasonCode: (error as NodeJS.ErrnoException)?.code === "ENOENT" ? "public-static-file-not-found" : "public-static-file-unreadable" };
    } finally { await handle?.close().catch(() => undefined); }
  }
}
function classifyAssetPath(value: string): "data" | "external" | "relative" | "unsafe" | "other" {
  if (/^data:/i.test(value)) return "data";
  if (/^https?:\/\//i.test(value)) return "external";
  if (value.startsWith("//") || value.includes("\\") || value.includes("\0")) return "unsafe";
  if (value.startsWith("/") || value.startsWith("./")) {
    let decoded: string; try { decoded = decodeURIComponent(value); } catch { return "unsafe"; }
    if (decoded.split(/[/?#]/).some((part) => part === ".." || part === ".") || /%2e/i.test(value)) return "unsafe";
    return "relative";
  }
  return "other";
}
function collectAssetCandidates(data: SourceData): string[] {
  const found: string[] = [];
  const visit = (value: unknown, key = "") => {
    if (typeof value === "string" && /(?:image|before|after|video|thumbnail|avatar|\burl\b|media)/i.test(key) && value.length) found.push(value);
    else if (Array.isArray(value)) for (const item of value) visit(item, key);
    else if (isObject(value)) for (const [childKey, child] of Object.entries(value)) visit(child, childKey);
  };
  for (const key of [BACKUP_KEYS.categories, BACKUP_KEYS.specialists, BACKUP_KEYS.lookbook, BACKUP_KEYS.media, BACKUP_KEYS.sections, BACKUP_KEYS.history, BACKUP_KEYS.settings, BACKUP_KEYS.cmsContent]) visit(data[key]);
  return [...new Set(found)].slice(0, 10_000);
}
type SourceAssetReference = { entity: string; sourceRef: string; field: string; value: string };
function collectSourceAssetReferences(data: SourceData): SourceAssetReference[] {
  const refs: SourceAssetReference[] = [];
  const add = (entity: string, rows: unknown, fields: string[]) => {
    if (!Array.isArray(rows)) return;
    rows.forEach((row, index) => {
      if (!isObject(row)) return;
      for (const field of fields) if (isString(row[field]) && row[field]) refs.push({ entity, sourceRef: `${entity}-${String(index + 1).padStart(3, "0")}`, field: safeProperty(field), value: row[field] as string });
    });
  };
  add("categories", data[BACKUP_KEYS.categories], ["image"]);
  add("specialists", data[BACKUP_KEYS.specialists], ["image"]);
  add("lookbook", data[BACKUP_KEYS.lookbook], ["image", "beforeImage", "afterImage", "videoUrl", "videoThumbnail"]);
  add("media", data[BACKUP_KEYS.media], ["url"]);
  add("sections", data[BACKUP_KEYS.sections], ["image", "video"]);
  add("history", data[BACKUP_KEYS.history], ["beforeImage", "afterImage"]);
  const cmsValue = data[BACKUP_KEYS.cmsContent];
  const cms = isObject(cmsValue) ? cmsValue : {};
  add("cms-sections", cms.sections, ["image", "video"]);
  if (isObject(cms.hero)) for (const field of ["image", "video"]) if (isString(cms.hero[field]) && cms.hero[field]) refs.push({ entity: "cms-hero", sourceRef: "cms-hero-001", field, value: cms.hero[field] as string });
  return refs.slice(0, 10_000);
}
function mediaRelationEvidence(data: SourceData, mediaRows: unknown[]) {
  const usageRefs = collectMediaUsageRefs(data);
  const addIds = (entity: string, rows: unknown, fields: string[]) => {
    if (Array.isArray(rows)) for (const row of rows) if (isObject(row)) for (const field of fields) if (isString(row[field]) && row[field]) usageRefs.push({ entity, field, value: row[field] as string });
  };
  addIds("lookbook", data[BACKUP_KEYS.lookbook], ["imageMediaId", "beforeMediaId", "afterMediaId", "thumbnailMediaId", "videoMediaId"]);
  addIds("history", data[BACKUP_KEYS.history], ["beforeMediaId", "afterMediaId"]);
  addIds("sections", data[BACKUP_KEYS.sections], ["imageMediaId", "videoMediaId"]);
  const cmsValue = data[BACKUP_KEYS.cmsContent]; const cms = isObject(cmsValue) ? cmsValue : {};
  addIds("cmsContentSections", cms.sections, ["imageMediaId", "videoMediaId"]);
  if (isObject(cms.hero)) for (const field of ["imageMediaId", "videoMediaId"]) if (isString(cms.hero[field]) && cms.hero[field]) usageRefs.push({ entity: "cmsHero", field, value: cms.hero[field] as string });
  return (Array.isArray(mediaRows) ? mediaRows : []).map((media, index) => {
    const evidence = new Set<"public" | "private">();
    if (isObject(media)) for (const ref of usageRefs) {
      const pathId = ref.value.match(/^\/api\/(?:admin\/)?media\/([A-Za-z0-9_-]{1,200})(?:\/content)?$/)?.[1];
      const linked = isString(media.id) && (pathId === media.id || ref.value === media.id) || isString(media.url) && ref.value === media.url;
      if (!linked) continue;
      if (["lookbook", "sections", "cmsContentSections", "cmsHero"].includes(ref.entity)) evidence.add("public");
      if (ref.entity === "history") evidence.add("private");
    }
    const reasonCode = evidence.size > 1 ? "mixed-public-private-relations-no-safe-policy"
      : evidence.has("public") ? "public-relation-does-not-prove-ever-public"
      : evidence.has("private") ? "private-relation-does-not-prove-never-public"
      : "no-exact-trusted-relation-no-safe-policy";
    const explicitVisibilityPresent = isObject(media) && typeof media.isPublic === "boolean" && typeof media.everPublic === "boolean";
    return explicitVisibilityPresent ? null : { sourceRef: `media-${String(index + 1).padStart(3, "0")}`, reasonCode, relationEvidence: [...evidence].sort() };
  }).filter((entry): entry is NonNullable<typeof entry> => entry !== null).slice(0, 100);
}
function customerRoleDiagnostics(customers: SourceRecord[]) {
  return customers.flatMap((row, index) => row.role !== undefined && row.role !== "customer"
    ? [{ sourceRef: `customers-${String(index + 1).padStart(3, "0")}`, reasonCode: "untrusted-role-not-imported", safeMapping: "none" }]
    : []);
}
function unresolvedMappingDiagnostics(serviceRows: JsonRecord[], cms: JsonRecord) {
  const result: Array<{ collection: string; sourceRef: string; reasonCode: string }> = [];
  if (Object.keys(cms).length) result.push({ collection: "compound-cms", sourceRef: "cms-content-001", reasonCode: "compound-cms-is-not-a-single-persisted-entity" });
  return result;
}
function compareSettings(source: JsonRecord, snapshot: BrowserBackupPreviewSnapshot) {
  const fieldMap: Array<[string, unknown]> = [["brandName", snapshot.siteConfiguration?.brandName], ["brandShort", snapshot.siteConfiguration?.brandShort], ["tagline", snapshot.siteConfiguration?.tagline], ["statement", snapshot.siteConfiguration?.statement], ["city", snapshot.siteConfiguration?.city], ["location", snapshot.siteConfiguration?.location], ["locationShort", snapshot.siteConfiguration?.locationShort], ["whatsapp", snapshot.siteConfiguration?.whatsapp], ["whatsappDisplay", snapshot.siteConfiguration?.whatsappDisplay], ["mapsQuery", snapshot.siteConfiguration?.mapsQuery], ["currency", snapshot.siteConfiguration?.currency], ["workingHoursNote", snapshot.siteConfiguration?.workingHoursNote], ["seoTitle", snapshot.siteConfiguration?.seoTitle], ["seoDescription", snapshot.siteConfiguration?.seoDescription]];
  const conflicts = fieldMap.filter(([field, dbValue]) => Object.hasOwn(source, field) && normalized(source[field]) !== normalized(dbValue)).map(([field]) => field);
  if (Object.hasOwn(source, "depositGlobalEnabled") && source.depositGlobalEnabled !== (snapshot.salonSettings?.depositGlobalEnabled ?? false)) conflicts.push("depositGlobalEnabled");
  if (Object.hasOwn(source, "depositGlobalType") && source.depositGlobalType !== (snapshot.salonSettings?.depositGlobalType ?? "percent")) conflicts.push("depositGlobalType");
  if (Object.hasOwn(source, "depositGlobalValue") && source.depositGlobalValue !== (snapshot.salonSettings?.depositGlobalValue ?? 0)) conflicts.push("depositGlobalValue");
  if (Array.isArray(source.phones) && normalized(source.phones.map((row: JsonRecord) => [row.label, row.value, row.tel, row.wa ?? null])) !== normalized(snapshot.phones.map((row) => [row.label, row.value, row.telephone, row.whatsapp]))) conflicts.push("phones");
  if (Array.isArray(source.socialLinks) && normalized(source.socialLinks.map((row: JsonRecord) => [row.platform, row.url, row.icon])) !== normalized(snapshot.socialLinks.map((row) => [row.platform, row.url, row.icon]))) conflicts.push("socialLinks");
  if (Array.isArray(source.holidays) && normalized([...source.holidays].sort()) !== normalized(snapshot.holidays.map((row) => new Date(row.date).toISOString().slice(0, 10)).sort())) conflicts.push("holidays");
  const unknownFields = Object.keys(source).filter((key) => !SITE_SETTING_KEYS.has(key)).map(safeProperty);
  return { sourceFieldCount: Object.keys(source).length, existingConfigurationCount: Number(Boolean(snapshot.siteConfiguration)) + Number(Boolean(snapshot.salonSettings)), phoneCount: Array.isArray(source.phones) ? source.phones.length : 0, existingPhoneCount: snapshot.phones.length, socialLinkCount: Array.isArray(source.socialLinks) ? source.socialLinks.length : 0, existingSocialLinkCount: snapshot.socialLinks.length, holidayCount: Array.isArray(source.holidays) ? source.holidays.length : 0, existingHolidayCount: snapshot.counts.holidays ?? snapshot.holidays.length, fieldConflictCount: new Set(conflicts).size, fieldConflicts: [...new Set(conflicts)], unknownFields, unmappedFieldCount: unknownFields.length, noImportProposed: true, importability: "not-assessed" };
}

function assessSettingsImportability(source: JsonRecord, snapshot: BrowserBackupPreviewSnapshot, comparisonConflictFieldCount: number, duplicateSourceConflict = false) {
  if (duplicateSourceConflict) return { comparisonConflictFieldCount, independentlyImportableCount: 0, components: { siteConfiguration: 0, phones: 0, socialLinks: 0, salonSettings: 0, holidays: 0 }, existingValuesPreserved: true, noOverwriteProposed: true, duplicateSourceConflict: true };
  const siteKeys = ["brandName", "brandShort", "tagline", "statement", "city", "location", "locationShort", "whatsapp", "whatsappDisplay", "mapsQuery", "currency", "workingHoursNote", "seoTitle", "seoDescription"];
  const hasSiteValues = siteKeys.some((field) => Object.hasOwn(source, field));
  const validSiteValues = siteKeys.every((field) => !Object.hasOwn(source, field) || typeof source[field] === "string" && source[field].length <= 10_000);
  const phones = planPhoneSettings(Array.isArray(source.phones) ? source.phones : [], snapshot.phones);
  const socials = planSocialLinkSettings(Array.isArray(source.socialLinks) ? source.socialLinks : [], snapshot.socialLinks);
  const existingDates = new Set(snapshot.holidays.map((row) => new Date(row.date).toISOString().slice(0, 10)));
  const holidays = planHolidaySettings(Array.isArray(source.holidays) ? source.holidays : [], existingDates);
  const depositSpecified = ["depositGlobalEnabled", "depositGlobalType", "depositGlobalValue"].some((field) => Object.hasOwn(source, field));
  const salonSettings = Number(depositSpecified && !snapshot.salonSettings && validSettingsSalonDeposit(source));
  const siteConfiguration = Number(!snapshot.siteConfiguration && (phones.candidates.length > 0 || socials.candidates.length > 0 || validSiteValues && hasSiteValues));
  const components = { siteConfiguration, phones: phones.candidates.length, socialLinks: socials.candidates.length, salonSettings, holidays: holidays.candidates.length };
  const independentlyImportableCount = Object.values(components).reduce((sum, count) => sum + count, 0);
  return { comparisonConflictFieldCount, independentlyImportableCount, components, existingValuesPreserved: true, noOverwriteProposed: true };
}

function buildReferenceReport(records: Record<RecordEntity, SourceRecord[]>, snapshot: BrowserBackupPreviewSnapshot) {
  const ids = (entity: RecordEntity) => new Set(records[entity].map((row) => row.id));
  const categoryIds = ids("categories"), specialistIds = ids("specialists"), customerIds = ids("customers"), bookingIds = ids("bookings");
  const invalid: Record<string, number> = {}, add = (key: string) => { invalid[key] = (invalid[key] ?? 0) + 1; };
  for (const row of records.categories) if (row.parentId && !categoryIds.has(String(row.parentId)) && !snapshot.categoryReferenceIds.includes(String(row.parentId))) add("category.parentId");
  for (const row of records.specialists) for (const id of row.categoryIds as string[]) if (!categoryIds.has(id) && !snapshot.categoryReferenceIds.includes(id)) add("specialist.categoryIds");
  for (const row of records.bookings) {
    for (const field of ["categoryId", "subCategoryId", "serviceId"] as const) if (row[field] && !categoryIds.has(String(row[field])) && !snapshot.categoryReferenceIds.includes(String(row[field]))) add(`booking.${field}`);
    if (row.specialistId && !specialistIds.has(String(row.specialistId)) && !snapshot.specialistReferenceIds.includes(String(row.specialistId))) add("booking.specialistId");
    if (row.customerId && !customerIds.has(String(row.customerId)) && !snapshot.customerReferenceIds.includes(String(row.customerId))) add("booking.customerId");
  }
  for (const row of records.history) {
    if (!customerIds.has(String(row.customerId)) && !snapshot.customerReferenceIds.includes(String(row.customerId))) add("history.customerId");
    if (row.bookingId && !bookingIds.has(String(row.bookingId)) && !snapshot.bookingReferenceIds.includes(String(row.bookingId))) add("history.bookingId");
    if (row.categoryId && !categoryIds.has(String(row.categoryId)) && !snapshot.categoryReferenceIds.includes(String(row.categoryId))) add("history.categoryId");
    if (row.specialistId && !specialistIds.has(String(row.specialistId)) && !snapshot.specialistReferenceIds.includes(String(row.specialistId))) add("history.specialistId");
  }
  for (const row of records.lookbook) for (const field of ["categoryId", "subCategoryId"] as const) if (row[field] && !categoryIds.has(String(row[field])) && !snapshot.categoryReferenceIds.includes(String(row[field]))) add(`lookbook.${field}`);
  for (const row of records.notifications) if (!customerIds.has(String(row.customerId)) && !snapshot.customerReferenceIds.includes(String(row.customerId))) add("notification.customerId");
  return { invalidReferenceCount: Object.values(invalid).reduce((sum, count) => sum + count, 0), invalidReferencesByField: invalid, missingDependencyCount: Object.values(invalid).reduce((sum, count) => sum + count, 0), checkedAgainstBrowserSourceAndPostgres: true };
}
function buildCustomerReport(source: SourceRecord[], dbRows: DbRecord[], existingCount: number) {
  const phoneMap = new Map<string, DbRecord[]>(), emailMap = new Map<string, DbRecord[]>(), idMap = new Map(dbRows.map((row) => [String(row.id), row]));
  const add = (map: Map<string, DbRecord[]>, value: unknown, row: DbRecord) => {
    if (typeof value !== "string" || !value.trim()) return;
    const key = value.trim().toLowerCase(); map.set(key, [...(map.get(key) ?? []), row]);
  };
  for (const row of dbRows) { add(phoneMap, row.phone, row); add(emailMap, row.email, row); }
  const sourcePhones = new Map<string, number>(), sourceEmails = new Map<string, number>();
  for (const row of source) {
    const phone = getString(row, "phone").trim().toLowerCase(), email = getString(row, "email").trim().toLowerCase();
    if (phone) sourcePhones.set(phone, (sourcePhones.get(phone) ?? 0) + 1);
    if (email) sourceEmails.set(email, (sourceEmails.get(email) ?? 0) + 1);
  }
  const conflicts = source.map((row, index) => {
    const kinds = new Set<string>(), matches = new Set<string>(); const idRecord = idMap.get(row.id);
    const phone = getString(row, "phone").trim().toLowerCase(), email = getString(row, "email").trim().toLowerCase();
    for (const match of phoneMap.get(phone) ?? []) if (String(match.id) !== row.id) { kinds.add("phone-collision"); matches.add(String(match.id)); }
    for (const match of emailMap.get(email) ?? []) if (String(match.id) !== row.id) { kinds.add("email-collision"); matches.add(String(match.id)); }
    const duplicateSource = (phone && (sourcePhones.get(phone) ?? 0) > 1) || (email && (sourceEmails.get(email) ?? 0) > 1);
    if (duplicateSource) kinds.add("duplicate-source-identity");
    if (idRecord && (phone !== String(idRecord.phone ?? "").trim().toLowerCase() || email !== String(idRecord.email ?? "").trim().toLowerCase())) kinds.add("id-contact-field-difference");
    if (!kinds.size) return null;
    if (idRecord) matches.add(String(idRecord.id));
    return { sourceRef: safeRef(index), conflictKinds: [...kinds], databaseMatchCount: matches.size, ambiguous: Boolean(duplicateSource) || matches.size > 1 };
  }).filter(Boolean);
  const summary = summarizeEntity(source, dbRows, existingCount, CUSTOMER_FIELDS);
  const duplicates = uniqueCounts(source);
  const eligible = source.filter((row) => typeof row.password === "string" && row.password.length > 0).length;
  return {
    ...summary,
    identityConflictCount: conflicts.length,
    identityConflicts: conflicts.slice(0, 100),
    identityConflictRefsOmitted: Math.max(0, conflicts.length - 100),
    eligibleCredentialRecordCount: eligible,
    credentialValuesReturned: false,
    automaticMergeProposed: false,
    mergeRule: "No match is merged automatically; phone/email are checked only for conflicts and never used to infer booking ownership.",
    noImportProposed: true,
    importability: "not-assessed",
    duplicateIdentifierCount: duplicates.duplicates,
  };
}
function safeUnknownFields(settings: JsonRecord) { return Object.keys(settings).filter((key) => !SITE_SETTING_KEYS.has(key)).map(safeProperty); }

function collectMediaUsageRefs(data: SourceData): Array<{ entity: string; field: string; value: string }> {
  const refs: Array<{ entity: string; field: string; value: string }> = [];
  const addRows = (entity: string, rows: unknown, fields: string[]) => {
    if (!Array.isArray(rows)) return;
    for (const row of rows) if (isObject(row)) for (const field of fields) if (isString(row[field]) && row[field]) refs.push({ entity, field, value: row[field] as string });
  };
  addRows("categories", data[BACKUP_KEYS.categories], ["image"]);
  addRows("specialists", data[BACKUP_KEYS.specialists], ["image"]);
  addRows("lookbook", data[BACKUP_KEYS.lookbook], ["image", "beforeImage", "afterImage", "videoUrl", "videoThumbnail"]);
  addRows("history", data[BACKUP_KEYS.history], ["beforeImage", "afterImage"]);
  addRows("sections", data[BACKUP_KEYS.sections], ["image", "video"]);
  const cmsValue = data[BACKUP_KEYS.cmsContent];
  const cms: JsonRecord = isObject(cmsValue) ? cmsValue : {};
  addRows("cmsContentSections", cms.sections, ["image", "video"]);
  if (isObject(cms.hero)) for (const field of ["image", "video"]) if (isString(cms.hero[field]) && cms.hero[field]) refs.push({ entity: "cmsHero", field, value: cms.hero[field] as string });
  return refs.slice(0, 10_000);
}
function analyzeMediaRelationships(data: SourceData, dbMediaIds: string[]) {
  const mediaValue = data[BACKUP_KEYS.media];
  const mediaRows: unknown[] = Array.isArray(mediaValue) ? mediaValue : [];
  const sourceMediaUrls = new Set<string>(mediaRows.flatMap((row: unknown) => isObject(row) && isString(row.url) ? [row.url] : []));
  const refs = collectMediaUsageRefs(data);
  let browserLibraryMatches = 0, unlinkedReferences = 0, dbMediaIdsFound = 0, dbMediaIdsMissing = 0, historyImageReferences = 0;
  const byEntity: Record<string, number> = {};
  for (const ref of refs) {
    byEntity[ref.entity] = (byEntity[ref.entity] ?? 0) + 1;
    if (ref.entity === "history") historyImageReferences++;
    if (sourceMediaUrls.has(ref.value)) browserLibraryMatches++; else unlinkedReferences++;
    const id = ref.value.match(/^\/api\/(?:admin\/)?media\/([^/?#]+)(?:\/content)?$/)?.[1];
    if (id) { if (dbMediaIds.includes(id)) dbMediaIdsFound++; else dbMediaIdsMissing++; }
  }
  return { referenceCount: refs.length, referencesByEntity: byEntity, matchedBrowserMediaLibraryUrlCount: browserLibraryMatches, notMatchedToBrowserMediaLibraryCount: unlinkedReferences, databaseMediaIdReferenceCount: dbMediaIdsFound, missingDatabaseMediaIdReferenceCount: dbMediaIdsMissing, customerHistoryImageReferenceCount: historyImageReferences, mediaVisibilityChangesProposed: 0 };
}
function collectMediaIds(data: SourceData): string[] {
  const ids = new Set<string>();
  const visit = (value: unknown) => {
    if (Array.isArray(value)) for (const child of value) visit(child);
    else if (isObject(value)) for (const [key, child] of Object.entries(value)) {
      if (/MediaId$/.test(key) && isString(child) && child.length <= 200) ids.add(child);
      else visit(child);
    }
  };
  for (const key of [BACKUP_KEYS.lookbook, BACKUP_KEYS.history, BACKUP_KEYS.sections, BACKUP_KEYS.cmsContent]) visit(data[key]);
  return [...ids];
}

export class BrowserBackupPreviewService {
  constructor(private readonly repository: BrowserBackupPreviewRepository, private readonly assets: AssetReferenceResolver = new PublicStaticAssetResolver()) {}
  async preview(input: unknown) {
    let parsed: ReturnType<typeof validateBackup>;
    try { parsed = validateBackup(input); } catch (error) { if (error instanceof PreviewInputError) throw error; throw new PreviewInputError("INVALID_BACKUP"); }
    const { records, data } = parsed;
    const cmsValue = data[BACKUP_KEYS.cmsContent];
    const cms: JsonRecord = isObject(cmsValue) ? cmsValue : {};
    const nestedSettings = isObject(cms.settings) ? cms.settings : {};
    const settings: JsonRecord = isObject(data[BACKUP_KEYS.settings]) ? data[BACKUP_KEYS.settings] as JsonRecord : nestedSettings;
    const duplicateSettingsConflict = isObject(data[BACKUP_KEYS.settings]) && isObject(cms.settings) && JSON.stringify(data[BACKUP_KEYS.settings]) !== JSON.stringify(cms.settings);
    const cmsSections = Array.isArray(cms.sections) ? cms.sections.filter(isObject) : [];
    const cmsHero = isObject(cms.hero) ? cms.hero : {};
    const serviceRows = (data[BACKUP_KEYS.services] ?? []) as JsonRecord[];
    const categoryIds = records.categories.map((row) => row.id), specialistIds = records.specialists.map((row) => row.id), customers = records.customers;
    const holidayDates = Array.isArray(settings.holidays) ? settings.holidays.filter(isString) : [];
    const assetCandidates = collectAssetCandidates(data);
    const sourceAssetReferences = collectSourceAssetReferences(data);
    const serverMediaPathIds = assetCandidates.map((value) => value.match(/^\/api\/(?:admin\/)?media\/([^/?#]+)(?:\/content)?$/)?.[1]).filter(isString);
    const query: BrowserBackupPreviewQuery = {
      categoryIds, categorySlugs: records.categories.map((row) => getString(row, "slug")), specialistIds,
      customerIds: customers.map((row) => row.id), customerPhones: customers.map((row) => getString(row, "phone")).filter(Boolean), customerEmails: customers.map((row) => getString(row, "email")).filter(Boolean),
      bookingIds: records.bookings.map((row) => row.id), historyIds: records.history.map((row) => row.id), lookbookIds: records.lookbook.map((row) => row.id), mediaIds: records.media.map((row) => row.id),
      sectionIds: records.sections.map((row) => row.id), sectionKeys: records.sections.map((row) => getString(row, "key")), notificationIds: records.notifications.map((row) => row.id), auditIds: records.audit.map((row) => row.id),
      categoryReferenceIds: [...new Set([...records.categories.map((row) => row.parentId), ...serviceRows.map((row) => row.categoryId), ...records.specialists.flatMap((row) => row.categoryIds as string[]), ...records.bookings.flatMap((row) => [row.categoryId, row.subCategoryId, row.serviceId]), ...records.history.map((row) => row.categoryId), ...records.lookbook.flatMap((row) => [row.categoryId, row.subCategoryId])].filter(isString))],
      specialistReferenceIds: [...new Set([...specialistIds, ...records.bookings.map((row) => row.specialistId), ...records.history.map((row) => row.specialistId)].filter(isString))],
      customerReferenceIds: [...new Set([...customers.map((row) => row.id), ...records.bookings.map((row) => row.customerId), ...records.history.map((row) => row.customerId), ...records.notifications.map((row) => row.customerId)].filter(isString))],
      bookingReferenceIds: [...new Set([...records.bookings.map((row) => row.id), ...records.history.map((row) => row.bookingId)].filter(isString))],
      mediaReferenceIds: [...new Set([...records.media.map((row) => row.id), ...collectMediaIds(data), ...serverMediaPathIds])], legacyServiceIds: serviceRows.map((row) => getString(row, "id")).filter(Boolean), holidayDates,
    };
    const snapshot = await this.repository.readSnapshot(query);
    const unknownFields: Record<string, string[]> = {};
    for (const entity of Object.keys(ENTITY_KEYS) as RecordEntity[]) collectUnknownFields(entity, records[entity], knownFields[entity], unknownFields);
    collectUnknownFields("services", serviceRows, new Set(["id", "name", "nameFa", "nameEn", "categoryId", "price", "durationMinutes"]), unknownFields);
    const cmsUnknown = Object.keys(cms).filter((field) => !["sections", "settings", "hero"].includes(field)).map(safeProperty);
    if (cmsUnknown.length) unknownFields.cmsContent = cmsUnknown;
    const cmsSectionUnknown = new Set<string>(); for (const row of cmsSections) for (const field of Object.keys(row)) if (!knownFields.sections.has(field)) cmsSectionUnknown.add(safeProperty(field));
    if (cmsSectionUnknown.size) unknownFields.cmsContentSections = [...cmsSectionUnknown].sort();
    const nestedCmsSettingsUnknown = isObject(cms.settings) ? safeUnknownFields(cms.settings) : [];
    if (nestedCmsSettingsUnknown.length) unknownFields.cmsContentSettings = nestedCmsSettingsUnknown;
    const nestedHeroUnknown = Object.keys(cmsHero).filter((field) => !["titleFa", "titleEn", "subtitle", "description", "image", "video", "ctaPrimary", "ctaSecondary"].includes(field)).map(safeProperty);
    if (nestedHeroUnknown.length) unknownFields.cmsHero = nestedHeroUnknown;

    const categoryResult = summarizeEntity(records.categories, snapshot.categories, snapshot.counts.categories ?? 0, CATEGORY_FIELDS);
    const specialistBase = summarizeEntity(records.specialists, snapshot.specialists, snapshot.counts.specialists ?? 0, SPECIALIST_FIELDS);
    const specialistResult = { ...specialistBase, scheduleConflictCount: specialistBase.fieldConflicts.filter((entry) => entry.fields.includes("workingHours") || entry.fields.includes("daysOff")).length, categoryLinkConflictCount: specialistBase.fieldConflicts.filter((entry) => entry.fields.includes("categoryIds")).length };
    const bookingResult = summarizeEntity(records.bookings, snapshot.bookings, snapshot.counts.bookings ?? 0, BOOKING_FIELDS);
    const historyResult = summarizeEntity(records.history, snapshot.history, snapshot.counts.history ?? 0, HISTORY_FIELDS);
    const lookbookResult = summarizeEntity(records.lookbook, snapshot.lookbook, snapshot.counts.lookbook ?? 0, LOOKBOOK_FIELDS);
    const mediaResult = summarizeEntity(records.media, snapshot.media, snapshot.counts.media ?? 0, MEDIA_FIELDS);
    const sectionsResult = summarizeEntity(records.sections, snapshot.sections, snapshot.counts.sections ?? 0, SECTION_FIELDS);
    const notificationResult = summarizeEntity(records.notifications, snapshot.notifications, snapshot.counts.notifications ?? 0, NOTIFICATION_FIELDS);
    const auditResult = summarizeEntity(records.audit, snapshot.audit, snapshot.counts.audit ?? 0, AUDIT_FIELDS);
    const customerReport = buildCustomerReport(customers, snapshot.customers, snapshot.counts.customers ?? 0);
    const settingsReport = compareSettings(settings, snapshot);
    const categoryUniqueConflicts = records.categories.filter((row) => snapshot.categories.some((db) => db.slug === row.slug && db.id !== row.id)).length;
    const sectionUniqueConflicts = records.sections.filter((row) => snapshot.sections.some((db) => db.key === row.key && db.id !== row.id)).length;
    const references = buildReferenceReport(records, snapshot);
    const mediaRelationships = analyzeMediaRelationships(data, snapshot.mediaReferenceIds);

    const assetCounts = { applicationRelative: 0, external: 0, dataUrl: 0, unsafe: 0, other: 0, checkedStatic: 0, foundStatic: 0, missingStatic: 0, serverMediaReferences: 0, databaseMediaIdReferences: 0, missingDatabaseMediaIdReferences: 0 };
    const assetRefs: Array<{ ref: string; status: string }> = [];
    for (const candidate of assetCandidates) {
      const type = classifyAssetPath(candidate);
      if (type === "data") assetCounts.dataUrl++;
      else if (type === "external") assetCounts.external++;
      else if (type === "unsafe") { assetCounts.unsafe++; assetRefs.push({ ref: `asset-${randomBytes(6).toString("hex")}`, status: "unsafe-path" }); }
      else if (type === "relative") {
        assetCounts.applicationRelative++;
        const endpointId = candidate.match(/^\/api\/(?:admin\/)?media\/([^/?#]+)(?:\/content)?$/)?.[1];
        if (endpointId) {
          assetCounts.serverMediaReferences++;
          if (snapshot.mediaReferenceIds.includes(endpointId)) assetCounts.databaseMediaIdReferences++; else assetCounts.missingDatabaseMediaIdReferences++;
          assetRefs.push({ ref: `asset-${randomBytes(6).toString("hex")}`, status: snapshot.mediaReferenceIds.includes(endpointId) ? "database-media-id-found-but-bytes-unverified" : "database-media-id-not-found" });
          continue;
        }
        assetCounts.checkedStatic++;
        let exists = false; try { exists = await this.assets.check(candidate); } catch { exists = false; }
        if (exists) assetCounts.foundStatic++; else { assetCounts.missingStatic++; assetRefs.push({ ref: `asset-${randomBytes(6).toString("hex")}`, status: "missing-or-unresolved" }); }
      } else assetCounts.other++;
    }

    const videoAssetDiagnostics = await Promise.all(sourceAssetReferences.filter((ref) => ["videoUrl", "video"].includes(ref.field)).slice(0, 100).map(async (ref) => {
      const endpointId = ref.value.match(/^\/api\/(?:admin\/)?media\/([^/?#]+)(?:\/content)?$/)?.[1];
      let diagnostic: AssetDiagnostic;
      if (endpointId) diagnostic = { status: "unresolved", reasonCode: snapshot.mediaReferenceIds.includes(endpointId) ? "stored-media-id-found-bytes-unverified" : "stored-media-id-not-found" };
      else if (this.assets.diagnose) diagnostic = await this.assets.diagnose(ref.value, "video").catch(() => ({ status: "unresolved", reasonCode: "static-media-check-failed" } as AssetDiagnostic));
      else if (classifyAssetPath(ref.value) === "external") diagnostic = { status: "unresolved", reasonCode: "external-url-not-fetched" };
      else if (classifyAssetPath(ref.value) === "unsafe") diagnostic = { status: "unresolved", reasonCode: "unsafe-path-rejected" };
      else diagnostic = await this.assets.check(ref.value).then((exists): AssetDiagnostic => exists ? { status: "available", reasonCode: "local-static-existence-only-bytes-unverified" } : { status: "unresolved", reasonCode: "public-static-file-missing-or-unresolved" }).catch((): AssetDiagnostic => ({ status: "unresolved", reasonCode: "public-static-file-missing-or-unresolved" }));
      return { sourceRef: ref.sourceRef, collection: ref.entity, field: ref.field, status: diagnostic.status, reasonCode: diagnostic.reasonCode };
    }));
    const mediaPolicyDiagnostics = mediaRelationEvidence(data, records.media);
    const roleDiagnostics = customerRoleDiagnostics(records.customers);
    const mappingDiagnostics = unresolvedMappingDiagnostics(serviceRows, cms);
    const allowedServiceFields = new Set(["id", "name", "nameFa", "nameEn", "categoryId", "price", "durationMinutes"]);
    const seenServiceIds = new Set<string>();
    const sourceServiceIdCounts = new Map<string, number>();
    for (const row of serviceRows) if (typeof row.id === "string") sourceServiceIdCounts.set(row.id, (sourceServiceIdCounts.get(row.id) ?? 0) + 1);
    const duplicateServiceIds = new Set([...sourceServiceIdCounts].filter(([, count]) => count > 1).map(([id]) => id));
    const existingServiceIds = new Set(snapshot.legacyServiceIds ?? []);
    const serviceStatusCounts = { importable: 0, conflicting: 0, skipped: 0 };
    for (const row of serviceRows) {
      const id = row.id;
      const valid = typeof id === "string" && /^[A-Za-z0-9_-]{1,200}$/.test(id)
        && Object.keys(row).every((key) => allowedServiceFields.has(key))
        && ["name", "nameFa", "nameEn"].every((key) => row[key] === undefined || typeof row[key] === "string" && row[key].length <= 1000)
        && ["price", "durationMinutes"].every((key) => row[key] == null || Number.isSafeInteger(row[key]))
        && (row.categoryId == null || typeof row.categoryId === "string" && /^[A-Za-z0-9_-]{1,200}$/.test(row.categoryId) && (records.categories.some((category) => category.id === row.categoryId) || snapshot.categoryReferenceIds.includes(row.categoryId)));
      if (!valid) serviceStatusCounts.skipped++;
      else if (existingServiceIds.has(id) || duplicateServiceIds.has(id) || seenServiceIds.has(id)) serviceStatusCounts.conflicting++;
      else serviceStatusCounts.importable++;
      if (typeof id === "string") seenServiceIds.add(id);
    }
    const settingsImportabilityAssessment = assessSettingsImportability(settings, snapshot, settingsReport.fieldConflictCount, duplicateSettingsConflict);

    const duplicateCounts: Record<string, number> = {};
    for (const entity of Object.keys(ENTITY_KEYS) as RecordEntity[]) duplicateCounts[entity] = uniqueCounts(records[entity]).duplicates;
    duplicateCounts.services = serviceRows.filter((row) => isString(row.id)).length - new Set(serviceRows.filter((row) => isString(row.id)).map((row) => row.id)).size;
    duplicateCounts.cmsSections = cmsSections.filter((row) => isString(row.id)).length - new Set(cmsSections.filter((row) => isString(row.id)).map((row) => row.id)).size;
    const cmsSectionRecords = cmsSections.filter((row): row is SourceRecord => isString(row.id));
    const cmsSectionsWithoutIdCount = cmsSections.length - cmsSectionRecords.length;
    const cmsSectionMatches = summarizeEntity(cmsSectionRecords, snapshot.sections, snapshot.counts.sections ?? 0, SECTION_FIELDS, cmsSections.length);
    const heroFields: FieldMapping[] = [
      ...mappings([["titleFa", "titleFa"], ["titleEn", "titleEn"], ["subtitle", "subtitle"], ["description", "description"], ["ctaPrimary", "ctaPrimary"], ["ctaSecondary", "ctaSecondary"]]),
      { source: "image", database: "imageUrl", verification: "reference-only" },
      { source: "video", database: "videoUrl", verification: "reference-only" },
    ];
    const heroFieldConflicts = snapshot.cmsHero ? recordDifferences(cmsHero, snapshot.cmsHero, heroFields) : heroFields.filter((field) => Object.hasOwn(cmsHero, field.source)).map((field) => field.source);
    const cmsSettingsReport = isObject(cms.settings) ? compareSettings(cms.settings, snapshot) : null;
    const cmsHeroUnverifiedFields = heroFields.filter((field) => !Object.hasOwn(cmsHero, field.source) || field.verification === "reference-only").map((field) => field.verification === "reference-only" ? `${field.source}AssetBytes` : field.source);
    const dbCounts = { ...snapshot.counts, siteConfiguration: snapshot.siteConfiguration ? 1 : 0, salonSettings: snapshot.salonSettings ? 1 : 0, phones: snapshot.phones.length, socialLinks: snapshot.socialLinks.length, cmsHero: snapshot.cmsHero ? 1 : 0 };
    const cleanupPresent = Object.hasOwn(data, BACKUP_KEYS.cleanupMarker);
    const missingKeys = (requireObject(requireObject(parsed.backup.inventory).localStorage).missingKeys as string[]);
    const idRefs = collectMediaIds(data), missingMediaIds = idRefs.filter((id) => !snapshot.mediaReferenceIds.includes(id));

    return {
      validation: { status: parsed.unavailableDigests ? "valid-with-unverified-digests" : "valid", format: BROWSER_BACKUP_FORMAT, schemaVersion: BROWSER_BACKUP_SCHEMA_VERSION, integrity: { exportedValues: Object.keys(data).length, verifiedSha256: parsed.verifiedDigests, unavailableSha256: parsed.unavailableDigests, tamperedValues: 0 } },
      sourceCounts: Object.fromEntries(Object.entries(ENTITY_KEYS).map(([entity, key]) => [entity, records[entity as RecordEntity].length])),
      auxiliarySourceCounts: { settingsTopLevelFields: Object.keys(settings).length, settingsSourcePresent: Object.hasOwn(data, BACKUP_KEYS.settings), cleanupMarkerPresent: cleanupPresent, services: serviceRows.length, cmsSections: cmsSections.length, cmsContentPresent: Object.hasOwn(data, BACKUP_KEYS.cmsContent), cmsHeroPresent: Object.hasOwn(cms, "hero"), missingSupportedKeys: missingKeys.length },
      existingPostgresCounts: dbCounts,
      comparisonSemantics: {
        exact: "An ID-matched source record with no compared field conflict and no omitted, unmapped, unsupported, or media-byte-unverified field.",
        fieldConflict: "At least one explicitly mapped value differs; only safe field names and opaque source references are returned.",
        incomplete: "At least one source field is omitted, unmapped, unsupported, or cannot be verified; this is never counted as exact.",
        media: "Matching path/URL strings prove reference-string equality only, never stored asset-byte equality.",
        otherStatuses: ["missing-id", "duplicate-id", "identity-collision", "invalid-relationship", "unmapped-or-unsupported"],
        importability: "not-assessed",
      },
      entities: {
        categories: { ...categoryResult, uniqueSlugConflictCount: categoryUniqueConflicts, invalidParentReferenceCount: references.invalidReferencesByField["category.parentId"] ?? 0, authority: "PostgreSQL remains authoritative; no overwrite proposed." },
        specialists: { ...specialistResult, invalidCategoryReferenceCount: references.invalidReferencesByField["specialist.categoryIds"] ?? 0, authority: "PostgreSQL remains authoritative; schedule clock conversion is not proposed." },
        bookings: { ...bookingResult, customerPhoneMatchingUsed: false, emptySourcePolicy: "An empty browser collection is informational and never a delete instruction." },
        customers: customerReport,
        history: { ...historyResult, emptySourcePolicy: "An empty browser collection is informational and never a delete instruction; private media remains private." },
        lookbook: { ...lookbookResult, invalidCategoryReferenceCount: (references.invalidReferencesByField["lookbook.categoryId"] ?? 0) + (references.invalidReferencesByField["lookbook.subCategoryId"] ?? 0), mediaReferencesRequireReview: true },
        media: { ...mediaResult, mediaVisibilityChanged: false, visibilityPolicy: "No public/private changes are proposed. Browser references do not prove PostgreSQL contains file bytes." },
        sections: { ...sectionsResult, uniqueKeyConflictCount: sectionUniqueConflicts, mediaReferencesRequireReview: true },
        settings: settingsReport,
        notifications: { ...notificationResult, emptySourcePolicy: "An empty browser collection never deletes PostgreSQL notifications." },
        audit: { ...auditResult, emptySourcePolicy: "An empty browser collection never deletes PostgreSQL activity logs." },
        services: { sourceCount: serviceRows.length, existingPostgresCount: existingServiceIds.size, recordsNotSafelyMapped: serviceStatusCounts.skipped, unverifiedRecordCount: 0, unverifiedFields: [], comparisonStatusCounts: { ...serviceStatusCounts, unmappedOrUnsupported: 0 }, importability: "assessed-by-import-planner", mapping: "LegacyService records are imported separately from bookable ServiceCategory records." },
        cmsContent: { sourcePresent: Object.hasOwn(data, BACKUP_KEYS.cmsContent), recordsNotSafelyMapped: Object.keys(cms).length ? 1 : 0, unverifiedFields: Object.keys(cms).map(safeProperty).sort(), comparisonStatusCounts: { unmappedOrUnsupported: Object.keys(cms).length ? 1 : 0 }, exactFieldMatchCount: 0, importability: "not-assessed", sections: { ...cmsSectionMatches, recordsWithoutId: cmsSectionsWithoutIdCount }, hero: { sourcePresent: Object.hasOwn(cms, "hero"), existingPostgresCount: snapshot.cmsHero ? 1 : 0, fieldConflictCount: heroFieldConflicts.length, fieldConflicts: heroFieldConflicts, unverifiedFields: [...new Set(cmsHeroUnverifiedFields)], exactFieldMatchCount: 0, noImportProposed: true, importability: "not-assessed" }, nestedSettings: cmsSettingsReport, mapping: "Compound CMS content has no direct table; sections/settings/hero are compared to their own PostgreSQL models, but no compound import mapping is approved." },
        cleanupMarker: { sourcePresent: cleanupPresent, existingPostgresCount: 0, includedAsProvenanceOnly: true },
      },
      references: { ...references, invalidMediaIdReferenceCount: missingMediaIds.length },
      duplicateIdentifiers: duplicateCounts,
      customerIdentityConflicts: { count: customerReport.identityConflictCount, refs: customerReport.identityConflicts, automaticMergeProposed: false },
      passwordMigration: { eligibleCredentialRecordCount: customerReport.eligibleCredentialRecordCount, plaintextValuesReturned: false, importPolicy: "در Commit فقط هش scrypt نمک‌دار و سازگار با ورود ساخته می‌شود؛ رمز خالی، غایب یا بیش از ۱۰۲۴ نویسه پشتیبانی نمی‌شود. متن‌خام هرگز در پاسخ یا پایگاه‌داده ذخیره نمی‌شود." },
      mediaPathAnalysis: { ...assetCounts, relationships: mediaRelationships, checkedPathRefs: assetRefs.slice(0, 100), omittedPathRefs: Math.max(0, assetRefs.length - 100), videoAssetDiagnostics, mediaPolicyDiagnostics, externalNetworkRequestsMade: 0, fileUploadsMade: 0, visibilityChangesProposed: 0 },
      customerRoleDiagnostics: roleDiagnostics,
      mappingDiagnostics,
      settingsImportabilityAssessment,
      unknownFields,
      unknownLocalStorageKeyCount: (requireObject(requireObject(parsed.backup.inventory).localStorage).unresolvedKeys as unknown[]).length,
      unmappedRecordCounts: { services: 0, cmsContent: Object.keys(cms).length ? 1 : 0, customerHistoryMediaUrlOnly: records.history.filter((row) => Boolean(row.beforeImage || row.afterImage)).length },
      recordsCannotYetBeSafelyMapped: [ ...(Object.keys(cms).length ? ["cmsContent"] : []), ...(settingsReport.unknownFields.length ? ["unknown-site-settings"] : []), ...(specialistResult.fieldConflictCount ? ["specialist-field-conflicts"] : []), ...(categoryResult.fieldConflictCount ? ["category-field-conflicts"] : []), ...(categoryUniqueConflicts ? ["category-slug-unique-conflicts"] : []), ...(customerReport.identityConflictCount ? ["customer-identity-conflicts"] : []), ...(customerReport.idMatchIncompleteCount ? ["customer-comparison-incomplete"] : []), ...(bookingResult.idMatchIncompleteCount ? ["booking-comparison-incomplete"] : []), ...(historyResult.idMatchIncompleteCount ? ["history-comparison-incomplete"] : []), ...(mediaResult.idMatchIncompleteCount ? ["media-comparison-incomplete"] : []), ...(auditResult.idMatchIncompleteCount ? ["audit-comparison-incomplete"] : []), ...(assetCounts.unsafe ? ["unsafe-media-paths"] : []), ...(assetCounts.missingStatic ? ["missing-static-media-paths"] : []), ...(missingMediaIds.length ? ["unresolved-media-id-references"] : []), ...(settingsReport.fieldConflictCount ? ["site-settings-conflicts"] : [])],
      noImportProposed: true, noDatabaseWritesPerformed: true, confirmation: "No database writes performed",
      privacy: { customerNamesReturned: false, phonesReturned: false, emailsReturned: false, passwordsReturned: false, fullMediaUrlsReturned: false, requestBodyLogged: false, cacheControl: "no-store" },
    };
  }
}

export class PrismaBrowserBackupPreviewRepository implements BrowserBackupPreviewRepository {
  constructor(private readonly prisma: PrismaClientLike) {}
  async readSnapshot(q: BrowserBackupPreviewQuery): Promise<BrowserBackupPreviewSnapshot> {
    const whereIds = (ids: string[]) => ids.length ? { id: { in: ids } } : { id: "__preview_empty__" };
    const orValues = (ids: string[], uniqueField?: string, values: string[] = []) => { const OR: any[] = []; if (ids.length) OR.push({ id: { in: ids } }); if (uniqueField && values.length) OR.push({ [uniqueField]: { in: values } }); return OR.length ? { OR } : { id: "__preview_empty__" }; };
    const [counts, categories, specialists, customers, bookings, history, lookbook, media, sections, notifications, audit, siteConfiguration, salonSettings, phones, socialLinks, holidays, cmsHero, categoryReferences, specialistReferences, customerReferences, bookingReferences, mediaReferences, legacyServiceRows] = await Promise.all([
      Promise.all([this.prisma.serviceCategory.count(), this.prisma.specialist.count(), this.prisma.booking.count(), this.prisma.customerProfile.count(), this.prisma.customerServiceHistory.count(), this.prisma.lookbookEntry.count(), this.prisma.mediaAsset.count(), this.prisma.cmsSection.count(), this.prisma.customerNotification.count(), this.prisma.activityLog.count(), this.prisma.holiday.count()]).then(([categoriesCount, specialistsCount, bookingsCount, customersCount, historyCount, lookbookCount, mediaCount, sectionsCount, notificationsCount, auditCount, holidayCount]) => ({ categories: categoriesCount, specialists: specialistsCount, bookings: bookingsCount, customers: customersCount, history: historyCount, lookbook: lookbookCount, media: mediaCount, sections: sectionsCount, notifications: notificationsCount, audit: auditCount, holidays: holidayCount })),
      this.prisma.serviceCategory.findMany({ where: orValues(q.categoryIds, "slug", q.categorySlugs), select: { id: true, slug: true, nameFa: true, nameEn: true, descriptionFa: true, descriptionEn: true, image: true, icon: true, parentId: true, sortOrder: true, isActive: true, color: true, priceToman: true, priceMaxToman: true, durationMinutes: true, depositEnabled: true, depositType: true, depositValue: true } }),
      this.prisma.specialist.findMany({ where: whereIds(q.specialistIds), select: { id: true, name: true, nameEn: true, role: true, bio: true, image: true, phone: true, isActive: true, capacityPerSlot: true, categoryLinks: { select: { categoryId: true } }, workingHours: { select: { dayOfWeek: true, isWorking: true, startMinute: true, endMinute: true, breaks: { select: { startMinute: true, endMinute: true } } }, orderBy: { dayOfWeek: "asc" } }, daysOff: { select: { date: true }, orderBy: { date: "asc" } } } }),
      this.prisma.customerProfile.findMany({ where: { OR: [...(q.customerIds.length ? [{ id: { in: q.customerIds } }] : []), ...(q.customerPhones.length ? [{ phone: { in: q.customerPhones } }] : []), ...(q.customerEmails.length ? [{ email: { in: q.customerEmails } }] : [])] }, select: { id: true, fullName: true, name: true, familyName: true, phone: true, email: true, avatarUrl: true, notes: true, createdAt: true } }),
      this.prisma.booking.findMany({ where: whereIds(q.bookingIds), select: { id: true, customerId: true, categoryId: true, subCategoryId: true, serviceId: true, specialistId: true, date: true, jalaliDate: true, timeSlot: true, durationMinutes: true, status: true, totalPriceToman: true, depositAmountToman: true, remainingToman: true, paymentStatus: true, customerName: true, customerPhone: true, customerEmail: true, notes: true, createdAt: true, updatedAt: true } }),
      this.prisma.customerServiceHistory.findMany({ where: whereIds(q.historyIds), select: { id: true, customerId: true, bookingId: true, categoryId: true, date: true, jalaliDate: true, specialistId: true, specialistName: true, serviceName: true, beforeImageUrl: true, afterImageUrl: true, description: true, pricePaidToman: true, status: true, beforeMediaId: true, afterMediaId: true } }),
      this.prisma.lookbookEntry.findMany({ where: whereIds(q.lookbookIds), select: { id: true, titleFa: true, titleEn: true, description: true, categoryId: true, subCategoryId: true, mediaType: true, imageUrl: true, beforeImageUrl: true, afterImageUrl: true, videoUrl: true, videoThumbnailUrl: true, featured: true, isActive: true, sortOrder: true, imageMediaId: true, beforeMediaId: true, afterMediaId: true, thumbnailMediaId: true } }),
      this.prisma.mediaAsset.findMany({ where: whereIds(q.mediaIds), select: { id: true, originalName: true, mimeType: true, altText: true, isPublic: true, everPublic: true, createdAt: true } }),
      this.prisma.cmsSection.findMany({ where: orValues(q.sectionIds, "key", q.sectionKeys), select: { id: true, key: true, titleFa: true, titleEn: true, subtitle: true, description: true, imageUrl: true, videoUrl: true, buttonText: true, buttonLink: true, sortOrder: true, isActive: true, mode: true, bgColor: true, imageMediaId: true, videoMediaId: true } }),
      this.prisma.customerNotification.findMany({ where: whereIds(q.notificationIds), select: { id: true, customerId: true, title: true, message: true, read: true, type: true, createdAt: true } }),
      this.prisma.activityLog.findMany({ where: whereIds(q.auditIds), select: { id: true, action: true, entity: true, entityId: true, detail: true, createdAt: true } }),
      this.prisma.siteConfiguration.findUnique({ where: { id: "site" }, select: { brandName: true, brandShort: true, tagline: true, statement: true, city: true, location: true, locationShort: true, whatsapp: true, whatsappDisplay: true, mapsQuery: true, currency: true, workingHoursNote: true, seoTitle: true, seoDescription: true } }),
      this.prisma.salonSettings.findUnique({ where: { id: "salon" }, select: { depositGlobalEnabled: true, depositGlobalType: true, depositGlobalValue: true } }),
      this.prisma.sitePhone.findMany({ where: { siteConfigurationId: "site" }, select: { label: true, value: true, telephone: true, whatsapp: true, sortOrder: true }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }] }),
      this.prisma.siteSocialLink.findMany({ where: { siteConfigurationId: "site" }, select: { platform: true, url: true, icon: true, sortOrder: true }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }] }),
      q.holidayDates.length ? this.prisma.holiday.findMany({ where: { date: { in: q.holidayDates.map((date) => new Date(`${date}T00:00:00.000Z`)) } }, select: { date: true } }) : Promise.resolve([]),
      this.prisma.cmsHero.findUnique({ where: { id: "hero" }, select: { id: true, titleFa: true, titleEn: true, subtitle: true, description: true, imageUrl: true, videoUrl: true, imageMediaId: true, videoMediaId: true, ctaPrimary: true, ctaSecondary: true } }),
      q.categoryReferenceIds.length ? this.prisma.serviceCategory.findMany({ where: { id: { in: q.categoryReferenceIds } }, select: { id: true } }).then((rows) => rows.map((row) => row.id)) : Promise.resolve([]),
      q.specialistReferenceIds.length ? this.prisma.specialist.findMany({ where: { id: { in: q.specialistReferenceIds } }, select: { id: true } }).then((rows) => rows.map((row) => row.id)) : Promise.resolve([]),
      q.customerReferenceIds.length ? this.prisma.customerProfile.findMany({ where: { id: { in: q.customerReferenceIds } }, select: { id: true } }).then((rows) => rows.map((row) => row.id)) : Promise.resolve([]),
      q.bookingReferenceIds.length ? this.prisma.booking.findMany({ where: { id: { in: q.bookingReferenceIds } }, select: { id: true } }).then((rows) => rows.map((row) => row.id)) : Promise.resolve([]),
      q.mediaReferenceIds.length ? this.prisma.mediaAsset.findMany({ where: { id: { in: q.mediaReferenceIds } }, select: { id: true } }).then((rows) => rows.map((row) => row.id)) : Promise.resolve([]),
      this.prisma.legacyService.findMany({ where: whereIds(q.legacyServiceIds), select: { id: true } }),
    ]);
    return { counts, categories, specialists, customers, bookings, history, lookbook, media, sections, notifications, audit, siteConfiguration, salonSettings, phones, socialLinks, holidays, cmsHero, categoryReferenceIds: categoryReferences, specialistReferenceIds: specialistReferences, customerReferenceIds: customerReferences, bookingReferenceIds: bookingReferences, mediaReferenceIds: mediaReferences, legacyServiceIds: legacyServiceRows.map((row) => row.id) };
  }
}
