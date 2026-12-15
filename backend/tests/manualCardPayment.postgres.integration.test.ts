import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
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
import { PrismaAdminBookingRepository } from "../src/repositories/prismaAdminBookingRepository.js";
import { AdminAuthService } from "../src/services/adminAuthService.js";
import { AdminBookingService } from "../src/services/adminBookingService.js";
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
  app = buildApp(new SalonService({} as never), { adminAuth, customerAuth, adminBookings: new AdminBookingService(new PrismaAdminBookingRepository(prisma)), persistentData, allowedAdminOrigins: [origin], allowedCustomerOrigins: [origin], production: true });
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
  const guestBookingTwo = await booking(`payment-booking-guest-two-${suffix}`, null, "Guest two", "+10000000001");
  const guestCancelBooking = await booking(`payment-booking-guest-cancel-${suffix}`, null, "Guest cancellation", "+10000000002");
  const guestExpiredBooking = await booking(`payment-booking-guest-expired-${suffix}`, null, "Guest expired", "+10000000003");
  const guestRevokedBooking = await booking(`payment-booking-guest-revoked-${suffix}`, null, "Guest revoked", "+10000000004");
  const guestLimitBooking = await booking(`payment-booking-guest-limit-${suffix}`, null, "Guest rate limit", "+10000000005");
  const guestLinkBooking = await booking(`payment-booking-guest-link-${suffix}`, null, "Guest link delivery", "+10000000006");
  const guestApprovalRaceBooking = await booking(`payment-booking-guest-approval-race-${suffix}`, null, "Guest approval race", "+10000000007");
  const guestCancellationRaceBooking = await booking(`payment-booking-guest-cancel-race-${suffix}`, null, "Guest cancellation race", "+10000000008");
  const ineligibleGuestBookings = await Promise.all((["cancelled", "rejected", "completed", "no_show"] as const).map((status, index) => booking(`payment-booking-reissue-${status}-${suffix}`, null, `Reissue ${status}`, `+1000000001${index}`, status)));
  const paidGuestBooking = await booking(`payment-booking-reissue-paid-${suffix}`, null, "Reissue paid", "+10000000020");
  const zeroDepositGuestBooking = await booking(`payment-booking-reissue-zero-${suffix}`, null, "Reissue zero", "+10000000021");
  await prisma.booking.update({ where: { id: paidGuestBooking.id }, data: { paymentStatus: "deposit_paid" } });
  await prisma.booking.update({ where: { id: zeroDepositGuestBooking.id }, data: { depositAmountToman: 0 } });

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
  await prisma.paymentCardSettings.create({ data: { id: "primary", accountName: "CI Guest Payment", cardNumber: "1234567890123456", bankName: "CI Test Bank", isActive: true } });

  (persistentData as any).manualPayments = new ManualCardPaymentService(withAvailablePaymentMethod(prisma) as PrismaClientLike, storage);
  const reissueUrl = (bookingId: string) => `/api/admin/bookings/${bookingId}/guest-payment-link/reissue`;
  const managerReissueHeaders = { origin, cookie: adminCookie, "x-csrf-token": adminCsrf };
  const unauthenticatedReissue = await app.inject({ method: "POST", url: reissueUrl(guestBooking.id), headers: { origin } });
  assert.equal(unauthenticatedReissue.statusCode, 401, "guest link reissue requires an admin session");
  const csrfDeniedReissue = await app.inject({ method: "POST", url: reissueUrl(guestBooking.id), headers: { origin, cookie: adminCookie } });
  assert.equal(csrfDeniedReissue.statusCode, 403, "guest link reissue requires admin CSRF");
  const originDeniedReissue = await app.inject({ method: "POST", url: reissueUrl(guestBooking.id), headers: { origin: "https://attacker.invalid", cookie: adminCookie, "x-csrf-token": adminCsrf } });
  assert.equal(originDeniedReissue.statusCode, 403, "guest link reissue retains exact configured admin Origin enforcement");
  const reissueLink = async (bookingId: string) => app!.inject({ method: "POST", url: reissueUrl(bookingId), headers: managerReissueHeaders });
  assert.equal((await reissueLink(ownedBooking.id)).statusCode, 409, "manager cannot issue guest links for customer-owned bookings");
  assert.equal((await reissueLink(paidGuestBooking.id)).statusCode, 409, "paid guest bookings cannot receive a link");
  assert.equal((await reissueLink(zeroDepositGuestBooking.id)).statusCode, 409, "zero-deposit bookings cannot receive a link");
  for (const ineligible of ineligibleGuestBookings) assert.equal((await reissueLink(ineligible.id)).statusCode, 409, `${ineligible.status} guest bookings cannot receive a link`);
  assert.equal((await reissueLink(`missing-booking-${suffix}`)).statusCode, 404, "unknown booking IDs are rejected");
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

  const guestService = (persistentData as any).manualPayments as ManualCardPaymentService;
  const linkApp = buildApp({ createBooking: async () => guestLinkBooking } as never, { customerAuth, persistentData, allowedCustomerOrigins: [origin], production: true });
  await linkApp.ready();
  try {
    const linkResponse = await linkApp.inject({ method: "POST", url: "/api/bookings", headers: { origin }, payload: { serviceId: categoryId, specialistId, date: "2035-01-10", timeSlot: "10:00" } });
    assert.equal(linkResponse.statusCode, 201);
    assert.equal(linkResponse.headers["cache-control"], "no-store");
    const guestPaymentUrl = linkResponse.json().data.guestPaymentUrl as string;
    const guestLink = new URL(guestPaymentUrl);
    assert.equal(guestLink.origin, origin, "the returned absolute URL is built only from the configured request origin");
    assert.match(guestLink.hash, /^#guest-payment\/[A-Za-z0-9_-]{43}$/);
    const deliveredToken = guestLink.hash.slice("#guest-payment/".length);
    const deliveredGrant = await prisma.guestPaymentAccess.findUnique({ where: { bookingId: guestLinkBooking.id } });
    assert.equal(deliveredGrant?.tokenHash, createHash("sha256").update(deliveredToken).digest("hex"));
    assert.notEqual(deliveredGrant?.tokenHash, deliveredToken);
    assert.equal(linkResponse.json().data.customerProfileId, null, "guest link delivery does not claim or attach the reservation");
  } finally {
    await linkApp.close();
  }
  const issueGuestToken = (target: typeof guestBooking) => guestService.createGuestAccess(target.id);
  const guestA = await issueGuestToken(guestBooking);
  const guestB = await issueGuestToken(guestBookingTwo);
  const guestCancel = await issueGuestToken(guestCancelBooking);
  const expiredToken = await issueGuestToken(guestExpiredBooking);
  const revokedToken = await issueGuestToken(guestRevokedBooking);
  const limitedToken = await issueGuestToken(guestLimitBooking);
  const guestHeaders = (token: string) => ({ origin, authorization: `Bearer ${token}` });
  assert.match(guestA.token, /^[A-Za-z0-9_-]{43}$/, "guest access uses a high-entropy URL-safe bearer token");
  const storedGuestGrant = await prisma.guestPaymentAccess.findUnique({ where: { bookingId: guestBooking.id } });
  assert.equal(storedGuestGrant?.tokenHash, createHash("sha256").update(guestA.token).digest("hex"));
  assert.notEqual(storedGuestGrant?.tokenHash, guestA.token, "only a one-way token hash is stored in PostgreSQL");
  assert.equal(storedGuestGrant?.attemptCount, 0);

  const guestPage = await app.inject({ method: "GET", url: "/api/guest/payment", headers: guestHeaders(guestA.token) });
  assert.equal(guestPage.statusCode, 200);
  assert.equal(guestPage.headers["cache-control"], "no-store");
  assert.equal(guestPage.json().data.booking.id, guestBooking.id);
  assert.equal(guestPage.json().data.booking.depositAmountToman, guestBooking.depositAmountToman);
  assert.equal(guestPage.json().data.card.cardNumber, "1234567890123456");
  assert.equal(JSON.stringify(guestPage.json()).includes(guestA.token), false, "guest token is never echoed by payment APIs");
  const invalidGuestToken = await app.inject({ method: "GET", url: "/api/guest/payment", headers: guestHeaders("x".repeat(43)) });
  assert.equal(invalidGuestToken.statusCode, 404);
  const otherGuestPage = await app.inject({ method: "GET", url: "/api/guest/payment", headers: guestHeaders(guestB.token) });
  assert.equal(otherGuestPage.statusCode, 200);
  assert.equal(otherGuestPage.json().data.booking.id, guestBookingTwo.id, "a guest token resolves only the specific reservation bound to its hash");

  await prisma.guestPaymentAccess.update({ where: { bookingId: guestExpiredBooking.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  const expiredGuestRequest = await app.inject({ method: "GET", url: "/api/guest/payment", headers: guestHeaders(expiredToken.token) });
  assert.equal(expiredGuestRequest.statusCode, 404, "expired guest grants are rejected");
  await prisma.guestPaymentAccess.update({ where: { bookingId: guestRevokedBooking.id }, data: { revokedAt: new Date() } });
  const revokedGuestRequest = await app.inject({ method: "GET", url: "/api/guest/payment", headers: guestHeaders(revokedToken.token) });
  assert.equal(revokedGuestRequest.statusCode, 404, "revoked guest grants are rejected");

  const guestUploadPayload = { mimeType: "image/png", contentBase64: validPng.toString("base64") };
  const guestWithForbiddenBookingId = await app.inject({ method: "POST", url: "/api/guest/payment-submissions", headers: guestHeaders(guestA.token), payload: { ...guestUploadPayload, bookingId: guestBookingTwo.id, paymentStatus: "paid", depositAmountToman: 1 } });
  assert.equal(guestWithForbiddenBookingId.statusCode, 400, "guest cannot choose another booking or forge server-owned amount/payment state");
  const noOriginGuestUpload = await app.inject({ method: "POST", url: "/api/guest/payment-submissions", headers: { authorization: `Bearer ${guestA.token}` }, payload: guestUploadPayload });
  assert.equal(noOriginGuestUpload.statusCode, 403, "guest upload requires the configured application Origin");
  const guestAUploads = await Promise.all([0, 1].map(() => app!.inject({ method: "POST", url: "/api/guest/payment-submissions", headers: guestHeaders(guestA.token), payload: guestUploadPayload })));
  assert.equal(guestAUploads.filter((response) => response.statusCode === 201).length, 1, "parallel guest uploads create one pending submission");
  assert.equal(guestAUploads.filter((response) => response.statusCode === 409).length, 1, "duplicate guest upload is rejected");
  const guestAttemptA = guestAUploads.find((response) => response.statusCode === 201)!.json().data;
  submissionIds.push(guestAttemptA.id);
  const guestSubmissionA = await prisma.paymentSubmission.findUnique({ where: { id: guestAttemptA.id } });
  assert.equal(guestSubmissionA?.customerProfileId, null, "guest payment records remain unlinked to CustomerProfile");
  assert.equal(guestSubmissionA?.guestPaymentAccessId, storedGuestGrant?.id);
  assert.equal(guestSubmissionA?.depositAmountToman, guestBooking.depositAmountToman, "deposit amount comes from the locked PostgreSQL booking");
  assert.equal((await prisma.booking.findUnique({ where: { id: guestBooking.id } }))?.paymentStatus, "unpaid", "guest cannot set payment state");
  const guestPageAfterUpload = await app.inject({ method: "GET", url: "/api/guest/payment", headers: guestHeaders(guestA.token) });
  assert.equal(guestPageAfterUpload.json().data.attempts[0].id, guestAttemptA.id);
  const privateGuestReceipt = await app.inject({ method: "GET", url: `/api/guest/payment-submissions/${guestAttemptA.id}/receipt`, headers: guestHeaders(guestA.token) });
  assert.equal(privateGuestReceipt.statusCode, 200);
  assert.equal(privateGuestReceipt.headers["cache-control"], "no-store");
  assert.deepEqual(privateGuestReceipt.rawPayload, validPng);
  assert.equal((await app.inject({ method: "GET", url: `/api/media/${guestAttemptA.id}` })).statusCode, 404, "guest receipts are not public MediaAsset objects");
  assert.equal((await app.inject({ method: "GET", url: `/api/guest/payment-submissions/${guestAttemptA.id}/receipt`, headers: guestHeaders(guestB.token) })).statusCode, 404, "token B cannot access token A receipt");

  const guestBUpload = await app.inject({ method: "POST", url: "/api/guest/payment-submissions", headers: guestHeaders(guestB.token), payload: guestUploadPayload });
  assert.equal(guestBUpload.statusCode, 201);
  const guestAttemptB = guestBUpload.json().data;
  submissionIds.push(guestAttemptB.id);
  assert.equal((await app.inject({ method: "GET", url: `/api/guest/payment-submissions/${guestAttemptB.id}/receipt`, headers: guestHeaders(guestA.token) })).statusCode, 404, "token A cannot access a receipt belonging to reservation B");
  const guestBRejection = await app.inject({ method: "POST", url: `/api/admin/payment-submissions/${guestAttemptB.id}/review`, headers: { origin, cookie: adminCookie, "x-csrf-token": adminCsrf }, payload: { decision: "rejected", reason: "Guest receipt requires a clearer image" } });
  assert.equal(guestBRejection.statusCode, 200, "manager rejects guest receipt through the established review route");
  assert.equal((await prisma.paymentSubmission.findUnique({ where: { id: guestAttemptB.id } }))?.status, "rejected");
  assert.equal((await prisma.booking.findUnique({ where: { id: guestBookingTwo.id } }))?.paymentStatus, "unpaid");
  const guestBHistory = await app.inject({ method: "GET", url: "/api/guest/payment", headers: guestHeaders(guestB.token) });
  assert.deepEqual(guestBHistory.json().data.attempts.map((item: any) => item.id), [guestAttemptB.id], "guest receipt history remains available after manager rejection");
  const accessBeforeReissue = await prisma.guestPaymentAccess.findUnique({ where: { bookingId: guestBookingTwo.id } });
  await prisma.guestPaymentAccess.update({ where: { bookingId: guestBookingTwo.id }, data: { expiresAt: new Date(Date.now() + 10_000), revokedAt: null, attemptWindowStartedAt: new Date(), attemptCount: 10 } });
  const reissuedResponse = await app.inject({ method: "POST", url: reissueUrl(guestBookingTwo.id), headers: { ...managerReissueHeaders, host: "attacker.invalid" } });
  assert.equal(reissuedResponse.statusCode, 200, "eligible guest grant can be reissued by the authenticated manager");
  assert.equal(reissuedResponse.headers["cache-control"], "no-store");
  const reissuedUrl = new URL(reissuedResponse.json().data.guestPaymentUrl);
  assert.equal(reissuedUrl.origin, origin, "reissue URL uses configured trusted app origin, not Host or Origin request values");
  assert.equal(reissuedUrl.search, "", "guest capability stays out of URL query strings");
  assert.match(reissuedUrl.hash, /^#guest-payment\/[A-Za-z0-9_-]{43}$/);
  const reissuedToken = reissuedUrl.hash.slice("#guest-payment/".length);
  assert.equal(JSON.stringify(reissuedResponse.json()).includes(guestB.token), false, "replacement response never returns the old token");
  const accessAfterReissue = await prisma.guestPaymentAccess.findUnique({ where: { bookingId: guestBookingTwo.id } });
  assert.equal(accessAfterReissue?.id, accessBeforeReissue?.id, "reissue reuses the existing grant row");
  assert.equal(accessAfterReissue?.tokenHash, createHash("sha256").update(reissuedToken).digest("hex"));
  assert.notEqual(accessAfterReissue?.tokenHash, reissuedToken, "only a token hash is persisted");
  assert.notEqual(accessAfterReissue?.tokenHash, createHash("sha256").update(guestB.token).digest("hex"), "the replaced token hash is no longer authorized");
  assert.equal(accessAfterReissue?.revokedAt, null);
  assert.equal(accessAfterReissue?.attemptWindowStartedAt, null);
  assert.equal(accessAfterReissue?.attemptCount, 0);
  assert.ok(accessAfterReissue!.expiresAt.getTime() - Date.now() > 89 * 24 * 60 * 60 * 1000);
  assert.ok(accessAfterReissue!.expiresAt.getTime() - Date.now() <= 90 * 24 * 60 * 60 * 1000);
  assert.equal((await app.inject({ method: "GET", url: "/api/guest/payment", headers: guestHeaders(guestB.token) })).statusCode, 404, "old guest token stops working immediately after replacement");
  const replacementGuestHeaders = guestHeaders(reissuedToken);
  const replacementGuestPage = await app.inject({ method: "GET", url: "/api/guest/payment", headers: replacementGuestHeaders });
  assert.equal(replacementGuestPage.statusCode, 200);
  assert.deepEqual(replacementGuestPage.json().data.attempts.map((item: any) => item.id), [guestAttemptB.id], "replacement link preserves the rejected receipt history");
  const replacementReceipt = await app.inject({ method: "GET", url: `/api/guest/payment-submissions/${guestAttemptB.id}/receipt`, headers: replacementGuestHeaders });
  assert.equal(replacementReceipt.statusCode, 200, "replacement token continues to authorize its prior private receipt");
  assert.deepEqual(replacementReceipt.rawPayload, validPng);
  const reissueAudit = await prisma.activityLog.findFirst({ where: { entity: "guestPaymentAccess", entityId: accessAfterReissue!.id, action: "reissue", actorAdminId: adminId } });
  assert.ok(reissueAudit);
  assert.equal(reissueAudit?.detail, null, "audit entry identifies admin/action without token or URL detail");
  const unrelatedAdminBookings = await app.inject({ method: "GET", url: "/api/admin/bookings", headers: { cookie: adminCookie } });
  assert.equal(JSON.stringify(unrelatedAdminBookings.json()).includes(reissuedToken), false, "booking list does not expose transient guest tokens");
  const guestAdminReceipt = await app.inject({ method: "GET", url: `/api/admin/payment-submissions/${guestAttemptA.id}/receipt`, headers: { cookie: adminCookie } });
  assert.equal(guestAdminReceipt.statusCode, 200, "administrator receipt access is shared with the existing review workflow");
  const guestApprovals = await Promise.all([0, 1].map(() => app!.inject({ method: "POST", url: `/api/admin/payment-submissions/${guestAttemptA.id}/review`, headers: { origin, cookie: adminCookie, "x-csrf-token": adminCsrf }, payload: { decision: "approved", reason: "" } })));
  assert.equal(guestApprovals.filter((response) => response.statusCode === 200).length, 1, "guest receipt approval commits once under concurrency");
  assert.equal(guestApprovals.filter((response) => response.statusCode === 409).length, 1);
  assert.equal((await prisma.paymentSubmission.findUnique({ where: { id: guestAttemptA.id } }))?.status, "approved");
  assert.equal((await prisma.booking.findUnique({ where: { id: guestBooking.id } }))?.paymentStatus, "deposit_paid");
  assert.ok((await prisma.guestPaymentAccess.findUnique({ where: { bookingId: guestBooking.id } }))?.revokedAt, "approval revokes the guest bearer grant");
  assert.equal((await app.inject({ method: "GET", url: "/api/guest/payment", headers: guestHeaders(guestA.token) })).statusCode, 404, "a revoked post-approval link no longer exposes payment data");

  const guestCancelUpload = await app.inject({ method: "POST", url: "/api/guest/payment-submissions", headers: guestHeaders(guestCancel.token), payload: guestUploadPayload });
  assert.equal(guestCancelUpload.statusCode, 201);
  const guestCancelAttempt = guestCancelUpload.json().data;
  submissionIds.push(guestCancelAttempt.id);
  const guestCancelStatus = await app.inject({ method: "PATCH", url: `/api/admin/bookings/${guestCancelBooking.id}/status`, headers: { origin, cookie: adminCookie, "x-csrf-token": adminCsrf }, payload: { status: "cancelled", expectedStatus: "pending" } });
  assert.equal(guestCancelStatus.statusCode, 200, "admin cancellation uses the normal locked booking transition");
  const guestCancelledApproval = await app.inject({ method: "POST", url: `/api/admin/payment-submissions/${guestCancelAttempt.id}/review`, headers: { origin, cookie: adminCookie, "x-csrf-token": adminCsrf }, payload: { decision: "approved", reason: "" } });
  assert.equal(guestCancelledApproval.statusCode, 409, "cancelled guest reservation cannot be approved");
  assert.equal(guestCancelledApproval.json().error.code, "PAYMENT_STATE_CHANGED");
  assert.equal((await prisma.booking.findUnique({ where: { id: guestCancelBooking.id } }))?.paymentStatus, "unpaid");
  assert.equal((await app.inject({ method: "GET", url: "/api/guest/payment", headers: guestHeaders(guestCancel.token) })).statusCode, 404, "cancelled reservation invalidates guest access");
  assert.ok((await prisma.guestPaymentAccess.findUnique({ where: { bookingId: guestCancelBooking.id } }))?.revokedAt);

  for (let attempt = 0; attempt < 10; attempt++) {
    const contentBase64 = attempt < 5 ? "malformed!!!" : Buffer.from("not an image").toString("base64");
    const limited = await app.inject({ method: "POST", url: "/api/guest/payment-submissions", headers: guestHeaders(limitedToken.token), payload: { mimeType: "image/png", contentBase64 } });
    assert.equal(limited.statusCode, 400, "malformed encoding and bad image payloads count toward the token's one-hour submission attempt limit");
  }
  const overLimit = await app.inject({ method: "POST", url: "/api/guest/payment-submissions", headers: guestHeaders(limitedToken.token), payload: guestUploadPayload });
  assert.equal(overLimit.statusCode, 429, "an individual guest token is limited to ten submission attempts per hour");
  assert.equal((await prisma.paymentSubmission.count({ where: { guestPaymentAccessId: (await prisma.guestPaymentAccess.findUnique({ where: { bookingId: guestLimitBooking.id } }))?.id } })), 0, "rate-limited or invalid uploads never create payment rows");

  const originalGuestAccessIssuer = persistentData.manualPayments.createGuestAccess.bind(persistentData.manualPayments);
  let failInitialGuestIssue = true;
  (persistentData.manualPayments as any).createGuestAccess = async () => {
    if (failInitialGuestIssue) { failInitialGuestIssue = false; throw new Error("synthetic initial issuance failure"); }
    return originalGuestAccessIssuer;
  };
  const recoveryService = { createBooking: async () => booking(`payment-booking-recovery-${suffix}`, null, "Guest recovery", "+10000000030") };
  const recoveryApp = buildApp(recoveryService as never, { customerAuth, persistentData, allowedCustomerOrigins: [origin], production: true });
  await recoveryApp.ready();
  let recoveryBooking: any;
  try {
    const failedInitialIssue = await recoveryApp.inject({ method: "POST", url: "/api/bookings", headers: { origin }, payload: { serviceId: categoryId, specialistId, date: "2035-01-10", timeSlot: "10:00" } });
    assert.equal(failedInitialIssue.statusCode, 201);
    recoveryBooking = failedInitialIssue.json().data;
    assert.equal(recoveryBooking.guestPaymentLinkStatus, "unavailable", "booking success explicitly distinguishes a failed payment-link issuance");
    assert.equal(Object.hasOwn(recoveryBooking, "guestPaymentUrl"), false, "failed token creation never leaks through the booking error path");
    assert.equal((await prisma.booking.findUnique({ where: { id: recoveryBooking.id } }))?.customerProfileId, null, "saved booking remains intact and unclaimed after token creation fails");
    assert.equal(await prisma.guestPaymentAccess.count({ where: { bookingId: recoveryBooking.id } }), 0);
  } finally {
    await recoveryApp.close();
    (persistentData.manualPayments as any).createGuestAccess = originalGuestAccessIssuer;
  }
  const recoverLink = await reissueLink(recoveryBooking.id);
  assert.equal(recoverLink.statusCode, 200, "admin can recover a booking after its initial link issuance failed");
  const recoveredUrl = new URL(recoverLink.json().data.guestPaymentUrl);
  const recoveredToken = recoveredUrl.hash.slice("#guest-payment/".length);
  const recoveredGrant = await prisma.guestPaymentAccess.findUnique({ where: { bookingId: recoveryBooking.id } });
  assert.equal(recoveredGrant?.tokenHash, createHash("sha256").update(recoveredToken).digest("hex"));
  assert.equal((await app.inject({ method: "GET", url: "/api/guest/payment", headers: guestHeaders(recoveredToken) })).statusCode, 200);

  const approvalRaceToken = await issueGuestToken(guestApprovalRaceBooking);
  const approvalRaceReceipt = await app.inject({ method: "POST", url: "/api/guest/payment-submissions", headers: guestHeaders(approvalRaceToken.token), payload: guestUploadPayload });
  assert.equal(approvalRaceReceipt.statusCode, 201);
  const approvalRaceSubmissionId = approvalRaceReceipt.json().data.id as string;
  submissionIds.push(approvalRaceSubmissionId);
  const [racingReissue, racingApproval] = await Promise.all([
    reissueLink(guestApprovalRaceBooking.id),
    app.inject({ method: "POST", url: `/api/admin/payment-submissions/${approvalRaceSubmissionId}/review`, headers: managerReissueHeaders, payload: { decision: "approved", reason: "" } }),
  ]);
  assert.equal(racingApproval.statusCode, 200, "the valid manager approval wins once in the reissue race");
  assert.ok([200, 409].includes(racingReissue.statusCode), "reissue either wins before approval or observes the paid state after it");
  assert.equal((await prisma.booking.findUnique({ where: { id: guestApprovalRaceBooking.id } }))?.paymentStatus, "deposit_paid");
  const approvalRaceGrant = await prisma.guestPaymentAccess.findUnique({ where: { bookingId: guestApprovalRaceBooking.id } });
  assert.ok(approvalRaceGrant?.revokedAt, "no grant remains usable after the concurrent approval commits");
  assert.equal((await app.inject({ method: "GET", url: "/api/guest/payment", headers: guestHeaders(approvalRaceToken.token) })).statusCode, 404);
  if (racingReissue.statusCode === 200) {
    const transientToken = new URL(racingReissue.json().data.guestPaymentUrl).hash.slice("#guest-payment/".length);
    assert.equal((await app.inject({ method: "GET", url: "/api/guest/payment", headers: guestHeaders(transientToken) })).statusCode, 404, "a token issued first in the race is revoked by approval");
  }

  const cancellationRaceToken = await issueGuestToken(guestCancellationRaceBooking);
  const cancellationRaceReceipt = await app.inject({ method: "POST", url: "/api/guest/payment-submissions", headers: guestHeaders(cancellationRaceToken.token), payload: guestUploadPayload });
  assert.equal(cancellationRaceReceipt.statusCode, 201);
  const cancellationRaceSubmissionId = cancellationRaceReceipt.json().data.id as string;
  submissionIds.push(cancellationRaceSubmissionId);
  const [racingCancel, racingCancelReissue] = await Promise.all([
    app.inject({ method: "PATCH", url: `/api/admin/bookings/${guestCancellationRaceBooking.id}/status`, headers: managerReissueHeaders, payload: { status: "cancelled", expectedStatus: "pending" } }),
    reissueLink(guestCancellationRaceBooking.id),
  ]);
  assert.equal(racingCancel.statusCode, 200);
  assert.ok([200, 409].includes(racingCancelReissue.statusCode), "reissue either commits before cancellation or is rejected after it");
  assert.equal((await prisma.booking.findUnique({ where: { id: guestCancellationRaceBooking.id } }))?.status, "cancelled");
  const cancellationRaceGrant = await prisma.guestPaymentAccess.findUnique({ where: { bookingId: guestCancellationRaceBooking.id } });
  assert.ok(cancellationRaceGrant?.revokedAt, "a replacement grant cannot remain active after concurrent cancellation");
  assert.equal((await app.inject({ method: "GET", url: "/api/guest/payment", headers: guestHeaders(cancellationRaceToken.token) })).statusCode, 404);
  if (racingCancelReissue.statusCode === 200) {
    const transientToken = new URL(racingCancelReissue.json().data.guestPaymentUrl).hash.slice("#guest-payment/".length);
    assert.equal((await app.inject({ method: "GET", url: "/api/guest/payment", headers: guestHeaders(transientToken) })).statusCode, 404, "a token issued first in the race is revoked by cancellation");
  }

  const guestAdminListing = await app.inject({ method: "GET", url: "/api/admin/payment-submissions?status=pending", headers: { cookie: adminCookie } });
  assert.ok(guestAdminListing.json().data.some((item: any) => item.id === guestCancelAttempt.id), "guest submissions appear in the existing administrator queue");
  assert.equal((await prisma.booking.findUnique({ where: { id: guestBookingTwo.id } }))?.customerProfileId, null, "guest reservations remain unclaimed and unlinked");
});
