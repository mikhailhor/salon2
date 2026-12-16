import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import { buildApp } from "../src/app.js";
import { createPrismaClient } from "../src/db.js";
import { PrismaAdminAuthRepository } from "../src/repositories/prismaAdminAuthRepository.js";
import type { PrismaClientLike } from "../src/repositories/prismaTypes.js";
import { hashSecret, AdminAuthService } from "../src/services/adminAuthService.js";
import { SalonService } from "../src/services/salonService.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const origin = "https://ci.salon.invalid";
const fixtureIds = {
  root: "ci-preserve-root",
  service: "ci-preserve-service",
  specialist: "ci-preserve-specialist",
  booking: "ci-preserve-booking",
};

async function removePreservationFixture(prisma: PrismaClientLike) {
  await prisma.booking.deleteMany({ where: { id: fixtureIds.booking } });
  await prisma.specialist.deleteMany({ where: { id: fixtureIds.specialist } });
  await prisma.serviceCategory.deleteMany({ where: { id: fixtureIds.service } });
  await prisma.serviceCategory.deleteMany({ where: { id: fixtureIds.root } });
  await prisma.salonSettings.deleteMany({ where: { id: "salon" } });
  await prisma.holiday.deleteMany({ where: { date: new Date("2035-01-09T00:00:00.000Z") } });
}

test("PostgreSQL Prisma admin repository persists bootstrap/session lifecycle and stable multi-tab CSRF", { skip: !testDatabaseUrl }, async (t) => {
  const prisma = await createPrismaClient(testDatabaseUrl!) as PrismaClientLike;
  const repository = new PrismaAdminAuthRepository(prisma);
  let now = new Date();
  const auth = new AdminAuthService(repository, () => now);
  let app: ReturnType<typeof buildApp> | undefined;
  const username = `ci-${randomUUID()}`;
  const password = `Ci-${randomBytes(24).toString("hex")}!`;

  t.after(async () => {
    await app?.close();
    await prisma.adminAccount.deleteMany({ where: { username } });
    await prisma.$disconnect();
  });

  assert.equal(await auth.bootstrap(username, password), true);
  const account = await repository.findAdminByUsername(username);
  assert.ok(account);
  const firstPasswordHash = account.passwordHash;
  assert.notEqual(firstPasswordHash, password);
  assert.equal(await auth.bootstrap(username, "another-test-password-is-never-used"), false);
  assert.equal((await repository.findAdminByUsername(username))?.passwordHash, firstPasswordHash);

  app = buildApp(new SalonService({} as never), {
    adminAuth: auth,
    allowedAdminOrigins: [origin],
    production: true,
  });
  const login = await app.inject({
    method: "POST",
    url: "/api/admin/auth/login",
    headers: { origin },
    payload: { username, password },
  });
  assert.equal(login.statusCode, 200);
  const setCookie = login.headers["set-cookie"] as string;
  const rawToken = setCookie.match(/linda_admin_session=([^;]+)/)?.[1];
  assert.ok(rawToken);
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /Secure/);
  const cookie = `linda_admin_session=${rawToken}`;
  const sessionHash = hashSecret(rawToken);

  const storedSession = await repository.findSessionByTokenHash(sessionHash);
  assert.ok(storedSession);
  assert.equal(storedSession.admin.id, account.id);
  assert.equal(storedSession.tokenHash, sessionHash);
  assert.equal("csrfHash" in storedSession, false);
  assert.equal(JSON.stringify(storedSession).includes(rawToken), false);
  const persistedCsrfColumn = await prisma.$queryRaw`
    SELECT column_name::text AS column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'AdminSession' AND column_name ILIKE '%csrf%'
  ` as Array<{ column_name: string }>;
  assert.deepEqual(persistedCsrfColumn, []);

  const firstTab = await app.inject({ method: "GET", url: "/api/admin/auth/session", headers: { cookie } });
  const secondTab = await app.inject({ method: "GET", url: "/api/admin/auth/session", headers: { cookie } });
  assert.equal(firstTab.statusCode, 200);
  assert.equal(secondTab.statusCode, 200);
  const firstCsrf = firstTab.json().data.csrfToken as string;
  assert.equal(firstCsrf, login.json().data.csrfToken);
  assert.equal(secondTab.json().data.csrfToken, firstCsrf);
  assert.equal(await auth.verifyCsrf(rawToken, firstCsrf), true);

  // The first browser tab retains its CSRF value after the second tab checks session.
  const logout = await app.inject({
    method: "POST",
    url: "/api/admin/auth/logout",
    headers: { origin, cookie, "x-csrf-token": firstCsrf },
  });
  assert.equal(logout.statusCode, 200);
  assert.equal(await repository.findSessionByTokenHash(sessionHash), null);
  assert.equal((await app.inject({ method: "GET", url: "/api/admin/auth/session", headers: { cookie } })).statusCode, 401);

  const expiring = await auth.login(username, password, "127.0.0.1");
  assert.ok(expiring);
  const expiringHash = hashSecret(expiring.rawToken);
  assert.ok(await repository.findSessionByTokenHash(expiringHash));
  now = new Date(now.getTime() + 8 * 60 * 60 * 1000 + 1);
  assert.equal((await app.inject({
    method: "GET",
    url: "/api/admin/auth/session",
    headers: { cookie: `linda_admin_session=${expiring.rawToken}` },
  })).statusCode, 401);
  assert.equal(await repository.findSessionByTokenHash(expiringHash), null);
});

test("PostgreSQL persists authenticated administrator profile/password changes and revokes only other sessions", { skip: !testDatabaseUrl }, async (t) => {
  const prisma = await createPrismaClient(testDatabaseUrl!) as PrismaClientLike;
  const repository = new PrismaAdminAuthRepository(prisma);
  const auth = new AdminAuthService(repository);
  let app: ReturnType<typeof buildApp> | undefined;
  const suffix = randomUUID();
  const initialUsername = `ci-profile-${suffix}`;
  const updatedUsername = `ci-account-${suffix}`;
  const oldPassword = `Ci-${randomBytes(24).toString("hex")}!`;
  const newPassword = `Changed-${randomBytes(24).toString("hex")}!`;
  let adminId: string | undefined;

  t.after(async () => {
    await app?.close();
    if (adminId) await prisma.adminAccount.deleteMany({ where: { id: adminId } });
    await prisma.$disconnect();
  });

  assert.equal(await auth.bootstrap(initialUsername, oldPassword), true);
  const account = await repository.findAdminByUsername(initialUsername);
  assert.ok(account);
  adminId = account.id;
  const originalPasswordHash = account.passwordHash;

  app = buildApp(new SalonService({} as never), {
    adminAuth: auth,
    allowedAdminOrigins: [origin],
    production: true,
  });

  const firstLogin = await app.inject({
    method: "POST", url: "/api/admin/auth/login", headers: { origin },
    payload: { username: initialUsername, password: oldPassword },
  });
  assert.equal(firstLogin.statusCode, 200);
  const firstCookie = (firstLogin.headers["set-cookie"] as string).split(";")[0];
  const firstToken = firstCookie.match(/linda_admin_session=([^;]+)/)?.[1];
  assert.ok(firstToken);
  const firstCsrf = firstLogin.json().data.csrfToken as string;

  const otherLogin = await app.inject({
    method: "POST", url: "/api/admin/auth/login", headers: { origin },
    payload: { username: initialUsername, password: oldPassword },
  });
  assert.equal(otherLogin.statusCode, 200);
  const otherCookie = (otherLogin.headers["set-cookie"] as string).split(";")[0];
  const otherToken = otherCookie.match(/linda_admin_session=([^;]+)/)?.[1];
  assert.ok(otherToken);
  const otherTokenHash = hashSecret(otherToken);
  const sessionsBefore = await prisma.adminSession.findMany({ where: { adminId }, select: { tokenHash: true } });
  assert.equal(sessionsBefore.length, 2);

  const accountResponse = await app.inject({ method: "GET", url: "/api/admin/account", headers: { cookie: firstCookie } });
  assert.equal(accountResponse.statusCode, 200);
  assert.deepEqual(accountResponse.json().data, { id: adminId, username: initialUsername });
  assert.equal(JSON.stringify(accountResponse.json()).includes(originalPasswordHash), false);

  const renamed = await app.inject({
    method: "PATCH", url: "/api/admin/account", headers: { origin, cookie: firstCookie, "x-csrf-token": firstCsrf },
    payload: { username: updatedUsername, currentPassword: oldPassword },
  });
  assert.equal(renamed.statusCode, 200);
  assert.deepEqual(renamed.json().data, { id: adminId, username: updatedUsername });
  const persistedAfterRename = await prisma.adminAccount.findUnique({ where: { id: adminId }, select: { id: true, username: true, passwordHash: true } });
  assert.ok(persistedAfterRename);
  assert.equal(persistedAfterRename.username, updatedUsername);
  assert.equal(persistedAfterRename.passwordHash, originalPasswordHash);
  assert.equal(await repository.findAdminByUsername(initialUsername), null);
  assert.equal((await app.inject({ method: "GET", url: "/api/admin/account", headers: { cookie: firstCookie } })).json().data.username, updatedUsername);

  const changedPassword = await app.inject({
    method: "POST", url: "/api/admin/account/password", headers: { origin, cookie: firstCookie, "x-csrf-token": firstCsrf },
    payload: { currentPassword: oldPassword, newPassword, confirmPassword: newPassword },
  });
  assert.equal(changedPassword.statusCode, 200);
  const persistedAfterPasswordChange = await prisma.adminAccount.findUnique({ where: { id: adminId }, select: { id: true, username: true, passwordHash: true } });
  assert.ok(persistedAfterPasswordChange);
  assert.equal(persistedAfterPasswordChange.username, updatedUsername);
  assert.notEqual(persistedAfterPasswordChange.passwordHash, originalPasswordHash);
  assert.equal(persistedAfterPasswordChange.passwordHash.includes(oldPassword), false);
  assert.equal(persistedAfterPasswordChange.passwordHash.includes(newPassword), false);

  const currentSession = await prisma.adminSession.findUnique({ where: { tokenHash: hashSecret(firstToken) } });
  assert.ok(currentSession, "the session that performed the password change remains active");
  const remainingSessions = await prisma.adminSession.findMany({ where: { adminId }, select: { tokenHash: true } });
  assert.deepEqual(remainingSessions.map((session) => session.tokenHash), [hashSecret(firstToken)]);
  assert.equal(await prisma.adminSession.findUnique({ where: { tokenHash: otherTokenHash } }), null);
  assert.equal((await app.inject({ method: "GET", url: "/api/admin/auth/session", headers: { cookie: firstCookie } })).statusCode, 200);
  assert.equal((await app.inject({ method: "GET", url: "/api/admin/auth/session", headers: { cookie: otherCookie } })).statusCode, 401);

  assert.equal(await auth.login(updatedUsername, oldPassword, "ci-profile-check"), null);
  const validNewPasswordLogin = await auth.login(updatedUsername, newPassword, "ci-profile-check");
  assert.ok(validNewPasswordLogin, "the new password authenticates against the persisted PostgreSQL hash");
  assert.equal(validNewPasswordLogin.auth.admin.id, adminId);
  assert.equal(validNewPasswordLogin.auth.admin.username, updatedUsername);
});

test("PostgreSQL additive migrations preserve existing business fixtures and add only documented auth/payment tables", { skip: !testDatabaseUrl }, async (t) => {
  const prisma = await createPrismaClient(testDatabaseUrl!) as PrismaClientLike;
  t.after(async () => {
    await removePreservationFixture(prisma);
    await prisma.$disconnect();
  });

  const additiveSql = await readFile(new URL("../prisma/migrations/20261213000000_admin_auth/migration.sql", import.meta.url), "utf8");
  const createdTables = [...additiveSql.matchAll(/CREATE TABLE \"([^\"]+)\"/g)].map((match) => match[1]).sort();
  const indexedTables = [...additiveSql.matchAll(/CREATE INDEX \"[^\"]+\" ON \"([^\"]+)\"/g)].map((match) => match[1]);
  const referencedTables = [...additiveSql.matchAll(/REFERENCES \"([^\"]+)\"/g)].map((match) => match[1]);
  assert.deepEqual(createdTables, ["AdminAccount", "AdminSession"]);
  assert.deepEqual(indexedTables, ["AdminSession", "AdminSession"]);
  assert.deepEqual(referencedTables, ["AdminAccount"]);
  assert.doesNotMatch(additiveSql, /^\s*(?:ALTER TABLE|DROP TABLE|TRUNCATE(?: TABLE)?|UPDATE\s+|DELETE\s+FROM)\b/im);

  const browserImportSql = await readFile(new URL("../prisma/migrations/20261216000000_browser_data_import/migration.sql", import.meta.url), "utf8");
  assert.match(browserImportSql, /CREATE TABLE \"BrowserDataImport\"/);
  assert.match(browserImportSql, /CREATE TABLE \"LegacyService\"/);
  assert.match(browserImportSql, /REFERENCES \"ServiceCategory\"\(\"id\"\)/);
  assert.match(browserImportSql, /ADD COLUMN \"legacyUsedIn\" JSONB/);
  assert.match(browserImportSql, /ADD COLUMN \"legacyActorId\" TEXT/);
  assert.doesNotMatch(browserImportSql, /^\s*(?:DROP TABLE|TRUNCATE(?: TABLE)?|DELETE\s+FROM|UPDATE\s+)/im);

  const mediaVisibilitySql = await readFile(new URL("../prisma/migrations/20261215000000_media_publicity_history/migration.sql", import.meta.url), "utf8");
  assert.match(mediaVisibilitySql, /ADD COLUMN \"everPublic\" BOOLEAN NOT NULL DEFAULT false/);
  assert.match(mediaVisibilitySql, /SET \"everPublic\" = true\s+WHERE \"isPublic\" = true/);
  assert.doesNotMatch(mediaVisibilitySql, /^\s*(?:DROP TABLE|TRUNCATE(?: TABLE)?|DELETE\s+FROM)\b/im);

  const contentSql = await readFile(new URL("../prisma/migrations/20261214000000_customer_content_data/migration.sql", import.meta.url), "utf8");
  const contentTables = [...contentSql.matchAll(/CREATE TABLE \"([^\"]+)\"/g)].map((match) => match[1]).sort();
  assert.deepEqual(contentTables, [
    "ActivityLog", "CmsHero", "CmsSection", "CustomerCredential", "CustomerNotification", "CustomerPreference",
    "CustomerProfile", "CustomerServiceHistory", "CustomerSession", "LookbookEntry", "MediaAsset", "MediaUsage",
    "SiteConfiguration", "SitePhone", "SiteSocialLink",
  ]);
  assert.match(contentSql, /ALTER TABLE \"Booking\" ADD COLUMN \"customerProfileId\" TEXT/);
  assert.doesNotMatch(contentSql, /^\s*(?:DROP TABLE|TRUNCATE(?: TABLE)?|UPDATE\s+|DELETE\s+FROM)\b/im);
  const lookbookMediaSql = await readFile(new URL("../prisma/migrations/20261217000000_lookbook_video_media/migration.sql", import.meta.url), "utf8");
  assert.match(lookbookMediaSql, /ADD COLUMN \"videoMediaId\" TEXT/);
  assert.match(lookbookMediaSql, /FOREIGN KEY \(\"videoMediaId\"\) REFERENCES \"MediaAsset\"\(\"id\"\) ON DELETE RESTRICT/);
  assert.doesNotMatch(lookbookMediaSql, /^\s*(?:DROP TABLE|TRUNCATE(?: TABLE)?|UPDATE\s+|DELETE\s+FROM)\b/im);

  const phase2MediaSql = await readFile(new URL("../prisma/migrations/20261218000000_phase2_media_recovery/migration.sql", import.meta.url), "utf8");
  assert.deepEqual([...phase2MediaSql.matchAll(/CREATE TABLE \"([^\"]+)\"/g)].map((match) => match[1]).sort(), ["MediaRecoveryImport", "QuarantinedMediaAsset"]);
  assert.match(phase2MediaSql, /CREATE TYPE \"QuarantinedMediaVisibilityStatus\" AS ENUM \('unknown'\)/);
  assert.match(phase2MediaSql, /CREATE TYPE \"QuarantinedMediaBytesStatus\" AS ENUM \('stored', 'unavailable', 'overLimit'\)/);
  assert.doesNotMatch(phase2MediaSql, /^\s*(?:ALTER TABLE|DROP TABLE|TRUNCATE(?: TABLE)?|UPDATE\s+|DELETE\s+FROM)\b/im);

  const paymentSql = await readFile(new URL("../prisma/migrations/20261219000000_manual_card_payments/migration.sql", import.meta.url), "utf8");
  assert.deepEqual([...paymentSql.matchAll(/CREATE TABLE \"([^\"]+)\"/g)].map((match) => match[1]).sort(), ["PaymentCardSettings", "PaymentSubmission"]);
  assert.match(paymentSql, /REFERENCES \"Booking\"\(\"id\"\) ON DELETE RESTRICT/);
  assert.match(paymentSql, /REFERENCES \"CustomerProfile\"\(\"id\"\) ON DELETE RESTRICT/);
  assert.doesNotMatch(paymentSql, /^\s*(?:DROP TABLE|TRUNCATE(?: TABLE)?|UPDATE\s+|DELETE\s+FROM)\b/im);
  const guestPaymentSql = await readFile(new URL("../prisma/migrations/20261220000000_guest_manual_card_payment_access/migration.sql", import.meta.url), "utf8");
  assert.match(guestPaymentSql, /CREATE TABLE "GuestPaymentAccess"/);
  assert.match(guestPaymentSql, /ALTER COLUMN "customerProfileId" DROP NOT NULL/);
  assert.match(guestPaymentSql, /CHECK \(\("customerProfileId" IS NOT NULL\) <> \("guestPaymentAccessId" IS NOT NULL\)\)/);
  assert.match(guestPaymentSql, /REFERENCES "GuestPaymentAccess"\("id"\) ON DELETE RESTRICT/);
  assert.doesNotMatch(guestPaymentSql, /^\s*(?:DROP TABLE|TRUNCATE(?: TABLE)?|UPDATE\s+|DELETE\s+FROM)\b/im);

  const initialTables = await prisma.$queryRaw`
    SELECT table_name::text AS table_name FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations'
    ORDER BY table_name
  ` as Array<{ table_name: string }>;
  assert.deepEqual(initialTables.map((row) => row.table_name), [
    "ActivityLog", "AdminAccount", "AdminSession", "Booking", "BrowserDataImport", "CmsHero", "CmsSection", "CustomerCredential",
    "CustomerNotification", "CustomerPreference", "CustomerProfile", "CustomerServiceHistory", "CustomerSession", "GuestPaymentAccess",
    "Holiday", "LegacyService", "LookbookEntry", "MediaAsset", "MediaRecoveryImport", "MediaUsage", "PaymentCardSettings", "PaymentSubmission", "QuarantinedMediaAsset", "SalonSettings", "ServiceCategory",
    "SiteConfiguration", "SitePhone", "SiteSocialLink", "Specialist", "SpecialistCategory", "SpecialistDayOff",
    "WorkingBreak", "WorkingHour",
  ]);

  const root = await prisma.serviceCategory.findUnique({ where: { id: fixtureIds.root } });
  const service = await prisma.serviceCategory.findUnique({ where: { id: fixtureIds.service } });
  const specialist = await prisma.specialist.findUnique({ where: { id: fixtureIds.specialist } });
  const links = await prisma.specialistCategory.findMany({ where: { specialistId: fixtureIds.specialist } });
  const hours = await prisma.workingHour.findMany({ where: { specialistId: fixtureIds.specialist }, include: { breaks: true } });
  const daysOff = await prisma.specialistDayOff.findMany({ where: { specialistId: fixtureIds.specialist } });
  const settings = await prisma.salonSettings.findUnique({ where: { id: "salon" } });
  const holiday = await prisma.holiday.findUnique({ where: { date: new Date("2035-01-09T00:00:00.000Z") } });
  const booking = await prisma.booking.findUnique({ where: { id: fixtureIds.booking } });

  assert.deepEqual(root && { id: root.id, nameFa: root.nameFa, image: root.image, parentId: root.parentId, sortOrder: root.sortOrder }, {
    id: fixtureIds.root, nameFa: "CI preserve root", image: "/ci/root.jpg", parentId: null, sortOrder: 17,
  });
  assert.deepEqual(service && {
    id: service.id, nameFa: service.nameFa, descriptionFa: service.descriptionFa, image: service.image,
    parentId: service.parentId, sortOrder: service.sortOrder, priceToman: service.priceToman,
    priceMaxToman: service.priceMaxToman, durationMinutes: service.durationMinutes,
    depositEnabled: service.depositEnabled, depositType: service.depositType, depositValue: service.depositValue,
  }, {
    id: fixtureIds.service, nameFa: "CI preserve service", descriptionFa: "migration fixture",
    image: "/ci/service.jpg", parentId: fixtureIds.root, sortOrder: 29, priceToman: 345_000,
    priceMaxToman: 400_000, durationMinutes: 90, depositEnabled: true, depositType: "percent", depositValue: 15,
  });
  assert.deepEqual(specialist && {
    id: specialist.id, name: specialist.name, role: specialist.role, bio: specialist.bio,
    image: specialist.image, isActive: specialist.isActive, capacityPerSlot: specialist.capacityPerSlot,
  }, {
    id: fixtureIds.specialist, name: "CI preserve specialist", role: "stylist", bio: "migration fixture",
    image: "/ci/specialist.jpg", isActive: true, capacityPerSlot: 2,
  });
  assert.deepEqual(links.map((link) => link.categoryId), [fixtureIds.root]);
  assert.equal(hours.length, 1);
  assert.deepEqual({ dayOfWeek: hours[0].dayOfWeek, isWorking: hours[0].isWorking, startMinute: hours[0].startMinute, endMinute: hours[0].endMinute }, {
    dayOfWeek: 0, isWorking: true, startMinute: 540, endMinute: 1140,
  });
  assert.deepEqual(hours[0].breaks.map((item: { startMinute: number; endMinute: number }) => ({ startMinute: item.startMinute, endMinute: item.endMinute })), [{ startMinute: 780, endMinute: 810 }]);
  assert.equal(daysOff.length, 1);
  assert.equal(new Date(daysOff[0].date).toISOString().slice(0, 10), "2035-01-08");
  assert.deepEqual(settings && {
    id: settings.id, depositGlobalEnabled: settings.depositGlobalEnabled,
    depositGlobalType: settings.depositGlobalType, depositGlobalValue: settings.depositGlobalValue,
  }, { id: "salon", depositGlobalEnabled: true, depositGlobalType: "percent", depositGlobalValue: 20 });
  assert.equal(holiday?.label, "CI migration fixture holiday");
  assert.deepEqual(booking && {
    id: booking.id, categoryId: booking.categoryId, subCategoryId: booking.subCategoryId,
    serviceId: booking.serviceId, specialistId: booking.specialistId, totalPriceToman: booking.totalPriceToman,
    depositAmountToman: booking.depositAmountToman, remainingToman: booking.remainingToman,
    status: booking.status, paymentStatus: booking.paymentStatus, notes: booking.notes,
    customerProfileId: booking.customerProfileId,
  }, {
    id: fixtureIds.booking, categoryId: fixtureIds.root, subCategoryId: fixtureIds.service,
    serviceId: fixtureIds.service, specialistId: fixtureIds.specialist, totalPriceToman: 345_000,
    depositAmountToman: 51_750, remainingToman: 293_250, status: "confirmed",
    paymentStatus: "deposit_paid", notes: "CI migration preservation fixture", customerProfileId: null,
  });
});
