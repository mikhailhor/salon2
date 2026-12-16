import { ApiError } from "../domain/errors.js";
import type { PrismaClientLike } from "../repositories/prismaTypes.js";
import { LocalMediaStorageService, safeOriginalFilename, verifyMediaSignature, type StoredObject } from "./mediaStorageService.js";
import { ManualCardPaymentService } from "./manualCardPaymentService.js";

type AdminId = string;
type Page<T> = { data: T[]; page: number; pageSize: number; total: number };
const PAGE_MAX = 100;
const modes = new Set(["both", "cinematic", "standard"]);
const lookbookTypes = new Set(["single", "beforeAfter", "video"]);
const historyStatuses = new Set(["completed", "in_progress"]);

function pageArgs(page = 1, pageSize = 20) {
  if (!Number.isInteger(page) || page < 1 || page > 1_000_000 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > PAGE_MAX) {
    throw new ApiError(400, "INVALID_PAGINATION", `page must be positive and pageSize must be 1..${PAGE_MAX}`);
  }
  return { skip: (page - 1) * pageSize, take: pageSize };
}
function cleanText(value: unknown, field: string, max: number, required = false): string | null {
  if (value === undefined || value === null) {
    if (required) throw new ApiError(400, "INVALID_FIELD", `${field} is required`);
    return null;
  }
  if (typeof value !== "string") throw new ApiError(400, "INVALID_FIELD", `${field} must be text`);
  const text = value.trim();
  if (text.length > max || (required && !text)) throw new ApiError(400, "INVALID_FIELD", `${field} has an invalid length`);
  return text || null;
}
function cleanUrl(value: unknown, field: string, max = 2048): string | null {
  const text = cleanText(value, field, max);
  if (!text) return null;
  if (text.startsWith("/") && !text.startsWith("//")) return text;
  try {
    const parsed = new URL(text);
    if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error();
    return text;
  } catch {
    throw new ApiError(400, "INVALID_URL", `${field} must be a safe relative or absolute HTTP(S) URL`);
  }
}
function cleanId(value: unknown, field: string, optional = false): string | null {
  if (optional && (value === undefined || value === null || value === "")) return null;
  if (typeof value !== "string" || !value.trim() || value.length > 100) throw new ApiError(400, "INVALID_ID", `${field} is invalid`);
  return value.trim();
}
function cleanOrder(value: unknown, fallback?: number) {
  if (value === undefined && fallback !== undefined) return fallback;
  if (!Number.isInteger(value) || (value as number) < 0 || (value as number) > 1_000_000) throw new ApiError(400, "INVALID_ORDER", "sortOrder must be an integer from 0 to 1000000");
  return value as number;
}
function isUniqueError(error: unknown) { return typeof error === "object" && error !== null && "code" in error && error.code === "P2002"; }
function pageResult<T>(data: T[], total: number, page: number, pageSize: number): Page<T> { return { data, page, pageSize, total }; }
export function versionVideoPlaybackUrl(url: string, mimeType?: string | null) {
  // Keep any existing API query parameters while selecting a cache-distinct compatible representation.
  if (!mimeType?.startsWith("video/")) return url;
  const parsed = new URL(url, "http://salon.local");
  parsed.searchParams.set("variant", "compat-h264-8bit-v1");
  return url.startsWith("/") ? `${parsed.pathname}${parsed.search}${parsed.hash}` : parsed.href;
}
function mediaDto(row: any) {
  const id = encodeURIComponent(row.id);
  const url = row.isPublic ? `/api/media/${id}` : `/api/admin/media/${id}/content`;
  return { id: row.id, url: versionVideoPlaybackUrl(url, row.mimeType), filename: row.originalName, originalName: row.originalName, altText: row.altText, mimeType: row.mimeType, sizeBytes: Number(row.byteSize), sha256: row.sha256, isPublic: row.isPublic, uploadedAt: row.createdAt.toISOString() };
}
function assertOnlyKeys(input: unknown, allowed: string[], required: string[] = []) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new ApiError(400, "INVALID_BODY", "Request body must be an object");
  const obj = input as Record<string, unknown>;
  if (Object.keys(obj).some((key) => !allowed.includes(key)) || required.some((key) => !(key in obj))) throw new ApiError(400, "INVALID_BODY", "Request fields are incomplete or contain unsupported fields");
  return obj;
}

export class PersistentDataService {
  readonly manualPayments: ManualCardPaymentService;
  constructor(private readonly prisma: PrismaClientLike, private readonly mediaStorage: LocalMediaStorageService) {
    this.manualPayments = new ManualCardPaymentService(prisma, mediaStorage);
  }

  private async audit(action: string, entity: string, entityId: string, detail?: string, adminId?: AdminId, customerId?: string) {
    await this.prisma.activityLog.create({ data: { actorType: adminId ? "admin" : customerId ? "customer" : "system", actorAdminId: adminId ?? null, actorCustomerId: customerId ?? null, action, entity, entityId, detail: detail?.slice(0, 2000) ?? null } });
  }
  private async lockAndValidateMedia(tx: PrismaClientLike, mediaIds: Array<string | null | undefined>, visibility: "public" | "private") {
    const ids = [...new Set(mediaIds.filter((id): id is string => Boolean(id)))].sort();
    for (const id of ids) await tx.$queryRaw`SELECT "id" FROM "MediaAsset" WHERE "id" = ${id} FOR UPDATE`;
    if (!ids.length) return;
    const rows = await tx.mediaAsset.findMany({ where: { id: { in: ids } }, select: { id: true, isPublic: true, everPublic: true } });
    if (rows.length !== ids.length) throw new ApiError(422, "MEDIA_NOT_FOUND", "One or more media assets do not exist");
    if (visibility === "public" && rows.some((row: any) => !row.isPublic)) throw new ApiError(409, "MEDIA_MUST_REMAIN_PUBLIC", "CMS and Lookbook media must be public");
    if (visibility === "private" && rows.some((row: any) => row.isPublic || row.everPublic)) throw new ApiError(409, "HISTORY_MEDIA_PRIVATE_REQUIRED", "Customer history media must be private and must never have been public");
  }
  private async syncMediaUsages(tx: PrismaClientLike, entityType: "lookbook" | "cmsSection" | "cmsHero" | "customerHistory", entityId: string, fields: Record<string, string | null | undefined>) {
    const data = Object.entries(fields).filter((entry): entry is [string, string] => Boolean(entry[1])).map(([field, mediaId]) => ({ mediaId, entityType, entityId, field }));
    await this.lockAndValidateMedia(tx, data.map((usage) => usage.mediaId), entityType === "customerHistory" ? "private" : "public");
    await tx.mediaUsage.deleteMany({ where: { entityType, entityId } });
    if (data.length) await tx.mediaUsage.createMany({ data, skipDuplicates: true });
  }

  async getPublicCms() {
    const [site, sections, hero, booking, holidays] = await Promise.all([
      this.prisma.siteConfiguration.findUnique({ where: { id: "site" }, include: { phones: { orderBy: { sortOrder: "asc" } }, socialLinks: { orderBy: { sortOrder: "asc" } } } }),
      this.prisma.cmsSection.findMany({ where: { isActive: true }, include: { imageMedia: true, videoMedia: true }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }] }),
      this.prisma.cmsHero.findUnique({ where: { id: "hero" }, include: { imageMedia: true, videoMedia: true } }),
      this.prisma.salonSettings.findUnique({ where: { id: "salon" } }),
      this.prisma.holiday.findMany({ orderBy: { date: "asc" }, select: { date: true } }),
    ]);
    const settings = site ? {
      brandName: site.brandName, brandShort: site.brandShort, tagline: site.tagline, statement: site.statement,
      city: site.city, location: site.location, locationShort: site.locationShort,
      phones: site.phones.map((p: any) => ({ label: p.label, value: p.value, tel: p.telephone, ...(p.whatsapp ? { wa: p.whatsapp } : {}) })),
      whatsapp: site.whatsapp, whatsappDisplay: site.whatsappDisplay, mapsQuery: site.mapsQuery,
      socialLinks: site.socialLinks.map((link: any) => ({ platform: link.platform, url: link.url, icon: link.icon })),
      currency: site.currency, depositGlobalEnabled: booking?.depositGlobalEnabled ?? false,
      depositGlobalType: booking?.depositGlobalType ?? "percent", depositGlobalValue: booking?.depositGlobalValue ?? 0,
      workingHoursNote: site.workingHoursNote, holidays: holidays.map((item: any) => item.date.toISOString().slice(0, 10)),
      seoTitle: site.seoTitle, seoDescription: site.seoDescription,
    } : null;
    const sectionDtos = sections.map((row: any) => ({
      id: row.id, key: row.key, titleFa: row.titleFa, titleEn: row.titleEn ?? undefined,
      subtitle: row.subtitle ?? undefined, description: row.description ?? undefined,
      image: row.imageMedia?.isPublic ? `/api/media/${row.imageMedia.id}` : row.imageUrl ?? undefined,
      video: row.videoMedia?.isPublic ? versionVideoPlaybackUrl(`/api/media/${row.videoMedia.id}`, row.videoMedia.mimeType) : row.videoUrl ?? undefined,
      buttonText: row.buttonText ?? undefined, buttonLink: row.buttonLink ?? undefined,
      order: row.sortOrder, isActive: row.isActive, mode: row.mode, bgColor: row.bgColor ?? undefined,
    }));
    const heroDto = hero ? {
      titleFa: hero.titleFa, titleEn: hero.titleEn ?? undefined, subtitle: hero.subtitle, description: hero.description,
      image: hero.imageMedia?.isPublic ? `/api/media/${hero.imageMedia.id}` : hero.imageUrl,
      video: hero.videoMedia?.isPublic ? versionVideoPlaybackUrl(`/api/media/${hero.videoMedia.id}`, hero.videoMedia.mimeType) : hero.videoUrl,
      ctaPrimary: hero.ctaPrimary, ctaSecondary: hero.ctaSecondary,
    } : null;
    return { sections: sectionDtos, settings, hero: heroDto };
  }

  async updateSiteConfiguration(input: unknown, adminId: AdminId) {
    const keys = ["brandName", "brandShort", "tagline", "statement", "city", "location", "locationShort", "whatsapp", "whatsappDisplay", "mapsQuery", "currency", "workingHoursNote", "seoTitle", "seoDescription", "phones", "socialLinks", "depositGlobalEnabled", "depositGlobalType", "depositGlobalValue", "holidays"];
    const obj = assertOnlyKeys(input, keys, ["brandName", "brandShort", "tagline", "statement", "city", "location", "locationShort", "whatsapp", "whatsappDisplay", "mapsQuery", "currency", "phones", "socialLinks"]);
    const scalarKeys = keys.filter((key) => !["phones", "socialLinks", "depositGlobalEnabled", "depositGlobalType", "depositGlobalValue", "holidays"].includes(key));
    const scalar: Record<string, unknown> = {};
    for (const key of scalarKeys) {
      const max = key === "seoDescription" ? 2000 : key === "location" || key === "statement" ? 4000 : 300;
      const value = cleanText(obj[key], key, max, ["brandName", "brandShort", "tagline", "statement", "city", "location", "locationShort", "whatsapp", "whatsappDisplay", "mapsQuery", "currency"].includes(key));
      if (value !== null) scalar[key] = value;
      else if (key === "workingHoursNote" || key === "seoTitle" || key === "seoDescription") scalar[key] = "";
    }
    if (scalar.currency !== "TOMAN") throw new ApiError(400, "INVALID_CURRENCY", "Only the configured Toman currency is supported");
    const phones = this.validateArray(obj.phones, "phones", 20, ["label", "value", "tel", "wa"], (entry) => ({
      label: cleanText(entry.label, "phone.label", 100, true)!, value: cleanText(entry.value, "phone.value", 80, true)!,
      telephone: cleanText(entry.tel, "phone.tel", 50, true)!, whatsapp: cleanText(entry.wa, "phone.wa", 50), sortOrder: entry.sortOrder,
    }));
    const socialLinks = this.validateArray(obj.socialLinks, "socialLinks", 50, ["platform", "url", "icon"], (entry) => {
      const url = cleanText(entry.url, "social.url", 2048, true)!;
      try { const parsed = new URL(url); if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error(); } catch { throw new ApiError(400, "INVALID_SOCIAL_URL", "Social URLs must be absolute HTTP(S) URLs"); }
      return { platform: cleanText(entry.platform, "social.platform", 100, true)!, url, icon: cleanText(entry.icon, "social.icon", 120) ?? "", sortOrder: entry.sortOrder };
    });
    for (const [index, item] of phones.entries()) item.sortOrder = index;
    for (const [index, item] of socialLinks.entries()) item.sortOrder = index;
    const depositData: Record<string, unknown> = {};
    for (const key of ["depositGlobalEnabled", "depositGlobalType", "depositGlobalValue"]) if (key in obj) depositData[key] = obj[key];
    if ("depositGlobalEnabled" in depositData && typeof depositData.depositGlobalEnabled !== "boolean" || "depositGlobalType" in depositData && !["fixed", "percent"].includes(String(depositData.depositGlobalType)) || "depositGlobalValue" in depositData && (!Number.isSafeInteger(depositData.depositGlobalValue) || Number(depositData.depositGlobalValue) < 0 || Number(depositData.depositGlobalValue) > 100_000_000)) throw new ApiError(400, "INVALID_DEPOSIT_SETTINGS", "Global deposit settings are invalid");
    const depositDefaults = { depositGlobalEnabled: false, depositGlobalType: "percent", depositGlobalValue: 0 };
    const holidays = obj.holidays ?? [];
    if (!Array.isArray(holidays) || holidays.length > 5000 || holidays.some((date) => typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(`${date}T00:00:00.000Z`)) || new Date(`${date}T00:00:00.000Z`).toISOString().slice(0, 10) !== date) || new Set(holidays).size !== holidays.length) throw new ApiError(400, "INVALID_HOLIDAYS", "Holidays must be unique valid ISO calendar dates");
    const result = await this.prisma.$transaction(async (tx) => {
      const site = await tx.siteConfiguration.upsert({ where: { id: "site" }, create: { id: "site", ...scalar }, update: scalar });
      await tx.sitePhone.deleteMany({ where: { siteConfigurationId: "site" } });
      await tx.siteSocialLink.deleteMany({ where: { siteConfigurationId: "site" } });
      if (phones.length) await tx.sitePhone.createMany({ data: phones.map((p) => ({ ...p, siteConfigurationId: "site" })) });
      if (socialLinks.length) await tx.siteSocialLink.createMany({ data: socialLinks.map((link) => ({ ...link, siteConfigurationId: "site" })) });
      if (Object.keys(depositData).length) await tx.salonSettings.upsert({ where: { id: "salon" }, create: { id: "salon", ...depositDefaults, ...depositData }, update: depositData });
      if ("holidays" in obj) {
        await tx.holiday.deleteMany({ where: {} });
        if (holidays.length) await tx.holiday.createMany({ data: holidays.map((date: string) => ({ date: new Date(`${date}T00:00:00.000Z`), label: null })) });
      }
      await tx.activityLog.create({ data: { actorType: "admin", actorAdminId: adminId, action: "update", entity: "siteConfiguration", entityId: "site" } });
      return site;
    });
    return { ...(await this.getPublicCms()), siteConfiguration: result };
  }

  private validateArray<T>(value: unknown, field: string, max: number, allowed: string[], map: (entry: Record<string, unknown>) => T): T[] {
    if (!Array.isArray(value) || value.length > max) throw new ApiError(400, "INVALID_ARRAY", `${field} must be an array with at most ${max} entries`);
    return value.map((item, index) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) throw new ApiError(400, "INVALID_ARRAY_ITEM", `${field}[${index}] must be an object`);
      const entry = item as Record<string, unknown>;
      if (Object.keys(entry).some((key) => !allowed.includes(key))) throw new ApiError(400, "INVALID_ARRAY_ITEM", `${field}[${index}] has unsupported fields`);
      return map(entry);
    });
  }

  private async validateSection(input: unknown, creating: boolean) {
    const allowed = ["key", "titleFa", "titleEn", "subtitle", "description", "imageUrl", "videoUrl", "imageMediaId", "videoMediaId", "buttonText", "buttonLink", "sortOrder", "isActive", "mode", "bgColor"];
    const obj = assertOnlyKeys(input, allowed, creating ? ["key", "titleFa"] : []);
    if (!creating && Object.keys(obj).length === 0) throw new ApiError(400, "EMPTY_UPDATE", "At least one field is required");
    const data: Record<string, unknown> = {};
    for (const key of ["key", "titleFa", "titleEn", "subtitle", "description", "imageUrl", "videoUrl", "buttonText", "buttonLink", "bgColor"]) {
      if (!(key in obj)) continue;
      data[key] = ["imageUrl", "videoUrl", "buttonLink"].includes(key)
        ? cleanUrl(obj[key], key, 2048)
        : cleanText(obj[key], key, key === "description" ? 8000 : 500, ["key", "titleFa"].includes(key));
    }
    if ("sortOrder" in obj) data.sortOrder = cleanOrder(obj.sortOrder);
    if ("isActive" in obj) { if (typeof obj.isActive !== "boolean") throw new ApiError(400, "INVALID_ACTIVE", "isActive must be boolean"); data.isActive = obj.isActive; }
    if ("mode" in obj) { if (typeof obj.mode !== "string" || !modes.has(obj.mode)) throw new ApiError(400, "INVALID_MODE", "mode is invalid"); data.mode = obj.mode; }
    for (const key of ["imageMediaId", "videoMediaId"]) if (key in obj) data[key] = cleanId(obj[key], key, true);
    if (data.imageMediaId || data.videoMediaId) {
      const ids = [data.imageMediaId, data.videoMediaId].filter(Boolean);
      const found = await this.prisma.mediaAsset.findMany({ where: { id: { in: ids } }, select: { id: true, isPublic: true } });
      if (found.length !== ids.length || found.some((asset: any) => !asset.isPublic)) throw new ApiError(422, "MEDIA_NOT_PUBLIC", "CMS requires existing public media assets");
    }
    return data;
  }

  async listSections(publicOnly = false, page = 1, pageSize = 50): Promise<Page<any>> {
    const paging = pageArgs(page, pageSize), where = publicOnly ? { isActive: true } : {};
    const [rows, total] = await Promise.all([
      this.prisma.cmsSection.findMany({ where, include: { imageMedia: true, videoMedia: true }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }], ...paging }),
      this.prisma.cmsSection.count({ where }),
    ]);
    return pageResult(rows.map((row: any) => ({ ...row, imageMedia: undefined, videoMedia: undefined,
      image: row.imageMedia?.isPublic ? `/api/media/${row.imageMedia.id}` : row.imageUrl,
      video: row.videoMedia?.isPublic ? versionVideoPlaybackUrl(`/api/media/${row.videoMedia.id}`, row.videoMedia.mimeType) : row.videoUrl })), total, page, pageSize);
  }
  async createSection(input: unknown, adminId: AdminId) {
    const data = await this.validateSection(input, true);
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.lockAndValidateMedia(tx, [data.imageMediaId as string | null, data.videoMediaId as string | null], "public");
        const row = await tx.cmsSection.create({ data });
        await this.syncMediaUsages(tx, "cmsSection", row.id, { image: row.imageMediaId, video: row.videoMediaId });
        await tx.activityLog.create({ data: { actorType: "admin", actorAdminId: adminId, action: "create", entity: "cmsSection", entityId: row.id, detail: row.key } });
        return row;
      });
    } catch (error) { if (isUniqueError(error)) throw new ApiError(409, "CMS_SECTION_KEY_EXISTS", "Section key already exists"); throw error; }
  }
  async updateSection(id: string, input: unknown, adminId: AdminId) {
    const data = await this.validateSection(input, false);
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.lockAndValidateMedia(tx, [data.imageMediaId as string | null | undefined, data.videoMediaId as string | null | undefined], "public");
        const row = await tx.cmsSection.update({ where: { id }, data });
        await this.syncMediaUsages(tx, "cmsSection", row.id, { image: row.imageMediaId, video: row.videoMediaId });
        await tx.activityLog.create({ data: { actorType: "admin", actorAdminId: adminId, action: "update", entity: "cmsSection", entityId: row.id } });
        return row;
      });
    } catch (error) { if (typeof error === "object" && error !== null && "code" in error && error.code === "P2025") throw new ApiError(404, "CMS_SECTION_NOT_FOUND", "Section was not found"); if (isUniqueError(error)) throw new ApiError(409, "CMS_SECTION_KEY_EXISTS", "Section key already exists"); throw error; }
  }
  async deleteSection(id: string, adminId: AdminId) {
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.mediaUsage.deleteMany({ where: { entityType: "cmsSection", entityId: id } });
        await tx.cmsSection.delete({ where: { id } });
        await tx.activityLog.create({ data: { actorType: "admin", actorAdminId: adminId, action: "delete", entity: "cmsSection", entityId: id } });
      });
    } catch (error) { if (typeof error === "object" && error !== null && "code" in error && error.code === "P2025") throw new ApiError(404, "CMS_SECTION_NOT_FOUND", "Section was not found"); throw error; }
    return { ok: true };
  }
  async reorderSections(ids: unknown, adminId: AdminId) {
    if (!Array.isArray(ids) || ids.length > 500 || ids.some((id) => typeof id !== "string" || id.length > 100) || new Set(ids).size !== ids.length) throw new ApiError(400, "INVALID_SECTION_ORDER", "orderedIds must contain unique section IDs");
    const existing = await this.prisma.cmsSection.findMany({ where: { id: { in: ids } }, select: { id: true } });
    if (existing.length !== ids.length) throw new ApiError(404, "CMS_SECTION_NOT_FOUND", "Every ordered ID must refer to a section");
    await this.prisma.$transaction(async (tx) => {
      await Promise.all((ids as string[]).map((id, index) => tx.cmsSection.update({ where: { id }, data: { sortOrder: index } })));
      await tx.activityLog.create({ data: { actorType: "admin", actorAdminId: adminId, action: "reorder", entity: "cmsSection", entityId: "all" } });
    });
    return { ok: true };
  }

  async getHero() {
    const row = await this.prisma.cmsHero.findUnique({ where: { id: "hero" }, include: { imageMedia: true, videoMedia: true } });
    if (!row) return null;
    return { ...row, image: row.imageMedia?.isPublic ? `/api/media/${row.imageMedia.id}` : row.imageUrl, video: row.videoMedia?.isPublic ? versionVideoPlaybackUrl(`/api/media/${row.videoMedia.id}`, row.videoMedia.mimeType) : row.videoUrl, imageMedia: undefined, videoMedia: undefined };
  }
  async updateHero(input: unknown, adminId: AdminId) {
    const allowed = ["titleFa", "titleEn", "subtitle", "description", "imageUrl", "videoUrl", "imageMediaId", "videoMediaId", "ctaPrimary", "ctaSecondary"];
    const obj = assertOnlyKeys(input, allowed);
    if (!Object.keys(obj).length) throw new ApiError(400, "EMPTY_UPDATE", "At least one hero field is required");
    const data: Record<string, unknown> = {};
    for (const key of allowed.filter((key) => !key.endsWith("MediaId"))) if (key in obj) data[key] = (key.endsWith("Url") ? cleanUrl(obj[key], key, 2048) : cleanText(obj[key], key, key === "description" ? 8000 : 1000)) ?? "";
    for (const key of ["imageMediaId", "videoMediaId"]) if (key in obj) data[key] = cleanId(obj[key], key, true);
    const ids = [data.imageMediaId, data.videoMediaId].filter(Boolean);
    if (ids.length) {
      const rows = await this.prisma.mediaAsset.findMany({ where: { id: { in: ids } }, select: { id: true, isPublic: true } });
      if (rows.length !== ids.length || rows.some((r: any) => !r.isPublic)) throw new ApiError(422, "MEDIA_NOT_PUBLIC", "Hero requires existing public media assets");
    }
    return await this.prisma.$transaction(async (tx) => {
      const row = await tx.cmsHero.upsert({ where: { id: "hero" }, create: { id: "hero", ...data }, update: data });
      await this.syncMediaUsages(tx, "cmsHero", "hero", { image: row.imageMediaId, video: row.videoMediaId });
      await tx.activityLog.create({ data: { actorType: "admin", actorAdminId: adminId, action: "update", entity: "cmsHero", entityId: "hero" } });
      return row;
    });
  }

  async listLookbook(publicOnly = false, page = 1, pageSize = 24, categoryId?: string): Promise<Page<any>> {
    const paging = pageArgs(page, pageSize), where = { ...(publicOnly ? { isActive: true } : {}), ...(categoryId ? { OR: [{ categoryId }, { subCategoryId: categoryId }] } : {}) };
    const [rows, total] = await Promise.all([
      this.prisma.lookbookEntry.findMany({ where, include: { imageMedia: true, beforeMedia: true, afterMedia: true, thumbnailMedia: true, videoMedia: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }], ...paging }),
      this.prisma.lookbookEntry.count({ where }),
    ]);
    return pageResult(rows.map((row: any) => ({ ...row,
      image: row.imageMedia?.isPublic ? `/api/media/${row.imageMedia.id}` : row.imageUrl,
      beforeImage: row.beforeMedia?.isPublic ? `/api/media/${row.beforeMedia.id}` : row.beforeImageUrl,
      afterImage: row.afterMedia?.isPublic ? `/api/media/${row.afterMedia.id}` : row.afterImageUrl,
      videoThumbnail: row.thumbnailMedia?.isPublic ? `/api/media/${row.thumbnailMedia.id}` : row.videoThumbnailUrl,
      videoUrl: row.videoMedia?.isPublic ? versionVideoPlaybackUrl(`/api/media/${row.videoMedia.id}`, row.videoMedia.mimeType) : row.videoUrl,
      imageMedia: undefined, beforeMedia: undefined, afterMedia: undefined, thumbnailMedia: undefined, videoMedia: undefined,
    })), total, page, pageSize);
  }
  private async validateLookbook(input: unknown, creating: boolean, id?: string) {
    const allowed = ["titleFa", "titleEn", "description", "categoryId", "subCategoryId", "mediaType", "imageUrl", "beforeImageUrl", "afterImageUrl", "videoUrl", "videoThumbnailUrl", "imageMediaId", "beforeMediaId", "afterMediaId", "thumbnailMediaId", "videoMediaId", "featured", "isActive", "sortOrder"];
    const obj = assertOnlyKeys(input, allowed, creating ? ["titleFa", "categoryId", "mediaType"] : []);
    if (!creating && !Object.keys(obj).length) throw new ApiError(400, "EMPTY_UPDATE", "At least one lookbook field is required");
    const data: Record<string, unknown> = {};
    for (const key of ["titleFa", "titleEn", "description", "imageUrl", "beforeImageUrl", "afterImageUrl", "videoUrl", "videoThumbnailUrl"]) if (key in obj) data[key] = key.includes("Url") ? cleanUrl(obj[key], key, 2048) : cleanText(obj[key], key, 1000);
    for (const key of ["categoryId", "subCategoryId"]) if (key in obj) data[key] = cleanId(obj[key], key, key === "subCategoryId");
    if ("mediaType" in obj) { if (typeof obj.mediaType !== "string" || !lookbookTypes.has(obj.mediaType)) throw new ApiError(400, "INVALID_LOOKBOOK_TYPE", "mediaType is invalid"); data.mediaType = obj.mediaType; }
    if ("sortOrder" in obj) data.sortOrder = cleanOrder(obj.sortOrder);
    for (const key of ["featured", "isActive"]) if (key in obj) { if (typeof obj[key] !== "boolean") throw new ApiError(400, "INVALID_LOOKBOOK_FLAG", `${key} must be boolean`); data[key] = obj[key]; }
    const mediaFields = ["imageMediaId", "beforeMediaId", "afterMediaId", "thumbnailMediaId", "videoMediaId"];
    for (const key of mediaFields) if (key in obj) data[key] = cleanId(obj[key], key, true);
    let existing: { categoryId: string; subCategoryId: string | null } | null = null;
    if (!creating) {
      existing = await this.prisma.lookbookEntry.findUnique({ where: { id }, select: { categoryId: true, subCategoryId: true } });
      if (!existing) throw new ApiError(404, "LOOKBOOK_NOT_FOUND", "Lookbook item was not found");
    }
    const categoryId = (data.categoryId !== undefined ? data.categoryId : existing?.categoryId) as string | null | undefined;
    const subId = (data.subCategoryId !== undefined ? data.subCategoryId : existing?.subCategoryId) as string | null | undefined;
    if (categoryId) {
      const category = await this.prisma.serviceCategory.findUnique({ where: { id: categoryId }, select: { id: true, parentId: true } });
      if (!category) throw new ApiError(422, "LOOKBOOK_CATEGORY_NOT_FOUND", "Category does not exist");
      if (subId) {
        const sub = await this.prisma.serviceCategory.findUnique({ where: { id: subId }, select: { id: true, parentId: true } });
        if (!sub || sub.parentId !== category.id) throw new ApiError(422, "INVALID_LOOKBOOK_SUBCATEGORY", "Subcategory must belong to selected category");
      }
    }
    return data;
  }
  async createLookbook(input: unknown, adminId: AdminId) {
    const data = await this.validateLookbook(input, true);
    return await this.prisma.$transaction(async (tx) => {
      await this.lockAndValidateMedia(tx, [data.imageMediaId as string | null, data.beforeMediaId as string | null, data.afterMediaId as string | null, data.thumbnailMediaId as string | null, data.videoMediaId as string | null], "public");
      const row = await tx.lookbookEntry.create({ data });
      await this.syncMediaUsages(tx, "lookbook", row.id, { image: row.imageMediaId, before: row.beforeMediaId, after: row.afterMediaId, thumbnail: row.thumbnailMediaId, video: row.videoMediaId });
      await tx.activityLog.create({ data: { actorType: "admin", actorAdminId: adminId, action: "create", entity: "lookbook", entityId: row.id } });
      return row;
    });
  }
  async updateLookbook(id: string, input: unknown, adminId: AdminId) {
    const data = await this.validateLookbook(input, false, id);
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.lockAndValidateMedia(tx, [data.imageMediaId as string | null | undefined, data.beforeMediaId as string | null | undefined, data.afterMediaId as string | null | undefined, data.thumbnailMediaId as string | null | undefined, data.videoMediaId as string | null | undefined], "public");
        const row = await tx.lookbookEntry.update({ where: { id }, data });
        await this.syncMediaUsages(tx, "lookbook", row.id, { image: row.imageMediaId, before: row.beforeMediaId, after: row.afterMediaId, thumbnail: row.thumbnailMediaId, video: row.videoMediaId });
        await tx.activityLog.create({ data: { actorType: "admin", actorAdminId: adminId, action: "update", entity: "lookbook", entityId: id } });
        return row;
      });
    } catch (error) { if (typeof error === "object" && error !== null && "code" in error && error.code === "P2025") throw new ApiError(404, "LOOKBOOK_NOT_FOUND", "Lookbook item was not found"); throw error; }
  }
  async deleteLookbook(id: string, adminId: AdminId) {
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.mediaUsage.deleteMany({ where: { entityType: "lookbook", entityId: id } });
        await tx.lookbookEntry.delete({ where: { id } });
        await tx.activityLog.create({ data: { actorType: "admin", actorAdminId: adminId, action: "delete", entity: "lookbook", entityId: id } });
      });
    } catch (error) { if (typeof error === "object" && error !== null && "code" in error && error.code === "P2025") throw new ApiError(404, "LOOKBOOK_NOT_FOUND", "Lookbook item was not found"); throw error; }
    return { ok: true };
  }

  async listCustomers(page: number, pageSize: number, query = ""): Promise<Page<any>> {
    const paging = pageArgs(page, pageSize), q = query.trim();
    if (q.length > 200) throw new ApiError(400, "INVALID_QUERY", "Search query is too long");
    const where = q ? { OR: [{ fullName: { contains: q, mode: "insensitive" } }, { phone: { contains: q } }, { email: { contains: q, mode: "insensitive" } }] } : {};
    const [rows, total] = await Promise.all([this.prisma.customerProfile.findMany({ where, orderBy: { createdAt: "desc" }, ...paging }), this.prisma.customerProfile.count({ where })]);
    return pageResult(rows.map((row: any) => ({ id: row.id, fullName: row.fullName, name: row.name, familyName: row.familyName, phone: row.phone, email: row.email, avatarUrl: row.avatarUrl, notes: row.notes, isActive: row.isActive, createdAt: row.createdAt.toISOString() })), total, page, pageSize);
  }
  async updateCustomerAdmin(id: string, input: unknown, adminId: AdminId) {
    const obj = assertOnlyKeys(input, ["fullName", "phone", "email", "avatarUrl", "notes", "isActive"]);
    if (!Object.keys(obj).length) throw new ApiError(400, "EMPTY_UPDATE", "At least one customer field is required");
    const data: Record<string, unknown> = {};
    if ("fullName" in obj) { const value = cleanText(obj.fullName, "fullName", 200, true)!; data.fullName = value; const [name, ...rest] = value.split(/\s+/); data.name = name; data.familyName = rest.join(" "); }
    if ("phone" in obj) { const value = cleanText(obj.phone, "phone", 40, true)!; if (value.length < 6 || !/^\+?[0-9.]+$/.test(value.replace(/[\s()-]/g, ""))) throw new ApiError(400, "INVALID_PHONE", "Phone is invalid"); data.phone = value.replace(/[\s()-]/g, ""); }
    if ("email" in obj) { const value = cleanText(obj.email, "email", 254); if (value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw new ApiError(400, "INVALID_EMAIL", "Email is invalid"); data.email = value?.toLowerCase() ?? null; }
    if ("avatarUrl" in obj) data.avatarUrl = cleanUrl(obj.avatarUrl, "avatarUrl", 2048);
    if ("notes" in obj) data.notes = cleanText(obj.notes, "notes", 4000);
    if ("isActive" in obj) { if (typeof obj.isActive !== "boolean") throw new ApiError(400, "INVALID_ACTIVE", "isActive must be boolean"); data.isActive = obj.isActive; }
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const updated = await tx.customerProfile.update({ where: { id }, data });
        if (obj.isActive === false) await tx.customerSession.deleteMany({ where: { customerId: id } });
        await tx.activityLog.create({ data: { actorType: "admin", actorAdminId: adminId, action: "update", entity: "customerProfile", entityId: id } });
        return updated;
      });
      return { id: row.id, fullName: row.fullName, name: row.name, familyName: row.familyName, phone: row.phone, email: row.email, avatarUrl: row.avatarUrl, notes: row.notes, isActive: row.isActive, createdAt: row.createdAt.toISOString() };
    } catch (error) { if (isUniqueError(error)) throw new ApiError(409, "CUSTOMER_CONTACT_EXISTS", "Phone or email already belongs to another customer"); if (typeof error === "object" && error !== null && "code" in error && error.code === "P2025") throw new ApiError(404, "CUSTOMER_NOT_FOUND", "Customer was not found"); throw error; }
  }

  async updateOwnProfile(customerId: string, input: unknown) {
    const obj = assertOnlyKeys(input, ["fullName", "phone", "email", "avatarUrl"]);
    if (!Object.keys(obj).length) throw new ApiError(400, "EMPTY_UPDATE", "At least one profile field is required");
    const data: Record<string, unknown> = {};
    if ("fullName" in obj) { const value = cleanText(obj.fullName, "fullName", 200, true)!; data.fullName = value; const [name, ...rest] = value.split(/\s+/); data.name = name; data.familyName = rest.join(" "); }
    if ("phone" in obj) { const phone = cleanText(obj.phone, "phone", 40, true)!.replace(/[\s()-]/g, ""); if (phone.length < 6 || !/^\+?[0-9.]+$/.test(phone)) throw new ApiError(400, "INVALID_PHONE", "Phone is invalid"); data.phone = phone; }
    if ("email" in obj) { const email = cleanText(obj.email, "email", 254); if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError(400, "INVALID_EMAIL", "Email is invalid"); data.email = email?.toLowerCase() ?? null; }
    if ("avatarUrl" in obj) data.avatarUrl = cleanUrl(obj.avatarUrl, "avatarUrl", 2048);
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const updated = await tx.customerProfile.update({ where: { id: customerId, isActive: true }, data });
        await tx.activityLog.create({ data: { actorType: "customer", actorCustomerId: customerId, action: "update", entity: "customerProfile", entityId: customerId } });
        return updated;
      });
      return { id: row.id, fullName: row.fullName, name: row.name, familyName: row.familyName, phone: row.phone, email: row.email, avatarUrl: row.avatarUrl, createdAt: row.createdAt.toISOString() };
    } catch (error) { if (isUniqueError(error)) throw new ApiError(409, "CUSTOMER_CONTACT_EXISTS", "Phone or email already belongs to another customer"); if (typeof error === "object" && error !== null && "code" in error && error.code === "P2025") throw new ApiError(404, "CUSTOMER_NOT_FOUND", "Customer was not found"); throw error; }
  }

  async customerBookings(customerId: string, page: number, pageSize: number): Promise<Page<any>> {
    const paging = pageArgs(page, pageSize), where = { customerProfileId: customerId };
    const [data, total] = await Promise.all([this.prisma.booking.findMany({ where, include: { mainCategory: true, subCategory: true, service: true, specialist: true }, orderBy: { createdAt: "desc" }, ...paging }), this.prisma.booking.count({ where })]);
    return pageResult(data, total, page, pageSize);
  }
  async adminBookingsByCustomer(customerId: string, page: number, pageSize: number): Promise<Page<any>> {
    const paging = pageArgs(page, pageSize), where = { customerProfileId: customerId };
    const [data, total] = await Promise.all([this.prisma.booking.findMany({ where, orderBy: { createdAt: "desc" }, ...paging }), this.prisma.booking.count({ where })]);
    return pageResult(data, total, page, pageSize);
  }

  async customerHistory(customerId: string, page: number, pageSize: number): Promise<Page<any>> {
    const paging = pageArgs(page, pageSize), where = { customerId };
    const [data, total] = await Promise.all([this.prisma.customerServiceHistory.findMany({ where, include: { category: { select: { id: true, nameFa: true } }, specialist: { select: { id: true, name: true } }, beforeMedia: true, afterMedia: true }, orderBy: { date: "desc" }, ...paging }), this.prisma.customerServiceHistory.count({ where })]);
    return pageResult(data.map((row: any) => ({ ...row, date: row.date.toISOString().slice(0, 10), beforeImage: row.beforeMediaId ? `/api/customer/history/${row.id}/media/before` : row.beforeImageUrl, afterImage: row.afterMediaId ? `/api/customer/history/${row.id}/media/after` : row.afterImageUrl, beforeMedia: undefined, afterMedia: undefined })), total, page, pageSize);
  }
  async adminCustomerHistory(customerId: string, page: number, pageSize: number): Promise<Page<any>> {
    const paging = pageArgs(page, pageSize), where = { customerId };
    const [data, total] = await Promise.all([
      this.prisma.customerServiceHistory.findMany({ where, include: { category: { select: { id: true, nameFa: true } }, specialist: { select: { id: true, name: true } }, beforeMedia: true, afterMedia: true }, orderBy: { date: "desc" }, ...paging }),
      this.prisma.customerServiceHistory.count({ where }),
    ]);
    return pageResult(data.map((row: any) => ({ ...row, date: row.date.toISOString().slice(0, 10), beforeImage: row.beforeMediaId ? `/api/admin/media/${row.beforeMediaId}/content` : row.beforeImageUrl, afterImage: row.afterMediaId ? `/api/admin/media/${row.afterMediaId}/content` : row.afterImageUrl, beforeMedia: undefined, afterMedia: undefined })), total, page, pageSize);
  }
  async createHistory(customerId: string, input: unknown, adminId: AdminId) {
    const allowed = ["bookingId", "categoryId", "specialistId", "date", "jalaliDate", "specialistName", "serviceName", "description", "pricePaidToman", "status", "beforeImageUrl", "afterImageUrl", "beforeMediaId", "afterMediaId"];
    const obj = assertOnlyKeys(input, allowed, ["categoryId", "date", "jalaliDate", "specialistName", "serviceName"]);
    const date = cleanText(obj.date, "date", 10, true)!;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00.000Z`)) || new Date(`${date}T00:00:00.000Z`).toISOString().slice(0, 10) !== date) throw new ApiError(400, "INVALID_DATE", "date must be a real ISO calendar date");
    if (!await this.prisma.customerProfile.findUnique({ where: { id: customerId }, select: { id: true } })) throw new ApiError(404, "CUSTOMER_NOT_FOUND", "Customer was not found");
    const status = obj.status ?? "completed";
    if (typeof status !== "string" || !historyStatuses.has(status)) throw new ApiError(400, "INVALID_HISTORY_STATUS", "status is invalid");
    const price = obj.pricePaidToman ?? 0;
    if (!Number.isSafeInteger(price) || (price as number) < 0) throw new ApiError(400, "INVALID_HISTORY_PRICE", "pricePaidToman must be a non-negative integer");
    const bookingId = cleanId(obj.bookingId, "bookingId", true);
    const categoryId = cleanId(obj.categoryId, "categoryId")!;
    const specialistId = cleanId(obj.specialistId, "specialistId", true);
    const category = await this.prisma.serviceCategory.findUnique({ where: { id: categoryId }, select: { id: true } });
    if (!category) throw new ApiError(422, "HISTORY_CATEGORY_NOT_FOUND", "Service category does not exist");
    if (specialistId && !await this.prisma.specialist.findUnique({ where: { id: specialistId }, select: { id: true } })) throw new ApiError(422, "HISTORY_SPECIALIST_NOT_FOUND", "Specialist does not exist");
    if (bookingId) {
      const booking = await this.prisma.booking.findUnique({ where: { id: bookingId }, select: { id: true, customerProfileId: true, categoryId: true, serviceId: true, specialistId: true, date: true } });
      if (!booking || booking.customerProfileId !== customerId) throw new ApiError(422, "HISTORY_BOOKING_MISMATCH", "Booking does not belong to this customer account");
      if (![booking.categoryId, booking.serviceId].includes(categoryId) || (specialistId && booking.specialistId !== specialistId) || booking.date.toISOString().slice(0, 10) !== date) throw new ApiError(422, "HISTORY_BOOKING_MISMATCH", "History category, specialist, and date must match the linked booking");
    }
    const historyMediaIds = [cleanId(obj.beforeMediaId, "beforeMediaId", true), cleanId(obj.afterMediaId, "afterMediaId", true)].filter(Boolean);
    if (new Set(historyMediaIds).size !== historyMediaIds.length) throw new ApiError(400, "DUPLICATE_HISTORY_MEDIA", "Before and after media must be distinct assets");
    const data = {
      customerId, bookingId, categoryId, specialistId,
      date: new Date(`${date}T00:00:00.000Z`), jalaliDate: cleanText(obj.jalaliDate, "jalaliDate", 20, true)!,
      specialistName: cleanText(obj.specialistName, "specialistName", 200, true)!, serviceName: cleanText(obj.serviceName, "serviceName", 300, true)!,
      description: cleanText(obj.description, "description", 4000), pricePaidToman: price as number, status,
      beforeImageUrl: cleanUrl(obj.beforeImageUrl, "beforeImageUrl", 2048), afterImageUrl: cleanUrl(obj.afterImageUrl, "afterImageUrl", 2048),
      beforeMediaId: cleanId(obj.beforeMediaId, "beforeMediaId", true), afterMediaId: cleanId(obj.afterMediaId, "afterMediaId", true),
    };
    return await this.prisma.$transaction(async (tx) => {
      await this.lockAndValidateMedia(tx, historyMediaIds as Array<string | null>, "private");
      const row = await tx.customerServiceHistory.create({ data });
      await this.syncMediaUsages(tx, "customerHistory", row.id, { before: row.beforeMediaId, after: row.afterMediaId });
      await tx.activityLog.create({ data: { actorType: "admin", actorAdminId: adminId, action: "create", entity: "customerHistory", entityId: row.id } });
      return row;
    });
  }
  async customerHistoryMediaId(customerId: string, historyId: string, slot: "before" | "after"): Promise<string | null> {
    const history = await this.prisma.customerServiceHistory.findFirst({ where: { id: historyId, customerId }, select: { beforeMediaId: true, afterMediaId: true } });
    if (!history) return null;
    return slot === "before" ? history.beforeMediaId : history.afterMediaId;
  }

  async listAdminNotifications(page: number, pageSize: number): Promise<Page<any>> {
    const paging = pageArgs(page, pageSize), [data, total] = await Promise.all([this.prisma.customerNotification.findMany({ include: { customer: { select: { id: true, fullName: true } } }, orderBy: { createdAt: "desc" }, ...paging }), this.prisma.customerNotification.count()]);
    return pageResult(data, total, page, pageSize);
  }
  async createNotification(input: unknown, adminId: AdminId) {
    const obj = assertOnlyKeys(input, ["customerId", "title", "message", "type"], ["customerId", "title", "message", "type"]);
    const customerId = cleanId(obj.customerId, "customerId")!;
    const title = cleanText(obj.title, "title", 200, true)!, message = cleanText(obj.message, "message", 4000, true)!;
    if (!(["booking", "system", "promotion"] as unknown[]).includes(obj.type)) throw new ApiError(400, "INVALID_NOTIFICATION_TYPE", "type is invalid");
    const customer = await this.prisma.customerProfile.findUnique({ where: { id: customerId, isActive: true }, select: { id: true } });
    if (!customer) throw new ApiError(404, "CUSTOMER_NOT_FOUND", "Customer was not found");
    const row = await this.prisma.$transaction(async (tx) => {
      const notification = await tx.customerNotification.create({ data: { customerId, title, message, type: obj.type } });
      await tx.activityLog.create({ data: { actorType: "admin", actorAdminId: adminId, action: "create", entity: "notification", entityId: notification.id } });
      return notification;
    });
    return row;
  }
  async customerNotifications(customerId: string, page: number, pageSize: number): Promise<Page<any>> {
    const paging = pageArgs(page, pageSize), where = { customerId };
    const [data, total] = await Promise.all([this.prisma.customerNotification.findMany({ where, orderBy: { createdAt: "desc" }, ...paging }), this.prisma.customerNotification.count({ where })]);
    return pageResult(data, total, page, pageSize);
  }
  async markNotificationRead(customerId: string, id: string) {
    const updated = await this.prisma.customerNotification.updateMany({ where: { id, customerId }, data: { read: true } });
    if (!updated.count) throw new ApiError(404, "NOTIFICATION_NOT_FOUND", "Notification was not found");
    return { id, read: true };
  }

  async getPreferences(customerId: string) {
    const rows = await this.prisma.customerPreference.findMany({ where: { customerId } });
    return Object.fromEntries(rows.map((row: any) => [row.key, row.value]));
  }
  async setPreference(customerId: string, key: string, value: unknown) {
    if (key === "cinematic" && value !== "on" && value !== "off") throw new ApiError(400, "INVALID_PREFERENCE", "cinematic must be on or off");
    if (key === "performance" && value !== "lite" && value !== "full") throw new ApiError(400, "INVALID_PREFERENCE", "performance must be lite or full");
    if (key !== "cinematic" && key !== "performance") throw new ApiError(404, "PREFERENCE_NOT_FOUND", "Preference key is not supported");
    const row = await this.prisma.customerPreference.upsert({ where: { customerId_key: { customerId, key } }, create: { customerId, key, value }, update: { value } });
    await this.audit("update", "customerPreference", `${customerId}:${key}`, undefined, undefined, customerId);
    return row;
  }

  async listActivity(page: number, pageSize: number): Promise<Page<any>> {
    const paging = pageArgs(page, pageSize), [data, total] = await Promise.all([this.prisma.activityLog.findMany({ orderBy: { createdAt: "desc" }, ...paging }), this.prisma.activityLog.count()]);
    return pageResult(data, total, page, pageSize);
  }

  async listMedia(page: number, pageSize: number): Promise<Page<any>> {
    const paging = pageArgs(page, pageSize), [data, total] = await Promise.all([this.prisma.mediaAsset.findMany({ orderBy: { createdAt: "desc" }, ...paging }), this.prisma.mediaAsset.count()]);
    return pageResult(data.map(mediaDto), total, page, pageSize);
  }
  async uploadMedia(input: { bytes: Buffer; mimeType: string; filename: string; altText?: string; isPublic: boolean }, adminId: AdminId) {
    if (!verifyMediaSignature(input.bytes, input.mimeType)) throw new ApiError(415, "MEDIA_TYPE_MISMATCH", "File signature does not match an allowed image/video type");
    if (typeof input.isPublic !== "boolean") throw new ApiError(400, "INVALID_MEDIA_VISIBILITY", "isPublic must be boolean");
    const originalName = safeOriginalFilename(input.filename);
    const altText = cleanText(input.altText, "altText", 500) ?? "";
    let stored: StoredObject | undefined;
    try {
      stored = await this.mediaStorage.put(input.bytes);
      const row = await this.prisma.$transaction(async (tx) => {
        const asset = await tx.mediaAsset.create({ data: { ...stored, originalName, mimeType: input.mimeType, altText, isPublic: input.isPublic, everPublic: input.isPublic, uploadedByAdminId: adminId } });
        await tx.activityLog.create({ data: { actorType: "admin", actorAdminId: adminId, action: "upload", entity: "mediaAsset", entityId: asset.id, detail: `${asset.mimeType}:${asset.byteSize}` } });
        return asset;
      });
      return mediaDto(row);
    } catch (error) {
      if (stored) await this.mediaStorage.remove(stored.storageKey).catch(() => undefined);
      throw error;
    }
  }
  async updateMedia(id: string, input: unknown, adminId: AdminId) {
    const obj = assertOnlyKeys(input, ["altText", "isPublic"]);
    if (!Object.keys(obj).length) throw new ApiError(400, "EMPTY_UPDATE", "At least one media field is required");
    const data: Record<string, unknown> = {};
    if ("altText" in obj) data.altText = cleanText(obj.altText, "altText", 500) ?? "";
    if ("isPublic" in obj && typeof obj.isPublic !== "boolean") throw new ApiError(400, "INVALID_MEDIA_VISIBILITY", "isPublic must be boolean");
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "MediaAsset" WHERE "id" = ${id} FOR UPDATE`;
        const current = await tx.mediaAsset.findUnique({ where: { id }, select: { id: true, isPublic: true, everPublic: true } });
        if (!current) throw new ApiError(404, "MEDIA_NOT_FOUND", "Media was not found");
        if ("isPublic" in obj) {
          const next = obj.isPublic as boolean;
          const usages = await tx.mediaUsage.findMany({ where: { mediaId: id }, select: { entityType: true } });
          const [historyCount, sectionCount, heroCount, lookbookCount] = await Promise.all([
            tx.customerServiceHistory.count({ where: { OR: [{ beforeMediaId: id }, { afterMediaId: id }] } }),
            tx.cmsSection.count({ where: { OR: [{ imageMediaId: id }, { videoMediaId: id }] } }),
            tx.cmsHero.count({ where: { OR: [{ imageMediaId: id }, { videoMediaId: id }] } }),
            tx.lookbookEntry.count({ where: { OR: [{ imageMediaId: id }, { beforeMediaId: id }, { afterMediaId: id }, { thumbnailMediaId: id }, { videoMediaId: id }] } }),
          ]);
          const privateHistory = historyCount > 0 || usages.some((usage: any) => usage.entityType === "customerHistory");
          const publicContent = sectionCount + heroCount + lookbookCount > 0 || usages.some((usage: any) => ["cmsSection", "cmsHero", "lookbook"].includes(usage.entityType));
          if (next && privateHistory) throw new ApiError(409, "CUSTOMER_HISTORY_MEDIA_PRIVATE", "Media linked to customer history must never be public");
          if (!next && publicContent) throw new ApiError(409, "MEDIA_VISIBILITY_IN_USE", "Media linked to CMS or Lookbook must remain public");
          data.isPublic = next;
          data.everPublic = current.everPublic || current.isPublic || next;
        }
        const updated = await tx.mediaAsset.update({ where: { id }, data });
        await tx.activityLog.create({ data: { actorType: "admin", actorAdminId: adminId, action: "update", entity: "mediaAsset", entityId: id } });
        return updated;
      });
      return mediaDto(row);
    } catch (error) { if (typeof error === "object" && error !== null && "code" in error && error.code === "P2025") throw new ApiError(404, "MEDIA_NOT_FOUND", "Media was not found"); throw error; }
  }
  async mediaForPublic(id: string, variant?: string) {
    if (variant !== undefined && variant !== "compat-h264-8bit-v1") throw new ApiError(400, "INVALID_MEDIA_VARIANT", "Unsupported media playback variant");
    const row = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "MediaAsset" WHERE "id" = ${id} FOR SHARE`;
      const asset = await tx.mediaAsset.findUnique({ where: { id }, select: { id: true, storageKey: true, mimeType: true, byteSize: true, isPublic: true } });
      if (!asset || !asset.isPublic) return null;
      const linkedToPrivateHistory = await tx.customerServiceHistory.count({ where: { OR: [{ beforeMediaId: id }, { afterMediaId: id }] } });
      return linkedToPrivateHistory ? null : asset;
    });
    if (!row) throw new ApiError(404, "MEDIA_NOT_FOUND", "Media was not found");
    const playback = row.mimeType.startsWith("video/") ? await this.mediaStorage.getPlayback(row.storageKey) : null;
    const isValidPlayback = Boolean(playback && verifyMediaSignature(playback, "video/mp4"));
    if (variant && !isValidPlayback) throw new ApiError(404, "MEDIA_PLAYBACK_NOT_FOUND", "Compatible video playback is not available");
    if (isValidPlayback) return { ...row, mimeType: "video/mp4", byteSize: playback!.length, bytes: playback! };
    return { ...row, bytes: await this.mediaStorage.get(row.storageKey) };
  }
  async mediaForAdmin(id: string, variant?: string) {
    if (variant !== undefined && variant !== "compat-h264-8bit-v1") throw new ApiError(400, "INVALID_MEDIA_VARIANT", "Unsupported media playback variant");
    const row = await this.prisma.mediaAsset.findUnique({ where: { id }, select: { id: true, storageKey: true, mimeType: true, byteSize: true } });
    if (!row) throw new ApiError(404, "MEDIA_NOT_FOUND", "Media was not found");
    const playback = row.mimeType.startsWith("video/") ? await this.mediaStorage.getPlayback(row.storageKey) : null;
    const isValidPlayback = Boolean(playback && verifyMediaSignature(playback, "video/mp4"));
    if (variant && !isValidPlayback) throw new ApiError(404, "MEDIA_PLAYBACK_NOT_FOUND", "Compatible video playback is not available");
    if (isValidPlayback) return { ...row, mimeType: "video/mp4", byteSize: playback!.length, bytes: playback! };
    return { ...row, bytes: await this.mediaStorage.get(row.storageKey) };
  }
  async mediaForCustomer(id: string, customerId: string) {
    const [row, used] = await Promise.all([
      this.prisma.mediaAsset.findUnique({ where: { id }, select: { id: true, storageKey: true, mimeType: true, byteSize: true } }),
      this.prisma.customerServiceHistory.findFirst({ where: { customerId, OR: [{ beforeMediaId: id }, { afterMediaId: id }] }, select: { id: true } }),
    ]);
    if (!row || !used) throw new ApiError(404, "MEDIA_NOT_FOUND", "Media was not found");
    return { ...row, bytes: await this.mediaStorage.get(row.storageKey) };
  }
  async deleteMedia(id: string, adminId: AdminId) {
    const row = await this.prisma.mediaAsset.findUnique({ where: { id } });
    if (!row) throw new ApiError(404, "MEDIA_NOT_FOUND", "Media was not found");
    const usage = await this.prisma.mediaUsage.count({ where: { mediaId: id } });
    if (usage) throw new ApiError(409, "MEDIA_IN_USE", "Media is linked to content and cannot be deleted");
    const bytes = await this.mediaStorage.get(row.storageKey);
    const playbackBytes = await this.mediaStorage.getPlayback(row.storageKey);
    await this.mediaStorage.remove(row.storageKey);
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.mediaAsset.delete({ where: { id } });
        await tx.activityLog.create({ data: { actorType: "admin", actorAdminId: adminId, action: "delete", entity: "mediaAsset", entityId: id } });
      });
    } catch (error) {
      await this.mediaStorage.restore(row.storageKey, bytes).catch(() => undefined);
      if (playbackBytes) await this.mediaStorage.putPlayback(row.storageKey, playbackBytes).catch(() => undefined);
      if (typeof error === "object" && error !== null && "code" in error && ["P2025", "P2003"].includes(String(error.code))) throw new ApiError(409, "MEDIA_IN_USE", "Media is missing or still referenced by content");
      throw error;
    }
    return { ok: true };
  }
}
