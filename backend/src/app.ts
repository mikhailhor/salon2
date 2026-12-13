import Fastify, { type FastifyInstance, type FastifyLoggerOptions } from "fastify";
import { ApiError } from "./domain/errors.js";
import type { CreateBookingCommand } from "./domain/models.js";
import { SalonService } from "./services/salonService.js";
import { AdminAuthService, normalizeAllowedOrigins, parseCookie } from "./services/adminAuthService.js";
import { ADMIN_SESSION_COOKIE, createAdminGuard } from "./services/adminAuthGuard.js";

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

const adminLoginSchema = {
  type: "object",
  additionalProperties: false,
  required: ["username", "password"],
  properties: {
    username: { type: "string", minLength: 3, maxLength: 64 },
    password: { type: "string", minLength: 1, maxLength: 1024 },
  },
} as const;

export function buildApp(service: SalonService, options: {
  logger?: boolean | (FastifyLoggerOptions & { redact?: string[] });
  adminAuth?: AdminAuthService;
  allowedAdminOrigins?: string[];
  production?: boolean;
} = {}): FastifyInstance {
  const app = Fastify({
    logger: options.logger ?? false,
    bodyLimit: 64 * 1024,
    ajv: { customOptions: { removeAdditional: false } },
  });
  app.decorateRequest("admin", null);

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
