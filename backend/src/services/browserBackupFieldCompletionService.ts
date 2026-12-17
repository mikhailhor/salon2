import { createHash, randomBytes } from "node:crypto";
import { ApiError } from "../domain/errors.js";
import type { PrismaClientLike } from "../repositories/prismaTypes.js";
import { BACKUP_KEYS, parseBrowserBackupForImport } from "./browserBackupPreviewService.js";

const PLAN_TTL_MS = 10 * 60 * 1000;
const MAX_PLAN_FIELDS = 1000;
const POLICY_VERSION = "safe-empty-field-completion-v1";
type Entity = "categories" | "specialists" | "customers" | "lookbook" | "cmsSections" | "cmsHero" | "settings";
type Status = "source-has-value-db-empty" | "both-have-same-value" | "both-have-different-values" | "source-empty" | "unsupported-or-ambiguous" | "sensitive-field-excluded";
type FieldSpec = { source: string; database: string; maxLength: number };
type Candidate = { entity: string; entityId: string; recordRef: string; field: string; before: string | null; value: string; reasonCode: string };
type CommitResult = { updated: number; alreadyApplied: true; appliedAt: string };
type PlanState = { token: string; backupSha256: string; adminId: string; expiresAtMs: number; fingerprint: string; candidates: Candidate[]; appliedResult?: CommitResult; commitPromise?: Promise<CommitResult> };
type DbRow = Record<string, any>;

const FIELD_SPECS: Record<Exclude<Entity, "customers" | "cmsHero" | "settings">, FieldSpec[]> = {
  categories: [
    { source: "nameFa", database: "nameFa", maxLength: 120 }, { source: "nameEn", database: "nameEn", maxLength: 120 },
    { source: "descriptionFa", database: "descriptionFa", maxLength: 2000 }, { source: "descriptionEn", database: "descriptionEn", maxLength: 2000 },
  ],
  specialists: [{ source: "nameEn", database: "nameEn", maxLength: 200 }, { source: "bio", database: "bio", maxLength: 4000 }],
  lookbook: [{ source: "titleFa", database: "titleFa", maxLength: 1000 }, { source: "titleEn", database: "titleEn", maxLength: 1000 }, { source: "description", database: "description", maxLength: 20_000 }],
  cmsSections: [
    { source: "titleFa", database: "titleFa", maxLength: 1000 }, { source: "titleEn", database: "titleEn", maxLength: 1000 },
    { source: "subtitle", database: "subtitle", maxLength: 2000 }, { source: "description", database: "description", maxLength: 8000 },
    { source: "buttonText", database: "buttonText", maxLength: 500 }, { source: "bgColor", database: "bgColor", maxLength: 100 },
  ],
};
const HERO_FIELDS: FieldSpec[] = [
  { source: "titleFa", database: "titleFa", maxLength: 2000 }, { source: "titleEn", database: "titleEn", maxLength: 2000 },
  { source: "subtitle", database: "subtitle", maxLength: 20_000 }, { source: "description", database: "description", maxLength: 20_000 },
  { source: "ctaPrimary", database: "ctaPrimary", maxLength: 1000 }, { source: "ctaSecondary", database: "ctaSecondary", maxLength: 1000 },
];
const SITE_FIELDS: FieldSpec[] = [
  { source: "brandName", database: "brandName", maxLength: 200 }, { source: "brandShort", database: "brandShort", maxLength: 120 },
  { source: "tagline", database: "tagline", maxLength: 500 }, { source: "statement", database: "statement", maxLength: 2000 },
  { source: "city", database: "city", maxLength: 200 }, { source: "location", database: "location", maxLength: 1000 },
  { source: "locationShort", database: "locationShort", maxLength: 300 }, { source: "workingHoursNote", database: "workingHoursNote", maxLength: 2000 },
  { source: "seoTitle", database: "seoTitle", maxLength: 300 }, { source: "seoDescription", database: "seoDescription", maxLength: 1000 },
];
const LOCKED_FIELDS: Record<Entity, Set<string>> = {
  categories: new Set(["id", "slug", "image", "icon", "parentId", "order", "sortOrder", "isActive", "color", "price", "priceToman", "priceMax", "priceMaxToman", "durationMinutes", "depositEnabled", "depositType", "depositValue", "createdAt", "updatedAt"]),
  specialists: new Set(["id", "name", "role", "image", "phone", "isActive", "capacityPerSlot", "categoryIds", "workingHours", "daysOff", "createdAt", "updatedAt"]),
  customers: new Set(["id", "name", "fullName", "familyName", "role", "password", "phone", "email", "avatar", "notes", "createdAt", "updatedAt"]),
  lookbook: new Set(["id", "categoryId", "subCategoryId", "mediaType", "image", "beforeImage", "afterImage", "videoUrl", "videoThumbnail", "imageMediaId", "beforeMediaId", "afterMediaId", "videoMediaId", "thumbnailMediaId", "featured", "isActive", "order", "sortOrder", "createdAt", "updatedAt"]),
  cmsSections: new Set(["id", "key", "image", "video", "imageUrl", "videoUrl", "imageMediaId", "videoMediaId", "buttonLink", "order", "sortOrder", "isActive", "mode", "createdAt", "updatedAt"]),
  cmsHero: new Set(["id", "image", "video", "imageUrl", "videoUrl", "imageMediaId", "videoMediaId", "createdAt", "updatedAt"]),
  settings: new Set(["phones", "socialLinks", "whatsapp", "whatsappDisplay", "mapsQuery", "currency", "depositGlobalEnabled", "depositGlobalType", "depositGlobalValue", "createdAt", "updatedAt"]),
};
const isObject = (value: unknown): value is Record<string, any> => typeof value === "object" && value !== null && !Array.isArray(value);
const valueIsEmpty = (value: unknown) => value === undefined || value === null || value === "";
const sourceHasValue = (value: unknown) => !valueIsEmpty(value);
const safeFieldName = (value: string) => /^[A-Za-z][A-Za-z0-9_]{0,59}$/.test(value) ? value : "unrecognized-field";
const makeRef = (entity: string, index: number) => `${entity}-${String(index + 1).padStart(4, "0")}`;
const fingerprint = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

function validText(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maxLength
    && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)
    && !/(?:https?:\/\/|www\.|data:)|<[^>]*>/i.test(value);
}
function sourceArrays(data: Record<string, unknown>) {
  const asRows = (value: unknown): DbRow[] => Array.isArray(value) ? value.filter(isObject) : [];
  const cms: DbRow = isObject(data[BACKUP_KEYS.cmsContent]) ? data[BACKUP_KEYS.cmsContent] as DbRow : {};
  const baseSections = asRows(data[BACKUP_KEYS.sections]);
  const cmsSections = asRows(cms.sections);
  const merged = [...baseSections, ...cmsSections];
  const sectionRows: DbRow[] = [];
  const seen = new Set<string>();
  for (const row of merged) {
    const serialized = JSON.stringify(row);
    const key = typeof row.id === "string" ? `id:${row.id}:${serialized}` : `key:${String(row.key)}:${serialized}`;
    if (!seen.has(key)) sectionRows.push(row);
    seen.add(key);
  }
  const settingsSource = data[BACKUP_KEYS.settings];
  const cmsSettings = cms.settings;
  const settingsConflict = isObject(settingsSource) && isObject(cmsSettings) && JSON.stringify(settingsSource) !== JSON.stringify(cmsSettings);
  const settingsRows = isObject(settingsSource) ? [settingsSource] : isObject(cmsSettings) ? [cmsSettings] : [];
  return { categories: asRows(data[BACKUP_KEYS.categories]), specialists: asRows(data[BACKUP_KEYS.specialists]), customers: asRows(data[BACKUP_KEYS.customers]), lookbook: asRows(data[BACKUP_KEYS.lookbook]), sections: sectionRows, hero: isObject(cms.hero) ? cms.hero : null, settings: settingsRows[0] ?? null, settingsConflict };
}
function countStatuses(rows: Array<{ status: Status }>) {
  const counts: Record<Status, number> = {
    "source-has-value-db-empty": 0, "both-have-same-value": 0, "both-have-different-values": 0,
    "source-empty": 0, "unsupported-or-ambiguous": 0, "sensitive-field-excluded": 0,
  };
  for (const row of rows) counts[row.status]++;
  return counts;
}

export class BrowserBackupFieldCompletionService {
  private readonly plans = new Map<string, PlanState>();
  constructor(private readonly prisma: PrismaClientLike, private readonly now = () => new Date()) {}

  async createPlan(input: unknown, adminId: string) {
    const parsed = parseBrowserBackupForImport(input);
    const source = sourceArrays(parsed.data as Record<string, unknown>);
    const categoriesIds = [...new Set(source.categories.map((row) => row.id).filter((id): id is string => typeof id === "string"))];
    const specialistIds = [...new Set(source.specialists.map((row) => row.id).filter((id): id is string => typeof id === "string"))];
    const lookbookIds = [...new Set(source.lookbook.map((row) => row.id).filter((id): id is string => typeof id === "string"))];
    const sectionIds = [...new Set(source.sections.map((row) => row.id).filter((id): id is string => typeof id === "string"))];
    const sectionKeys = [...new Set(source.sections.map((row) => row.key).filter((key): key is string => typeof key === "string"))];
    const customerIds = [...new Set(source.customers.map((row) => row.id).filter((id): id is string => typeof id === "string"))];
    const [categories, specialists, customers, lookbook, sections, hero, site] = await Promise.all([
      categoriesIds.length ? this.prisma.serviceCategory.findMany({ where: { id: { in: categoriesIds } }, select: { id: true, nameFa: true, nameEn: true, descriptionFa: true, descriptionEn: true } }) : Promise.resolve([]),
      specialistIds.length ? this.prisma.specialist.findMany({ where: { id: { in: specialistIds } }, select: { id: true, nameEn: true, bio: true } }) : Promise.resolve([]),
      customerIds.length ? this.prisma.customerProfile.findMany({ where: { id: { in: customerIds } }, select: { id: true } }) : Promise.resolve([]),
      lookbookIds.length ? this.prisma.lookbookEntry.findMany({ where: { id: { in: lookbookIds } }, select: { id: true, titleFa: true, titleEn: true, description: true } }) : Promise.resolve([]),
      source.sections.length ? this.prisma.cmsSection.findMany({ where: { OR: [{ id: { in: sectionIds } }, { key: { in: sectionKeys } }] }, select: { id: true, key: true, titleFa: true, titleEn: true, subtitle: true, description: true, buttonText: true, bgColor: true } }) : Promise.resolve([]),
      source.hero ? this.prisma.cmsHero.findUnique({ where: { id: "hero" }, select: { id: true, titleFa: true, titleEn: true, subtitle: true, description: true, ctaPrimary: true, ctaSecondary: true } }) : Promise.resolve(null),
      source.settings && !source.settingsConflict ? this.prisma.siteConfiguration.findUnique({ where: { id: "site" }, select: { id: true, brandName: true, brandShort: true, tagline: true, statement: true, city: true, location: true, locationShort: true, workingHoursNote: true, seoTitle: true, seoDescription: true } }) : Promise.resolve(null),
    ]);
    const review: Array<{ recordRef: string; collection: Entity; field: string; status: Status; reasonCode: string }> = [];
    const candidates: Candidate[] = [];
    const addReview = (recordRef: string, collection: Entity, field: string, status: Status, reasonCode: string) => review.push({ recordRef, collection, field: safeFieldName(field), status, reasonCode });
    const markRow = (collection: Entity, rows: DbRow[], dbRows: DbRow[], fields: FieldSpec[], dbKey: (row: DbRow) => DbRow | undefined, ambiguousRows = new Set<DbRow>()) => {
      const idCounts = new Map<string, number>();
      for (const row of rows) {
        const identity = collection === "cmsHero" ? "hero" : collection === "cmsSections" && typeof row.id !== "string" && typeof row.key === "string" ? `key:${row.key}` : row.id;
        if (typeof identity === "string") idCounts.set(identity, (idCounts.get(identity) ?? 0) + 1);
      }
      rows.forEach((row, index) => {
        const recordRef = makeRef(collection, index);
        const identity = collection === "cmsHero" ? "hero" : collection === "cmsSections" && typeof row.id !== "string" && typeof row.key === "string" ? `key:${row.key}` : row.id;
        const validIdentity = typeof identity === "string" && (collection === "cmsHero" || collection !== "cmsSections" || typeof row.id === "string" || typeof row.key === "string");
        const ambiguous = ambiguousRows.has(row) || !validIdentity || idCounts.get(typeof identity === "string" ? identity : "") !== 1;
        const db = ambiguous ? undefined : dbKey(row);
        for (const spec of fields) {
          const sourceValue = row[spec.source];
          if (valueIsEmpty(sourceValue)) { addReview(recordRef, collection, spec.source, "source-empty", "source-field-empty"); continue; }
          if (ambiguous || !db) { addReview(recordRef, collection, spec.source, "unsupported-or-ambiguous", ambiguous ? "duplicate-or-invalid-source-identity" : "matching-database-record-not-found"); continue; }
          const current = db[spec.database];
          if (!validText(sourceValue, spec.maxLength)) { addReview(recordRef, collection, spec.source, "unsupported-or-ambiguous", "source-value-failed-field-validation"); continue; }
          if (valueIsEmpty(current)) {
            addReview(recordRef, collection, spec.source, "source-has-value-db-empty", "validated-text-source-and-database-field-empty");
            candidates.push({ entity: collection, entityId: String(db.id), recordRef, field: spec.database, before: current === "" ? "" : null, value: sourceValue, reasonCode: "validated-nonempty-source-only-fills-empty-database-field" });
          } else if (current === sourceValue) addReview(recordRef, collection, spec.source, "both-have-same-value", "exact-string-equality");
          else addReview(recordRef, collection, spec.source, "both-have-different-values", "database-value-preserved-no-overwrite");
        }
        const allowedFields = new Set(fields.map((spec) => spec.source));
        for (const field of Object.keys(row)) {
          if (field === "id" || allowedFields.has(field)) continue;
          const status: Status = valueIsEmpty(row[field]) ? "source-empty" : LOCKED_FIELDS[collection].has(field) ? "sensitive-field-excluded" : "unsupported-or-ambiguous";
          addReview(recordRef, collection, field, status, status === "sensitive-field-excluded" ? "protected-field-never-completed" : status === "source-empty" ? "source-field-empty" : "field-not-in-safe-completion-policy");
        }
      });
    };
    markRow("categories", source.categories, categories, FIELD_SPECS.categories, (row) => categories.find((item: DbRow) => item.id === row.id));
    markRow("specialists", source.specialists, specialists, FIELD_SPECS.specialists, (row) => specialists.find((item: DbRow) => item.id === row.id));
    markRow("lookbook", source.lookbook, lookbook, FIELD_SPECS.lookbook, (row) => lookbook.find((item: DbRow) => item.id === row.id));

    const sectionAmbiguous = new Set<DbRow>();
    for (let index = 0; index < source.sections.length; index++) {
      const row = source.sections[index];
      const duplicateSourceIdentity = source.sections.some((other, otherIndex) => otherIndex !== index
        && ((typeof row.id === "string" && other.id === row.id) || (typeof row.key === "string" && other.key === row.key)));
      const matches = sections.filter((db: DbRow) => (typeof row.id === "string" && db.id === row.id) || (typeof row.key === "string" && db.key === row.key));
      if (duplicateSourceIdentity || matches.length !== 1) sectionAmbiguous.add(row);
    }
    markRow("cmsSections", source.sections, sections, FIELD_SPECS.cmsSections, (row) => sections.find((db: DbRow) => db.id === row.id || db.key === row.key), sectionAmbiguous);

    if (source.hero) {
      const heroRows = [source.hero];
      markRow("cmsHero", heroRows, hero ? [hero] : [], HERO_FIELDS, () => hero ?? undefined);
      if (!hero) {
        // Replace any false candidates if the singleton hero record does not exist; creating it is deliberately out of scope.
        for (let index = candidates.length - 1; index >= 0; index--) if (candidates[index].entity === "cmsHero") candidates.splice(index, 1);
        for (const item of review) if (item.collection === "cmsHero" && item.status === "source-has-value-db-empty") { item.status = "unsupported-or-ambiguous"; item.reasonCode = "matching-database-record-not-found-no-record-creation"; }
      }
    }
    const customerDbIds = new Set(customers.map((row: DbRow) => String(row.id)));
    source.customers.forEach((row, index) => {
      const recordRef = makeRef("customers", index);
      for (const field of Object.keys(row)) {
        if (field === "id") continue;
        const status: Status = valueIsEmpty(row[field]) ? "source-empty" : "sensitive-field-excluded";
        addReview(recordRef, "customers", field, status, status === "source-empty" ? "source-field-empty" : "customer-field-excluded-by-policy");
      }
      if (!customerDbIds.has(String(row.id))) addReview(recordRef, "customers", "record", "unsupported-or-ambiguous", "matching-database-record-not-found");
    });
    if (source.settings) {
      const sourceSettingFields = Object.keys(source.settings);
      const settingConflict = source.settingsConflict;
      const settingsRecordRef = "settings-0001";
      for (const field of sourceSettingFields) {
        const spec = SITE_FIELDS.find((candidate) => candidate.source === field);
        if (!sourceHasValue(source.settings[field])) { addReview(settingsRecordRef, "settings", field, "source-empty", "source-field-empty"); continue; }
        if (settingConflict) { addReview(settingsRecordRef, "settings", field, "unsupported-or-ambiguous", "top-level-and-cms-settings-disagree"); continue; }
        if (!spec) {
          const status: Status = LOCKED_FIELDS.settings.has(field) ? "sensitive-field-excluded" : "unsupported-or-ambiguous";
          addReview(settingsRecordRef, "settings", field, status, status === "sensitive-field-excluded" ? "contact-or-operational-setting-excluded" : "field-not-in-safe-completion-policy");
          continue;
        }
        if (!site) { addReview(settingsRecordRef, "settings", field, "unsupported-or-ambiguous", "site-configuration-missing-no-record-creation"); continue; }
        const value = source.settings[field];
        if (!validText(value, spec.maxLength)) { addReview(settingsRecordRef, "settings", field, "unsupported-or-ambiguous", "source-value-failed-field-validation"); continue; }
        const current = site[spec.database];
        if (valueIsEmpty(current)) {
          addReview(settingsRecordRef, "settings", field, "source-has-value-db-empty", "validated-text-source-and-database-field-empty");
          candidates.push({ entity: "settings", entityId: "site", recordRef: settingsRecordRef, field: spec.database, before: current === "" ? "" : null, value, reasonCode: "validated-nonempty-source-only-fills-empty-database-field" });
        } else if (current === value) addReview(settingsRecordRef, "settings", field, "both-have-same-value", "exact-string-equality");
        else addReview(settingsRecordRef, "settings", field, "both-have-different-values", "database-value-preserved-no-overwrite");
      }
    }
    if (candidates.length > MAX_PLAN_FIELDS) throw new ApiError(422, "COMPLETION_PLAN_TOO_LARGE", "Too many candidate fields for a single reviewed plan.");
    const uniqueCandidates = [...new Map(candidates.map((candidate) => [`${candidate.entity}\n${candidate.entityId}\n${candidate.field}`, candidate])).values()];
    const planFingerprint = fingerprint({ version: POLICY_VERSION, backupSha256: parsed.backupSha256, candidates: uniqueCandidates });
    const token = uniqueCandidates.length ? randomBytes(32).toString("hex") : "";
    const expiresAtMs = this.now().getTime() + PLAN_TTL_MS;
    if (token) {
      for (const [key, plan] of this.plans) if (plan.expiresAtMs <= this.now().getTime()) this.plans.delete(key);
      this.plans.set(token, { token, backupSha256: parsed.backupSha256, adminId, expiresAtMs, fingerprint: planFingerprint, candidates: uniqueCandidates });
      while (this.plans.size > 20) this.plans.delete(this.plans.keys().next().value as string);
    }
    const statuses = countStatuses(review);
    return {
      policyVersion: POLICY_VERSION, backupSha256Prefix: parsed.backupSha256.slice(0, 12), planFingerprint, planToken: token,
      expiresAt: new Date(expiresAtMs).toISOString(), totalReviewedFields: review.length, candidateFieldCount: uniqueCandidates.length,
      sourceRecords: source.categories.length + source.specialists.length + source.customers.length + source.lookbook.length + source.sections.length + Number(Boolean(source.hero)) + Number(Boolean(source.settings)),
      statusCounts: statuses,
      details: review.slice(0, 2000), detailsOmitted: Math.max(0, review.length - 2000),
      noRecordsCreated: true, noRecordsDeleted: true, existingValuesOverwritten: false, sensitiveFieldsExcluded: true,
      managerConfirmation: uniqueCandidates.length ? `COMPLETE MISSING FIELDS ${parsed.backupSha256.slice(0, 12)}` : null,
    };
  }

  async commit(input: unknown, adminId: string, token: string, confirmation: string) {
    const parsed = parseBrowserBackupForImport(input);
    const plan = this.plans.get(token);
    if (!plan || plan.adminId !== adminId || plan.expiresAtMs <= this.now().getTime() || plan.backupSha256 !== parsed.backupSha256) {
      throw new ApiError(409, "FIELD_COMPLETION_PLAN_EXPIRED", "Completion plan expired or no longer matches the selected backup. Create a new plan.");
    }
    const requiredConfirmation = `COMPLETE MISSING FIELDS ${plan.backupSha256.slice(0, 12)}`;
    if (confirmation !== requiredConfirmation || !plan.candidates.length) throw new ApiError(400, "FIELD_COMPLETION_CONFIRMATION_REQUIRED", "Explicit manager confirmation is required; no changes were made.");
    if (plan.appliedResult) return plan.appliedResult;
    if (plan.commitPromise) return plan.commitPromise;
    const operation = this.applyPlanTransaction(plan, adminId);
    plan.commitPromise = operation;
    try {
      const result = await operation;
      plan.appliedResult = result;
      return result;
    } finally {
      plan.commitPromise = undefined;
    }
  }

  private applyPlanTransaction(plan: PlanState, adminId: string): Promise<CommitResult> {
    return this.prisma.$transaction(async (tx) => {
      let updated = 0;
      for (const candidate of plan.candidates) {
        const changed = await (tx as any)[delegateFor(candidate.entity)].updateMany({
          where: { id: candidate.entityId, [candidate.field]: candidate.before },
          data: { [candidate.field]: candidate.value },
        });
        if (changed.count !== 1) throw new ApiError(409, "FIELD_COMPLETION_STALE_PLAN", "A planned database field is no longer empty; the whole transaction was rolled back. Create a fresh plan.");
        await tx.activityLog.create({
          data: {
            actorType: "admin", actorAdminId: adminId, action: "browser-backup-field-completion",
            entity: candidate.entity, entityId: candidate.entityId,
            detail: JSON.stringify({ policyVersion: POLICY_VERSION, field: candidate.field, beforeWasEmpty: true, afterWasWritten: true, reason: candidate.reasonCode, backupSha256: plan.backupSha256 }),
          },
        });
        updated++;
      }
      return { updated, alreadyApplied: true as const, appliedAt: this.now().toISOString() };
    }, { isolationLevel: "Serializable", maxWait: 5_000, timeout: 30_000 });
  }
}

function delegateFor(entity: string) {
  if (entity === "categories") return "serviceCategory";
  if (entity === "specialists") return "specialist";
  if (entity === "lookbook") return "lookbookEntry";
  if (entity === "cmsSections") return "cmsSection";
  if (entity === "cmsHero") return "cmsHero";
  if (entity === "settings") return "siteConfiguration";
  throw new ApiError(400, "FIELD_COMPLETION_ENTITY_INVALID", "Unsupported completion entity.");
}
