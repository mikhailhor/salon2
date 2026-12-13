import type { FastifyReply, FastifyRequest, preHandlerHookHandler } from "fastify";
import { normalizeAllowedOrigins, parseCookie } from "./adminAuthService.js";
import { CUSTOMER_SESSION_COOKIE, CustomerAuthService, type PublicCustomer } from "./customerAuthService.js";

declare module "fastify" {
  interface FastifyRequest {
    customer: PublicCustomer | null;
    customerSessionToken: string | null;
  }
}

export function createCustomerGuard(auth: CustomerAuthService, allowedOrigins: Iterable<string>, options: { requireCsrf?: boolean } = {}): preHandlerHookHandler {
  const origins = normalizeAllowedOrigins([...allowedOrigins]);
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const token = parseCookie(request.headers.cookie, CUSTOMER_SESSION_COOKIE);
    const customer = await auth.authenticate(token);
    if (!customer) return reply.status(401).send({ error: { code: "CUSTOMER_AUTH_REQUIRED", message: "نشست مشتری معتبر نیست." } });
    if (options.requireCsrf) {
      const origin = request.headers.origin;
      if (!origin || !origins.has(origin)) return reply.status(403).send({ error: { code: "ORIGIN_FORBIDDEN", message: "Request origin is not allowed" } });
      const header = request.headers["x-csrf-token"];
      const csrf = Array.isArray(header) ? header[0] : header;
      if (!await auth.verifyCsrf(token, csrf)) return reply.status(403).send({ error: { code: "CSRF_INVALID", message: "Request verification failed" } });
    }
    request.customer = customer;
    request.customerSessionToken = token ?? null;
  };
}
