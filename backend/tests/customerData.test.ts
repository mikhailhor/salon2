import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildApp } from "../src/app.js";
import { ApiError } from "../src/domain/errors.js";
import type { PrismaClientLike } from "../src/repositories/prismaTypes.js";
import { AdminAuthService } from "../src/services/adminAuthService.js";
import { createAdminGuard } from "../src/services/adminAuthGuard.js";
import { CustomerAuthService } from "../src/services/customerAuthService.js";
import { LocalMediaStorageService, safeOriginalFilename, verifyMediaSignature } from "../src/services/mediaStorageService.js";
import { PersistentDataService } from "../src/services/persistentDataService.js";
import { SalonService } from "../src/services/salonService.js";

const origin = "https://salon.test";
function fakePrisma() {
  const profiles = new Map<string, any>();
  const credentials = new Map<string, any>();
  const sessions = new Map<string, any>();
  const historyRows: any[] = [];
  const mediaRows = new Map<string, any>();
  const generic = {
    findMany: async () => [], findUnique: async () => null, findFirst: async () => null,
    create: async ({ data }: any) => ({ id: "log", ...data }), update: async () => ({}), delete: async () => ({}),
    updateMany: async () => ({ count: 0 }), createMany: async () => ({ count: 0 }), deleteMany: async () => ({ count: 0 }),
    count: async () => 0, aggregate: async () => ({}), groupBy: async () => [], upsert: async () => ({}),
  };
  const profileDelegate: any = {
    ...generic,
    create: async ({ data }: any) => {
      if ([...profiles.values()].some((row) => row.phone === data.phone || (data.email && row.email === data.email))) throw Object.assign(new Error("unique constraint"), { code: "P2002" });
      const id = `customer-${profiles.size + 1}`;
      const { credential, ...rest } = data;
      const row = { id, isActive: true, avatarUrl: null, email: null, createdAt: new Date(), ...rest };
      profiles.set(id, row);
      if (credential?.create) credentials.set(id, { customerId: id, ...credential.create });
      return row;
    },
    findUnique: async ({ where, include }: any) => {
      const row = profiles.get(where.id);
      if (!row || (where.isActive !== undefined && row.isActive !== where.isActive)) return null;
      return include?.credential ? { ...row, credential: credentials.get(row.id) ?? null } : row;
    },
    findFirst: async ({ where, include }: any) => {
      const match = [...profiles.values()].find((row) => row.isActive && (where.phone ? row.phone === where.phone : row.email === where.email));
      return match ? (include?.credential ? { ...match, credential: credentials.get(match.id) ?? null } : match) : null;
    },
    update: async ({ where, data }: any) => {
      const row = profiles.get(where.id);
      if (!row || (where.isActive !== undefined && row.isActive !== where.isActive)) throw Object.assign(new Error("not found"), { code: "P2025" });
      Object.assign(row, data);
      return row;
    },
  };
  const credentialDelegate: any = {
    ...generic,
    findUnique: async ({ where }: any) => credentials.get(where.customerId) ?? null,
    update: async ({ where, data }: any) => { const row = credentials.get(where.customerId); if (!row) throw new Error("credential missing"); Object.assign(row, data); return row; },
  };
  const sessionDelegate: any = {
    ...generic,
    create: async ({ data }: any) => { const row = { id: `session-${sessions.size + 1}`, createdAt: new Date(), ...data }; sessions.set(row.tokenHash, row); return row; },
    findUnique: async ({ where, include }: any) => {
      const row = sessions.get(where.tokenHash);
      if (!row) return null;
      return include?.customer ? { ...row, customer: profiles.get(row.customerId) } : row;
    },
    deleteMany: async ({ where = {} }: any) => {
      let count = 0;
      for (const [key, row] of sessions) {
        const matches = (!where.customerId || row.customerId === where.customerId)
          && (!where.tokenHash || (typeof where.tokenHash === "string" ? row.tokenHash === where.tokenHash : row.tokenHash !== where.tokenHash.not))
          && (!where.expiresAt || row.expiresAt <= where.expiresAt.lte);
        if (matches) { sessions.delete(key); count++; }
      }
      return { count };
    },
  };
  const prisma: any = new Proxy({
    customerProfile: profileDelegate, customerCredential: credentialDelegate, customerSession: sessionDelegate,
    customerServiceHistory: {
      ...generic,
      findFirst: async ({ where }: any) => historyRows.find((row) => (where.id === undefined || row.id === where.id) && row.customerId === where.customerId && (!where.OR || where.OR.some((filter: any) => row.beforeMediaId === filter.beforeMediaId || row.afterMediaId === filter.afterMediaId))) ?? null,
      findMany: async ({ where = {} }: any) => historyRows.filter((row) => !where.customerId || row.customerId === where.customerId),
      count: async ({ where = {} }: any) => historyRows.filter((row) => !where.customerId || row.customerId === where.customerId).length,
    },
    mediaAsset: { ...generic, findUnique: async ({ where }: any) => mediaRows.get(where.id) ?? null },
    activityLog: { ...generic }, $transaction: async (callback: (tx: any) => unknown) => callback(prisma),
    $disconnect: async () => undefined,
  }, { get(target, key) { return (target as any)[key] ?? generic; } });
  return { prisma: prisma as PrismaClientLike, profiles, credentials, sessions, historyRows, mediaRows };
}

class MemoryAdminRepository {
  private account: any = null;
  private readonly sessions = new Map<string, any>();
  async findAdminByUsername(username: string) { return this.account?.username === username ? this.account : null; }
  async findAdminById(id: string) { return this.account?.id === id ? this.account : null; }
  async updateAdminUsername(id: string, username: string) { if (this.account?.id !== id) throw new Error("not found"); this.account.username = username; return { id, username }; }
  async updateAdminPasswordAndRevokeOtherSessions(id: string, passwordHash: string, keepHash: string) {
    this.account.passwordHash = passwordHash;
    for (const [hash, session] of this.sessions) if (session.adminId === id && hash !== keepHash) this.sessions.delete(hash);
  }
  async createAdminIfEmpty(username: string, passwordHash: string) {
    if (this.account) return false;
    this.account = { id: "admin-test", username, passwordHash }; return true;
  }
  async createSession(input: any) { this.sessions.set(input.tokenHash, { id: "session-test", ...input }); }
  async findSessionByTokenHash(tokenHash: string) {
    const session = this.sessions.get(tokenHash);
    return session && this.account ? { ...session, admin: { id: this.account.id, username: this.account.username } } : null;
  }
  async deleteSessionByTokenHash(tokenHash: string) { this.sessions.delete(tokenHash); }
  async deleteExpiredSessions(now: Date) { for (const [hash, session] of this.sessions) if (session.expiresAt <= now) this.sessions.delete(hash); }
}

async function setup(t: test.TestContext) {
  const { prisma, profiles, credentials, sessions, historyRows, mediaRows } = fakePrisma();
  const auth = new CustomerAuthService(prisma);
  const directory = await mkdtemp(join(tmpdir(), "salon-media-api-"));
  const mediaStorage = new LocalMediaStorageService(directory);
  const persistent = new PersistentDataService(prisma, mediaStorage);
  const admin = new AdminAuthService(new MemoryAdminRepository());
  await admin.bootstrap("owner.test", "Strong!CMSAdminPass#2036");
  const app = buildApp(new SalonService({} as never), {
    adminAuth: admin, customerAuth: auth, persistentData: persistent,
    allowedAdminOrigins: [origin], allowedCustomerOrigins: [origin], production: true,
  });
  app.get("/test/admin-only", { preHandler: createAdminGuard(admin, [origin]) }, async () => ({ ok: true }));
  t.after(async () => { await app.close(); await rm(directory, { recursive: true, force: true }); });
  return { app, auth, admin, profiles, credentials, sessions, historyRows, mediaRows, mediaStorage };
}

test("customer account API uses a distinct session, exact Origin, CSRF, and self-scoped profile writes", async (t) => {
  const { app, profiles, credentials, sessions } = await setup(t);
  const absentOrigin = await app.inject({ method: "POST", url: "/api/customer/auth/register", payload: { fullName: "Test Customer", phone: "+12125550100", password: "VeryStrong!CustomerPass2036" } });
  assert.equal(absentOrigin.statusCode, 403);
  const registered = await app.inject({
    method: "POST", url: "/api/customer/auth/register", headers: { origin },
    payload: { fullName: "Test Customer", phone: "+12125550100", email: "customer@example.test", password: "VeryStrong!CustomerPass2036" },
  });
  assert.equal(registered.statusCode, 201);
  const setCookie = registered.headers["set-cookie"] as string;
  assert.match(setCookie, /HttpOnly/); assert.match(setCookie, /SameSite=Strict/); assert.match(setCookie, /Secure/);
  const token = setCookie.match(/linda_customer_session=([^;]+)/)?.[1];
  assert.ok(token);
  const cookie = `linda_customer_session=${token}`;
  const csrf = registered.json().data.csrfToken as string;
  const customerId = registered.json().data.customer.id as string;
  assert.ok(customerId);
  assert.equal(JSON.stringify(registered.json()).includes(token), false);
  assert.equal([...sessions.values()][0].tokenHash.includes(token), false);
  assert.equal(credentials.get(customerId).passwordHash.includes("VeryStrong!CustomerPass2036"), false);
  assert.equal((await app.inject({ method: "GET", url: "/test/admin-only", headers: { cookie } })).statusCode, 401);

  const noCsrf = await app.inject({ method: "PATCH", url: "/api/customer/profile", headers: { origin, cookie }, payload: { fullName: "Modified Name" } });
  assert.equal(noCsrf.statusCode, 403);
  const wrongOrigin = await app.inject({ method: "PATCH", url: "/api/customer/profile", headers: { origin: "https://attacker.test", cookie, "x-csrf-token": csrf }, payload: { fullName: "Modified Name" } });
  assert.equal(wrongOrigin.statusCode, 403);
  const injectedId = await app.inject({ method: "PATCH", url: "/api/customer/profile", headers: { origin, cookie, "x-csrf-token": csrf }, payload: { id: "someone-else", fullName: "Modified Name" } });
  assert.equal(injectedId.statusCode, 400);
  const updated = await app.inject({ method: "PATCH", url: "/api/customer/profile", headers: { origin, cookie, "x-csrf-token": csrf }, payload: { fullName: "Updated Customer" } });
  assert.equal(updated.statusCode, 200);
  assert.equal(updated.json().data.fullName, "Updated Customer");
  assert.equal(profiles.get(customerId).fullName, "Updated Customer");
  assert.equal(updated.headers["cache-control"], "no-store");

  const session = await app.inject({ method: "GET", url: "/api/customer/auth/session", headers: { cookie } });
  assert.equal(session.statusCode, 200);
  assert.equal(session.json().data.customer.id, customerId);
  assert.equal(session.json().data.csrfToken, csrf);
  const logout = await app.inject({ method: "POST", url: "/api/customer/auth/logout", headers: { origin, cookie, "x-csrf-token": csrf } });
  assert.equal(logout.statusCode, 200);
  assert.match(logout.headers["set-cookie"] as string, /Max-Age=0/);
  assert.equal((await app.inject({ method: "GET", url: "/api/customer/profile", headers: { cookie } })).statusCode, 401);
});

test("CMS writes require a distinct admin session, exact Origin, CSRF, and safe validated content", async (t) => {
  const { app } = await setup(t);
  const publicRead = await app.inject({ method: "GET", url: "/api/cms/sections" });
  assert.equal(publicRead.statusCode, 200);
  assert.equal((await app.inject({ method: "GET", url: "/api/admin/cms/sections" })).statusCode, 401);
  const login = await app.inject({ method: "POST", url: "/api/admin/auth/login", headers: { origin }, payload: { username: "owner.test", password: "Strong!CMSAdminPass#2036" } });
  assert.equal(login.statusCode, 200);
  const cookie = (login.headers["set-cookie"] as string).split(";")[0];
  const csrf = login.json().data.csrfToken as string;
  const csrfRequired = await app.inject({ method: "POST", url: "/api/admin/cms/sections", headers: { origin, cookie }, payload: { key: "hero", titleFa: "Hero" } });
  assert.equal(csrfRequired.statusCode, 403);
  const wrongOrigin = await app.inject({ method: "POST", url: "/api/admin/cms/sections", headers: { origin: "https://evil.test", cookie, "x-csrf-token": csrf }, payload: { key: "hero", titleFa: "Hero" } });
  assert.equal(wrongOrigin.statusCode, 403);
  const unsafeUrl = await app.inject({ method: "POST", url: "/api/admin/cms/sections", headers: { origin, cookie, "x-csrf-token": csrf }, payload: { key: "hero", titleFa: "Hero", imageUrl: "javascript:alert(1)" } });
  assert.equal(unsafeUrl.statusCode, 400);
  const clientId = await app.inject({ method: "POST", url: "/api/admin/cms/sections", headers: { origin, cookie, "x-csrf-token": csrf }, payload: { id: "client-controlled", key: "hero", titleFa: "Hero" } });
  assert.equal(clientId.statusCode, 400);
  const created = await app.inject({ method: "POST", url: "/api/admin/cms/sections", headers: { origin, cookie, "x-csrf-token": csrf }, payload: { key: "hero", titleFa: "Hero", imageUrl: "/images/hero.jpg" } });
  assert.equal(created.statusCode, 201);
  const list = await app.inject({ method: "GET", url: "/api/admin/cms/sections?page=1&pageSize=10", headers: { cookie } });
  assert.equal(list.statusCode, 200);
  assert.equal(list.headers["cache-control"], "no-store");
});

test("customer account registration rejects duplicate phone/email and enforces password policy", async (t) => {
  const { app } = await setup(t);
  const weak = await app.inject({ method: "POST", url: "/api/customer/auth/register", headers: { origin }, payload: { fullName: "Test Customer", phone: "+12125550100", password: "weak" } });
  assert.equal(weak.statusCode, 400);
  const body = { fullName: "Test Customer", phone: "+12125550100", email: "customer@example.test", password: "VeryStrong!CustomerPass2036" };
  assert.equal((await app.inject({ method: "POST", url: "/api/customer/auth/register", headers: { origin }, payload: body })).statusCode, 201);
  const duplicate = await app.inject({ method: "POST", url: "/api/customer/auth/register", headers: { origin }, payload: { ...body, phone: "+12125550101" } });
  assert.equal(duplicate.statusCode, 409);
});

test("customer login works independently and private history media is scoped to its owner", async (t) => {
  const { app, mediaStorage, historyRows, mediaRows } = await setup(t);
  const password = "VeryStrong!CustomerPass2036";
  const first = await app.inject({ method: "POST", url: "/api/customer/auth/register", headers: { origin }, payload: { fullName: "First Customer", phone: "+12125550111", password } });
  const second = await app.inject({ method: "POST", url: "/api/customer/auth/register", headers: { origin }, payload: { fullName: "Second Customer", phone: "+12125550112", password } });
  assert.equal(first.statusCode, 201); assert.equal(second.statusCode, 201);
  const customerId = first.json().data.customer.id;
  const wrongPassword = await app.inject({ method: "POST", url: "/api/customer/auth/login", headers: { origin }, payload: { identifier: "+12125550111", password: "incorrect" } });
  assert.equal(wrongPassword.statusCode, 401);
  const login = await app.inject({ method: "POST", url: "/api/customer/auth/login", headers: { origin }, payload: { identifier: "+12125550111", password } });
  assert.equal(login.statusCode, 200);
  const customerCookie = (login.headers["set-cookie"] as string).split(";")[0];
  const otherCookie = (second.headers["set-cookie"] as string).split(";")[0];
  assert.equal(login.json().data.customer.id, customerId);

  const bytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(32)]);
  const object = await mediaStorage.put(bytes);
  mediaRows.set("private-before", { id: "private-before", storageKey: object.storageKey, mimeType: "image/jpeg", byteSize: object.byteSize, isPublic: false });
  historyRows.push({ id: "history-first", customerId, beforeMediaId: "private-before", afterMediaId: null, date: new Date("2036-04-10T00:00:00Z") });
  const ownerImage = await app.inject({ method: "GET", url: "/api/customer/history/history-first/media/before", headers: { cookie: customerCookie } });
  assert.equal(ownerImage.statusCode, 200);
  assert.equal(ownerImage.rawPayload.equals(bytes), true);
  assert.equal(ownerImage.headers["cache-control"], "no-store");
  const otherImage = await app.inject({ method: "GET", url: "/api/customer/history/history-first/media/before", headers: { cookie: otherCookie } });
  assert.equal(otherImage.statusCode, 404);
});

test("media storage validates file signatures, uses opaque keys, and writes private objects", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "salon-media-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const storage = new LocalMediaStorageService(directory);
  const bytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(32)]);
  assert.equal(verifyMediaSignature(bytes, "image/jpeg"), true);
  assert.equal(verifyMediaSignature(bytes, "image/png"), false);
  assert.equal(verifyMediaSignature(bytes, "application/javascript"), false);
  assert.equal(safeOriginalFilename("../../customer/photo.jpg"), "photo.jpg");
  const stored = await storage.put(bytes);
  assert.match(stored.storageKey, /^[0-9a-f-]{36}$/);
  assert.equal(stored.byteSize, bytes.length);
  assert.equal((await readFile(join(directory, stored.storageKey))).equals(bytes), true);
  assert.throws(() => storage.get("../../secrets"), (error: unknown) => error instanceof ApiError && error.statusCode === 404);
});
