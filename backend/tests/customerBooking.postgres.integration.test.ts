import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import { buildApp } from "../src/app.js";
import { createPrismaClient } from "../src/db.js";
import type { PrismaClientLike } from "../src/repositories/prismaTypes.js";
import { PrismaSalonRepository } from "../src/repositories/prismaSalonRepository.js";
import { PrismaAdminAuthRepository } from "../src/repositories/prismaAdminAuthRepository.js";
import { AdminAuthService } from "../src/services/adminAuthService.js";
import { CustomerAuthService } from "../src/services/customerAuthService.js";
import { LocalMediaStorageService } from "../src/services/mediaStorageService.js";
import { PersistentDataService } from "../src/services/persistentDataService.js";
import { SalonService } from "../src/services/salonService.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const origin = "https://ci.salon.invalid";

test("PostgreSQL booking creation binds authenticated owners from the session, keeps guests unlinked, and scopes customer/admin reads", { skip: !testDatabaseUrl }, async (t) => {
  const prisma = await createPrismaClient(testDatabaseUrl!) as PrismaClientLike;
  const suffix = randomUUID();
  const rootId = `booking-root-${suffix}`;
  const serviceId = `booking-service-${suffix}`;
  const specialistId = `booking-specialist-${suffix}`;
  const adminUsername = `booking-admin-${suffix}`;
  const adminPassword = `Admin-${randomBytes(24).toString("hex")}!`;
  const customerIds: string[] = [];
  const bookingIds: string[] = [];
  let app: ReturnType<typeof buildApp> | undefined;
  let adminId: string | undefined;
  const futureDate = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  const dates = [futureDate(20), futureDate(21)];

  t.after(async () => {
    await app?.close();
    if (bookingIds.length) {
      await prisma.activityLog.deleteMany({ where: { entity: "booking", entityId: { in: bookingIds } } });
      await prisma.booking.deleteMany({ where: { id: { in: bookingIds } } });
    }
    await prisma.activityLog.deleteMany({ where: { actorAdminId: adminId ?? "" } });
    if (customerIds.length) {
      await prisma.customerSession.deleteMany({ where: { customerId: { in: customerIds } } });
      await prisma.customerProfile.deleteMany({ where: { id: { in: customerIds } } });
      await prisma.activityLog.deleteMany({ where: { actorCustomerId: { in: customerIds } } });
    }
    await prisma.specialistCategory.deleteMany({ where: { specialistId } });
    await prisma.specialist.deleteMany({ where: { id: specialistId } });
    await prisma.serviceCategory.deleteMany({ where: { id: serviceId } });
    await prisma.serviceCategory.deleteMany({ where: { id: rootId } });
    if (adminId) await prisma.adminAccount.deleteMany({ where: { id: adminId } });
    await prisma.$disconnect();
  });

  await prisma.serviceCategory.create({ data: { id: rootId, slug: rootId, nameFa: "CI booking root", nameEn: "CI booking root" } });
  await prisma.serviceCategory.create({ data: {
    id: serviceId, slug: serviceId, nameFa: "CI booking service", nameEn: "CI booking service", parentId: rootId,
    isActive: true, priceToman: 150_000, durationMinutes: 60, depositEnabled: false, depositValue: 0,
  } });
  await prisma.specialist.create({ data: { id: specialistId, name: "CI booking specialist", isActive: true, capacityPerSlot: 1 } });
  await prisma.specialistCategory.create({ data: { specialistId, categoryId: rootId } });
  await prisma.workingHour.createMany({ data: Array.from({ length: 7 }, (_, dayOfWeek) => ({ specialistId, dayOfWeek, isWorking: true, startMinute: 540, endMinute: 1140 })) });

  const customerAuth = new CustomerAuthService(prisma);
  const adminAuth = new AdminAuthService(new PrismaAdminAuthRepository(prisma));
  assert.equal(await adminAuth.bootstrap(adminUsername, adminPassword), true);
  adminId = (await prisma.adminAccount.findUnique({ where: { username: adminUsername }, select: { id: true } }))?.id;
  assert.ok(adminId);
  const persistentData = new PersistentDataService(prisma, new LocalMediaStorageService());
  const salonService = new SalonService(new PrismaSalonRepository(prisma), "UTC");
  app = buildApp(salonService, { customerAuth, adminAuth, persistentData, allowedCustomerOrigins: [origin], allowedAdminOrigins: [origin] });
  await app.ready();

  const register = async (index: number) => {
    const phone = `+1212555${String((Number(randomBytes(4).readUInt32BE(0) % 9_000_000) + index).toString()).padStart(7, "0")}`;
    const password = `Customer-${randomBytes(24).toString("hex")}!`;
    const response = await app!.inject({ method: "POST", url: "/api/customer/auth/register", headers: { origin }, payload: { fullName: `Booking Owner ${index}`, phone, email: `booking-owner-${suffix}-${index}@example.test`, password } });
    assert.equal(response.statusCode, 201);
    const customer = response.json().data.customer;
    customerIds.push(customer.id);
    return { customer, password, cookie: (response.headers["set-cookie"] as string).split(";")[0], csrf: response.json().data.csrfToken };
  };
  const owner = await register(1);
  const other = await register(2);

  const payload = (date: string) => ({ serviceId, specialistId, date, timeSlot: "09:00", customerName: "Forged Name", customerPhone: "+19995550000", customerEmail: "attacker@example.test" });
  const csrfDenied = await app.inject({ method: "POST", url: "/api/bookings", headers: { origin, cookie: owner.cookie }, payload: payload(dates[0]) });
  assert.equal(csrfDenied.statusCode, 403, "an authenticated booking must require this session's CSRF token");
  const originDenied = await app.inject({ method: "POST", url: "/api/bookings", headers: { origin: "https://attacker.invalid", cookie: owner.cookie, "x-csrf-token": owner.csrf }, payload: payload(dates[0]) });
  assert.equal(originDenied.statusCode, 403, "an authenticated booking must require an allowlisted Origin");
  const bodyOwnerRejected = await app.inject({ method: "POST", url: "/api/bookings", headers: { origin, cookie: owner.cookie, "x-csrf-token": owner.csrf }, payload: { ...payload(dates[0]), customerProfileId: other.customer.id } });
  assert.equal(bodyOwnerRejected.statusCode, 400, "request body must not select or override an account owner");

  const created = await app.inject({ method: "POST", url: "/api/bookings", headers: { origin, cookie: owner.cookie, "x-csrf-token": owner.csrf }, payload: payload(dates[0]) });
  assert.equal(created.statusCode, 201);
  const booking = created.json().data;
  bookingIds.push(booking.id);
  assert.equal(booking.customerProfileId, owner.customer.id);
  assert.equal(booking.customerName, owner.customer.fullName, "contact data must come from the authenticated account, not the body");
  assert.equal(booking.customerPhone, owner.customer.phone);
  assert.equal(booking.customerEmail, owner.customer.email);
  assert.equal(Object.hasOwn(booking, "actorCustomerId"), false, "internal audit metadata must not leak in the booking API");
  const stored = await prisma.booking.findUnique({ where: { id: booking.id } });
  assert.equal(stored?.customerProfileId, owner.customer.id);
  assert.equal(stored?.customerId, null, "account ownership uses customerProfileId, not the legacy customerId field");
  const ownerLog = await prisma.activityLog.findFirst({ where: { entity: "booking", entityId: booking.id } });
  assert.equal(ownerLog?.actorType, "customer");
  assert.equal(ownerLog?.actorCustomerId, owner.customer.id);

  const guestPayload = { ...payload(dates[1]), customerName: "Guest Booking", customerPhone: "+12125550111" };
  const guestResponse = await app.inject({ method: "POST", url: "/api/bookings", headers: { origin }, payload: guestPayload });
  assert.equal(guestResponse.statusCode, 201, "guest booking remains available without a customer session");
  const guest = guestResponse.json().data;
  bookingIds.push(guest.id);
  assert.equal(guest.customerProfileId, null);
  assert.equal((await prisma.booking.findUnique({ where: { id: guest.id } }))?.customerProfileId, null);
  const guestLog = await prisma.activityLog.findFirst({ where: { entity: "booking", entityId: guest.id } });
  assert.equal(guestLog?.actorType, "guest");
  assert.equal(guestLog?.actorCustomerId, null);

  const ownerBookings = await app.inject({ method: "GET", url: "/api/customer/bookings", headers: { cookie: owner.cookie } });
  const otherBookings = await app.inject({ method: "GET", url: "/api/customer/bookings", headers: { cookie: other.cookie } });
  assert.equal(ownerBookings.statusCode, 200);
  assert.deepEqual(ownerBookings.json().data.data.map((row: any) => row.id), [booking.id]);
  assert.equal(ownerBookings.json().data.data[0].customerProfileId, owner.customer.id);
  assert.equal(otherBookings.statusCode, 200);
  assert.equal(otherBookings.json().data.total, 0, "other customer receives no bookings");

  const relogin = await app.inject({ method: "POST", url: "/api/customer/auth/login", headers: { origin }, payload: { identifier: owner.customer.phone, password: owner.password } });
  assert.equal(relogin.statusCode, 200, "customer must regain access to the booking after logging back in");
  const reloginCookie = (relogin.headers["set-cookie"] as string).split(";")[0];
  const reloginBookings = await app.inject({ method: "GET", url: "/api/customer/bookings", headers: { cookie: reloginCookie } });
  assert.deepEqual(reloginBookings.json().data.data.map((row: any) => row.id), [booking.id]);

  const adminLogin = await app.inject({ method: "POST", url: "/api/admin/auth/login", headers: { origin }, payload: { username: adminUsername, password: adminPassword } });
  assert.equal(adminLogin.statusCode, 200);
  const adminCookie = (adminLogin.headers["set-cookie"] as string).split(";")[0];
  const adminBookings = await app.inject({ method: "GET", url: `/api/admin/customers/${owner.customer.id}/bookings`, headers: { cookie: adminCookie } });
  assert.equal(adminBookings.statusCode, 200);
  assert.deepEqual(adminBookings.json().data.data.map((row: any) => row.id), [booking.id], "customer dossier must query by account ownership and exclude guests");
  assert.equal(adminBookings.json().data.data[0].customerProfileId, owner.customer.id);
});
