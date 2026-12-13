import Fastify, { type FastifyInstance, type FastifyLoggerOptions } from "fastify";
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
  required: ["serviceId", "specialistId", "date", "timeSlot", "customerName", "customerPhone"],
  properties: {
    serviceId: { type: "string", minLength: 1, maxLength: 100 },
    specialistId: { type: "string", minLength: 1, maxLength: 100 },
    date: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
    timeSlot: { type: "string", pattern: "^\\d{2}:\\d{2}$" },
    customerId: { type: "string", minLength: 1, maxLength: 100 },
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
  allowedAdminOrigins?: string[];
  production?: boolean;
} = {}): FastifyInstance {
  const app = Fastify({
    logger: options.logger ?? false,
    bodyLimit: 64 * 1024,
    ajv: { customOptions: { removeAdditional: false } },
  });
  app.decorateRequest("admin", null);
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
      app.patch<{ Params: { id: string } }>("/api/admin/bookings/:id/status", { schema: { params: idParamsSchema, body: bookingStatusSchema }, preHandler: requireCsrf }, async (request, reply) => { const data = await options.adminBookings!.changeStatus(request.params.id, request.body); reply.header("Cache-Control", "no-store"); return { data }; });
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

  app.get("/api/categories", async () => ({ data: await service.listCategories() }));
  app.get("/api/services", async () => ({ data: await service.listServices() }));
  app.get("/api/specialists", async () => ({ data: await service.listSpecialists() }));
  app.get("/api/booking-settings", async () => ({ data: await service.getBookingSettings() }));

  app.get<{ Querystring: { date: string; specialistId: string; serviceId: string } }>("/api/availability", {
    schema: { querystring: availabilityQuerySchema },
  }, async (request) => service.getAvailability(request.query));

  app.post<{ Body: CreateBookingCommand }>("/api/bookings", {
    schema: { body: bookingBodySchema },
  }, async (request, reply) => {
    const booking = await service.createBooking(request.body);
    return reply.status(201).send({ data: booking });
  });

  return app;
}
