import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { buildApp } from "../src/app.js";
import type { AdminAuthRepository, AdminAccount, AdminSession } from "../src/services/adminAuthService.js";
import { AdminAuthService } from "../src/services/adminAuthService.js";
import { createAdminGuard } from "../src/services/adminAuthGuard.js";
import { SalonService } from "../src/services/salonService.js";

class MemoryAdminRepository implements AdminAuthRepository {
  account: AdminAccount | null = null;
  sessions = new Map<string, AdminSession>();
  private sequence = 0;

  async findAdminByUsername(username: string) { return this.account?.username === username ? this.account : null; }
  async createAdminIfEmpty(username: string, passwordHash: string) {
    if (this.account) return false;
    this.account = { id: "admin-1", username, passwordHash };
    return true;
  }
  async createSession(input: Omit<AdminSession, "id">) {
    const session = { ...input, id: `session-${++this.sequence}` };
    this.sessions.set(session.tokenHash, session);
  }
  async findSessionByTokenHash(tokenHash: string) {
    const session = this.sessions.get(tokenHash);
    return session && this.account ? { ...session, admin: { id: this.account.id, username: this.account.username } } : null;
  }
  async updateSessionCsrf(sessionId: string, csrfHash: string) {
    for (const session of this.sessions.values()) if (session.id === sessionId) session.csrfHash = csrfHash;
  }
  async deleteSessionByTokenHash(tokenHash: string) { this.sessions.delete(tokenHash); }
  async deleteExpiredSessions(now: Date) {
    for (const [key, session] of this.sessions) if (session.expiresAt <= now) this.sessions.delete(key);
  }
}

const origin = "https://salon.example.com";
const password = "Strong!Bootstrap#2026";

async function setup(t: TestContext) {
  const repository = new MemoryAdminRepository();
  const auth = new AdminAuthService(repository);
  assert.equal(await auth.bootstrap("Owner.Login", password), true);
  assert.equal(await auth.bootstrap("attacker", password), false);
  const app = buildApp(new SalonService({} as never), {
    adminAuth: auth,
    allowedAdminOrigins: [origin],
    production: true,
  });
  t.after(() => app.close());
  return { app, auth, repository };
}

test("bootstrap requires strong one-time credentials and stores only a scrypt password hash", async () => {
  const repository = new MemoryAdminRepository();
  const auth = new AdminAuthService(repository);
  await assert.rejects(() => auth.bootstrap("owner", "weak"), /policy/);
  assert.equal(await auth.bootstrap("Owner", password), true);
  assert.equal(await auth.bootstrap("Other", password), false);
  assert.match(repository.account!.passwordHash, /^scrypt\$32768\$8\$1\$/);
  assert.equal(repository.account!.passwordHash.includes(password), false);
});

test("login enforces exact Origin and issues a secure HttpOnly opaque session cookie", async (t) => {
  const { app, auth, repository } = await setup(t);
  app.get("/test/protected", { preHandler: createAdminGuard(auth, [origin]) }, async (request) => ({ admin: request.admin }));
  const deniedProtected = await app.inject({ method: "GET", url: "/test/protected" });
  assert.equal(deniedProtected.statusCode, 401);
  const noOrigin = await app.inject({ method: "POST", url: "/api/admin/auth/login", payload: { username: "owner.login", password } });
  assert.equal(noOrigin.statusCode, 403);
  const wrongOrigin = await app.inject({ method: "POST", url: "/api/admin/auth/login", headers: { origin: "https://evil.example" }, payload: { username: "owner.login", password } });
  assert.equal(wrongOrigin.statusCode, 403);

  const response = await app.inject({ method: "POST", url: "/api/admin/auth/login", headers: { origin }, payload: { username: "owner.login", password } });
  assert.equal(response.statusCode, 200);
  const cookie = response.headers["set-cookie"] as string;
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, /Secure/);
  assert.equal("csrfToken" in response.json().data, true);
  assert.equal(JSON.stringify(response.json()).includes(cookie.split(";")[0].split("=")[1]), false);
  const rawToken = cookie.match(/linda_admin_session=([^;]+)/)![1];
  assert.equal([...repository.sessions.values()][0].tokenHash.includes(rawToken), false);
  const protectedResponse = await app.inject({ method: "GET", url: "/test/protected", headers: { cookie: `linda_admin_session=${rawToken}` } });
  assert.equal(protectedResponse.statusCode, 200);
  assert.equal(protectedResponse.json().admin.username, "owner.login");

  const sessionResponse = await app.inject({ method: "GET", url: "/api/admin/auth/session", headers: { cookie: `linda_admin_session=${rawToken}` } });
  assert.equal(sessionResponse.statusCode, 200);
  assert.equal(sessionResponse.json().data.admin.username, "owner.login");
  assert.notEqual(sessionResponse.json().data.csrfToken, response.json().data.csrfToken);
});

test("logout requires CSRF and revokes the persisted session", async (t) => {
  const { app } = await setup(t);
  const login = await app.inject({ method: "POST", url: "/api/admin/auth/login", headers: { origin }, payload: { username: "owner.login", password } });
  const cookie = (login.headers["set-cookie"] as string).split(";")[0];
  const csrf = login.json().data.csrfToken as string;
  const blocked = await app.inject({ method: "POST", url: "/api/admin/auth/logout", headers: { origin, cookie } });
  assert.equal(blocked.statusCode, 403);
  const logout = await app.inject({ method: "POST", url: "/api/admin/auth/logout", headers: { origin, cookie, "x-csrf-token": csrf } });
  assert.equal(logout.statusCode, 200);
  assert.match(logout.headers["set-cookie"] as string, /Max-Age=0/);
  const current = await app.inject({ method: "GET", url: "/api/admin/auth/session", headers: { cookie } });
  assert.equal(current.statusCode, 401);
});

test("successful re-login rotates and revokes the previous session token", async () => {
  const repository = new MemoryAdminRepository();
  let clock = new Date("2030-01-01T00:00:00Z");
  const auth = new AdminAuthService(repository, () => clock);
  await auth.bootstrap("Owner", password);
  const first = await auth.login("owner", password, "test-ip");
  assert.ok(first);
  const second = await auth.login("owner", password, "test-ip", first.rawToken);
  assert.ok(second);
  assert.notEqual(first.rawToken, second.rawToken);
  assert.equal(repository.sessions.size, 1);
  assert.equal(await auth.current(first.rawToken), null);
  clock = new Date("2030-01-01T09:00:00Z");
  assert.equal(await auth.current(second.rawToken), null);
});

test("login failures are generic and rate limited by remote address", async (t) => {
  const { app } = await setup(t);
  for (let attempt = 0; attempt < 8; attempt++) {
    const response = await app.inject({ method: "POST", url: "/api/admin/auth/login", headers: { origin }, payload: { username: "owner.login", password: "incorrect" } });
    assert.equal(response.statusCode, 401);
    assert.equal(response.json().error.code, "AUTH_FAILED");
  }
  const limited = await app.inject({ method: "POST", url: "/api/admin/auth/login", headers: { origin }, payload: { username: "owner.login", password } });
  assert.equal(limited.statusCode, 429);
  assert.equal(JSON.stringify(limited.json()).includes(password), false);
});
