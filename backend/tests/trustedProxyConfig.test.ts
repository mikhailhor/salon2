import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test, { type TestContext } from "node:test";
import { buildApp } from "../src/app.js";
import { AdminAuthService, type AdminAuthRepository } from "../src/services/adminAuthService.js";
import { CustomerAuthService } from "../src/services/customerAuthService.js";
import { SalonService } from "../src/services/salonService.js";
import { parseTrustedProxyCidrs, validateTrustedProxyCidrs } from "../src/trustedProxyConfig.js";

function clientIpApp(trustedProxyCidrs?: readonly string[]) {
  const app = buildApp({} as SalonService, { trustedProxyCidrs });
  app.get("/test/client-ip", async (request) => ({ ip: request.ip }));
  return app;
}

test("direct requests cannot spoof their source IP with X-Forwarded-For", async (t: TestContext) => {
  const app = clientIpApp();
  t.after(() => app.close());

  const response = await app.inject({
    method: "GET",
    url: "/test/client-ip",
    remoteAddress: "198.51.100.10",
    headers: { "x-forwarded-for": "203.0.113.99" },
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.json().ip, "198.51.100.10");
});

test("an explicitly trusted proxy resolves the forwarded client IP", async (t: TestContext) => {
  const app = clientIpApp(["192.0.2.0/24"]);
  t.after(() => app.close());

  const response = await app.inject({
    method: "GET",
    url: "/test/client-ip",
    remoteAddress: "192.0.2.10",
    headers: { "x-forwarded-for": "198.51.100.25" },
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.json().ip, "198.51.100.25");
});

test("a request from an untrusted proxy does not gain forwarded-IP trust", async (t: TestContext) => {
  const app = clientIpApp(["192.0.2.0/24"]);
  t.after(() => app.close());

  const response = await app.inject({
    method: "GET",
    url: "/test/client-ip",
    remoteAddress: "192.0.3.10",
    headers: { "x-forwarded-for": "198.51.100.25" },
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.json().ip, "192.0.3.10");
});

test("an empty or omitted configuration preserves Fastify's no-trusted-proxy default", async (t: TestContext) => {
  assert.deepEqual(parseTrustedProxyCidrs(undefined), []);
  assert.deepEqual(parseTrustedProxyCidrs("  "), []);
  const app = clientIpApp(parseTrustedProxyCidrs(""));
  t.after(() => app.close());

  const response = await app.inject({
    method: "GET",
    url: "/test/client-ip",
    remoteAddress: "198.51.100.10",
    headers: { "x-forwarded-for": "203.0.113.99" },
  });

  assert.equal(response.json().ip, "198.51.100.10");
});

test("comma-separated configuration accepts only explicit IPv4/IPv6 addresses and CIDR ranges", () => {
  assert.deepEqual(parseTrustedProxyCidrs("192.0.2.10, 2001:db8::/32"), ["192.0.2.10", "2001:db8::/32"]);
});

test("invalid proxy configuration fails clearly without echoing the configured value", () => {
  const invalid = "198.51.100.7/129";
  assert.throws(() => parseTrustedProxyCidrs(invalid), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.match(error.message, /TRUSTED_PROXY_CIDRS/);
    assert.doesNotMatch(error.message, new RegExp(invalid.replaceAll("/", "\\/")));
    return true;
  });
  assert.throws(() => validateTrustedProxyCidrs(["loopback"]), /TRUSTED_PROXY_CIDRS/);
  assert.throws(() => validateTrustedProxyCidrs(["192.0.2.1", ""]), /TRUSTED_PROXY_CIDRS/);
  assert.throws(() => buildApp({} as SalonService, { trustedProxyCidrs: [invalid] }), /TRUSTED_PROXY_CIDRS/);

  const startup = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", "await import('./src/server.ts')"], {
    cwd: process.cwd(),
    env: { PATH: process.env.PATH ?? "", TRUSTED_PROXY_CIDRS: "not-an-ip", DATABASE_URL: "" },
    encoding: "utf8",
  });
  const diagnostics = `${startup.stdout}${startup.stderr}`;
  assert.notEqual(startup.status, 0);
  assert.match(diagnostics, /TRUSTED_PROXY_CIDRS/);
  assert.doesNotMatch(diagnostics, /not-an-ip/);
  assert.doesNotMatch(diagnostics, /DATABASE_URL must be configured/);
});

test("admin login and customer registration limiters receive the resolved client IP", async (t: TestContext) => {
  const invalidHashRepository = {
    findAdminByUsername: async (username: string) => ({ id: "admin-1", username, passwordHash: "invalid-hash-format" }),
  } as unknown as AdminAuthRepository;
  const adminAuth = new AdminAuthService(invalidHashRepository);
  const customerAuth = new CustomerAuthService({} as never);
  const origin = "https://salon.example.test";
  const app = buildApp({} as SalonService, {
    adminAuth,
    customerAuth,
    persistentData: {} as never,
    allowedAdminOrigins: [origin],
    allowedCustomerOrigins: [origin],
    trustedProxyCidrs: ["192.0.2.10"],
  });
  t.after(() => app.close());

  const adminLogin = (forwardedFor: string) => app.inject({
    method: "POST",
    url: "/api/admin/auth/login",
    remoteAddress: "192.0.2.10",
    headers: { origin, "x-forwarded-for": forwardedFor },
    payload: { username: "owner", password: "incorrect" },
  });
  for (let attempt = 0; attempt < 8; attempt++) assert.equal((await adminLogin("198.51.100.31")).statusCode, 401);
  assert.equal((await adminLogin("198.51.100.31")).statusCode, 429);
  assert.equal((await adminLogin("198.51.100.32")).statusCode, 401, "a different resolved client address has an independent bucket");

  const customerRegistration = (forwardedFor: string) => app.inject({
    method: "POST",
    url: "/api/customer/auth/register",
    remoteAddress: "192.0.2.10",
    headers: { origin, "x-forwarded-for": forwardedFor },
    payload: { fullName: "  ", phone: "123456", password: "abcdefghijkl" },
  });
  for (let attempt = 0; attempt < 8; attempt++) assert.equal((await customerRegistration("198.51.100.41")).statusCode, 400);
  assert.equal((await customerRegistration("198.51.100.41")).statusCode, 429);
  const separateClient = await customerRegistration("198.51.100.42");
  assert.equal(separateClient.statusCode, 400);
  assert.equal(separateClient.json().error.code, "INVALID_CUSTOMER_NAME");
});
