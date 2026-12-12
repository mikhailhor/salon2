import Fastify, { type FastifyInstance } from "fastify";
import { ApiError } from "./domain/errors.js";
import type { CreateBookingCommand } from "./domain/models.js";
import { SalonService } from "./services/salonService.js";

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

export function buildApp(service: SalonService, options: { logger?: boolean } = {}): FastifyInstance {
  const app = Fastify({
    logger: options.logger ?? false,
    bodyLimit: 64 * 1024,
    ajv: { customOptions: { removeAdditional: false } },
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
