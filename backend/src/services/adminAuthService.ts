import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";

function deriveScrypt(password: string, salt: Buffer, length: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, length, SCRYPT_OPTIONS, (error, derived) => {
      if (error) reject(error);
      else resolve(derived as Buffer);
    });
  });
}
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 8;
const SCRYPT_OPTIONS = { N: 32_768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export interface AdminAccount { id: string; username: string; passwordHash: string }
export interface AdminSession { id: string; adminId: string; tokenHash: string; csrfHash: string; expiresAt: Date }
export interface AdminAuthRepository {
  findAdminByUsername(username: string): Promise<AdminAccount | null>;
  createAdminIfEmpty(username: string, passwordHash: string): Promise<boolean>;
  createSession(input: Omit<AdminSession, "id">): Promise<void>;
  findSessionByTokenHash(tokenHash: string): Promise<(AdminSession & { admin: Pick<AdminAccount, "id" | "username"> }) | null>;
  updateSessionCsrf(sessionId: string, csrfHash: string): Promise<void>;
  deleteSessionByTokenHash(tokenHash: string): Promise<void>;
  deleteExpiredSessions(now: Date): Promise<void>;
}

export interface PublicAdmin { id: string; username: string }
export interface AuthenticatedAdmin { admin: PublicAdmin; csrfToken: string; sessionExpiresAt: string }

export function hashSecret(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function isStrongBootstrapPassword(password: string): boolean {
  return password.length >= 16 && password.length <= 1024 && new Set(password).size >= 8;
}

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await deriveScrypt(password, salt, 64);
  return `scrypt$32768$8$1$${salt.toString("base64url")}$${derived.toString("base64url")}`;
}

async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const parts = encoded.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt" || parts[1] !== "32768" || parts[2] !== "8" || parts[3] !== "1") return false;
  try {
    const salt = Buffer.from(parts[4], "base64url");
    const expected = Buffer.from(parts[5], "base64url");
    if (salt.length !== 16 || expected.length !== 64) return false;
    const actual = await deriveScrypt(password, salt, expected.length);
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function newOpaqueToken(): string { return randomBytes(32).toString("base64url"); }

export class AdminAuthService {
  private readonly failedLogins = new Map<string, { count: number; expiresAt: number }>();
  private readonly dummyPasswordHash = hashPassword(randomBytes(32).toString("hex"));

  constructor(private readonly repository: AdminAuthRepository, private readonly now: () => Date = () => new Date()) {}

  async bootstrap(username: string, password: string): Promise<boolean> {
    const normalized = username.trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9._-]{2,63}$/.test(normalized) || !isStrongBootstrapPassword(password)) {
      throw new Error("Admin bootstrap credentials do not meet the configured policy");
    }
    return this.repository.createAdminIfEmpty(normalized, await hashPassword(password));
  }

  async login(username: string, password: string, remoteAddress: string, previousToken?: string): Promise<{ auth: AuthenticatedAdmin; rawToken: string } | null> {
    const nowMs = this.now().getTime();
    const attempts = this.failedLogins.get(remoteAddress);
    if (attempts && attempts.expiresAt > nowMs && attempts.count >= LOGIN_MAX_ATTEMPTS) throw new Error("RATE_LIMITED");
    if (attempts && attempts.expiresAt <= nowMs) this.failedLogins.delete(remoteAddress);
    if (!this.failedLogins.has(remoteAddress) && this.failedLogins.size >= 10_000) {
      for (const [key, value] of this.failedLogins) if (value.expiresAt <= nowMs) this.failedLogins.delete(key);
      if (this.failedLogins.size >= 10_000) throw new Error("RATE_LIMITED");
    }

    const account = await this.repository.findAdminByUsername(username.trim().toLowerCase());
    const matches = await verifyPassword(password, account?.passwordHash ?? await this.dummyPasswordHash);
    if (!account || !matches) {
      const current = this.failedLogins.get(remoteAddress);
      this.failedLogins.set(remoteAddress, {
        count: (current?.expiresAt && current.expiresAt > nowMs ? current.count : 0) + 1,
        expiresAt: nowMs + LOGIN_WINDOW_MS,
      });
      return null;
    }
    this.failedLogins.delete(remoteAddress);

    // Every successful login issues a fresh high-entropy credential. If the browser
    // supplied an older one, revoke it before creating the replacement.
    if (previousToken) await this.repository.deleteSessionByTokenHash(hashSecret(previousToken));
    const issuedAt = this.now();
    const expiresAt = new Date(issuedAt.getTime() + SESSION_TTL_MS);
    const rawToken = newOpaqueToken();
    const csrfToken = newOpaqueToken();
    await this.repository.deleteExpiredSessions(issuedAt);
    await this.repository.createSession({
      adminId: account.id,
      tokenHash: hashSecret(rawToken),
      csrfHash: hashSecret(csrfToken),
      expiresAt,
    });
    return {
      rawToken,
      auth: { admin: { id: account.id, username: account.username }, csrfToken, sessionExpiresAt: expiresAt.toISOString() },
    };
  }

  async authenticate(rawToken?: string): Promise<PublicAdmin | null> {
    if (!rawToken) return null;
    const session = await this.repository.findSessionByTokenHash(hashSecret(rawToken));
    if (!session || session.expiresAt <= this.now()) {
      if (session) await this.repository.deleteSessionByTokenHash(session.tokenHash);
      return null;
    }
    return session.admin;
  }

  async current(rawToken?: string): Promise<AuthenticatedAdmin | null> {
    if (!rawToken) return null;
    const session = await this.repository.findSessionByTokenHash(hashSecret(rawToken));
    if (!session || session.expiresAt <= this.now()) {
      if (session) await this.repository.deleteSessionByTokenHash(session.tokenHash);
      return null;
    }
    const csrfToken = newOpaqueToken();
    await this.repository.updateSessionCsrf(session.id, hashSecret(csrfToken));
    return {
      admin: session.admin,
      csrfToken,
      sessionExpiresAt: session.expiresAt.toISOString(),
    };
  }

  async verifyCsrf(rawToken: string | undefined, csrfToken: string | undefined): Promise<boolean> {
    if (!rawToken || !csrfToken || csrfToken.length > 200) return false;
    const session = await this.repository.findSessionByTokenHash(hashSecret(rawToken));
    if (!session || session.expiresAt <= this.now()) return false;
    const expected = Buffer.from(session.csrfHash, "hex");
    const actual = Buffer.from(hashSecret(csrfToken), "hex");
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  }

  async logout(rawToken?: string): Promise<void> {
    if (rawToken) await this.repository.deleteSessionByTokenHash(hashSecret(rawToken));
  }
}

export function parseCookie(header: string | undefined, cookieName: string): string | undefined {
  if (!header) return undefined;
  for (const segment of header.split(";")) {
    const separator = segment.indexOf("=");
    if (separator < 0 || segment.slice(0, separator).trim() !== cookieName) continue;
    const value = segment.slice(separator + 1).trim();
    if (!/^[A-Za-z0-9_-]{20,100}$/.test(value)) return undefined;
    return value;
  }
  return undefined;
}

export function normalizeAllowedOrigins(values: string[]): Set<string> {
  const origins = new Set<string>();
  for (const value of values) {
    let parsed: URL;
    try { parsed = new URL(value); } catch { throw new Error("ADMIN_ALLOWED_ORIGINS must contain exact origins"); }
    if ((parsed.protocol !== "https:" && parsed.protocol !== "http:") || parsed.origin !== value || parsed.username || parsed.password) {
      throw new Error("ADMIN_ALLOWED_ORIGINS must contain exact origins without paths or credentials");
    }
    origins.add(parsed.origin);
  }
  return origins;
}
