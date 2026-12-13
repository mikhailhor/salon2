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
  async findAdminById(id: string) { return this.account?.id === id ? this.account : null; }
  async updateAdminUsername(id: string, username: string) {
    if (!this.account || this.account.id !== id) throw new Error("missing account");
    this.account.username = username;
    return { id, username };
  }
  async updateAdminPasswordAndRevokeOtherSessions(id: string, passwordHash: string, exceptTokenHash: string) {
    if (!this.account || this.account.id !== id) throw new Error("missing account");
    this.account.passwordHash = passwordHash;
    for (const [key, session] of this.sessions) if (session.adminId === id && key !== exceptTokenHash) this.sessions.delete(key);
  }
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
  const storedSession = [...repository.sessions.values()][0];
  assert.equal(storedSession.tokenHash.includes(rawToken), false);
  assert.equal("csrfHash" in storedSession, false);
  assert.equal(JSON.stringify(storedSession).includes(response.json().data.csrfToken), false);
  const protectedResponse = await app.inject({ method: "GET", url: "/test/protected", headers: { cookie: `linda_admin_session=${rawToken}` } });
  assert.equal(protectedResponse.statusCode, 200);
  assert.equal(protectedResponse.json().admin.username, "owner.login");

  const firstTabSession = await app.inject({ method: "GET", url: "/api/admin/auth/session", headers: { cookie: `linda_admin_session=${rawToken}` } });
  const secondTabSession = await app.inject({ method: "GET", url: "/api/admin/auth/session", headers: { cookie: `linda_admin_session=${rawToken}` } });
  assert.equal(firstTabSession.statusCode, 200);
  assert.equal(firstTabSession.json().data.admin.username, "owner.login");
  assert.equal(firstTabSession.json().data.csrfToken, response.json().data.csrfToken);
  assert.equal(secondTabSession.json().data.csrfToken, firstTabSession.json().data.csrfToken);
  assert.equal(await auth.verifyCsrf(rawToken, firstTabSession.json().data.csrfToken), true);
});

test("first tab can still logout with its CSRF token after a second tab loads its session", async (t) => {
  const { app } = await setup(t);
  const login = await app.inject({ method: "POST", url: "/api/admin/auth/login", headers: { origin }, payload: { username: "owner.login", password } });
  const cookie = (login.headers["set-cookie"] as string).split(";")[0];
  const csrf = login.json().data.csrfToken as string;
  const secondTab = await app.inject({ method: "GET", url: "/api/admin/auth/session", headers: { cookie } });
  assert.equal(secondTab.statusCode, 200);
  assert.equal(secondTab.json().data.csrfToken, csrf);
  const blocked = await app.inject({ method: "POST", url: "/api/admin/auth/logout", headers: { origin, cookie } });
  assert.equal(blocked.statusCode, 403);
  const logout = await app.inject({ method: "POST", url: "/api/admin/auth/logout", headers: { origin, cookie, "x-csrf-token": csrf } });
  assert.equal(logout.statusCode, 200);
  assert.match(logout.headers["set-cookie"] as string, /Max-Age=0/);
  const current = await app.inject({ method: "GET", url: "/api/admin/auth/session", headers: { cookie } });
  assert.equal(current.statusCode, 401);
});

test("administrator account endpoints are self-scoped, CSRF protected, persistent, and support reauthenticated password changes", async (t) => {
  const { app, repository } = await setup(t);
  const anonymous = await app.inject({ method: "GET", url: "/api/admin/account" });
  assert.equal(anonymous.statusCode, 401);

  const login = await app.inject({ method: "POST", url: "/api/admin/auth/login", headers: { origin }, payload: { username: "owner.login", password } });
  const cookie = (login.headers["set-cookie"] as string).split(";")[0];
  const csrf = login.json().data.csrfToken as string;
  const account = await app.inject({ method: "GET", url: "/api/admin/account", headers: { cookie } });
  assert.equal(account.statusCode, 200);
  assert.deepEqual(account.json().data, { id: "admin-1", username: "owner.login" });
  assert.equal(JSON.stringify(account.json()).includes(repository.account!.passwordHash), false);

  const noCsrf = await app.inject({ method: "PATCH", url: "/api/admin/account", headers: { origin, cookie }, payload: { username: "new.owner", currentPassword: password } });
  assert.equal(noCsrf.statusCode, 403);
  const triesOtherId = await app.inject({ method: "PATCH", url: "/api/admin/account", headers: { origin, cookie, "x-csrf-token": csrf }, payload: { adminId: "another-admin", username: "new.owner", currentPassword: password } });
  assert.equal(triesOtherId.statusCode, 400);
  const wrongCurrentPassword = await app.inject({ method: "PATCH", url: "/api/admin/account", headers: { origin, cookie, "x-csrf-token": csrf }, payload: { username: "new.owner", currentPassword: "incorrect" } });
  assert.equal(wrongCurrentPassword.statusCode, 401);
  const updated = await app.inject({ method: "PATCH", url: "/api/admin/account", headers: { origin, cookie, "x-csrf-token": csrf }, payload: { username: " New.Owner ", currentPassword: password } });
  assert.equal(updated.statusCode, 200);
  assert.deepEqual(updated.json().data, { id: "admin-1", username: "new.owner" });
  const refreshedSession = await app.inject({ method: "GET", url: "/api/admin/auth/session", headers: { cookie } });
  assert.equal(refreshedSession.json().data.admin.username, "new.owner");
  const otherSessionLogin = await app.inject({ method: "POST", url: "/api/admin/auth/login", headers: { origin }, payload: { username: "new.owner", password } });
  assert.equal(otherSessionLogin.statusCode, 200);
  const otherCookie = (otherSessionLogin.headers["set-cookie"] as string).split(";")[0];
  assert.equal(repository.sessions.size, 2);

  const newPassword = "Another!NewAdminPassword#2030";
  const mismatch = await app.inject({ method: "POST", url: "/api/admin/account/password", headers: { origin, cookie, "x-csrf-token": csrf }, payload: { currentPassword: password, newPassword, confirmPassword: "different" } });
  assert.equal(mismatch.statusCode, 400);
  const wrongPassword = await app.inject({ method: "POST", url: "/api/admin/account/password", headers: { origin, cookie, "x-csrf-token": csrf }, payload: { currentPassword: "incorrect", newPassword, confirmPassword: newPassword } });
  assert.equal(wrongPassword.statusCode, 401);
  const weakPassword = await app.inject({ method: "POST", url: "/api/admin/account/password", headers: { origin, cookie, "x-csrf-token": csrf }, payload: { currentPassword: password, newPassword: "weak", confirmPassword: "weak" } });
  assert.equal(weakPassword.statusCode, 400);
  const changed = await app.inject({ method: "POST", url: "/api/admin/account/password", headers: { origin, cookie, "x-csrf-token": csrf }, payload: { currentPassword: password, newPassword, confirmPassword: newPassword } });
  assert.equal(changed.statusCode, 200);
  assert.equal(repository.account!.passwordHash.includes(newPassword), false);
  assert.equal(repository.sessions.size, 1);
  const revokedSession = await app.inject({ method: "GET", url: "/api/admin/auth/session", headers: { cookie: otherCookie } });
  assert.equal(revokedSession.statusCode, 401);
  const oldLogin = await app.inject({ method: "POST", url: "/api/admin/auth/login", headers: { origin }, payload: { username: "new.owner", password } });
  assert.equal(oldLogin.statusCode, 401);
  const newLogin = await app.inject({ method: "POST", url: "/api/admin/auth/login", headers: { origin }, payload: { username: "new.owner", password: newPassword } });
  assert.equal(newLogin.statusCode, 200);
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

test("failed customer-identifier attempts do not consume the administrator's limit", async (t) => {
  const { app } = await setup(t);
  for (let attempt = 0; attempt < 8; attempt++) {
    const response = await app.inject({ method: "POST", url: "/api/admin/auth/login", headers: { origin }, payload: { username: "customer@example.test", password: "incorrect" } });
    assert.equal(response.statusCode, 401);
    assert.equal(response.json().error.code, "AUTH_FAILED");
  }
  const adminLogin = await app.inject({ method: "POST", url: "/api/admin/auth/login", headers: { origin }, payload: { username: "owner.login", password } });
  assert.equal(adminLogin.statusCode, 200);
});

test("login failures are rate limited by remote address and normalized username", async (t) => {
  const { app } = await setup(t);
  const usernameVariants = ["OWNER.LOGIN", " Owner.Login ", "owner.login", "owner.login", "owner.login", "owner.login", "owner.login", "owner.login"];
  for (const username of usernameVariants) {
    const response = await app.inject({ method: "POST", url: "/api/admin/auth/login", headers: { origin }, payload: { username, password: "incorrect" } });
    assert.equal(response.statusCode, 401);
    assert.equal(response.json().error.code, "AUTH_FAILED");
  }
  const limited = await app.inject({ method: "POST", url: "/api/admin/auth/login", headers: { origin }, payload: { username: "owner.login", password } });
  assert.equal(limited.statusCode, 429);
  assert.equal(JSON.stringify(limited.json()).includes(password), false);
});
