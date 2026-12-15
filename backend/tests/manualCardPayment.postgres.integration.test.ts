import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readdir } from "node:fs/promises";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { deflateSync } from "node:zlib";
import test from "node:test";
import { buildApp } from "../src/app.js";
import { createPrismaClient } from "../src/db.js";
import type { PrismaClientLike } from "../src/repositories/prismaTypes.js";
import { PrismaAdminAuthRepository } from "../src/repositories/prismaAdminAuthRepository.js";
import { AdminAuthService } from "../src/services/adminAuthService.js";
import { CustomerAuthService } from "../src/services/customerAuthService.js";
import { LocalMediaStorageService } from "../src/services/mediaStorageService.js";
import { PersistentDataService } from "../src/services/persistentDataService.js";
import { ManualCardPaymentService } from "../src/services/manualCardPaymentService.js";
import { SalonService } from "../src/services/salonService.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const origin = "https://ci.salon.invalid";
const crcTable = Array.from({ length: 256 }, (_, index) => { let value = index; for (let bit = 0; bit < 8; bit++) value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1); return value >>> 0; });
function crc32(bytes: Buffer) { let crc = 0xffffffff; for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8); return (crc ^ 0xffffffff) >>> 0; }
function pngChunk(type: string, data: Buffer) { const length = Buffer.alloc(4); length.writeUInt32BE(data.length); const body = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body)); return Buffer.concat([length, body, crc]); }
const pngHeader = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]);
const validPng = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pngChunk("IHDR", pngHeader), pngChunk("IDAT", deflateSync(Buffer.from([0, 0, 0, 0, 0]))), pngChunk("IEND", Buffer.alloc(0))]);

// In the disposable PostgreSQL integration test, emulate only the payment-method
// availability flag. This avoids fixture card/bank data while all booking locks,
// submissions, statuses, and audit writes still use the real PostgreSQL client.
function withAvailablePaymentMethod(client: any): any {
  return new Proxy(client, {
    get(target, property) {
      if (property === "paymentCardSettings") {
        const delegate = Reflect.get(target, property, target);
        return new Proxy(delegate, {
          get(inner, method) {
            const original = Reflect.get(inner, method, inner);
            if (method === "findUnique") return (args: any) => args?.select?.isActive === true ? Promise.resolve({ isActive: true }) : original.call(inner, args);
            return typeof original === "function" ? original.bind(inner) : original;
          },
        });
      }
      if (property === "$transaction") return (callback: (tx: any) => Promise<unknown>, options?: unknown) => Reflect.get(target, property, target).call(target, (tx: any) => callback(withAvailablePaymentMethod(tx)), options);
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

test("PostgreSQL manual payment attempts are owner-scoped, private, audited and atomically review payment without changing booking status", { skip: !testDatabaseUrl }, async (t) => {
  const prisma = await createPrismaClient(testDatabaseUrl!) as PrismaClientLike;
  const suffix = randomUUID();
  const categoryId = `payment-category-${suffix}`;
  const specialistId = `payment-specialist-${suffix}`;
  const adminUsername = `payment-admin-${suffix}`;
  const adminPassword = `Admin-${randomBytes(24).toString("hex")}!`;
  const customerIds: string[] = [];
  const bookingIds: string[] = [];
  const submissionIds: string[] = [];
  let adminId: string | undefined;
  let app: ReturnType<typeof buildApp> | undefined;
  let directory: string | undefined;
  const previousCard = await prisma.paymentCardSettings.findUnique({ where: { id: "primary" } });

  t.after(async () => {
    await app?.close();
    if (submissionIds.length) {
      await prisma.activityLog.deleteMany({ where: { entity: "paymentSubmission", entityId: { in: submissionIds } } });
      await prisma.paymentSubmission.deleteMany({ where: { id: { in: submissionIds } } });
    }
    await prisma.activityLog.deleteMany({ where: { entity: "paymentCardSettings", entityId: "primary", actorAdminId: adminId ?? "" } });
    if (bookingIds.length) await prisma.booking.deleteMany({ where: { id: { in: bookingIds } } });
    if (customerIds.length) {
      await prisma.customerSession.deleteMany({ where: { customerId: { in: customerIds } } });
      await prisma.customerProfile.deleteMany({ where: { id: { in: customerIds } } });
      await prisma.activityLog.deleteMany({ where: { actorCustomerId: { in: customerIds } } });
    }
    await prisma.specialist.deleteMany({ where: { id: specialistId } });
    await prisma.serviceCategory.deleteMany({ where: { id: categoryId } });
    if (adminId) {
      await prisma.activityLog.deleteMany({ where: { actorAdminId: adminId } });
      await prisma.adminAccount.deleteMany({ where: { id: adminId } });
    }
    if (previousCard) await prisma.paymentCardSettings.upsert({ where: { id: "primary" }, create: previousCard, update: { accountName: previousCard.accountName, cardNumber: previousCard.cardNumber, bankName: previousCard.bankName, isActive: previousCard.isActive } });
    else await prisma.paymentCardSettings.deleteMany({ where: { id: "primary" } });
    await prisma.$disconnect();
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  directory = await mkdtemp(join(tmpdir(), "salon-payment-ci-"));
  const storage = new LocalMediaStorageService(directory);
  const persistentData = new PersistentDataService(prisma, storage);
  const adminAuth = new AdminAuthService(new PrismaAdminAuthRepository(prisma));
  const customerAuth = new CustomerAuthService(prisma);
  await prisma.paymentCardSettings.deleteMany({ where: { id: "primary" } });
  await prisma.serviceCategory.create({ data: { id: categoryId, slug: categoryId, nameFa: "CI payment service", nameEn: "CI payment service" } });
  await prisma.specialist.create({ data: { id: specialistId, name: "CI payment specialist", isActive: true, capacityPerSlot: 1 } });
  assert.equal(await adminAuth.bootstrap(adminUsername, adminPassword), true);
  adminId = (await prisma.adminAccount.findUnique({ where: { username: adminUsername }, select: { id: true } }))?.id;
  assert.ok(adminId);
  app = buildApp(new SalonService({} as never), { adminAuth, customerAuth, persistentData, allowedAdminOrigins: [origin], allowedCustomerOrigins: [origin], production: true });
  await app.ready();

  const register = async (index: number) => {
    const phone = `+1212555${String(Number.parseInt(randomBytes(4).toString("hex").slice(0, 7), 16) % 10_000_000).padStart(7, "0")}`;
    const password = `Customer-${randomBytes(24).toString("hex")}!`;
    const response = await app!.inject({ method: "POST", url: "/api/customer/auth/register", headers: { origin }, payload: { fullName: `Payment owner ${index}`, phone, password } });
    assert.equal(response.statusCode, 201);
    const user = response.json().data.customer;
    customerIds.push(user.id);
    return { user, cookie: (response.headers["set-cookie"] as string).split(";")[0], csrf: response.json().data.csrfToken };
  };
  const owner = await register(1), other = await register(2);
  const booking = async (id: string, ownerId: string | null, name: string, phone: string, status: "pending" | "awaiting_payment" | "confirmed" | "cancelled" | "rejected" | "completed" | "no_show" = "pending") => {
    const row = await prisma.booking.create({ data: {
      id, categoryId, serviceId: categoryId, specialistId, date: new Date("2035-01-10T00:00:00.000Z"), jalaliDate: "1413/10/20",
      timeSlot: "10:00", startMinute: 600, durationMinutes: 60, status, totalPriceToman: 100_000,
      depositAmountToman: 20_000, remainingToman: 80_000, paymentStatus: "unpaid", customerName: name, customerPhone: phone,
      customerProfileId: ownerId,
    } });
    bookingIds.push(row.id);
    return row;
  };
  const ownedBooking = await booking(`payment-booking-${suffix}`, owner.user.id, owner.user.fullName, owner.user.phone, "pending");
  const secondBooking = await booking(`payment-booking-two-${suffix}`, owner.user.id, owner.user.fullName, owner.user.phone, "awaiting_payment");
  const confirmedBooking = await booking(`payment-booking-confirmed-${suffix}`, owner.user.id, owner.user.fullName, owner.user.phone, "confirmed");
  const cancellationRaceBooking = await booking(`payment-booking-race-${suffix}`, owner.user.id, owner.user.fullName, owner.user.phone, "pending");
  const cancelledBooking = await booking(`payment-booking-cancelled-${suffix}`, owner.user.id, owner.user.fullName, owner.user.phone, "cancelled");
  const rejectedBooking = await booking(`payment-booking-rejected-${suffix}`, owner.user.id, owner.user.fullName, owner.user.phone, "rejected");
  const completedBooking = await booking(`payment-booking-completed-${suffix}`, owner.user.id, owner.user.fullName, owner.user.phone, "completed");
  const noShowBooking = await booking(`payment-booking-no-show-${suffix}`, owner.user.id, owner.user.fullName, owner.user.phone, "no_show");
  const otherBooking = await booking(`payment-booking-other-${suffix}`, other.user.id, other.user.fullName, other.user.phone);
  const guestBooking = await booking(`payment-booking-guest-${suffix}`, null, "Guest", "+10000000000");

  const publicCard = await app.inject({ method: "GET", url: "/api/payment-card" });
  assert.equal(publicCard.statusCode, 200);
  assert.equal(publicCard.headers["cache-control"], "no-store");
  assert.equal(publicCard.json().data, null, "no card details are published before valid activation");
  const customerData = await app.inject({ method: "GET", url: "/api/customer/payment-submissions", headers: { cookie: owner.cookie } });
  assert.equal(customerData.statusCode, 200);
  assert.equal(customerData.json().data.card, null);
  assert.deepEqual(customerData.json().data.eligibleBookings.map((item: any) => item.id).sort(), [ownedBooking.id, secondBooking.id, confirmedBooking.id, cancellationRaceBooking.id].sort());
  assert.deepEqual(customerData.json().data.eligibleBookings.map((item: any) => item.status).sort(), ["awaiting_payment", "confirmed", "pending", "pending"]);
  const publicSettings = await app.inject({ method: "GET", url: "/api/booking-settings" });
  assert.equal(JSON.stringify(publicSettings.json()).includes("cardNumber"), false);
  const unauthenticatedCardAdmin = await app.inject({ method: "GET", url: "/api/admin/payment-card" });
  assert.equal(unauthenticatedCardAdmin.statusCode, 401);

  const wrongOrigin = await app.inject({ method: "POST", url: "/api/customer/payment-submissions", headers: { origin: "https://attacker.invalid", cookie: owner.cookie, "x-csrf-token": owner.csrf }, payload: { bookingId: ownedBooking.id, mimeType: "image/png", contentBase64: validPng.toString("base64") } });
  assert.equal(wrongOrigin.statusCode, 403);
  const noCsrf = await app.inject({ method: "POST", url: "/api/customer/payment-submissions", headers: { origin, cookie: owner.cookie }, payload: { bookingId: ownedBooking.id, mimeType: "image/png", contentBase64: validPng.toString("base64") } });
  assert.equal(noCsrf.statusCode, 403);
  const otherBookingAttempt = await app.inject({ method: "POST", url: "/api/customer/payment-submissions", headers: { origin, cookie: owner.cookie, "x-csrf-token": owner.csrf }, payload: { bookingId: otherBooking.id, mimeType: "image/png", contentBase64: validPng.toString("base64") } });
  assert.equal(otherBookingAttempt.statusCode, 404, "booking IDs do not grant permission to submit for another owner");
  const guestAttempt = await app.inject({ method: "POST", url: "/api/customer/payment-submissions", headers: { origin, cookie: owner.cookie, "x-csrf-token": owner.csrf }, payload: { bookingId: guestBooking.id, mimeType: "image/png", contentBase64: validPng.toString("base64") } });
  assert.equal(guestAttempt.statusCode, 404, "guest bookings remain unlinked and unavailable to authenticated owners");
  const inactiveMethod = await app.inject({ method: "POST", url: "/api/customer/payment-submissions", headers: { origin, cookie: owner.cookie, "x-csrf-token": owner.csrf }, payload: { bookingId: ownedBooking.id, mimeType: "image/png", contentBase64: validPng.toString("base64") } });
  assert.equal(inactiveMethod.statusCode, 409, "a valid receipt cannot be submitted until a manager activates real card settings");

  const invalidBookings = [cancelledBooking, rejectedBooking, completedBooking, noShowBooking];
  const submissionsBeforeInvalidStatuses = await prisma.paymentSubmission.count({ where: { customerProfileId: owner.user.id } });
  for (const invalidBooking of invalidBookings) {
    const response = await app.inject({ method: "POST", url: "/api/customer/payment-submissions", headers: { origin, cookie: owner.cookie, "x-csrf-token": owner.csrf }, payload: { bookingId: invalidBooking.id, mimeType: "image/png", contentBase64: validPng.toString("base64") } });
    assert.equal(response.statusCode, 409, `${invalidBooking.status} reservations must reject deposit submission`);
    assert.equal(response.json().error.code, "PAYMENT_NOT_AVAILABLE");
  }
  assert.equal(await prisma.paymentSubmission.count({ where: { customerProfileId: owner.user.id } }), submissionsBeforeInvalidStatuses, "ineligible booking statuses must not create payment records");
  for (const invalidBooking of invalidBookings) assert.equal((await prisma.booking.findUnique({ where: { id: invalidBooking.id } }))?.paymentStatus, "unpaid", "ineligible attempts never change payment status");
  assert.equal((await readdir(directory!)).length, 0, "temporary receipt objects are removed when ineligible status rejects upload");

  const adminLogin = await app.inject({ method: "POST", url: "/api/admin/auth/login", headers: { origin }, payload: { username: adminUsername, password: adminPassword } });
  assert.equal(adminLogin.statusCode, 200);
  const adminCookie = (adminLogin.headers["set-cookie"] as string).split(";")[0];
  const adminCsrf = adminLogin.json().data.csrfToken as string;
  const invalidConfig = await app.inject({ method: "PUT", url: "/api/admin/payment-card", headers: { origin, cookie: adminCookie, "x-csrf-token": adminCsrf }, payload: { accountName: "", cardNumber: "", bankName: "", isActive: true } });
  assert.equal(invalidConfig.statusCode, 400, "manager cannot enable incomplete destination data");
  const invalidConfigCsrf = await app.inject({ method: "PUT", url: "/api/admin/payment-card", headers: { origin, cookie: adminCookie }, payload: { accountName: "", cardNumber: "", bankName: "", isActive: false } });
  assert.equal(invalidConfigCsrf.statusCode, 403);
  assert.equal((await prisma.paymentCardSettings.findUnique({ where: { id: "primary" } })), null, "invalid config must not be persisted");

  (persistentData as any).manualPayments = new ManualCardPaymentService(withAvailablePaymentMethod(prisma) as PrismaClientLike, storage);
  const submitReceipt = async (targetBooking: typeof ownedBooking) => {
    const response = await app!.inject({ method: "POST", url: "/api/customer/payment-submissions", headers: { origin, cookie: owner.cookie, "x-csrf-token": owner.csrf }, payload: { bookingId: targetBooking.id, mimeType: "image/png", contentBase64: validPng.toString("base64") } });
    assert.equal(response.statusCode, 201, `${targetBooking.status} reservation should accept a deposit receipt`);
    const attempt = response.json().data;
    submissionIds.push(attempt.id);
    return attempt;
  };
  const approved = await submitReceipt(ownedBooking);
  const rejected = await submitReceipt(secondBooking);
  const confirmedRequests = await Promise.all([0, 1].map(() => app!.inject({ method: "POST", url: "/api/customer/payment-submissions", headers: { origin, cookie: owner.cookie, "x-csrf-token": owner.csrf }, payload: { bookingId: confirmedBooking.id, mimeType: "image/png", contentBase64: validPng.toString("base64") } })));
  assert.equal(confirmedRequests.filter((response) => response.statusCode === 201).length, 1, "concurrent submission requests create only one pending receipt");
  assert.equal(confirmedRequests.filter((response) => response.statusCode === 409).length, 1, "the concurrent duplicate is rejected explicitly");
  const confirmedAttempt = confirmedRequests.find((response) => response.statusCode === 201)!.json().data;
  submissionIds.push(confirmedAttempt.id);
  const cancellationRaceAttempt = await submitReceipt(cancellationRaceBooking);

  const attempts = await app.inject({ method: "GET", url: "/api/customer/payment-submissions", headers: { cookie: owner.cookie } });
  assert.deepEqual(attempts.json().data.attempts.map((item: any) => item.id).sort(), submissionIds.slice().sort());
  assert.equal(attempts.json().data.attempts.find((item: any) => item.id === approved.id)?.booking.status, "pending");
  assert.equal(attempts.json().data.attempts.find((item: any) => item.id === rejected.id)?.booking.status, "awaiting_payment");
  assert.equal(attempts.json().data.attempts.find((item: any) => item.id === confirmedAttempt.id)?.booking.status, "confirmed");
  const ownerReceipt = await app.inject({ method: "GET", url: `/api/customer/payment-submissions/${approved.id}/receipt`, headers: { cookie: owner.cookie } });
  assert.equal(ownerReceipt.statusCode, 200);
  assert.equal(ownerReceipt.headers["cache-control"], "no-store");
  assert.deepEqual(ownerReceipt.rawPayload, validPng);
  const otherReceipt = await app.inject({ method: "GET", url: `/api/customer/payment-submissions/${approved.id}/receipt`, headers: { cookie: other.cookie } });
  assert.equal(otherReceipt.statusCode, 404);
  const unauthenticatedReceipt = await app.inject({ method: "GET", url: `/api/customer/payment-submissions/${approved.id}/receipt` });
  assert.equal(unauthenticatedReceipt.statusCode, 401);
  const leakedMedia = await app.inject({ method: "GET", url: `/api/media/${approved.id}` });
  assert.equal(leakedMedia.statusCode, 404, "receipt rows are not registered as public MediaAsset records");
  const adminReceipt = await app.inject({ method: "GET", url: `/api/admin/payment-submissions/${approved.id}/receipt`, headers: { cookie: adminCookie } });
  assert.equal(adminReceipt.statusCode, 200);
  assert.equal(adminReceipt.headers["cache-control"], "no-store");
  await prisma.booking.update({ where: { id: cancellationRaceBooking.id }, data: { status: "cancelled" } });
  const adminList = await app.inject({ method: "GET", url: "/api/admin/payment-submissions?status=pending", headers: { cookie: adminCookie } });
  assert.equal(adminList.statusCode, 200);
  assert.deepEqual(adminList.json().data.map((item: any) => item.id).sort(), submissionIds.slice().sort());
  assert.equal(adminList.json().data.find((item: any) => item.id === cancellationRaceAttempt.id)?.booking.status, "cancelled", "admin queue exposes the current reservation state");
  const customerHistory = await app.inject({ method: "GET", url: "/api/customer/payment-submissions", headers: { cookie: owner.cookie } });
  assert.ok(customerHistory.json().data.attempts.some((item: any) => item.id === cancellationRaceAttempt.id), "prior receipt attempts remain visible after reservation cancellation");

  const decisions = await Promise.all([0, 1].map(() => app!.inject({ method: "POST", url: `/api/admin/payment-submissions/${approved.id}/review`, headers: { origin, cookie: adminCookie, "x-csrf-token": adminCsrf }, payload: { decision: "approved", reason: "" } })));
  assert.equal(decisions.filter((response) => response.statusCode === 200).length, 1, "only one parallel approval may commit");
  assert.equal(decisions.filter((response) => response.statusCode === 409).length, 1, "the repeated decision must be an explicit conflict");
  const paidBooking = await prisma.booking.findUnique({ where: { id: ownedBooking.id } });
  assert.equal(paidBooking?.paymentStatus, "deposit_paid");
  assert.equal(paidBooking?.status, "pending", "payment approval must not change booking status");
  const approvedRow = await prisma.paymentSubmission.findUnique({ where: { id: approved.id } });
  assert.equal(approvedRow?.status, "approved");
  assert.equal(approvedRow?.reviewedByAdminId, adminId);
  assert.ok(approvedRow?.reviewedAt);
  const approvalAudit = await prisma.activityLog.findFirst({ where: { entity: "paymentSubmission", entityId: approved.id, action: "approved" } });
  assert.equal(approvalAudit?.actorAdminId, adminId);
  assert.ok(approvalAudit?.createdAt);

  const staleApproval = await app.inject({ method: "POST", url: `/api/admin/payment-submissions/${cancellationRaceAttempt.id}/review`, headers: { origin, cookie: adminCookie, "x-csrf-token": adminCsrf }, payload: { decision: "approved", reason: "" } });
  assert.equal(staleApproval.statusCode, 409, "an already-cancelled reservation cannot have its receipt approved");
  assert.equal(staleApproval.json().error.code, "PAYMENT_STATE_CHANGED");
  const staleBookingAfterApproval = await prisma.booking.findUnique({ where: { id: cancellationRaceBooking.id } });
  assert.equal(staleBookingAfterApproval?.status, "cancelled");
  assert.equal(staleBookingAfterApproval?.paymentStatus, "unpaid", "failed stale approval must not mutate paymentStatus");
  assert.equal((await prisma.paymentSubmission.findUnique({ where: { id: cancellationRaceAttempt.id } }))?.status, "pending", "failed approval leaves the request reviewable");
  const staleRejection = await app.inject({ method: "POST", url: `/api/admin/payment-submissions/${cancellationRaceAttempt.id}/review`, headers: { origin, cookie: adminCookie, "x-csrf-token": adminCsrf }, payload: { decision: "rejected", reason: "رزرو لغو شده است" } });
  assert.equal(staleRejection.statusCode, 200, "manager can still reject a pending receipt for a cancelled reservation");
  assert.equal((await prisma.booking.findUnique({ where: { id: cancellationRaceBooking.id } }))?.paymentStatus, "unpaid");

  const rejectedResponse = await app.inject({ method: "POST", url: `/api/admin/payment-submissions/${rejected.id}/review`, headers: { origin, cookie: adminCookie, "x-csrf-token": adminCsrf }, payload: { decision: "rejected", reason: "رسید با پرداخت مطابقت ندارد" } });
  assert.equal(rejectedResponse.statusCode, 200);
  assert.equal((await prisma.paymentSubmission.findUnique({ where: { id: rejected.id } }))?.reviewReason, "رسید با پرداخت مطابقت ندارد");
  const unpaidBooking = await prisma.booking.findUnique({ where: { id: secondBooking.id } });
  assert.equal(unpaidBooking?.paymentStatus, "unpaid");
  assert.equal(unpaidBooking?.status, "awaiting_payment");
  const rejectedAudit = await prisma.activityLog.findFirst({ where: { entity: "paymentSubmission", entityId: rejected.id, action: "rejected" } });
  assert.equal(rejectedAudit?.actorAdminId, adminId);
  assert.ok(rejectedAudit?.createdAt);
  const emptyReason = await app.inject({ method: "POST", url: `/api/admin/payment-submissions/${rejected.id}/review`, headers: { origin, cookie: adminCookie, "x-csrf-token": adminCsrf }, payload: { decision: "rejected", reason: "" } });
  assert.equal(emptyReason.statusCode, 400);
});
