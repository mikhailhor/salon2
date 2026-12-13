import type { FastifyReply, FastifyRequest, preHandlerHookHandler } from "fastify";
import { AdminAuthService, normalizeAllowedOrigins, parseCookie, type PublicAdmin } from "./adminAuthService.js";

export const ADMIN_SESSION_COOKIE = "linda_admin_session";

declare module "fastify" {
  interface FastifyRequest { admin: PublicAdmin | null }
}

export function createAdminGuard(
  auth: AdminAuthService,
  allowedOrigins: Iterable<string>,
  options: { requireCsrf?: boolean } = {},
): preHandlerHookHandler {
  const originSet = normalizeAllowedOrigins([...allowedOrigins]);
  return async (request: FastifyRequest, reply: FastifyReply) => {
    if (options.requireCsrf) {
      const origin = request.headers.origin;
      if (!origin || !originSet.has(origin)) {
        return reply.status(403).send({ error: { code: "ORIGIN_FORBIDDEN", message: "Request origin is not allowed" } });
      }
    }
    const token = parseCookie(request.headers.cookie, ADMIN_SESSION_COOKIE);
    const admin = await auth.authenticate(token);
    if (!admin) return reply.status(401).send({ error: { code: "AUTH_REQUIRED", message: "نشست مدیر معتبر نیست." } });
    if (options.requireCsrf) {
      const header = request.headers["x-csrf-token"];
      const csrfToken = Array.isArray(header) ? header[0] : header;
      if (!await auth.verifyCsrf(token, csrfToken)) {
        return reply.status(403).send({ error: { code: "CSRF_INVALID", message: "Request verification failed" } });
      }
    }
    request.admin = admin;
  };
}
