import Fastify, { type FastifyInstance, type FastifyLoggerOptions, type FastifyReply } from "fastify";
import { ApiError } from "./domain/errors.js";
import type { CreateBookingCommand } from "./domain/models.js";
import { SalonService } from "./services/salonService.js";
import { AdminAuthService, normalizeAllowedOrigins, parseCookie } from "./services/adminAuthService.js";
import { ADMIN_SESSION_COOKIE, createAdminGuard } from "./services/adminAuthGuard.js";
import { AdminCategoryService, type AdminCategoryCreateInput, type AdminCategoryUpdateInput } from "./services/adminCategoryService.js";
import { AdminSpecialistService, type SpecialistProfileInput } from "./services/adminSpecialistService.js";
import { AdminSettingsService } from "./services/adminSettingsService.js";
import { AdminBookingService } from "./services/adminBookingService.js";
import { AdminReportService } from "./services/adminReportService.js";
import { CustomerAuthService, CUSTOMER_SESSION_COOKIE } from "./services/customerAuthService.js";
import { createCustomerGuard } from "./services/customerAuthGuard.js";
import { PersistentDataService } from "./services/persistentDataService.js";
import { MAX_MEDIA_BYTES } from "./services/mediaStorageService.js";
import { parseByteRangeHeader } from "./services/mediaByteRange.js";
import { BROWSER_BACKUP_MAX_BYTES, BrowserBackupPreviewService, PreviewInputError } from "./services/browserBackupPreviewService.js";
import { BrowserBackupMediaAuditService } from "./services/browserBackupMediaAuditService.js";
import { BrowserBackupFieldCompletionService } from "./services/browserBackupFieldCompletionService.js";
import { BrowserBackupImportService } from "./services/browserBackupImportService.js";
import { BrowserBackupMediaRecoveryService } from "./services/browserBackupMediaRecoveryService.js";
import { validateTrustedProxyCidrs } from "./trustedProxyConfig.js";

export const MAX_MEDIA_BASE64_BYTES = Math.ceil(MAX_MEDIA_BYTES / 3) * 4;
export const MEDIA_UPLOAD_BODY_LIMIT = MAX_MEDIA_BASE64_BYTES + 16_384;

function sendMediaResponse(
  request: { headers: { range?: string } },
  reply: import("fastify").FastifyReply,
  file: { bytes: Buffer; mimeType: string },
) {
  const { bytes, mimeType } = file;
  reply.type(mimeType).header("X-Content-Type-Options", "nosniff");
  if (mimeType.startsWith("video/")) reply.header("Accept-Ranges", "bytes");

  const range = mimeType.startsWith("video/") ? parseByteRangeHeader(request.headers.range, bytes.length) : null;
  if (range && "unsatisfiable" in range) {
    return reply.code(416).header("Content-Range", `bytes */${bytes.length}`).header("Content-Length", 0).send();
  }
  if (range) {
    const chunk = bytes.subarray(range.start, range.end + 1);
    return reply.code(206)
      .header("Content-Range", `bytes ${range.start}-${range.end}/${bytes.length}`)
      .header("Content-Length", chunk.length)
      .send(chunk);
  }
  return reply.header("Content-Length", bytes.length).send(bytes);
}

const availabilityQuerySchema = {
  type: "object",
  additionalProperties: false,
  required: ["date", "specialistId", "serviceId"],
  properties: {
    date: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
    specialistId: { type: "string", minLength: 1, maxLength: 100 },
    serviceId: { type: "string", minLength: 1, maxLength: 100 },
  },
} as const;

const bookingBodySchema = {
  type: "object",
  additionalProperties: false,
  required: ["serviceId", "specialistId", "date", "timeSlot"],
  properties: {
    serviceId: { type: "string", minLength: 1, maxLength: 100 },
    specialistId: { type: "string", minLength: 1, maxLength: 100 },
    date: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
    timeSlot: { type: "string", pattern: "^\\d{2}:\\d{2}$" },
    customerName: { type: "string", minLength: 2, maxLength: 200 },
    customerPhone: { type: "string", minLength: 5, maxLength: 40 },
    customerEmail: { type: "string", format: "email", maxLength: 254 },
    notes: { type: "string", maxLength: 2000 },
  },
} as const;

const categoryProperties = {
  slug: { type: "string", minLength: 2, maxLength: 80, pattern: "^[a-z0-9][a-z0-9_-]{1,79}$" },
  nameFa: { type: "string", minLength: 1, maxLength: 120 },
  nameEn: { type: "string", minLength: 1, maxLength: 120 },
  descriptionFa: { type: "string", maxLength: 2000 },
  descriptionEn: { type: "string", maxLength: 2000 },
  image: { type: "string", nullable: true, maxLength: 2048 },
  icon: { type: "string", nullable: true, maxLength: 120 },
  parentId: { type: "string", nullable: true, maxLength: 100 },
  order: { type: "integer", minimum: 0, maximum: 100000 },
  isActive: { type: "boolean" },
  color: { type: "string", nullable: true, maxLength: 80 },
  priceToman: { type: "integer", nullable: true, minimum: 0 },
  priceMaxToman: { type: "integer", nullable: true, minimum: 0 },
  durationMinutes: { type: "integer", nullable: true, minimum: 1, maximum: 1440 },
  depositEnabled: { type: "boolean" },
  depositType: { type: "string", enum: ["fixed", "percent"] },
  depositValue: { type: "integer", minimum: 0 },
} as const;

const adminCategoryCreateSchema = {
  type: "object",
  additionalProperties: false,
  required: ["slug", "nameFa", "nameEn"],
  properties: categoryProperties,
} as const;

const adminCategoryUpdateSchema = {
  type: "object",
  additionalProperties: false,
  minProperties: 1,
  properties: categoryProperties,
} as const;

const adminCategoryParamsSchema = {
  type: "object",
  additionalProperties: false,
  required: ["id"],
  properties: { id: { type: "string", minLength: 1, maxLength: 100 } },
} as const;

const idParamsSchema = { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", minLength: 1, maxLength: 100 } } } as const;
const specialistProperties = {
  name: { type: "string", minLength: 1, maxLength: 120 }, nameEn: { type: ["string", "null"], maxLength: 120 },
  role: { type: "string", maxLength: 160 }, bio: { type: "string", maxLength: 4000 }, image: { type: "string", maxLength: 2048 },
  phone: { type: ["string", "null"], maxLength: 40 }, isActive: { type: "boolean" }, capacityPerSlot: { type: "integer", minimum: 1, maximum: 50 },
  categoryIds: { type: "array", maxItems: 200, uniqueItems: true, items: { type: "string", minLength: 1, maxLength: 100 } },
  workingHours: { type: "array", minItems: 7, maxItems: 7, items: { type: "object", additionalProperties: false, required: ["dayOfWeek", "isWorking", "startMinute", "endMinute", "breaks"], properties: { dayOfWeek: { type: "integer", minimum: 0, maximum: 6 }, isWorking: { type: "boolean" }, startMinute: { type: "integer", minimum: 0, maximum: 1440 }, endMinute: { type: "integer", minimum: 0, maximum: 1440 }, breaks: { type: "array", items: { type: "object", additionalProperties: false, required: ["startMinute", "endMinute"], properties: { startMinute: { type: "integer", minimum: 0, maximum: 1440 }, endMinute: { type: "integer", minimum: 0, maximum: 1440 } } } } } } },
} as const;
const specialistCreateSchema = { type: "object", additionalProperties: false, required: ["name"], properties: specialistProperties } as const;
const specialistUpdateSchema = { type: "object", additionalProperties: false, minProperties: 1, properties: specialistProperties } as const;
const workingHoursSchema = { type: "object", additionalProperties: false, required: ["workingHours"], properties: { workingHours: specialistProperties.workingHours } } as const;
const dateParamsSchema = { type: "object", additionalProperties: false, required: ["id", "date"], properties: { id: { type: "string", minLength: 1, maxLength: 100 }, date: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" } } } as const;
const holidayDateParamsSchema = { type: "object", additionalProperties: false, required: ["date"], properties: { date: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" } } } as const;
const dayOffBodySchema = { type: "object", additionalProperties: false, required: ["date"], properties: { date: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" } } } as const;
const settingsSchema = { type: "object", additionalProperties: false, required: ["enabled", "type", "value"], properties: { enabled: { type: "boolean" }, type: { type: "string", enum: ["fixed", "percent"] }, value: { type: "integer", minimum: 0, maximum: 1000000000 } } } as const;
const holidayBodySchema = { type: "object", additionalProperties: false, required: ["date"], properties: { date: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" }, label: { type: ["string", "null"], maxLength: 200 } } } as const;
const holidayUpdateSchema = { type: "object", additionalProperties: false, minProperties: 1, properties: { label: { type: ["string", "null"], maxLength: 200 } } } as const;
const bookingListSchema = { type: "object", additionalProperties: false, properties: { page: { type: "integer", minimum: 1, maximum: 1000000 }, pageSize: { type: "integer", minimum: 1, maximum: 100 }, date: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" }, status: { type: "string", enum: ["pending", "awaiting_payment", "confirmed", "completed", "cancelled", "rejected", "no_show"] }, specialistId: { type: "string", minLength: 1, maxLength: 100 }, customerId: { type: "string", minLength: 1, maxLength: 100 } } } as const;
const bookingStatusSchema = { type: "object", additionalProperties: false, required: ["status", "expectedStatus"], properties: { status: { type: "string", enum: ["pending", "awaiting_payment", "confirmed", "completed", "cancelled", "rejected", "no_show"] }, expectedStatus: { type: "string", enum: ["pending", "awaiting_payment", "confirmed", "completed", "cancelled", "rejected", "no_show"] } } } as const;

const pageQuerySchema = { type: "object", additionalProperties: false, properties: { page: { type: "integer", minimum: 1, maximum: 1000000 }, pageSize: { type: "integer", minimum: 1, maximum: 100 }, q: { type: "string", maxLength: 200 }, categoryId: { type: "string", maxLength: 100 } } } as const;
const customerRegisterSchema = { type: "object", additionalProperties: false, required: ["fullName", "phone", "password"], properties: { fullName: { type: "string", minLength: 2, maxLength: 200 }, phone: { type: "string", minLength: 6, maxLength: 40 }, email: { type: "string", format: "email", maxLength: 254 }, password: { type: "string", minLength: 12, maxLength: 1024 } } } as const;
const customerLoginSchema = { type: "object", additionalProperties: false, required: ["identifier", "password"], properties: { identifier: { type: "string", minLength: 3, maxLength: 254 }, password: { type: "string", minLength: 1, maxLength: 1024 } } } as const;
const customerPasswordSchema = { type: "object", additionalProperties: false, required: ["currentPassword", "newPassword", "confirmPassword"], properties: { currentPassword: { type: "string", minLength: 1, maxLength: 1024 }, newPassword: { type: "string", minLength: 12, maxLength: 1024 }, confirmPassword: { type: "string", minLength: 12, maxLength: 1024 } } } as const;
const objectBodySchema = { type: "object", additionalProperties: true } as const;
const reorderSchema = { type: "object", additionalProperties: false, required: ["orderedIds"], properties: { orderedIds: { type: "array", maxItems: 500, uniqueItems: true, items: { type: "string", minLength: 1, maxLength: 100 } } } } as const;
const preferenceSchema = { type: "object", additionalProperties: false, required: ["value"], properties: { value: { type: "string", minLength: 1, maxLength: 20 } } } as const;
const mediaUploadSchema = { type: "object", additionalProperties: false, required: ["filename", "mimeType", "contentBase64", "isPublic"], properties: { filename: { type: "string", minLength: 1, maxLength: 500 }, mimeType: { type: "string", maxLength: 100 }, contentBase64: { type: "string", minLength: 1, maxLength: MAX_MEDIA_BASE64_BYTES }, altText: { type: "string", maxLength: 500 }, isPublic: { type: "boolean" } } } as const;
const RECEIPT_BASE64_MAX = Math.ceil((8 * 1024 * 1024) / 3) * 4;
const RECEIPT_BODY_LIMIT = RECEIPT_BASE64_MAX + 16_384;
const receiptUploadSchema = { type: "object", additionalProperties: false, required: ["bookingId", "mimeType", "contentBase64"], properties: { bookingId: { type: "string", minLength: 1, maxLength: 100 }, mimeType: { type: "string", enum: ["image/jpeg", "image/png", "image/webp"] }, contentBase64: { type: "string", minLength: 1, maxLength: RECEIPT_BASE64_MAX } } } as const;
const guestReceiptUploadSchema = { type: "object", additionalProperties: false, required: ["mimeType", "contentBase64"], properties: { mimeType: { type: "string", enum: ["image/jpeg", "image/png", "image/webp"] }, contentBase64: { type: "string", minLength: 1, maxLength: RECEIPT_BASE64_MAX } } } as const;
const paymentReviewSchema = { type: "object", additionalProperties: false, required: ["decision", "reason"], properties: { decision: { type: "string", enum: ["approved", "rejected"] }, reason: { type: "string", maxLength: 1000 } } } as const;
const paymentCardSchema = { type: "object", additionalProperties: false, required: ["accountName", "cardNumber", "bankName", "isActive"], properties: { accountName: { type: "string", maxLength: 120 }, cardNumber: { type: "string", maxLength: 32 }, bankName: { type: "string", maxLength: 80 }, isActive: { type: "boolean" } } } as const;
const paymentStatusQuerySchema = { type: "object", additionalProperties: false, properties: { status: { type: "string", enum: ["pending", "approved", "rejected"] } } } as const;
const adminLoginSchema = {
  type: "object",
  additionalProperties: false,
  required: ["username", "password"],
  properties: {
    username: { type: "string", minLength: 3, maxLength: 64 },
    password: { type: "string", minLength: 1, maxLength: 1024 },
  },
} as const;
const adminAccountUpdateSchema = {
  type: "object", additionalProperties: false, required: ["username", "currentPassword"],
  properties: { username: { type: "string", minLength: 3, maxLength: 64 }, currentPassword: { type: "string", minLength: 1, maxLength: 1024 } },
} as const;
const adminPasswordChangeSchema = {
  type: "object", additionalProperties: false, required: ["currentPassword", "newPassword", "confirmPassword"],
  properties: { currentPassword: { type: "string", minLength: 1, maxLength: 1024 }, newPassword: { type: "string", minLength: 1, maxLength: 1024 }, confirmPassword: { type: "string", minLength: 1, maxLength: 1024 } },
} as const;

export function buildApp(service: SalonService, options: {
  logger?: boolean | (FastifyLoggerOptions & { redact?: string[] });
  adminAuth?: AdminAuthService;
  adminCategories?: AdminCategoryService;
  adminSpecialists?: AdminSpecialistService;
  adminSettings?: AdminSettingsService;
  adminBookings?: AdminBookingService;
  adminReports?: AdminReportService;
  customerAuth?: CustomerAuthService;
  persistentData?: PersistentDataService;
  browserBackupPreview?: BrowserBackupPreviewService;
  browserBackupMediaAudit?: BrowserBackupMediaAuditService;
  browserBackupFieldCompletion?: BrowserBackupFieldCompletionService;
  browserBackupImporter?: BrowserBackupImportService;
  browserBackupMediaRecovery?: BrowserBackupMediaRecoveryService;
  allowedCustomerOrigins?: string[];
  allowedAdminOrigins?: string[];
  trustedProxyCidrs?: readonly string[];
  production?: boolean;
} = {}): FastifyInstance {
  const trustedProxyCidrs = validateTrustedProxyCidrs(options.trustedProxyCidrs ?? []);
  const sensitiveHeaderRedactions = ["req.headers.authorization", "req.headers.cookie", "req.headers.x-csrf-token"];
  const logger = options.logger === true
    ? { redact: sensitiveHeaderRedactions }
    : options.logger && typeof options.logger === "object"
      ? { ...options.logger, redact: [...new Set([...(options.logger.redact ?? []), ...sensitiveHeaderRedactions])] }
      : options.logger ?? false;
  const app = Fastify({
    logger,
    trustProxy: trustedProxyCidrs.length > 0 ? trustedProxyCidrs : false,
    bodyLimit: 64 * 1024,
    ajv: { customOptions: { removeAdditional: false } },
  });
  app.decorateRequest("admin", null);
  app.decorateRequest("customer", null);
  app.decorateRequest("customerSessionToken", null);
  app.addHook("onRequest", async (request, reply) => {
    if (request.url.startsWith("/api/admin/")) reply.header("Cache-Control", "no-store");
  });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ApiError) {
      return reply.status(error.statusCode).send({ error: { code: error.code, message: error.message } });
    }
    const statusCode = Number((error as { statusCode?: number }).statusCode);
    if (statusCode >= 400 && statusCode < 500) {
      return reply.status(statusCode).send({
        error: { code: "INVALID_REQUEST", message: statusCode === 400 ? "Request validation failed" : (error as Error).message },
      });
    }
    app.log.error({ err: error }, "Unhandled API error");
    return reply.status(500).send({ error: { code: "INTERNAL_ERROR", message: "Internal server error" } });
  });

  app.get("/health", async (_request, reply) => {
    try {
      await service.health();
      return { status: "ok", database: "ready" };
    } catch {
      return reply.status(503).send({ status: "error", database: "unavailable" });
    }
  });

  if (options.adminAuth) {
    const allowedOrigins = normalizeAllowedOrigins(options.allowedAdminOrigins ?? []);
    const cookieSecure = options.production ?? process.env.NODE_ENV === "production";
    const cookieValue = (token: string) => `${ADMIN_SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800${cookieSecure ? "; Secure" : ""}`;
    const clearCookie = `${ADMIN_SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${cookieSecure ? "; Secure" : ""}`;
    const requireOrigin = async (request: import("fastify").FastifyRequest, reply: import("fastify").FastifyReply) => {
      const origin = request.headers.origin;
      if (!origin || !allowedOrigins.has(origin)) {
        return reply.status(403).send({ error: { code: "ORIGIN_FORBIDDEN", message: "Request origin is not allowed" } });
      }
    };
    const requireCsrf = createAdminGuard(options.adminAuth, allowedOrigins, { requireCsrf: true });
    const requireAdmin = createAdminGuard(options.adminAuth, allowedOrigins);

    if (options.adminCategories) {
      app.get("/api/admin/categories", { preHandler: requireAdmin }, async (_request, reply) => {
        reply.header("Cache-Control", "no-store");
        return { data: await options.adminCategories!.listAll() };
      });

      app.post<{ Body: AdminCategoryCreateInput }>("/api/admin/categories", {
        schema: { body: adminCategoryCreateSchema },
        preHandler: requireCsrf,
      }, async (request, reply) => {
        const category = await options.adminCategories!.create(request.body);
        reply.header("Cache-Control", "no-store");
        return reply.status(201).send({ data: category });
      });

      app.patch<{ Params: { id: string }; Body: AdminCategoryUpdateInput }>("/api/admin/categories/:id", {
        schema: { params: adminCategoryParamsSchema, body: adminCategoryUpdateSchema },
        preHandler: requireCsrf,
      }, async (request, reply) => {
        const category = await options.adminCategories!.update(request.params.id, request.body);
        reply.header("Cache-Control", "no-store");
        return { data: category };
      });
    }

    if (options.adminSpecialists) {
      app.get("/api/admin/specialists", { preHandler: requireAdmin }, async (_request, reply) => { reply.header("Cache-Control", "no-store"); return { data: await options.adminSpecialists!.listAll() }; });
      app.post<{ Body: SpecialistProfileInput }>("/api/admin/specialists", { schema: { body: specialistCreateSchema }, preHandler: requireCsrf }, async (request, reply) => { const row = await options.adminSpecialists!.create(request.body); reply.header("Cache-Control", "no-store"); return reply.status(201).send({ data: row }); });
      app.patch<{ Params: { id: string }; Body: SpecialistProfileInput }>("/api/admin/specialists/:id", { schema: { params: idParamsSchema, body: specialistUpdateSchema }, preHandler: requireCsrf }, async (request, reply) => { const row = await options.adminSpecialists!.update(request.params.id, request.body); reply.header("Cache-Control", "no-store"); return { data: row }; });
      app.put<{ Params: { id: string }; Body: { workingHours: SpecialistProfileInput["workingHours"] } }>("/api/admin/specialists/:id/working-hours", { schema: { params: idParamsSchema, body: workingHoursSchema }, preHandler: requireCsrf }, async (request, reply) => { const row = await options.adminSpecialists!.setHours(request.params.id, request.body.workingHours); reply.header("Cache-Control", "no-store"); return { data: row }; });
      app.post<{ Params: { id: string }; Body: { date: string } }>("/api/admin/specialists/:id/days-off", { schema: { params: idParamsSchema, body: dayOffBodySchema }, preHandler: requireCsrf }, async (request, reply) => { const data = await options.adminSpecialists!.addDayOff(request.params.id, request.body.date); reply.header("Cache-Control", "no-store"); return { data }; });
      app.delete<{ Params: { id: string; date: string } }>("/api/admin/specialists/:id/days-off/:date", { schema: { params: dateParamsSchema }, preHandler: requireCsrf }, async (request, reply) => { const data = await options.adminSpecialists!.removeDayOff(request.params.id, request.params.date); reply.header("Cache-Control", "no-store"); return { data }; });
    }
    if (options.adminSettings) {
      app.get("/api/admin/booking-settings", { preHandler: requireAdmin }, async (_request, reply) => { reply.header("Cache-Control", "no-store"); return { data: await options.adminSettings!.getSettings() }; });
      app.put("/api/admin/booking-settings", { schema: { body: settingsSchema }, preHandler: requireCsrf }, async (request, reply) => { const data = await options.adminSettings!.saveSettings(request.body); reply.header("Cache-Control", "no-store"); return { data }; });
      app.get("/api/admin/holidays", { preHandler: requireAdmin }, async (_request, reply) => { reply.header("Cache-Control", "no-store"); return { data: await options.adminSettings!.listHolidays() }; });
      app.post("/api/admin/holidays", { schema: { body: holidayBodySchema }, preHandler: requireCsrf }, async (request, reply) => { const data = await options.adminSettings!.addHoliday(request.body); reply.header("Cache-Control", "no-store"); return reply.status(201).send({ data }); });
      app.delete<{ Params: { date: string } }>("/api/admin/holidays/:date", {
        schema: { params: holidayDateParamsSchema },
        preHandler: requireCsrf,
      }, async (request, reply) => {
        const data = await options.adminSettings!.removeHoliday(request.params.date);
        reply.header("Cache-Control", "no-store");
        return { data };
      });
      app.patch<{ Params: { date: string } }>("/api/admin/holidays/:date", { schema: { params: holidayDateParamsSchema, body: holidayUpdateSchema }, preHandler: requireCsrf }, async (request, reply) => { const data = await options.adminSettings!.updateHoliday(request.params.date, request.body); reply.header("Cache-Control", "no-store"); return { data }; });
    }
    if (options.adminReports) {
      app.get("/api/admin/dashboard", { preHandler: requireAdmin }, async (_request, reply) => {
        reply.header("Cache-Control", "no-store");
        return { data: await options.adminReports!.getDashboard() };
      });
      app.get("/api/admin/finance", { preHandler: requireAdmin }, async (_request, reply) => {
        reply.header("Cache-Control", "no-store");
        return { data: await options.adminReports!.getFinance() };
      });
    }
    if (options.adminBookings) {
      app.get("/api/admin/bookings", { schema: { querystring: bookingListSchema }, preHandler: requireAdmin }, async (request, reply) => { reply.header("Cache-Control", "no-store"); return { data: await options.adminBookings!.list(request.query as Record<string, unknown>) }; });
      app.get<{ Params: { id: string } }>("/api/admin/bookings/:id", { schema: { params: idParamsSchema }, preHandler: requireAdmin }, async (request, reply) => { reply.header("Cache-Control", "no-store"); return { data: await options.adminBookings!.get(request.params.id) }; });
      app.patch<{ Params: { id: string } }>("/api/admin/bookings/:id/status", { schema: { body: bookingStatusSchema, params: idParamsSchema }, preHandler: requireCsrf }, async (request, reply) => { const data = await options.adminBookings!.changeStatus(request.params.id, request.body, request.admin!.id); reply.header("Cache-Control", "no-store"); return { data }; });
    }

    if (options.browserBackupImporter) {
      const importBodySchema = { type: "object", additionalProperties: false, required: ["backup"], properties: { backup: { type: "object" } } } as const;
      const commitBodySchema = { type: "object", additionalProperties: false, required: ["backup", "planToken", "confirmation"], properties: { backup: { type: "object" }, acknowledgeManualReview: { type: "boolean" }, planToken: { type: "string", minLength: 20, maxLength: 2048 }, confirmation: { type: "string", minLength: 1, maxLength: 64 } } } as const;
      const sizeLimit = BROWSER_BACKUP_MAX_BYTES + 16_384;
      app.post("/api/admin/migration-import/plan", { bodyLimit: sizeLimit, schema: { body: importBodySchema }, preHandler: requireCsrf }, async (request, reply) => {
        reply.header("Cache-Control", "no-store");
        if (Buffer.byteLength(JSON.stringify(request.body), "utf8") > sizeLimit) return reply.code(413).send({ error: { code: "IMPORT_TOO_LARGE", message: "حجم نسخهٔ پشتیبان از حد مجاز بیشتر است." } });
        try { return { data: await options.browserBackupImporter!.createPlan((request.body as any).backup, request.admin!.id) }; }
        catch (error) {
          if (error instanceof PreviewInputError) return reply.code(400).send({ error: { code: error.code, message: "فایل پشتیبان نامعتبر، دست‌کاری‌شده یا غیرقابل‌پشتیبانی است." } });
          if (error instanceof ApiError) return reply.code(error.statusCode).send({ error: { code: error.code, message: error.message } });
          return reply.code(503).send({ error: { code: "IMPORT_PLAN_UNAVAILABLE", message: "برنامهٔ واردسازی ساخته نشد؛ هیچ داده‌ای تغییر نکرد." } });
        }
      });
      app.post("/api/admin/migration-import/commit", { bodyLimit: sizeLimit, schema: { body: commitBodySchema }, preHandler: requireCsrf }, async (request, reply) => {
        reply.header("Cache-Control", "no-store");
        if (Buffer.byteLength(JSON.stringify(request.body), "utf8") > sizeLimit) return reply.code(413).send({ error: { code: "IMPORT_TOO_LARGE", message: "حجم نسخهٔ پشتیبان از حد مجاز بیشتر است." } });
        try {
          const body = request.body as { backup: unknown; planToken: string; confirmation: string };
          const result = await options.browserBackupImporter!.commit(body.backup, request.admin!.id, body.planToken, body.confirmation);
          return { data: result };
        } catch (error) {
          if (error instanceof PreviewInputError) return reply.code(400).send({ error: { code: error.code, message: "فایل پشتیبان نامعتبر، دست‌کاری‌شده یا غیرقابل‌پشتیبانی است." } });
          if (error instanceof ApiError) return reply.code(error.statusCode).send({ error: { code: error.code, message: error.message } });
          return reply.code(503).send({ error: { code: "IMPORT_FAILED", message: "واردسازی کامل نشد؛ هیچ موفقیتی تأیید نمی‌شود." } });
        }
      });
      const noopAttestationSchema = { type: "object", additionalProperties: false, required: ["backup", "planToken", "confirmation", "acceptance"], properties: { backup: { type: "object" }, planToken: { type: "string", minLength: 20, maxLength: 2048 }, confirmation: { type: "string", minLength: 1, maxLength: 64 }, acceptance: { type: "object", additionalProperties: false, required: ["conflicts", "unsupported"], properties: { conflicts: { const: true }, unsupported: { const: true } } } } } as const;
      app.post("/api/admin/migration-import/attest-noop", { bodyLimit: sizeLimit, schema: { body: noopAttestationSchema }, preHandler: requireCsrf }, async (request, reply) => {
        reply.header("Cache-Control", "no-store");
        if (Buffer.byteLength(JSON.stringify(request.body), "utf8") > sizeLimit) return reply.code(413).send({ error: { code: "IMPORT_TOO_LARGE", message: "حجم نسخهٔ پشتیبان از حد مجاز بیشتر است." } });
        try {
          const body = request.body as { backup: unknown; planToken: string; confirmation: string; acceptance: { conflicts: true; unsupported: true } };
          return { data: await options.browserBackupImporter!.attestNoop(body.backup, request.admin!.id, body.planToken, body.confirmation, body.acceptance) };
        } catch (error) {
          if (error instanceof PreviewInputError) return reply.code(400).send({ error: { code: error.code, message: "فایل پشتیبان نامعتبر، دست‌کاری‌شده یا غیرقابل‌پشتیبانی است." } });
          if (error instanceof ApiError) return reply.code(error.statusCode).send({ error: { code: error.code, message: error.message } });
          return reply.code(503).send({ error: { code: "NOOP_ATTESTATION_FAILED", message: "ثبت تأیید no-op انجام نشد؛ وضعیت را از دفتر ثبت بررسی کنید." } });
        }
      });
    }

    if (options.browserBackupMediaRecovery) {
      const recoveryPlanBodySchema = { type: "object", additionalProperties: false, required: ["backup"], properties: { backup: { type: "object" } } } as const;
      const recoveryCommitBodySchema = { type: "object", additionalProperties: false, required: ["backup", "planToken", "confirmation"], properties: { backup: { type: "object" }, acknowledgeManualReview: { type: "boolean" }, planToken: { type: "string", minLength: 20, maxLength: 2048 }, confirmation: { type: "string", minLength: 1, maxLength: 64 } } } as const;
      const recoveryBodyLimit = BROWSER_BACKUP_MAX_BYTES + 16_384;
      app.post("/api/admin/media-recovery/plan", { bodyLimit: recoveryBodyLimit, schema: { body: recoveryPlanBodySchema }, preHandler: requireCsrf }, async (request, reply) => {
        reply.header("Cache-Control", "no-store");
        if (Buffer.byteLength(JSON.stringify(request.body), "utf8") > recoveryBodyLimit) return reply.code(413).send({ error: { code: "MEDIA_RECOVERY_TOO_LARGE", message: "The selected backup exceeds the Phase 2 planning limit." } });
        try { return { data: await options.browserBackupMediaRecovery!.createPlan((request.body as any).backup, request.admin!.id) }; }
        catch (error) {
          if (error instanceof PreviewInputError) return reply.code(400).send({ error: { code: error.code, message: "The selected backup is invalid or its integrity could not be verified." } });
          if (error instanceof ApiError) return reply.code(error.statusCode).send({ error: { code: error.code, message: error.message } });
          return reply.code(503).send({ error: { code: "MEDIA_RECOVERY_PLAN_UNAVAILABLE", message: "The read-only recovery plan could not be created." } });
        }
      });
      app.post("/api/admin/media-recovery/commit", { bodyLimit: recoveryBodyLimit, schema: { body: recoveryCommitBodySchema }, preHandler: requireCsrf }, async (request, reply) => {
        reply.header("Cache-Control", "no-store");
        if (Buffer.byteLength(JSON.stringify(request.body), "utf8") > recoveryBodyLimit) return reply.code(413).send({ error: { code: "MEDIA_RECOVERY_TOO_LARGE", message: "The selected backup exceeds the Phase 2 commit limit." } });
        try {
          const body = request.body as { backup: unknown; planToken: string; confirmation: string; acknowledgeManualReview?: boolean };
          return { data: await options.browserBackupMediaRecovery!.commit(body.backup, request.admin!.id, body.planToken, body.confirmation, body.acknowledgeManualReview === true) };
        } catch (error) {
          if (error instanceof PreviewInputError) return reply.code(400).send({ error: { code: error.code, message: "The selected backup is invalid or its integrity could not be verified." } });
          if (error instanceof ApiError) return reply.code(error.statusCode).send({ error: { code: error.code, message: error.message } });
          return reply.code(503).send({ error: { code: "MEDIA_RECOVERY_COMMIT_FAILED", message: "Phase 2 media recovery did not complete." } });
        }
      });
      app.get("/api/admin/quarantined-media", { schema: { querystring: pageQuerySchema }, preHandler: requireAdmin }, async (request, reply) => {
        const query = request.query as any; reply.header("Cache-Control", "no-store");
        return { data: await options.browserBackupMediaRecovery!.listQuarantined(query.page ?? 1, query.pageSize ?? 50) };
      });
      app.get<{ Params: { id: string } }>("/api/admin/quarantined-media/:id/content", { schema: { params: idParamsSchema }, preHandler: requireAdmin }, async (request, reply) => {
        const file = await options.browserBackupMediaRecovery!.quarantinedMediaForAdmin(request.params.id);
        reply.header("Cache-Control", "private, no-store").header("X-Content-Type-Options", "nosniff").header("Content-Length", file.byteSize).type(file.mimeType);
        return reply.send(file.bytes);
      });
    }

    if (options.browserBackupPreview) {
      app.post("/api/admin/migration-preview", {
        bodyLimit: BROWSER_BACKUP_MAX_BYTES,
        preHandler: requireCsrf,
        errorHandler: (error, _request, reply) => {
          reply.header("Cache-Control", "no-store");
          const status = Number((error as { statusCode?: number }).statusCode);
          if (status === 413) return reply.status(413).send({ error: { code: "PREVIEW_TOO_LARGE", message: "The selected backup exceeds the preview size limit." } });
          if (status === 400 || status === 415) return reply.status(400).send({ error: { code: "INVALID_BACKUP_JSON", message: "The selected file is not valid JSON for a Salon2 backup." } });
          return reply.status(400).send({ error: { code: "INVALID_PREVIEW_REQUEST", message: "The preview request could not be validated." } });
        },
      }, async (request, reply) => {
        reply.header("Cache-Control", "no-store");
        const contentType = request.headers["content-type"];
        if (typeof contentType !== "string" || !/^application\/json(?:\s*;|$)/i.test(contentType)) {
          return reply.status(415).send({ error: { code: "JSON_REQUIRED", message: "Send the selected Salon2 backup as JSON." } });
        }
        let bodyBytes = 0;
        try { bodyBytes = Buffer.byteLength(JSON.stringify(request.body), "utf8"); } catch { return reply.status(400).send({ error: { code: "INVALID_BACKUP_JSON", message: "The selected file is not valid JSON for a Salon2 backup." } }); }
        if (bodyBytes > BROWSER_BACKUP_MAX_BYTES) return reply.status(413).send({ error: { code: "PREVIEW_TOO_LARGE", message: "The selected backup exceeds the preview size limit." } });
        try {
          const report = await options.browserBackupPreview!.preview(request.body);
          return reply.send({ data: report });
        } catch (error) {
          if (error instanceof PreviewInputError) {
            const statusCode = error.code === "BACKUP_TOO_LARGE" ? 413 : 400;
            const messages: Record<string, string> = {
              INVALID_BACKUP: "The selected file is not a valid Salon2 backup.",
              UNSUPPORTED_BACKUP: "This Salon2 backup format or schema version is not supported.",
              BACKUP_TAMPERED: "The backup integrity check failed. Select an unchanged original backup.",
              BACKUP_TOO_LARGE: "The selected backup exceeds the preview size limit.",
            };
            return reply.status(statusCode).send({ error: { code: error.code, message: messages[error.code] } });
          }
          // Database errors can contain SQL parameters. Do not log or return them.
          return reply.status(503).send({ error: { code: "PREVIEW_UNAVAILABLE", message: "A safe preview is temporarily unavailable. No data was changed." } });
        }
      });
    }

    if (options.browserBackupFieldCompletion) {
      const fieldCompletionBodyLimit = BROWSER_BACKUP_MAX_BYTES + 16_384;
      const handleCompletionError = (error: unknown, reply: FastifyReply) => {
        reply.header("Cache-Control", "no-store");
        if (error instanceof PreviewInputError) return reply.status(error.code === "BACKUP_TOO_LARGE" ? 413 : 400).send({ error: { code: error.code, message: "The selected backup is invalid or its integrity could not be verified." } });
        if (error instanceof ApiError) return reply.status(error.statusCode).send({ error: { code: error.code, message: error.message } });
        return reply.status(503).send({ error: { code: "FIELD_COMPLETION_UNAVAILABLE", message: "The field completion operation did not complete. No partial change was committed." } });
      };
      app.post("/api/admin/field-completion/plan", {
        bodyLimit: fieldCompletionBodyLimit, preHandler: requireCsrf,
        errorHandler: (error, _request, reply) => {
          reply.header("Cache-Control", "no-store");
          const status = Number((error as { statusCode?: number }).statusCode);
          return reply.status(status === 413 ? 413 : 400).send({ error: { code: status === 413 ? "COMPLETION_PLAN_TOO_LARGE" : "INVALID_COMPLETION_PLAN_REQUEST", message: "Send the selected Salon2 backup as JSON." } });
        },
      }, async (request, reply) => {
        reply.header("Cache-Control", "no-store");
        const contentType = request.headers["content-type"];
        if (typeof contentType !== "string" || !/^application\/json(?:\s*;|$)/i.test(contentType)) return reply.status(415).send({ error: { code: "JSON_REQUIRED", message: "Send the selected backup as JSON." } });
        try {
          const body = request.body as { backup?: unknown };
          if (!body || typeof body !== "object" || !("backup" in body)) return reply.status(400).send({ error: { code: "INVALID_COMPLETION_PLAN_REQUEST", message: "The selected backup payload is missing." } });
          return reply.send({ data: await options.browserBackupFieldCompletion!.createPlan(body.backup, request.admin!.id) });
        } catch (error) { return handleCompletionError(error, reply); }
      });
      app.post("/api/admin/field-completion/commit", {
        bodyLimit: fieldCompletionBodyLimit, preHandler: requireCsrf,
        errorHandler: (error, _request, reply) => {
          reply.header("Cache-Control", "no-store");
          const status = Number((error as { statusCode?: number }).statusCode);
          return reply.status(status === 413 ? 413 : 400).send({ error: { code: status === 413 ? "COMPLETION_PLAN_TOO_LARGE" : "INVALID_COMPLETION_REQUEST", message: "The selected completion request is invalid." } });
        },
      }, async (request, reply) => {
        reply.header("Cache-Control", "no-store");
        const contentType = request.headers["content-type"];
        if (typeof contentType !== "string" || !/^application\/json(?:\s*;|$)/i.test(contentType)) return reply.status(415).send({ error: { code: "JSON_REQUIRED", message: "Send the selected backup as JSON." } });
        try {
          const body = request.body as { backup?: unknown; planToken?: unknown; confirmation?: unknown };
          if (!body || typeof body !== "object" || !("backup" in body) || typeof body.planToken !== "string" || body.planToken.length > 200 || typeof body.confirmation !== "string" || body.confirmation.length > 100) return reply.status(400).send({ error: { code: "INVALID_COMPLETION_REQUEST", message: "The completion request is invalid." } });
          return reply.send({ data: await options.browserBackupFieldCompletion!.commit(body.backup, request.admin!.id, body.planToken, body.confirmation) });
        } catch (error) { return handleCompletionError(error, reply); }
      });
    }

    if (options.browserBackupMediaAudit) {
      app.post("/api/admin/media-reference-audit", {
        bodyLimit: BROWSER_BACKUP_MAX_BYTES,
        preHandler: requireCsrf,
        errorHandler: (error, _request, reply) => {
          reply.header("Cache-Control", "no-store");
          const status = Number((error as { statusCode?: number }).statusCode);
          if (status === 413) return reply.status(413).send({ error: { code: "AUDIT_TOO_LARGE", message: "The selected backup exceeds the audit size limit." } });
          return reply.status(400).send({ error: { code: "INVALID_AUDIT_REQUEST", message: "The selected backup must be sent as JSON." } });
        },
      }, async (request, reply) => {
        reply.header("Cache-Control", "no-store");
        const contentType = request.headers["content-type"];
        if (typeof contentType !== "string" || !/^application\/json(?:\s*;|$)/i.test(contentType)) {
          return reply.status(415).send({ error: { code: "JSON_REQUIRED", message: "Send the selected backup as JSON." } });
        }
        let bodyBytes = 0;
        try { bodyBytes = Buffer.byteLength(JSON.stringify(request.body), "utf8"); } catch { return reply.status(400).send({ error: { code: "INVALID_BACKUP_JSON", message: "The selected backup is invalid JSON." } }); }
        if (bodyBytes > BROWSER_BACKUP_MAX_BYTES) return reply.status(413).send({ error: { code: "AUDIT_TOO_LARGE", message: "The selected backup exceeds the audit size limit." } });
        try {
          return reply.send({ data: await options.browserBackupMediaAudit!.audit(request.body) });
        } catch (error) {
          if (error instanceof PreviewInputError) {
            const status = error.code === "BACKUP_TOO_LARGE" ? 413 : 400;
            return reply.status(status).send({ error: { code: error.code, message: "The selected backup is invalid or its integrity could not be verified." } });
          }
          // Never return DB/storage errors or log the request body.
          return reply.status(503).send({ error: { code: "MEDIA_AUDIT_UNAVAILABLE", message: "A safe media audit is temporarily unavailable. No data was changed." } });
        }
      });
    }

    app.get("/api/admin/account", { preHandler: requireAdmin }, async (request, reply) => {
      reply.header("Cache-Control", "no-store");
      return { data: await options.adminAuth!.getAccount(request.admin!.id) };
    });
    app.patch<{ Body: { username: string; currentPassword: string } }>("/api/admin/account", {
      schema: { body: adminAccountUpdateSchema }, preHandler: requireCsrf,
    }, async (request, reply) => {
      reply.header("Cache-Control", "no-store");
      return { data: await options.adminAuth!.updateUsername(request.admin!.id, request.body.currentPassword, request.body.username) };
    });
    app.post<{ Body: { currentPassword: string; newPassword: string; confirmPassword: string } }>("/api/admin/account/password", {
      schema: { body: adminPasswordChangeSchema }, preHandler: requireCsrf,
    }, async (request, reply) => {
      const token = parseCookie(request.headers.cookie, ADMIN_SESSION_COOKIE);
      if (!token) return reply.status(401).send({ error: { code: "AUTH_REQUIRED", message: "نشست مدیر معتبر نیست." } });
      await options.adminAuth!.changePassword(request.admin!.id, token, request.body.currentPassword, request.body.newPassword, request.body.confirmPassword);
      reply.header("Cache-Control", "no-store");
      return { data: { ok: true } };
    });

    app.post<{ Body: { username: string; password: string } }>("/api/admin/auth/login", {
      schema: { body: adminLoginSchema },
      preHandler: requireOrigin,
    }, async (request, reply) => {
      reply.header("Cache-Control", "no-store");
      const previousToken = parseCookie(request.headers.cookie, ADMIN_SESSION_COOKIE);
      try {
        const result = await options.adminAuth!.login(request.body.username, request.body.password, request.ip, previousToken);
        if (!result) return reply.status(401).send({ error: { code: "AUTH_FAILED", message: "نام کاربری یا رمز عبور نادرست است." } });
        reply.header("Set-Cookie", cookieValue(result.rawToken));
        return { data: result.auth };
      } catch (error) {
        if (error instanceof Error && error.message === "RATE_LIMITED") {
          return reply.status(429).send({ error: { code: "LOGIN_RATE_LIMITED", message: "ورود موقتاً امکان‌پذیر نیست." } });
        }
        throw error;
      }
    });

    app.get("/api/admin/auth/session", async (request, reply) => {
      reply.header("Cache-Control", "no-store");
      const token = parseCookie(request.headers.cookie, ADMIN_SESSION_COOKIE);
      const session = await options.adminAuth!.current(token);
      if (!session) return reply.status(401).send({ error: { code: "AUTH_REQUIRED", message: "نشست مدیر معتبر نیست." } });
      return { data: session };
    });

    app.post("/api/admin/auth/logout", { preHandler: requireCsrf }, async (request, reply) => {
      const token = parseCookie(request.headers.cookie, ADMIN_SESSION_COOKIE);
      await options.adminAuth!.logout(token);
      reply.header("Set-Cookie", clearCookie);
      reply.header("Cache-Control", "no-store");
      return { data: { ok: true } };
    });
  }

  if (options.persistentData && options.adminAuth) {
    const data = options.persistentData;
    const adminOrigins = normalizeAllowedOrigins(options.allowedAdminOrigins ?? []);
    const requireAdmin = createAdminGuard(options.adminAuth, adminOrigins);
    const requireAdminCsrf = createAdminGuard(options.adminAuth, adminOrigins, { requireCsrf: true });
    const noStore = (reply: import("fastify").FastifyReply) => reply.header("Cache-Control", "no-store");
    const noStoreBefore = async (_request: import("fastify").FastifyRequest, reply: import("fastify").FastifyReply) => { noStore(reply); };
    app.get("/api/admin/payment-card", { preHandler: [noStoreBefore, requireAdmin] }, async (_request, reply) => { noStore(reply); return { data: await data.manualPayments.getCardSettings() }; });
    app.put("/api/admin/payment-card", { schema: { body: paymentCardSchema }, preHandler: [noStoreBefore, requireAdminCsrf] }, async (request, reply) => { const result = await data.manualPayments.saveCardSettings(request.body, request.admin!.id); noStore(reply); return { data: result }; });
    app.get("/api/admin/payment-submissions", { schema: { querystring: paymentStatusQuerySchema }, preHandler: [noStoreBefore, requireAdmin] }, async (request, reply) => { noStore(reply); return { data: await data.manualPayments.listAdmin((request.query as any).status) }; });
    app.post<{ Params: { id: string } }>("/api/admin/bookings/:id/guest-payment-link/reissue", { schema: { params: idParamsSchema }, preHandler: [noStoreBefore, requireAdminCsrf] }, async (request, reply) => {
      const trustedOrigin = [...normalizeAllowedOrigins(options.allowedCustomerOrigins ?? [])][0];
      if (!trustedOrigin) throw new ApiError(503, "GUEST_PAYMENT_ORIGIN_UNAVAILABLE", "Guest payment links are not configured");
      const access = await data.manualPayments.reissueGuestAccess(request.params.id, request.admin!.id);
      const guestPaymentUrl = `${trustedOrigin}/#guest-payment/${access.token}`;
      noStore(reply);
      return { data: { bookingId: request.params.id, guestPaymentUrl, expiresAt: access.expiresAt } };
    });
    app.post<{ Params: { id: string }; Body: { decision: "approved" | "rejected"; reason: string } }>("/api/admin/payment-submissions/:id/review", { schema: { params: idParamsSchema, body: paymentReviewSchema }, preHandler: [noStoreBefore, requireAdminCsrf] }, async (request, reply) => { const result = await data.manualPayments.review(request.params.id, request.admin!.id, request.body.decision, request.body.reason); noStore(reply); return { data: result }; });
    app.get<{ Params: { id: string } }>("/api/admin/payment-submissions/:id/receipt", { schema: { params: idParamsSchema }, preHandler: [noStoreBefore, requireAdmin] }, async (request, reply) => { const file = await data.manualPayments.receiptForAdmin(request.params.id); noStore(reply); reply.type(file.receiptMimeType).header("X-Content-Type-Options", "nosniff").header("Content-Security-Policy", "default-src 'none'; sandbox").header("Content-Length", Number(file.receiptByteSize)); return reply.send(file.bytes); });
    app.get("/api/admin/site-configuration", { preHandler: requireAdmin }, async (_request, reply) => { noStore(reply); return { data: await data.getPublicCms() }; });
    app.put("/api/admin/site-configuration", { schema: { body: objectBodySchema }, preHandler: requireAdminCsrf }, async (request, reply) => { const result = await data.updateSiteConfiguration(request.body, request.admin!.id); noStore(reply); return { data: result }; });
    app.get("/api/admin/cms/sections", { schema: { querystring: pageQuerySchema }, preHandler: requireAdmin }, async (request, reply) => { noStore(reply); const { page = 1, pageSize = 50 } = request.query as any; return await data.listSections(false, page, pageSize); });
    app.post("/api/admin/cms/sections", { schema: { body: objectBodySchema }, preHandler: requireAdminCsrf }, async (request, reply) => { const result = await data.createSection(request.body, request.admin!.id); noStore(reply); return reply.code(201).send({ data: result }); });
    app.patch<{ Params: { id: string } }>("/api/admin/cms/sections/:id", { schema: { params: idParamsSchema, body: objectBodySchema }, preHandler: requireAdminCsrf }, async (request, reply) => { const result = await data.updateSection(request.params.id, request.body, request.admin!.id); noStore(reply); return { data: result }; });
    app.delete<{ Params: { id: string } }>("/api/admin/cms/sections/:id", { schema: { params: idParamsSchema }, preHandler: requireAdminCsrf }, async (request, reply) => { const result = await data.deleteSection(request.params.id, request.admin!.id); noStore(reply); return { data: result }; });
    app.put("/api/admin/cms/sections/order", { schema: { body: reorderSchema }, preHandler: requireAdminCsrf }, async (request, reply) => { const result = await data.reorderSections((request.body as any).orderedIds, request.admin!.id); noStore(reply); return { data: result }; });
    app.get("/api/admin/cms/hero", { preHandler: requireAdmin }, async (_request, reply) => { noStore(reply); return { data: await data.getHero() }; });
    app.put("/api/admin/cms/hero", { schema: { body: objectBodySchema }, preHandler: requireAdminCsrf }, async (request, reply) => { noStore(reply); return { data: await data.updateHero(request.body, request.admin!.id) }; });
    app.get("/api/admin/lookbook", { schema: { querystring: pageQuerySchema }, preHandler: requireAdmin }, async (request, reply) => { noStore(reply); const query = request.query as any; return await data.listLookbook(false, query.page ?? 1, query.pageSize ?? 24, query.categoryId); });
    app.post("/api/admin/lookbook", { schema: { body: objectBodySchema }, preHandler: requireAdminCsrf }, async (request, reply) => { const result = await data.createLookbook(request.body, request.admin!.id); noStore(reply); return reply.code(201).send({ data: result }); });
    app.patch<{ Params: { id: string } }>("/api/admin/lookbook/:id", { schema: { params: idParamsSchema, body: objectBodySchema }, preHandler: requireAdminCsrf }, async (request, reply) => { noStore(reply); return { data: await data.updateLookbook(request.params.id, request.body, request.admin!.id) }; });
    app.delete<{ Params: { id: string } }>("/api/admin/lookbook/:id", { schema: { params: idParamsSchema }, preHandler: requireAdminCsrf }, async (request, reply) => { noStore(reply); return { data: await data.deleteLookbook(request.params.id, request.admin!.id) }; });
    app.get("/api/admin/customers", { schema: { querystring: pageQuerySchema }, preHandler: requireAdmin }, async (request, reply) => { noStore(reply); const query = request.query as any; return await data.listCustomers(query.page ?? 1, query.pageSize ?? 20, query.q); });
    app.patch<{ Params: { id: string } }>("/api/admin/customers/:id", { schema: { params: idParamsSchema, body: objectBodySchema }, preHandler: requireAdminCsrf }, async (request, reply) => { noStore(reply); return { data: await data.updateCustomerAdmin(request.params.id, request.body, request.admin!.id) }; });
    app.get<{ Params: { id: string } }>("/api/admin/customers/:id/bookings", { schema: { params: idParamsSchema, querystring: pageQuerySchema }, preHandler: requireAdmin }, async (request, reply) => { noStore(reply); const q = request.query as any; return await data.adminBookingsByCustomer(request.params.id, q.page ?? 1, q.pageSize ?? 20); });
    app.get<{ Params: { id: string } }>("/api/admin/customers/:id/history", { schema: { params: idParamsSchema, querystring: pageQuerySchema }, preHandler: requireAdmin }, async (request, reply) => { noStore(reply); const q = request.query as any; return await data.adminCustomerHistory(request.params.id, q.page ?? 1, q.pageSize ?? 20); });
    app.post<{ Params: { id: string } }>("/api/admin/customers/:id/history", { schema: { params: idParamsSchema, body: objectBodySchema }, preHandler: requireAdminCsrf }, async (request, reply) => { noStore(reply); return reply.code(201).send({ data: await data.createHistory(request.params.id, request.body, request.admin!.id) }); });
    app.get("/api/admin/notifications", { schema: { querystring: pageQuerySchema }, preHandler: requireAdmin }, async (request, reply) => { noStore(reply); const q = request.query as any; return await data.listAdminNotifications(q.page ?? 1, q.pageSize ?? 20); });
    app.post("/api/admin/notifications", { schema: { body: objectBodySchema }, preHandler: requireAdminCsrf }, async (request, reply) => { noStore(reply); return reply.code(201).send({ data: await data.createNotification(request.body, request.admin!.id) }); });
    app.get("/api/admin/activity", { schema: { querystring: pageQuerySchema }, preHandler: requireAdmin }, async (request, reply) => { noStore(reply); const q = request.query as any; return await data.listActivity(q.page ?? 1, q.pageSize ?? 50); });
    app.get("/api/admin/media", { schema: { querystring: pageQuerySchema }, preHandler: requireAdmin }, async (request, reply) => { noStore(reply); const q = request.query as any; return await data.listMedia(q.page ?? 1, q.pageSize ?? 50); });
    app.post("/api/admin/media", { bodyLimit: MEDIA_UPLOAD_BODY_LIMIT, schema: { body: mediaUploadSchema }, preHandler: requireAdminCsrf }, async (request, reply) => {
      const body = request.body as any;
      if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(body.contentBase64)) throw new ApiError(400, "INVALID_MEDIA_ENCODING", "contentBase64 must be canonical base64");
      const bytes = Buffer.from(body.contentBase64, "base64");
      if (!bytes.length || bytes.length > MAX_MEDIA_BYTES || bytes.toString("base64") !== body.contentBase64) throw new ApiError(bytes.length > MAX_MEDIA_BYTES ? 413 : 400, "INVALID_MEDIA_ENCODING", "Media data is empty, too large, or invalid");
      noStore(reply); return reply.code(201).send({ data: await data.uploadMedia({ bytes, mimeType: body.mimeType, filename: body.filename, altText: body.altText, isPublic: body.isPublic }, request.admin!.id) });
    });
    app.patch<{ Params: { id: string } }>("/api/admin/media/:id", { schema: { params: idParamsSchema, body: objectBodySchema }, preHandler: requireAdminCsrf }, async (request, reply) => { noStore(reply); return { data: await data.updateMedia(request.params.id, request.body, request.admin!.id) }; });
    app.delete<{ Params: { id: string } }>("/api/admin/media/:id", { schema: { params: idParamsSchema }, preHandler: requireAdminCsrf }, async (request, reply) => { noStore(reply); return { data: await data.deleteMedia(request.params.id, request.admin!.id) }; });
    app.get<{ Params: { id: string }; Querystring: { variant?: string } }>("/api/admin/media/:id/content", { schema: { params: idParamsSchema }, preHandler: requireAdmin }, async (request, reply) => { const file = await data.mediaForAdmin(request.params.id, request.query.variant); noStore(reply); return sendMediaResponse(request, reply, file); });
  }

  if (options.customerAuth && options.persistentData) {
    const auth = options.customerAuth, data = options.persistentData;
    const allowedOrigins = normalizeAllowedOrigins(options.allowedCustomerOrigins ?? []);
    const cookieSecure = options.production ?? process.env.NODE_ENV === "production";
    const customerCookie = (token: string) => `${CUSTOMER_SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800${cookieSecure ? "; Secure" : ""}`;
    const clearCustomerCookie = `${CUSTOMER_SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${cookieSecure ? "; Secure" : ""}`;
    const requireOrigin = async (request: import("fastify").FastifyRequest, reply: import("fastify").FastifyReply) => {
      if (!request.headers.origin || !allowedOrigins.has(request.headers.origin)) return reply.code(403).send({ error: { code: "ORIGIN_FORBIDDEN", message: "Request origin is not allowed" } });
    };
    const requireCustomer = createCustomerGuard(auth, allowedOrigins);
    const requireCustomerCsrf = createCustomerGuard(auth, allowedOrigins, { requireCsrf: true });
    const noStore = (reply: import("fastify").FastifyReply) => reply.header("Cache-Control", "no-store");
    const noStoreBefore = async (_request: import("fastify").FastifyRequest, reply: import("fastify").FastifyReply) => { noStore(reply); };
    app.post<{ Body: { fullName: string; phone: string; email?: string; password: string } }>("/api/customer/auth/register", { schema: { body: customerRegisterSchema }, preHandler: requireOrigin }, async (request, reply) => {
      const previous = parseCookie(request.headers.cookie, CUSTOMER_SESSION_COOKIE);
      const result = await auth.register(request.body, previous, request.ip);
      noStore(reply); reply.header("Set-Cookie", customerCookie(result.rawToken)); return reply.code(201).send({ data: result.session });
    });
    app.post<{ Body: { identifier: string; password: string } }>("/api/customer/auth/login", { schema: { body: customerLoginSchema }, preHandler: requireOrigin }, async (request, reply) => {
      const previous = parseCookie(request.headers.cookie, CUSTOMER_SESSION_COOKIE);
      const result = await auth.login(request.body.identifier, request.body.password, request.ip, previous);
      noStore(reply); reply.header("Set-Cookie", customerCookie(result.rawToken)); return { data: result.session };
    });
    app.get("/api/customer/auth/session", async (request, reply) => {
      const token = parseCookie(request.headers.cookie, CUSTOMER_SESSION_COOKIE), session = await auth.current(token);
      noStore(reply); if (!session) return reply.header("Set-Cookie", clearCustomerCookie).code(401).send({ error: { code: "CUSTOMER_AUTH_REQUIRED", message: "Customer session is not valid" } });
      return { data: session };
    });
    app.post("/api/customer/auth/logout", { preHandler: requireCustomerCsrf }, async (request, reply) => {
      await auth.logout(request.customerSessionToken ?? undefined); noStore(reply); return reply.header("Set-Cookie", clearCustomerCookie).send({ data: { ok: true } });
    });
    app.post<{ Body: { currentPassword: string; newPassword: string; confirmPassword: string } }>("/api/customer/auth/password", { schema: { body: customerPasswordSchema }, preHandler: requireCustomerCsrf }, async (request, reply) => {
      await auth.changePassword(request.customer!.id, request.body.currentPassword, request.body.newPassword, request.body.confirmPassword, request.customerSessionToken!); noStore(reply); return { data: { ok: true } };
    });
    app.get("/api/customer/profile", { preHandler: requireCustomer }, async (request, reply) => { noStore(reply); return { data: request.customer }; });
    app.patch("/api/customer/profile", { schema: { body: objectBodySchema }, preHandler: requireCustomerCsrf }, async (request, reply) => { noStore(reply); return { data: await data.updateOwnProfile(request.customer!.id, request.body) }; });
    app.get("/api/customer/bookings", { schema: { querystring: pageQuerySchema }, preHandler: requireCustomer }, async (request, reply) => { const q = request.query as any; noStore(reply); return await data.customerBookings(request.customer!.id, q.page ?? 1, q.pageSize ?? 20); });
    app.get("/api/customer/payment-submissions", { preHandler: [noStoreBefore, requireCustomer] }, async (request, reply) => { noStore(reply); return { data: await data.manualPayments.customerAttempts(request.customer!.id) }; });
    app.post<{ Body: { bookingId: string; mimeType: string; contentBase64: string } }>("/api/customer/payment-submissions", { bodyLimit: RECEIPT_BODY_LIMIT, schema: { body: receiptUploadSchema }, preHandler: [noStoreBefore, requireCustomerCsrf] }, async (request, reply) => {
      const encoded = request.body.contentBase64;
      if (encoded.length % 4 !== 0 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) throw new ApiError(400, "INVALID_RECEIPT", "Receipt encoding is invalid");
      const bytes = Buffer.from(encoded, "base64");
      if (bytes.toString("base64") !== encoded) throw new ApiError(400, "INVALID_RECEIPT", "Receipt encoding is invalid");
      const result = await data.manualPayments.submit(request.customer!.id, request.body.bookingId, request.body.mimeType, bytes);
      noStore(reply); return reply.code(201).send({ data: result });
    });
    app.get<{ Params: { id: string } }>("/api/customer/payment-submissions/:id/receipt", { schema: { params: idParamsSchema }, preHandler: [noStoreBefore, requireCustomer] }, async (request, reply) => {
      const file = await data.manualPayments.receiptForCustomer(request.params.id, request.customer!.id);
      noStore(reply); reply.type(file.receiptMimeType).header("X-Content-Type-Options", "nosniff").header("Content-Security-Policy", "default-src 'none'; sandbox").header("Content-Length", Number(file.receiptByteSize));
      return reply.send(file.bytes);
    });
    app.get("/api/customer/history", { schema: { querystring: pageQuerySchema }, preHandler: requireCustomer }, async (request, reply) => { const q = request.query as any; noStore(reply); return await data.customerHistory(request.customer!.id, q.page ?? 1, q.pageSize ?? 20); });
    app.get("/api/customer/notifications", { schema: { querystring: pageQuerySchema }, preHandler: requireCustomer }, async (request, reply) => { const q = request.query as any; noStore(reply); return await data.customerNotifications(request.customer!.id, q.page ?? 1, q.pageSize ?? 20); });
    app.patch<{ Params: { id: string } }>("/api/customer/notifications/:id/read", { schema: { params: idParamsSchema }, preHandler: requireCustomerCsrf }, async (request, reply) => { noStore(reply); return { data: await data.markNotificationRead(request.customer!.id, request.params.id) }; });
    app.get("/api/customer/preferences", { preHandler: requireCustomer }, async (request, reply) => { noStore(reply); return { data: await data.getPreferences(request.customer!.id) }; });
    app.put<{ Params: { key: string }; Body: { value: string } }>("/api/customer/preferences/:key", { schema: { params: { type: "object", additionalProperties: false, required: ["key"], properties: { key: { type: "string", minLength: 1, maxLength: 40 } } }, body: preferenceSchema }, preHandler: requireCustomerCsrf }, async (request, reply) => { noStore(reply); return { data: await data.setPreference(request.customer!.id, request.params.key, request.body.value) }; });
    app.get<{ Params: { id: string; slot: "before" | "after" } }>("/api/customer/history/:id/media/:slot", { schema: { params: { type: "object", additionalProperties: false, required: ["id", "slot"], properties: { id: { type: "string", minLength: 1, maxLength: 100 }, slot: { type: "string", enum: ["before", "after"] } } } }, preHandler: requireCustomer }, async (request, reply) => {
      const mediaId = await data.customerHistoryMediaId(request.customer!.id, request.params.id, request.params.slot);
      if (!mediaId) throw new ApiError(404, "MEDIA_NOT_FOUND", "Media was not found");
      const file = await data.mediaForCustomer(mediaId, request.customer!.id); noStore(reply); reply.type(file.mimeType).header("X-Content-Type-Options", "nosniff").header("Content-Length", Number(file.byteSize)); return reply.send(file.bytes);
    });
  }

  if (options.persistentData) {
    const data = options.persistentData;
    app.get("/api/payment-card", async (_request, reply) => { reply.header("Cache-Control", "no-store"); return { data: await data.manualPayments.publicCard() }; });
    const guestToken = (request: import("fastify").FastifyRequest) => {
      const authorization = request.headers.authorization;
      const match = typeof authorization === "string" ? /^Bearer ([A-Za-z0-9_-]{43})$/.exec(authorization) : null;
      if (!match) throw new ApiError(404, "GUEST_PAYMENT_ACCESS_INVALID", "Guest payment access is invalid or expired");
      return match[1];
    };
    const requireGuestPaymentOrigin = async (request: import("fastify").FastifyRequest, reply: import("fastify").FastifyReply) => {
      const origins = normalizeAllowedOrigins(options.allowedCustomerOrigins ?? []);
      if (!request.headers.origin || !origins.has(request.headers.origin)) return reply.code(403).send({ error: { code: "ORIGIN_FORBIDDEN", message: "Request origin is not allowed" } });
    };
    const noStoreGuest = async (_request: import("fastify").FastifyRequest, reply: import("fastify").FastifyReply) => { reply.header("Cache-Control", "no-store"); };
    app.get("/api/guest/payment", { preHandler: noStoreGuest }, async (request, reply) => {
      const data = await options.persistentData!.manualPayments.guestPayment(guestToken(request));
      reply.header("Cache-Control", "no-store"); return { data };
    });
    app.post<{ Body: { mimeType: string; contentBase64: string } }>("/api/guest/payment-submissions", { bodyLimit: RECEIPT_BODY_LIMIT, schema: { body: guestReceiptUploadSchema }, preHandler: [noStoreGuest, requireGuestPaymentOrigin] }, async (request, reply) => {
      const result = await options.persistentData!.manualPayments.submitGuest(guestToken(request), request.body.mimeType, request.body.contentBase64);
      reply.header("Cache-Control", "no-store"); return reply.code(201).send({ data: result });
    });
    app.get<{ Params: { id: string } }>("/api/guest/payment-submissions/:id/receipt", { schema: { params: idParamsSchema }, preHandler: noStoreGuest }, async (request, reply) => {
      const file = await options.persistentData!.manualPayments.guestReceiptForToken(guestToken(request), request.params.id);
      reply.header("Cache-Control", "no-store"); reply.type(file.receiptMimeType).header("X-Content-Type-Options", "nosniff").header("Content-Security-Policy", "default-src 'none'; sandbox").header("Content-Length", Number(file.receiptByteSize));
      return reply.send(file.bytes);
    });
    app.get("/api/site-configuration", async (_request, reply) => { reply.header("Cache-Control", "public, max-age=60"); return { data: await data.getPublicCms() }; });
    app.get("/api/cms/sections", { schema: { querystring: pageQuerySchema } }, async (request, reply) => { const q = request.query as any; reply.header("Cache-Control", "public, max-age=60"); return await data.listSections(true, q.page ?? 1, q.pageSize ?? 50); });
    app.get("/api/cms/hero", async (_request, reply) => { reply.header("Cache-Control", "public, max-age=60"); return { data: await data.getHero() }; });
    app.get("/api/lookbook", { schema: { querystring: pageQuerySchema } }, async (request, reply) => { const q = request.query as any; reply.header("Cache-Control", "public, max-age=60"); return await data.listLookbook(true, q.page ?? 1, q.pageSize ?? 24, q.categoryId); });
    app.get<{ Params: { id: string }; Querystring: { variant?: string } }>("/api/media/:id", { schema: { params: idParamsSchema } }, async (request, reply) => { const file = await data.mediaForPublic(request.params.id, request.query.variant); reply.header("Cache-Control", "public, max-age=31536000, immutable"); return sendMediaResponse(request, reply, file); });
  }

  app.get("/api/categories", async () => ({ data: await service.listCategories() }));
  app.get("/api/services", async () => ({ data: await service.listServices() }));
  app.get("/api/specialists", async () => ({ data: await service.listSpecialists() }));
  app.get("/api/booking-settings", async () => ({ data: await service.getBookingSettings() }));

  app.get<{ Querystring: { date: string; specialistId: string; serviceId: string } }>("/api/availability", {
    schema: { querystring: availabilityQuerySchema },
  }, async (request) => service.getAvailability(request.query));

  const bookingPreHandler = options.customerAuth
    ? async (request: import("fastify").FastifyRequest, reply: import("fastify").FastifyReply) => {
      const allowedOrigins = normalizeAllowedOrigins(options.allowedCustomerOrigins ?? []);
      if (!request.headers.origin || !allowedOrigins.has(request.headers.origin)) {
        return reply.code(403).send({ error: { code: "ORIGIN_FORBIDDEN", message: "Request origin is not allowed" } });
      }
      const cookieHeader = request.headers.cookie;
      const hasCustomerCookie = cookieHeader?.split(";").some((segment) => segment.slice(0, segment.indexOf("=")).trim() === CUSTOMER_SESSION_COOKIE) ?? false;
      const token = parseCookie(cookieHeader, CUSTOMER_SESSION_COOKIE);
      if (hasCustomerCookie && !token) return reply.code(401).send({ error: { code: "CUSTOMER_AUTH_REQUIRED", message: "نشست مشتری معتبر نیست." } });
      if (token) {
        const customer = await options.customerAuth!.authenticate(token);
        if (!customer) return reply.code(401).send({ error: { code: "CUSTOMER_AUTH_REQUIRED", message: "نشست مشتری معتبر نیست." } });
        const header = request.headers["x-csrf-token"];
        const csrf = Array.isArray(header) ? header[0] : header;
        if (!await options.customerAuth!.verifyCsrf(token, csrf)) return reply.code(403).send({ error: { code: "CSRF_INVALID", message: "Request verification failed" } });
        request.customer = customer;
        request.customerSessionToken = token;
      }
    }
    : undefined;
  app.post<{ Body: CreateBookingCommand }>("/api/bookings", {
    schema: { body: bookingBodySchema },
    ...(bookingPreHandler ? { preHandler: bookingPreHandler } : {}),
  }, async (request, reply) => {
    const booking = await service.createBooking(request.body, request.customer ? {
      id: request.customer.id, fullName: request.customer.fullName, phone: request.customer.phone, email: request.customer.email,
    } : undefined);
    if (options.customerAuth) reply.header("Cache-Control", "no-store");
    if (!request.customer && options.persistentData && booking.depositAmountToman > 0) {
      try {
        const access = await options.persistentData.manualPayments.createGuestAccess(booking.id);
        const requestOrigin = request.headers.origin;
        const allowedPaymentOrigins = normalizeAllowedOrigins(options.allowedCustomerOrigins ?? []);
        const trustedOrigin = requestOrigin && allowedPaymentOrigins.has(requestOrigin) ? requestOrigin : null;
        const guestPaymentUrl = `${trustedOrigin ? `${trustedOrigin}/` : ""}#guest-payment/${access.token}`;
        reply.header("Cache-Control", "no-store");
        return reply.status(201).send({ data: { ...booking, guestPaymentUrl, guestPaymentExpiresAt: access.expiresAt, guestPaymentLinkStatus: "issued" } });
      } catch {
        // Booking creation has already committed; expose a recoverable state without leaking internals.
        reply.header("Cache-Control", "no-store");
        return reply.status(201).send({ data: { ...booking, guestPaymentLinkStatus: "unavailable" } });
      }
    }
    return reply.status(201).send({ data: booking });
  });

  return app;
}
