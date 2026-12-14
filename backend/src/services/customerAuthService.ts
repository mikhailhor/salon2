import { createHash, createHmac, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { ApiError } from "../domain/errors.js";
import type { PrismaClientLike } from "../repositories/prismaTypes.js";

const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 8;
const SCRYPT_OPTIONS = { N: 32_768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export const CUSTOMER_SESSION_COOKIE = "linda_customer_session";

export type PublicCustomer = {
  id: string; fullName: string; name: string; familyName: string; phone: string;
  email: string | null; avatarUrl: string | null; createdAt: string;
};
export type CustomerSession = { customer: PublicCustomer; csrfToken: string; sessionExpiresAt: string };

type CustomerWithCredential = {
  id: string; fullName: string; name: string; familyName: string; phone: string; email: string | null;
  avatarUrl: string | null; isActive: boolean; createdAt: Date; passwordHash?: string;
};

function derive(password: string, salt: Buffer, length: number): Promise<Buffer> {
  return new Promise((resolve, reject) => scryptCallback(password, salt, length, SCRYPT_OPTIONS, (error, key) => error ? reject(error) : resolve(key as Buffer)));
}
async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, 64);
  return `scrypt$32768$8$1$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

/** Hash an explicitly supplied legacy customer credential using the exact format accepted by login. */
export async function hashLegacyCustomerPassword(password: string): Promise<string> {
  if (typeof password !== "string" || password.length < 1 || password.length > 1024) {
    throw new ApiError(400, "INVALID_LEGACY_CUSTOMER_CREDENTIAL", "Legacy customer credentials must be between 1 and 1024 characters.");
  }
  return hashPassword(password);
}
async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const parts = encoded.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt" || parts[1] !== "32768" || parts[2] !== "8" || parts[3] !== "1") return false;
  try {
    const salt = Buffer.from(parts[4], "base64url"), expected = Buffer.from(parts[5], "base64url");
    if (salt.length !== 16 || expected.length !== 64) return false;
    return timingSafeEqual(await derive(password, salt, expected.length), expected);
  } catch { return false; }
}

/** Verifies a candidate legacy value against the exact hash format accepted by customer login. */
export async function verifyCustomerPasswordHash(password: string, encoded: string): Promise<boolean> {
  return typeof password === "string" && password.length >= 1 && password.length <= 1024
    && typeof encoded === "string" && await verifyPassword(password, encoded);
}

export function hashCustomerSessionToken(token: string): string { return createHash("sha256").update(token, "utf8").digest("hex"); }
function csrfFor(token: string) { return createHmac("sha256", token).update("salon-customer-csrf-v1", "utf8").digest("base64url"); }
function token() { return randomBytes(32).toString("base64url"); }
function publicCustomer(row: CustomerWithCredential): PublicCustomer {
  return { id: row.id, fullName: row.fullName, name: row.name, familyName: row.familyName, phone: row.phone, email: row.email, avatarUrl: row.avatarUrl, createdAt: row.createdAt.toISOString() };
}
function strongPassword(value: string) { return value.length >= 12 && value.length <= 1024 && new Set(value).size >= 6; }
function normalizePhone(value: string) { return value.trim().replace(/[\s()-]/g, ""); }

export class CustomerAuthService {
  private readonly failedLogins = new Map<string, { count: number; expiresAt: number }>();
  private readonly registrationAttempts = new Map<string, { count: number; expiresAt: number }>();
  private readonly dummyPassword = hashPassword(randomBytes(32).toString("hex"));

  constructor(private readonly prisma: PrismaClientLike, private readonly now: () => Date = () => new Date()) {}

  private pruneLimiter(map: Map<string, { count: number; expiresAt: number }>, now: number) {
    if (map.size < 10_000) return;
    for (const [key, value] of map) if (value.expiresAt <= now) map.delete(key);
    if (map.size >= 10_000) throw new ApiError(429, "CUSTOMER_AUTH_RATE_LIMITED", "درخواست‌های ورود موقتاً محدود شده‌اند.");
  }

  private async issueSession(customerId: string, previousToken?: string) {
    if (previousToken) await this.prisma.customerSession.deleteMany({ where: { tokenHash: hashCustomerSessionToken(previousToken) } });
    const issuedAt = this.now();
    await this.prisma.customerSession.deleteMany({ where: { expiresAt: { lte: issuedAt } } });
    const rawToken = token();
    const expiresAt = new Date(issuedAt.getTime() + SESSION_TTL_MS);
    await this.prisma.customerSession.create({ data: { customerId, tokenHash: hashCustomerSessionToken(rawToken), expiresAt } });
    const customer = await this.prisma.customerProfile.findUnique({ where: { id: customerId } }) as CustomerWithCredential | null;
    if (!customer || !customer.isActive) throw new ApiError(403, "CUSTOMER_DISABLED", "حساب مشتری غیرفعال است.");
    return { rawToken, session: { customer: publicCustomer(customer), csrfToken: csrfFor(rawToken), sessionExpiresAt: expiresAt.toISOString() } };
  }

  async register(input: { fullName: string; phone: string; email?: string; password: string }, previousToken?: string, remoteAddress = "unknown") {
    const now = this.now().getTime();
    this.pruneLimiter(this.registrationAttempts, now);
    const attempts = this.registrationAttempts.get(remoteAddress);
    if (attempts && attempts.expiresAt > now && attempts.count >= 8) throw new ApiError(429, "CUSTOMER_REGISTRATION_RATE_LIMITED", "ثبت نام موقتاً امکان‌پذیر نیست.");
    this.registrationAttempts.set(remoteAddress, { count: attempts && attempts.expiresAt > now ? attempts.count + 1 : 1, expiresAt: now + LOGIN_WINDOW_MS });
    const fullName = input.fullName.trim().replace(/\s+/g, " ");
    const phone = normalizePhone(input.phone);
    const email = input.email?.trim().toLowerCase() || null;
    if (fullName.length < 2 || fullName.length > 200) throw new ApiError(400, "INVALID_CUSTOMER_NAME", "نام کامل باید ۲ تا ۲۰۰ نویسه باشد.");
    if (phone.length < 6 || phone.length > 40 || !/^\+?[0-9.]+$/.test(phone)) throw new ApiError(400, "INVALID_CUSTOMER_PHONE", "شماره موبایل معتبر نیست.");
    if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) throw new ApiError(400, "INVALID_CUSTOMER_EMAIL", "ایمیل معتبر نیست.");
    if (!strongPassword(input.password)) throw new ApiError(400, "WEAK_CUSTOMER_PASSWORD", "رمز عبور باید حداقل ۱۲ نویسه و شامل ۶ نویسه متفاوت باشد.");
    const [name, ...family] = fullName.split(" ");
    try {
      const created = await this.prisma.customerProfile.create({
        data: {
          fullName, name, familyName: family.join(" "), phone, email,
          credential: { create: { passwordHash: await hashPassword(input.password) } },
        },
      }) as CustomerWithCredential;
      return await this.issueSession(created.id, previousToken);
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") throw new ApiError(409, "CUSTOMER_ALREADY_EXISTS", "این شماره موبایل یا ایمیل قبلاً ثبت شده است.");
      throw error;
    }
  }

  async login(identifier: string, password: string, remoteAddress: string, previousToken?: string) {
    const normalized = identifier.trim().toLowerCase();
    const key = JSON.stringify([remoteAddress, normalized]);
    const now = this.now().getTime();
    this.pruneLimiter(this.failedLogins, now);
    const previous = this.failedLogins.get(key);
    if (previous && previous.expiresAt > now && previous.count >= LOGIN_MAX_ATTEMPTS) throw new ApiError(429, "CUSTOMER_LOGIN_RATE_LIMITED", "ورود موقتاً امکان‌پذیر نیست.");
    if (previous && previous.expiresAt <= now) this.failedLogins.delete(key);
    const where = normalized.includes("@") ? { email: normalized } : { phone: normalizePhone(identifier) };
    const row = await this.prisma.customerProfile.findFirst({ where: { ...where, isActive: true }, include: { credential: true } }) as (CustomerWithCredential & { credential?: { passwordHash: string } }) | null;
    const valid = await verifyPassword(password, row?.credential?.passwordHash ?? await this.dummyPassword);
    if (!row || !row.credential || !valid) {
      const current = this.failedLogins.get(key);
      this.failedLogins.set(key, { count: (current?.expiresAt && current.expiresAt > now ? current.count : 0) + 1, expiresAt: now + LOGIN_WINDOW_MS });
      throw new ApiError(401, "CUSTOMER_AUTH_FAILED", "شماره موبایل/ایمیل یا رمز عبور نادرست است.");
    }
    this.failedLogins.delete(key);
    return this.issueSession(row.id, previousToken);
  }

  async authenticate(rawToken?: string): Promise<PublicCustomer | null> {
    if (!rawToken) return null;
    const session = await this.prisma.customerSession.findUnique({ where: { tokenHash: hashCustomerSessionToken(rawToken) }, include: { customer: true } }) as ({ expiresAt: Date; customer: CustomerWithCredential } | null);
    if (!session || session.expiresAt <= this.now() || !session.customer.isActive) {
      if (session) await this.prisma.customerSession.deleteMany({ where: { tokenHash: hashCustomerSessionToken(rawToken) } });
      return null;
    }
    return publicCustomer(session.customer);
  }

  async current(rawToken?: string): Promise<CustomerSession | null> {
    if (!rawToken) return null;
    const session = await this.prisma.customerSession.findUnique({ where: { tokenHash: hashCustomerSessionToken(rawToken) }, include: { customer: true } }) as ({ expiresAt: Date; customer: CustomerWithCredential } | null);
    if (!session || session.expiresAt <= this.now() || !session.customer.isActive) {
      if (session) await this.prisma.customerSession.deleteMany({ where: { tokenHash: hashCustomerSessionToken(rawToken) } });
      return null;
    }
    return { customer: publicCustomer(session.customer), csrfToken: csrfFor(rawToken), sessionExpiresAt: session.expiresAt.toISOString() };
  }

  async verifyCsrf(rawToken: string | undefined, csrfToken: string | undefined) {
    if (!rawToken || !csrfToken || !/^[A-Za-z0-9_-]{43}$/.test(csrfToken)) return false;
    const session = await this.prisma.customerSession.findUnique({ where: { tokenHash: hashCustomerSessionToken(rawToken) }, select: { expiresAt: true } }) as { expiresAt: Date } | null;
    if (!session || session.expiresAt <= this.now()) return false;
    const expected = Buffer.from(csrfFor(rawToken), "ascii"), actual = Buffer.from(csrfToken, "ascii");
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  }

  async logout(rawToken?: string) {
    if (rawToken) await this.prisma.customerSession.deleteMany({ where: { tokenHash: hashCustomerSessionToken(rawToken) } });
  }

  async changePassword(customerId: string, currentPassword: string, newPassword: string, confirmPassword: string, rawToken: string) {
    if (newPassword !== confirmPassword) throw new ApiError(400, "CUSTOMER_PASSWORD_MISMATCH", "تکرار رمز جدید مطابقت ندارد.");
    if (!strongPassword(newPassword)) throw new ApiError(400, "WEAK_CUSTOMER_PASSWORD", "رمز عبور باید حداقل ۱۲ نویسه و شامل ۶ نویسه متفاوت باشد.");
    const credential = await this.prisma.customerCredential.findUnique({ where: { customerId } }) as { passwordHash: string } | null;
    if (!credential || !await verifyPassword(currentPassword, credential.passwordHash)) throw new ApiError(401, "CURRENT_PASSWORD_INVALID", "رمز فعلی نادرست است.");
    const keepHash = hashCustomerSessionToken(rawToken);
    await this.prisma.$transaction(async (tx) => {
      await tx.customerCredential.update({ where: { customerId }, data: { passwordHash: await hashPassword(newPassword) } });
      await tx.customerSession.deleteMany({ where: { customerId, tokenHash: { not: keepHash } } });
    });
  }
}
