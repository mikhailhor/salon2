import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { BACKUP_KEYS, SUPPORTED_BACKUP_KEYS } from "../src/services/browserBackupPreviewService.ts";
import { BrowserBackupFieldCompletionService } from "../src/services/browserBackupFieldCompletionService.ts";
import { buildApp } from "../src/app.ts";
import { SalonService } from "../src/services/salonService.ts";

function makeBackup(overrides: Record<string, unknown> = {}) {
  const values: Record<string, unknown> = Object.fromEntries(SUPPORTED_BACKUP_KEYS.map((key) => [key, []]));
  values[BACKUP_KEYS.settings] = {};
  values[BACKUP_KEYS.cmsContent] = {};
  values[BACKUP_KEYS.cleanupMarker] = true;
  Object.assign(values, overrides);
  const localStorage = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, JSON.stringify(value)]));
  const exportedKeys = Object.keys(localStorage);
  const integrity = Object.fromEntries(exportedKeys.map((key) => {
    const raw = localStorage[key];
    return [key, { byteLength: Buffer.byteLength(raw), topLevelArrayCount: Array.isArray(JSON.parse(raw)) ? JSON.parse(raw).length : null, sha256: createHash("sha256").update(raw).digest("hex") }];
  }));
  const excludedKeys = [BACKUP_KEYS.auth, "salon-quality", "solene-cinematic"];
  return {
    format: "salon2-browser-data-backup", schemaVersion: 1,
    metadata: { application: "salon2", exportedAt: "2036-01-02T03:04:05.000Z", applicationVersion: null, commitId: null, readOnly: true },
    data: { localStorage },
    inventory: {
      localStorage: { supportedKeys: [...SUPPORTED_BACKUP_KEYS], exportedKeys, missingKeys: [], excludedKeys: excludedKeys.map((key) => ({ key, present: key === BACKUP_KEYS.auth, reason: "Synthetic test fixture." })), unresolvedKeys: [] },
      sessionStorage: { inspected: true, observedKeyNames: [], excludedValuesReason: "Not exported." },
      indexedDB: { status: "not-present", databaseNames: [], excludedDataReason: "Not opened." },
      otherBrowserSources: [{ source: "Cookies", status: "not-read", reason: "Not read." }, { source: "In-memory authentication state", status: "not-read", reason: "Not read." }, { source: "Cache Storage / service worker", status: "not-used-by-app-source-audit", reason: "No source use found." }],
    },
    counts: { supportedStorageKeys: SUPPORTED_BACKUP_KEYS.length, exportedStorageKeys: exportedKeys.length, missingStorageKeys: 0, excludedStorageKeys: excludedKeys.length, unresolvedStorageKeys: 0 },
    integrity, warnings: [],
  };
}

function mockPrisma(rows: Record<string, any[]>, options: { failField?: string } = {}) {
  const logs: any[] = [];
  const delegate = (name: string) => ({
    findMany: async ({ where }: any = {}) => (rows[name] ?? []).filter((row) => !where?.id?.in || where.id.in.includes(row.id)).filter((row) => !where?.OR || where.OR.some((condition: any) => condition.id?.in?.includes(row.id) || condition.key?.in?.includes(row.key))),
    findUnique: async () => (rows[name] ?? [])[0] ?? null,
    updateMany: async ({ where, data }: any) => {
      if (options.failField === Object.keys(data)[0]) return { count: 0 };
      const row = (rows[name] ?? []).find((item) => item.id === where.id && item[Object.keys(data)[0]] === where[Object.keys(data)[0]]);
      if (!row) return { count: 0 };
      Object.assign(row, data); return { count: 1 };
    },
    create: async ({ data }: any) => { logs.push(data); return data; },
  });
  const makeTx = () => ({
    serviceCategory: delegate("serviceCategory"), specialist: delegate("specialist"), customerProfile: delegate("customerProfile"),
    lookbookEntry: delegate("lookbookEntry"), cmsSection: delegate("cmsSection"), cmsHero: delegate("cmsHero"),
    siteConfiguration: delegate("siteConfiguration"), activityLog: { create: async ({ data }: any) => { logs.push(data); return data; } },
  });
  const prisma: any = {
    ...makeTx(),
    $transaction: async (callback: (tx: any) => Promise<any>) => {
      const snapshot = structuredClone(rows); const logsLength = logs.length;
      try { return await callback(makeTx()); }
      catch (error) { for (const key of Object.keys(rows)) rows[key] = snapshot[key]; logs.length = logsLength; throw error; }
    },
  };
  return { prisma, logs };
}

const emptyRows = () => ({ serviceCategory: [], specialist: [], customerProfile: [], lookbookEntry: [], cmsSection: [], cmsHero: [], siteConfiguration: [] });

function authStub() {
  return {
    authenticate: async (token?: string) => token === "completion-session-token-123" ? { id: "manager-1", username: "manager" } : null,
    verifyCsrf: async (token?: string, csrf?: string) => token === "completion-session-token-123" && csrf === "completion-csrf",
  };
}

test("dry-run classifies supported, conflicting, sensitive, and unsupported values without returning source values", async () => {
  const rows = emptyRows();
  rows.serviceCategory.push({ id: "category-1", nameFa: null, nameEn: "Already set", descriptionFa: null, descriptionEn: null });
  rows.customerProfile.push({ id: "customer-1" });
  const { prisma } = mockPrisma(rows);
  const service = new BrowserBackupFieldCompletionService(prisma);
  const backup = makeBackup({
    [BACKUP_KEYS.categories]: [{ id: "category-1", nameFa: "Private source text", nameEn: "Already set", descriptionFa: "https://external.invalid/do-not-fetch", slug: "private-slug" }],
    [BACKUP_KEYS.customers]: [{ id: "customer-1", name: "Private customer", phone: "5550100", email: "private@example.test", password: "legacy-secret", role: "admin" }],
  });
  const plan = await service.createPlan(backup, "manager-1");
  assert.equal(plan.candidateFieldCount, 1);
  assert.ok(plan.statusCounts["source-has-value-db-empty"] >= 1);
  assert.ok(plan.statusCounts["both-have-same-value"] >= 1);
  assert.ok(plan.statusCounts["sensitive-field-excluded"] >= 4);
  assert.ok(plan.details.some((item) => item.status === "unsupported-or-ambiguous" && item.reasonCode === "source-value-failed-field-validation"), "URL-bearing text is excluded from automatic completion and never fetched");
  assert.equal(plan.details.some((item) => item.status === "unsupported-or-ambiguous" && item.reasonCode === "database-value-preserved-no-overwrite"), false);
  assert.equal(JSON.stringify(plan).includes("Private source text"), false);
  assert.equal(JSON.stringify(plan).includes("Private customer"), false);
  assert.equal(JSON.stringify(plan).includes("legacy-secret"), false);
  assert.equal(plan.existingValuesOverwritten, false);
  assert.equal(plan.noRecordsCreated, true);
  assert.equal(plan.noRecordsDeleted, true);
});

test("commit updates only still-empty fields, records redacted audit detail, and is idempotent", async () => {
  const rows = emptyRows();
  rows.serviceCategory.push({ id: "category-1", nameFa: null, nameEn: "Existing text", descriptionFa: null, descriptionEn: null });
  const { prisma, logs } = mockPrisma(rows);
  const service = new BrowserBackupFieldCompletionService(prisma);
  const backup = makeBackup({ [BACKUP_KEYS.categories]: [{ id: "category-1", nameFa: "Approved non-sensitive label", nameEn: "Existing text" }] });
  const plan = await service.createPlan(backup, "manager-1");
  const confirmation = plan.managerConfirmation!;
  const [first, concurrentRetry] = await Promise.all([
    service.commit(backup, "manager-1", plan.planToken, confirmation),
    service.commit(backup, "manager-1", plan.planToken, confirmation),
  ]);
  const laterRetry = await service.commit(backup, "manager-1", plan.planToken, confirmation);
  assert.equal(first.updated, 1);
  assert.deepEqual(concurrentRetry, first);
  assert.deepEqual(laterRetry, first);
  assert.equal(rows.serviceCategory[0].nameFa, "Approved non-sensitive label");
  assert.equal(rows.serviceCategory[0].nameEn, "Existing text");
  assert.equal(logs.length, 1);
  assert.equal(logs[0].action, "browser-backup-field-completion");
  assert.equal(logs[0].detail.includes("Approved non-sensitive label"), false);
  assert.equal(logs[0].detail.includes('"before"'), false);
});

test("stale candidate rolls back the complete transaction and requires an explicit confirmation", async () => {
  const rows = emptyRows();
  rows.serviceCategory.push({ id: "category-1", nameFa: null, nameEn: null, descriptionFa: null, descriptionEn: null });
  const { prisma, logs } = mockPrisma(rows, { failField: "nameEn" });
  const service = new BrowserBackupFieldCompletionService(prisma);
  const backup = makeBackup({ [BACKUP_KEYS.categories]: [{ id: "category-1", nameFa: "First planned value", nameEn: "Second planned value" }] });
  const plan = await service.createPlan(backup, "manager-1");
  await assert.rejects(service.commit(backup, "manager-1", plan.planToken, ""), /Explicit manager confirmation/);
  await assert.rejects(service.commit(backup, "manager-1", plan.planToken, plan.managerConfirmation!), /no longer empty/);
  assert.equal(rows.serviceCategory[0].nameFa, null, "first update must be rolled back when a later candidate is stale");
  assert.equal(rows.serviceCategory[0].nameEn, null);
  assert.equal(logs.length, 0, "audit rows roll back with the field updates");
});

test("admin endpoints require session, origin and CSRF and return a plan without sensitive values", async () => {
  const rows = emptyRows();
  rows.serviceCategory.push({ id: "category-1", nameFa: null, nameEn: null, descriptionFa: null, descriptionEn: null });
  const { prisma } = mockPrisma(rows);
  const service = new BrowserBackupFieldCompletionService(prisma);
  const app = buildApp(new SalonService({} as never), { adminAuth: authStub() as never, allowedAdminOrigins: ["https://admin.synthetic.test"], browserBackupFieldCompletion: service, logger: false });
  await app.ready();
  const backup = makeBackup({ [BACKUP_KEYS.categories]: [{ id: "category-1", nameFa: "Private plan source" }] });
  const headers = { origin: "https://admin.synthetic.test", cookie: "linda_admin_session=completion-session-token-123", "x-csrf-token": "completion-csrf", "content-type": "application/json" };
  try {
    const anonymous = await app.inject({ method: "POST", url: "/api/admin/field-completion/plan", headers: { origin: headers.origin, "content-type": "application/json" }, payload: JSON.stringify({ backup }) });
    assert.equal(anonymous.statusCode, 401);
    const noCsrf = await app.inject({ method: "POST", url: "/api/admin/field-completion/plan", headers: { origin: headers.origin, cookie: headers.cookie, "content-type": "application/json" }, payload: JSON.stringify({ backup }) });
    assert.equal(noCsrf.statusCode, 403);
    const response = await app.inject({ method: "POST", url: "/api/admin/field-completion/plan", headers, payload: JSON.stringify({ backup }) });
    assert.equal(response.statusCode, 200);
    assert.equal(response.headers["cache-control"], "no-store");
    assert.equal(response.body.includes("Private plan source"), false);
    assert.equal(response.json().data.candidateFieldCount, 1);
  } finally { await app.close(); }
});
