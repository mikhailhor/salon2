import { createHash, randomBytes } from "node:crypto";
import { realpath } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { PrismaClientLike } from "../repositories/prismaTypes.js";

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
  mediaReferenceIds: string[]; holidayDates: string[];
}

export interface BrowserBackupPreviewSnapshot {
  counts: Record<string, number>;
  categories: DbRecord[]; specialists: DbRecord[]; customers: DbRecord[];
  bookings: DbRecord[]; history: DbRecord[]; lookbook: DbRecord[]; media: DbRecord[]; sections: DbRecord[];
  notifications: DbRecord[]; audit: DbRecord[]; siteConfiguration: DbRecord | null; salonSettings: DbRecord | null;
  phones: DbRecord[]; socialLinks: DbRecord[]; holidays: DbRecord[]; cmsHero: DbRecord | null;
  categoryReferenceIds: string[]; specialistReferenceIds: string[]; customerReferenceIds: string[];
  bookingReferenceIds: string[]; mediaReferenceIds: string[];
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

function validateRecords(data: SourceData) {
  const records = {} as Record<RecordEntity, SourceRecord[]>;
  for (const entity of Object.keys(ENTITY_KEYS) as RecordEntity[]) {
    const key = ENTITY_KEYS[entity];
    const rows = Object.hasOwn(data, key) ? requireArray(data[key]) : [];
    records[entity] = rows.map((row) => {
      if (!isString(row.id) || row.id.length < 1 || row.id.length > 200) invalid();
      return row as SourceRecord;
    });
  }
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

function validateBackup(value: unknown) {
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
  const records = validateRecords(parsedData);
  return { backup, data: parsedData, records, verifiedDigests, unavailableDigests };
}

const CATEGORY_FIELDS: Array<[string, string]> = [["slug", "slug"], ["nameFa", "nameFa"], ["nameEn", "nameEn"], ["descriptionFa", "descriptionFa"], ["descriptionEn", "descriptionEn"], ["image", "image"], ["icon", "icon"], ["parentId", "parentId"], ["order", "sortOrder"], ["isActive", "isActive"], ["color", "color"], ["price", "priceToman"], ["priceMax", "priceMaxToman"], ["durationMinutes", "durationMinutes"], ["depositEnabled", "depositEnabled"], ["depositType", "depositType"], ["depositValue", "depositValue"]];
const LOOKBOOK_FIELDS: Array<[string, string]> = [["titleFa", "titleFa"], ["titleEn", "titleEn"], ["description", "description"], ["categoryId", "categoryId"], ["subCategoryId", "subCategoryId"], ["mediaType", "mediaType"], ["image", "imageUrl"], ["beforeImage", "beforeImageUrl"], ["afterImage", "afterImageUrl"], ["videoUrl", "videoUrl"], ["videoThumbnail", "videoThumbnailUrl"], ["featured", "featured"], ["isActive", "isActive"], ["order", "sortOrder"]];
const SECTION_FIELDS: Array<[string, string]> = [["key", "key"], ["titleFa", "titleFa"], ["titleEn", "titleEn"], ["subtitle", "subtitle"], ["description", "description"], ["image", "imageUrl"], ["video", "videoUrl"], ["buttonText", "buttonText"], ["buttonLink", "buttonLink"], ["order", "sortOrder"], ["isActive", "isActive"], ["mode", "mode"], ["bgColor", "bgColor"]];
const CUSTOMER_FIELDS = ["fullName", "name", "familyName", "phone", "email", "avatar", "notes"];
const knownFields: Record<string, Set<string>> = {
  categories: new Set([...CATEGORY_FIELDS.map(([field]) => field), "id"]),
  specialists: new Set(["id", "name", "nameEn", "role", "bio", "image", "categoryIds", "phone", "isActive", "workingHours", "capacityPerSlot", "daysOff"]),
  lookbook: new Set(["id", ...LOOKBOOK_FIELDS.map(([field]) => field), "createdAt"]),
  bookings: new Set(["id", "customerId", "categoryId", "subCategoryId", "specialistId", "serviceId", "durationMinutes", "date", "jalaliDate", "timeSlot", "status", "totalPrice", "depositAmount", "remainingAmount", "paymentStatus", "notes", "customerName", "customerPhone", "customerEmail", "createdAt", "updatedAt"]),
  customers: new Set(["id", ...CUSTOMER_FIELDS, "createdAt", "password", "role"]),
  history: new Set(["id", "customerId", "bookingId", "categoryId", "date", "jalaliDate", "specialistId", "specialistName", "serviceName", "beforeImage", "afterImage", "description", "pricePaid", "status"]),
  media: new Set(["id", "url", "filename", "altText", "mimeType", "sizeLabel", "uploadedAt", "usedIn"]),
  sections: new Set(["id", ...SECTION_FIELDS.map(([field]) => field)]),
  notifications: new Set(["id", "customerId", "title", "message", "read", "createdAt", "type"]),
  audit: new Set(["id", "action", "entity", "entityId", "userId", "detail", "timestamp"]),
};
const getString = (obj: JsonRecord, key: string) => isString(obj[key]) ? obj[key] as string : "";
const normalized = (value: unknown): string => JSON.stringify(value ?? null);
const normalizeClock = (value: unknown): number | null => {
  if (typeof value !== "string" || !/^\d{1,2}:\d{2}$/.test(value)) return null;
  const [hour, minute] = value.split(":").map(Number); return hour <= 24 && minute <= 59 ? hour * 60 + minute : null;
};
function recordDifferences(source: JsonRecord, db: DbRecord, fields: Array<[string, string]>) {
  return fields.filter(([sourceField]) => Object.hasOwn(source, sourceField) && normalized(source[sourceField]) !== normalized(db[fields.find(([candidate]) => candidate === sourceField)?.[1] ?? sourceField])).map(([sourceField]) => sourceField);
}
function specialistRelationshipDifferences(source: SourceRecord, db: DbRecord): string[] {
  const differences: string[] = [];
  if (normalized([...(source.categoryIds as string[])].sort()) !== normalized((db.categoryLinks ?? []).map((link: DbRecord) => String(link.categoryId)).sort())) differences.push("categoryIds");
  const left = (source.workingHours as JsonRecord[]).map((hour) => [hour.dayOfWeek, hour.isWorking, normalizeClock(hour.start), normalizeClock(hour.end), ((hour.breaks as JsonRecord[] | undefined) ?? []).map((item) => [normalizeClock(item.start), normalizeClock(item.end)]).sort((a, b) => normalized(a).localeCompare(normalized(b)))]).sort((a, b) => Number(a[0]) - Number(b[0]));
  const right = (db.workingHours ?? []).map((hour: DbRecord) => [hour.dayOfWeek, hour.isWorking, hour.startMinute, hour.endMinute, (hour.breaks ?? []).map((item: DbRecord) => [item.startMinute, item.endMinute]).sort((a: number[], b: number[]) => a[0] - b[0])]).sort((a: any[], b: any[]) => Number(a[0]) - Number(b[0]));
  if (normalized(left) !== normalized(right)) differences.push("workingHours");
  if (Object.hasOwn(source, "daysOff")) {
    const sourceDays = [...(source.daysOff as string[])].sort();
    const dbDays = (db.daysOff ?? []).map((item: DbRecord) => new Date(item.date).toISOString().slice(0, 10)).sort();
    if (normalized(sourceDays) !== normalized(dbDays)) differences.push("daysOff");
  }
  return differences;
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
function summarizeEntity(source: SourceRecord[], dbRows: DbRecord[], existingCount: number, fields: Array<[string, string]>, sourceCount = source.length) {
  const duplicates = uniqueCounts(source), dbById = new Map(dbRows.map((row) => [String(row.id), row]));
  const idMatches: string[] = [], missing: string[] = [], fieldConflicts: Array<{ ref: string; fields: string[] }> = [];
  let exactFieldMatches = 0;
  source.forEach((record, index) => {
    if (duplicates.duplicateIds.has(record.id)) return;
    const db = dbById.get(record.id);
    if (!db) { missing.push(safeRef(index)); return; }
    idMatches.push(safeRef(index));
    const differences = recordDifferences(record, db, fields);
    if (differences.length) fieldConflicts.push({ ref: safeRef(index), fields: differences }); else exactFieldMatches++;
  });
  return { sourceCount, existingPostgresCount: existingCount, idMatchCount: idMatches.length, exactFieldMatchCount: exactFieldMatches, fieldConflictCount: fieldConflicts.length, missingIdCount: missing.length, duplicateIdentifierCount: duplicates.duplicates, idMatchRefs: idMatches.slice(0, 100), missingRefs: missing.slice(0, 100), fieldConflicts: fieldConflicts.slice(0, 100), fieldConflictRefsOmitted: Math.max(0, fieldConflicts.length - 100), noImportProposed: true, emptySource: sourceCount === 0, emptySourceIsNotDeleteInstruction: sourceCount === 0, importability: "not-assessed" };
}

export interface AssetReferenceResolver { check(path: string): Promise<boolean> }
export class PublicStaticAssetResolver implements AssetReferenceResolver {
  private readonly publicRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../public");
  async check(assetPath: string): Promise<boolean> {
    let decoded: string; try { decoded = decodeURIComponent(assetPath); } catch { return false; }
    if (decoded.includes("\\") || decoded.includes("\0") || decoded.split("/").some((part) => part === ".." || part === ".")) return false;
    const relative = decoded.replace(/^\.\//, "").replace(/^\/+/, "");
    const target = resolve(this.publicRoot, relative);
    if (!target.startsWith(`${this.publicRoot}${sep}`)) return false;
    try { const [realRoot, realTarget] = await Promise.all([realpath(this.publicRoot), realpath(target)]); return realTarget.startsWith(`${realRoot}${sep}`); } catch { return false; }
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
  const add = (map: Map<string, DbRecord[]>, value: unknown, row: DbRecord) => { if (typeof value !== "string" || !value.trim()) return; const key = value.trim().toLowerCase(); map.set(key, [...(map.get(key) ?? []), row]); };
  for (const row of dbRows) { add(phoneMap, row.phone, row); add(emailMap, row.email, row); }
  const sourcePhones = new Map<string, number>(), sourceEmails = new Map<string, number>();
  for (const row of source) { const phone = getString(row, "phone").trim().toLowerCase(), email = getString(row, "email").trim().toLowerCase(); if (phone) sourcePhones.set(phone, (sourcePhones.get(phone) ?? 0) + 1); if (email) sourceEmails.set(email, (sourceEmails.get(email) ?? 0) + 1); }
  const conflicts = source.map((row, index) => {
    const kinds = new Set<string>(), matches = new Set<string>(); const idRecord = idMap.get(row.id);
    const phone = getString(row, "phone").trim().toLowerCase(), email = getString(row, "email").trim().toLowerCase();
    for (const match of phoneMap.get(phone) ?? []) if (String(match.id) !== row.id) { kinds.add("phone-collision"); matches.add(String(match.id)); }
    for (const match of emailMap.get(email) ?? []) if (String(match.id) !== row.id) { kinds.add("email-collision"); matches.add(String(match.id)); }
    if (idRecord && (phone !== String(idRecord.phone ?? "").trim().toLowerCase() || email !== String(idRecord.email ?? "").trim().toLowerCase())) kinds.add("id-contact-field-difference");
    const duplicateSource = (phone && (sourcePhones.get(phone) ?? 0) > 1) || (email && (sourceEmails.get(email) ?? 0) > 1);
    if (duplicateSource) kinds.add("duplicate-source-identity");
    return kinds.size ? { sourceRef: safeRef(index), conflictKinds: [...kinds], databaseMatchCount: matches.size + Number(Boolean(idRecord)), ambiguous: Boolean(duplicateSource) || matches.size > 1 } : null;
  }).filter(Boolean);
  const duplicates = uniqueCounts(source), distinct = source.filter((row) => !duplicates.duplicateIds.has(row.id));
  const idMatches = distinct.filter((row) => idMap.has(row.id)).length;
  const idFieldConflictCount = conflicts.filter((row: any) => row.conflictKinds.includes("id-contact-field-difference")).length;
  const eligible = source.filter((row) => typeof row.password === "string" && row.password.length > 0).length;
  return { sourceCount: source.length, existingPostgresCount: existingCount, idMatchCount: idMatches, exactFieldMatchCount: Math.max(0, idMatches - idFieldConflictCount), fieldConflictCount: idFieldConflictCount, missingIdCount: distinct.length - idMatches, duplicateIdentifierCount: duplicates.duplicates, identityConflictCount: conflicts.length, identityConflicts: conflicts.slice(0, 100), identityConflictRefsOmitted: Math.max(0, conflicts.length - 100), eligibleCredentialRecordCount: eligible, credentialValuesReturned: false, automaticMergeProposed: false, mergeRule: "No match is merged automatically; phone/email are checked only for conflicts and never used to infer booking ownership.", noImportProposed: true, importability: "not-assessed" };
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
    const { records, data } = parsed, settings = (data[BACKUP_KEYS.settings] ?? {}) as JsonRecord;
    const cms = (data[BACKUP_KEYS.cmsContent] ?? {}) as JsonRecord;
    const cmsSections = Array.isArray(cms.sections) ? cms.sections.filter(isObject) : [];
    const cmsHero = isObject(cms.hero) ? cms.hero : {};
    const serviceRows = (data[BACKUP_KEYS.services] ?? []) as JsonRecord[];
    const categoryIds = records.categories.map((row) => row.id), specialistIds = records.specialists.map((row) => row.id), customers = records.customers;
    const holidayDates = Array.isArray(settings.holidays) ? settings.holidays.filter(isString) : [];
    const assetCandidates = collectAssetCandidates(data);
    const serverMediaPathIds = assetCandidates.map((value) => value.match(/^\/api\/(?:admin\/)?media\/([^/?#]+)(?:\/content)?$/)?.[1]).filter(isString);
    const query: BrowserBackupPreviewQuery = {
      categoryIds, categorySlugs: records.categories.map((row) => getString(row, "slug")), specialistIds,
      customerIds: customers.map((row) => row.id), customerPhones: customers.map((row) => getString(row, "phone")).filter(Boolean), customerEmails: customers.map((row) => getString(row, "email")).filter(Boolean),
      bookingIds: records.bookings.map((row) => row.id), historyIds: records.history.map((row) => row.id), lookbookIds: records.lookbook.map((row) => row.id), mediaIds: records.media.map((row) => row.id),
      sectionIds: records.sections.map((row) => row.id), sectionKeys: records.sections.map((row) => getString(row, "key")), notificationIds: records.notifications.map((row) => row.id), auditIds: records.audit.map((row) => row.id),
      categoryReferenceIds: [...new Set([...records.categories.map((row) => row.parentId), ...records.specialists.flatMap((row) => row.categoryIds as string[]), ...records.bookings.flatMap((row) => [row.categoryId, row.subCategoryId, row.serviceId]), ...records.history.map((row) => row.categoryId), ...records.lookbook.flatMap((row) => [row.categoryId, row.subCategoryId])].filter(isString))],
      specialistReferenceIds: [...new Set([...specialistIds, ...records.bookings.map((row) => row.specialistId), ...records.history.map((row) => row.specialistId)].filter(isString))],
      customerReferenceIds: [...new Set([...customers.map((row) => row.id), ...records.bookings.map((row) => row.customerId), ...records.history.map((row) => row.customerId), ...records.notifications.map((row) => row.customerId)].filter(isString))],
      bookingReferenceIds: [...new Set([...records.bookings.map((row) => row.id), ...records.history.map((row) => row.bookingId)].filter(isString))],
      mediaReferenceIds: [...new Set([...records.media.map((row) => row.id), ...collectMediaIds(data), ...serverMediaPathIds])], holidayDates,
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
    const specialistBase = summarizeEntity(records.specialists, snapshot.specialists, snapshot.counts.specialists ?? 0, [["name", "name"], ["nameEn", "nameEn"], ["role", "role"], ["bio", "bio"], ["image", "image"], ["phone", "phone"], ["isActive", "isActive"], ["capacityPerSlot", "capacityPerSlot"]]);
    const nestedSpecialistConflicts = records.specialists.flatMap((row, index) => { const db = snapshot.specialists.find((candidate) => candidate.id === row.id); if (!db) return []; const fields = specialistRelationshipDifferences(row, db); return fields.length ? [{ ref: safeRef(index), fields }] : []; });
    const specialistResult = { ...specialistBase, fieldConflictCount: specialistBase.fieldConflictCount + nestedSpecialistConflicts.length, fieldConflicts: [...specialistBase.fieldConflicts, ...nestedSpecialistConflicts].slice(0, 100), scheduleConflictCount: nestedSpecialistConflicts.filter((entry) => entry.fields.includes("workingHours") || entry.fields.includes("daysOff")).length, categoryLinkConflictCount: nestedSpecialistConflicts.filter((entry) => entry.fields.includes("categoryIds")).length };
    const bookingResult = summarizeEntity(records.bookings, snapshot.bookings, snapshot.counts.bookings ?? 0, [["categoryId", "categoryId"], ["subCategoryId", "subCategoryId"], ["serviceId", "serviceId"], ["specialistId", "specialistId"], ["status", "status"], ["timeSlot", "timeSlot"], ["totalPrice", "totalPriceToman"], ["paymentStatus", "paymentStatus"]]);
    const historyResult = summarizeEntity(records.history, snapshot.history, snapshot.counts.history ?? 0, [["customerId", "customerId"], ["bookingId", "bookingId"], ["categoryId", "categoryId"], ["specialistId", "specialistId"], ["status", "status"], ["pricePaid", "pricePaidToman"]]);
    const lookbookResult = summarizeEntity(records.lookbook, snapshot.lookbook, snapshot.counts.lookbook ?? 0, LOOKBOOK_FIELDS);
    const mediaResult = summarizeEntity(records.media, snapshot.media, snapshot.counts.media ?? 0, [["mimeType", "mimeType"], ["altText", "altText"]]);
    const sectionsResult = summarizeEntity(records.sections, snapshot.sections, snapshot.counts.sections ?? 0, SECTION_FIELDS);
    const notificationResult = summarizeEntity(records.notifications, snapshot.notifications, snapshot.counts.notifications ?? 0, [["title", "title"], ["message", "message"], ["read", "read"], ["type", "type"]]);
    const auditResult = summarizeEntity(records.audit, snapshot.audit, snapshot.counts.audit ?? 0, [["action", "action"], ["entity", "entity"], ["entityId", "entityId"]]);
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

    const duplicateCounts: Record<string, number> = {};
    for (const entity of Object.keys(ENTITY_KEYS) as RecordEntity[]) duplicateCounts[entity] = uniqueCounts(records[entity]).duplicates;
    duplicateCounts.services = serviceRows.filter((row) => isString(row.id)).length - new Set(serviceRows.filter((row) => isString(row.id)).map((row) => row.id)).size;
    duplicateCounts.cmsSections = cmsSections.filter((row) => isString(row.id)).length - new Set(cmsSections.filter((row) => isString(row.id)).map((row) => row.id)).size;
    const cmsSectionRecords = cmsSections.filter((row): row is SourceRecord => isString(row.id));
    const cmsSectionsWithoutIdCount = cmsSections.length - cmsSectionRecords.length;
    const cmsSectionMatches = summarizeEntity(cmsSectionRecords, snapshot.sections, snapshot.counts.sections ?? 0, SECTION_FIELDS, cmsSections.length);
    const heroFields: Array<[string, string]> = [["titleFa", "titleFa"], ["titleEn", "titleEn"], ["subtitle", "subtitle"], ["description", "description"], ["image", "imageUrl"], ["video", "videoUrl"], ["ctaPrimary", "ctaPrimary"], ["ctaSecondary", "ctaSecondary"]];
    const heroFieldConflicts = snapshot.cmsHero ? recordDifferences(cmsHero, snapshot.cmsHero, heroFields) : heroFields.filter(([key]) => Object.hasOwn(cmsHero, key)).map(([key]) => key);
    const cmsSettingsReport = isObject(cms.settings) ? compareSettings(cms.settings, snapshot) : null;
    const dbCounts = { ...snapshot.counts, siteConfiguration: snapshot.siteConfiguration ? 1 : 0, salonSettings: snapshot.salonSettings ? 1 : 0, phones: snapshot.phones.length, socialLinks: snapshot.socialLinks.length, cmsHero: snapshot.cmsHero ? 1 : 0 };
    const cleanupPresent = Object.hasOwn(data, BACKUP_KEYS.cleanupMarker);
    const missingKeys = (requireObject(requireObject(parsed.backup.inventory).localStorage).missingKeys as string[]);
    const idRefs = collectMediaIds(data), missingMediaIds = idRefs.filter((id) => !snapshot.mediaReferenceIds.includes(id));

    return {
      validation: { status: parsed.unavailableDigests ? "valid-with-unverified-digests" : "valid", format: BROWSER_BACKUP_FORMAT, schemaVersion: BROWSER_BACKUP_SCHEMA_VERSION, integrity: { exportedValues: Object.keys(data).length, verifiedSha256: parsed.verifiedDigests, unavailableSha256: parsed.unavailableDigests, tamperedValues: 0 } },
      sourceCounts: Object.fromEntries(Object.entries(ENTITY_KEYS).map(([entity, key]) => [entity, records[entity as RecordEntity].length])),
      auxiliarySourceCounts: { settingsTopLevelFields: Object.keys(settings).length, settingsSourcePresent: Object.hasOwn(data, BACKUP_KEYS.settings), cleanupMarkerPresent: cleanupPresent, services: serviceRows.length, cmsSections: cmsSections.length, cmsContentPresent: Object.hasOwn(data, BACKUP_KEYS.cmsContent), cmsHeroPresent: Object.hasOwn(cms, "hero"), missingSupportedKeys: missingKeys.length },
      existingPostgresCounts: dbCounts,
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
        services: { sourceCount: serviceRows.length, existingPostgresCount: 0, recordsNotSafelyMapped: serviceRows.length, mapping: "Dormant legacy key; current catalog is ServiceCategory. No separate PostgreSQL service model is mapped." },
        cmsContent: { sourcePresent: Object.hasOwn(data, BACKUP_KEYS.cmsContent), recordsNotSafelyMapped: Object.keys(cms).length ? 1 : 0, sections: { ...cmsSectionMatches, recordsWithoutId: cmsSectionsWithoutIdCount }, hero: { sourcePresent: Object.hasOwn(cms, "hero"), existingPostgresCount: snapshot.cmsHero ? 1 : 0, fieldConflictCount: heroFieldConflicts.length, fieldConflicts: heroFieldConflicts, noImportProposed: true }, nestedSettings: cmsSettingsReport, mapping: "Compound CMS content has no direct table; sections/settings/hero are compared to their own PostgreSQL models, but no compound import mapping is approved." },
        cleanupMarker: { sourcePresent: cleanupPresent, existingPostgresCount: 0, includedAsProvenanceOnly: true },
      },
      references: { ...references, invalidMediaIdReferenceCount: missingMediaIds.length },
      duplicateIdentifiers: duplicateCounts,
      customerIdentityConflicts: { count: customerReport.identityConflictCount, refs: customerReport.identityConflicts, automaticMergeProposed: false },
      passwordMigration: { eligibleCredentialRecordCount: customerReport.eligibleCredentialRecordCount, plaintextValuesReturned: false, futurePolicy: "Separate approved phase only: use the existing server-side scrypt implementation or an explicitly approved password-reset flow." },
      mediaPathAnalysis: { ...assetCounts, relationships: mediaRelationships, checkedPathRefs: assetRefs.slice(0, 100), omittedPathRefs: Math.max(0, assetRefs.length - 100), externalNetworkRequestsMade: 0, fileUploadsMade: 0, visibilityChangesProposed: 0 },
      unknownFields,
      unknownLocalStorageKeyCount: (requireObject(requireObject(parsed.backup.inventory).localStorage).unresolvedKeys as unknown[]).length,
      unmappedRecordCounts: { services: serviceRows.length, cmsContent: Object.keys(cms).length ? 1 : 0, customerHistoryMediaUrlOnly: records.history.filter((row) => Boolean(row.beforeImage || row.afterImage)).length },
      recordsCannotYetBeSafelyMapped: [...(serviceRows.length ? ["services"] : []), ...(Object.keys(cms).length ? ["cmsContent"] : []), ...(settingsReport.unknownFields.length ? ["unknown-site-settings"] : []), ...(specialistResult.fieldConflictCount ? ["specialist-field-conflicts"] : []), ...(categoryResult.fieldConflictCount ? ["category-field-conflicts"] : []), ...(categoryUniqueConflicts ? ["category-slug-unique-conflicts"] : []), ...(customerReport.identityConflictCount ? ["customer-identity-conflicts"] : []), ...(assetCounts.unsafe ? ["unsafe-media-paths"] : []), ...(assetCounts.missingStatic ? ["missing-static-media-paths"] : []), ...(missingMediaIds.length ? ["unresolved-media-id-references"] : []), ...(settingsReport.fieldConflictCount ? ["site-settings-conflicts"] : [])],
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
    const [counts, categories, specialists, customers, bookings, history, lookbook, media, sections, notifications, audit, siteConfiguration, salonSettings, phones, socialLinks, holidays, cmsHero, categoryReferences, specialistReferences, customerReferences, bookingReferences, mediaReferences] = await Promise.all([
      Promise.all([this.prisma.serviceCategory.count(), this.prisma.specialist.count(), this.prisma.booking.count(), this.prisma.customerProfile.count(), this.prisma.customerServiceHistory.count(), this.prisma.lookbookEntry.count(), this.prisma.mediaAsset.count(), this.prisma.cmsSection.count(), this.prisma.customerNotification.count(), this.prisma.activityLog.count(), this.prisma.holiday.count()]).then(([categoriesCount, specialistsCount, bookingsCount, customersCount, historyCount, lookbookCount, mediaCount, sectionsCount, notificationsCount, auditCount, holidayCount]) => ({ categories: categoriesCount, specialists: specialistsCount, bookings: bookingsCount, customers: customersCount, history: historyCount, lookbook: lookbookCount, media: mediaCount, sections: sectionsCount, notifications: notificationsCount, audit: auditCount, holidays: holidayCount })),
      this.prisma.serviceCategory.findMany({ where: orValues(q.categoryIds, "slug", q.categorySlugs), select: { id: true, slug: true, nameFa: true, nameEn: true, descriptionFa: true, descriptionEn: true, image: true, icon: true, parentId: true, sortOrder: true, isActive: true, color: true, priceToman: true, priceMaxToman: true, durationMinutes: true, depositEnabled: true, depositType: true, depositValue: true } }),
      this.prisma.specialist.findMany({ where: whereIds(q.specialistIds), select: { id: true, name: true, nameEn: true, role: true, bio: true, image: true, phone: true, isActive: true, capacityPerSlot: true, categoryLinks: { select: { categoryId: true } }, workingHours: { select: { dayOfWeek: true, isWorking: true, startMinute: true, endMinute: true, breaks: { select: { startMinute: true, endMinute: true } } }, orderBy: { dayOfWeek: "asc" } }, daysOff: { select: { date: true }, orderBy: { date: "asc" } } } }),
      this.prisma.customerProfile.findMany({ where: { OR: [...(q.customerIds.length ? [{ id: { in: q.customerIds } }] : []), ...(q.customerPhones.length ? [{ phone: { in: q.customerPhones } }] : []), ...(q.customerEmails.length ? [{ email: { in: q.customerEmails } }] : [])] }, select: { id: true, phone: true, email: true } }),
      this.prisma.booking.findMany({ where: whereIds(q.bookingIds), select: { id: true, categoryId: true, subCategoryId: true, serviceId: true, specialistId: true, customerProfileId: true, customerId: true, status: true, timeSlot: true, totalPriceToman: true, paymentStatus: true } }),
      this.prisma.customerServiceHistory.findMany({ where: whereIds(q.historyIds), select: { id: true, customerId: true, bookingId: true, categoryId: true, specialistId: true, status: true, pricePaidToman: true, beforeMediaId: true, afterMediaId: true } }),
      this.prisma.lookbookEntry.findMany({ where: whereIds(q.lookbookIds), select: { id: true, titleFa: true, titleEn: true, description: true, categoryId: true, subCategoryId: true, mediaType: true, imageUrl: true, beforeImageUrl: true, afterImageUrl: true, videoUrl: true, videoThumbnailUrl: true, featured: true, isActive: true, sortOrder: true, imageMediaId: true, beforeMediaId: true, afterMediaId: true, thumbnailMediaId: true } }),
      this.prisma.mediaAsset.findMany({ where: whereIds(q.mediaIds), select: { id: true, mimeType: true, byteSize: true, altText: true, isPublic: true, everPublic: true } }),
      this.prisma.cmsSection.findMany({ where: orValues(q.sectionIds, "key", q.sectionKeys), select: { id: true, key: true, titleFa: true, titleEn: true, subtitle: true, description: true, imageUrl: true, videoUrl: true, buttonText: true, buttonLink: true, sortOrder: true, isActive: true, mode: true, bgColor: true, imageMediaId: true, videoMediaId: true } }),
      this.prisma.customerNotification.findMany({ where: whereIds(q.notificationIds), select: { id: true, title: true, message: true, read: true, type: true } }),
      this.prisma.activityLog.findMany({ where: whereIds(q.auditIds), select: { id: true, action: true, entity: true, entityId: true } }),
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
      q.mediaReferenceIds.length ? this.prisma.mediaAsset.findMany({ where: { id: { in: q.mediaReferenceIds } }, select: { id: true, isPublic: true, everPublic: true } }).then((rows) => rows.map((row) => row.id)) : Promise.resolve([]),
    ]);
    return { counts, categories, specialists, customers, bookings, history, lookbook, media, sections, notifications, audit, siteConfiguration, salonSettings, phones, socialLinks, holidays, cmsHero, categoryReferenceIds: categoryReferences, specialistReferenceIds: specialistReferences, customerReferenceIds: customerReferences, bookingReferenceIds: bookingReferences, mediaReferenceIds: mediaReferences };
  }
}
