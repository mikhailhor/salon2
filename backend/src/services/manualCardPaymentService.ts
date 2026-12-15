import { createHash, randomBytes } from "node:crypto";
import { inflateSync } from "node:zlib";
import { ApiError } from "../domain/errors.js";
import type { PrismaClientLike } from "../repositories/prismaTypes.js";
import { LocalMediaStorageService, verifyMediaSignature } from "./mediaStorageService.js";

const MAX_RECEIPT_BYTES = 8 * 1024 * 1024;
const RECEIPT_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const DEPOSIT_ELIGIBLE_BOOKING_STATUSES = ["pending", "awaiting_payment", "confirmed"] as const;
const idPattern = /^[a-zA-Z0-9_-]{1,100}$/;
const keyPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const crcTable = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1);
  return value >>> 0;
});
function pngCrc32(bytes: Buffer) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function safeImageDimensions(width: number, height: number) {
  return width > 0 && height > 0 && width <= 10_000 && height <= 10_000 && width * height <= 10_000_000;
}
function isSerializationConflict(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && ["P2034", "40001"].includes(String(error.code));
}

export function verifyReceiptContent(bytes: Buffer, mimeType: string): boolean {
  if (!Buffer.isBuffer(bytes) || bytes.length < 32 || bytes.length > MAX_RECEIPT_BYTES || !RECEIPT_TYPES.has(mimeType) || !verifyMediaSignature(bytes, mimeType)) return false;
  if (mimeType === "image/jpeg") {
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== 0xd9) return false;
    let offset = 2, dimensionsValid = false, hasScan = false;
    while (offset < bytes.length - 2) {
      if (bytes[offset] !== 0xff) return false;
      while (bytes[offset] === 0xff) offset++;
      const marker = bytes[offset++];
      if (marker === 0xda) { hasScan = true; break; }
      if (marker === 0xd9) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
      if (offset + 2 > bytes.length) return false;
      const length = bytes.readUInt16BE(offset);
      if (length < 2 || offset + length > bytes.length) return false;
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
        if (length < 8) return false;
        dimensionsValid = safeImageDimensions(bytes.readUInt16BE(offset + 5), bytes.readUInt16BE(offset + 3));
      }
      offset += length;
    }
    return dimensionsValid && hasScan;
  }
  if (mimeType === "image/png") {
    let offset = 8, seenHeader = false, seenData = false, seenEnd = false;
    let width = 0, height = 0, channels = 0;
    const compressed: Buffer[] = [];
    while (offset + 12 <= bytes.length) {
      const length = bytes.readUInt32BE(offset), kind = bytes.toString("ascii", offset + 4, offset + 8);
      const end = offset + 12 + length;
      if (end > bytes.length) return false;
      if (pngCrc32(bytes.subarray(offset + 4, offset + 8 + length)) !== bytes.readUInt32BE(offset + 8 + length)) return false;
      if (!seenHeader) {
        if (kind !== "IHDR" || length !== 13) return false;
        width = bytes.readUInt32BE(offset + 8); height = bytes.readUInt32BE(offset + 12);
        const bitDepth = bytes[offset + 16], colorType = bytes[offset + 17], interlace = bytes[offset + 20];
        channels = colorType === 0 ? 1 : colorType === 2 ? 3 : colorType === 4 ? 2 : colorType === 6 ? 4 : 0;
        if (!safeImageDimensions(width, height) || bitDepth !== 8 || channels === 0 || bytes[offset + 18] !== 0 || bytes[offset + 19] !== 0 || interlace !== 0) return false;
        seenHeader = true;
      } else if (kind === "IHDR") return false;
      if (kind === "IDAT") { seenData = true; compressed.push(bytes.subarray(offset + 8, offset + 8 + length)); }
      if (kind === "IEND") {
        if (length !== 0 || end !== bytes.length) return false;
        seenEnd = true;
        break;
      }
      offset = end;
    }
    if (!seenHeader || !seenData || !seenEnd) return false;
    const expectedLength = (width * channels + 1) * height;
    if (expectedLength > 40 * 1024 * 1024) return false;
    let pixels: Buffer;
    try { pixels = inflateSync(Buffer.concat(compressed), { maxOutputLength: expectedLength }); }
    catch { return false; }
    if (pixels.length !== expectedLength) return false;
    const rowSize = width * channels + 1;
    for (let row = 0; row < height; row++) if (pixels[row * rowSize] > 4) return false;
    return true;
  }
  if (bytes.readUInt32LE(4) !== bytes.length - 8) return false;
  let offset = 12, dimensionsValid = false;
  while (offset + 8 <= bytes.length) {
    const kind = bytes.toString("ascii", offset, offset + 4), length = bytes.readUInt32LE(offset + 4), data = offset + 8;
    if (data + length > bytes.length) return false;
    if (kind === "VP8X" && length >= 10) {
      dimensionsValid = safeImageDimensions(1 + bytes.readUIntLE(data + 4, 3), 1 + bytes.readUIntLE(data + 7, 3));
    } else if (kind === "VP8 " && length >= 10 && bytes[data + 3] === 0x9d && bytes[data + 4] === 0x01 && bytes[data + 5] === 0x2a) {
      dimensionsValid = safeImageDimensions(bytes.readUInt16LE(data + 6) & 0x3fff, bytes.readUInt16LE(data + 8) & 0x3fff);
    } else if (kind === "VP8L" && length >= 5 && bytes[data] === 0x2f) {
      const b1 = bytes[data + 1], b2 = bytes[data + 2], b3 = bytes[data + 3], b4 = bytes[data + 4];
      dimensionsValid = safeImageDimensions(1 + b1 + ((b2 & 0x3f) << 8), 1 + (b2 >> 6) + (b3 << 2) + ((b4 & 0x0f) << 10));
    }
    offset = data + length + (length % 2);
  }
  return dimensionsValid && offset === bytes.length;
}

function dto(row: any) {
  return {
    id: row.id, bookingId: row.bookingId, depositAmountToman: row.depositAmountToman,
    status: row.status, reviewReason: row.reviewReason, submittedAt: row.submittedAt,
    reviewedAt: row.reviewedAt, receiptMimeType: row.receiptMimeType,
    receiptByteSize: Number(row.receiptByteSize),
    ...(row.booking ? { booking: { customerName: row.booking.customerName, customerPhone: row.booking.customerPhone, jalaliDate: row.booking.jalaliDate, timeSlot: row.booking.timeSlot, status: row.booking.status, paymentStatus: row.booking.paymentStatus } } : {}),
  };
}

export class ManualCardPaymentService {
  constructor(private readonly prisma: PrismaClientLike, private readonly storage: LocalMediaStorageService) {}

  async publicCard() {
    const row = await this.prisma.paymentCardSettings.findUnique({ where: { id: "primary" } });
    if (!row?.isActive) return null;
    return { accountName: row.accountName, cardNumber: row.cardNumber, bankName: row.bankName };
  }

  async getCardSettings() {
    const row = await this.prisma.paymentCardSettings.findUnique({ where: { id: "primary" } });
    return row ? { accountName: row.accountName, cardNumber: row.cardNumber, bankName: row.bankName, isActive: row.isActive, updatedAt: row.updatedAt } : { accountName: "", cardNumber: "", bankName: "", isActive: false, updatedAt: null };
  }

  async saveCardSettings(input: unknown, adminId: string) {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new ApiError(400, "INVALID_CARD_SETTINGS", "Card settings must be an object");
    const value = input as Record<string, unknown>;
    if (Object.keys(value).some((key) => !["accountName", "cardNumber", "bankName", "isActive"].includes(key)) || typeof value.accountName !== "string" || typeof value.cardNumber !== "string" || typeof value.bankName !== "string" || typeof value.isActive !== "boolean") throw new ApiError(400, "INVALID_CARD_SETTINGS", "Card settings are incomplete");
    const accountName = value.accountName.trim(), bankName = value.bankName.trim();
    const cardNumber = value.cardNumber.replace(/[\s-]/g, "");
    if (accountName.length < 2 || accountName.length > 120 || bankName.length < 2 || bankName.length > 80 || !/^\d{16}$/.test(cardNumber)) throw new ApiError(400, "INVALID_CARD_SETTINGS", "Enter a valid account name, bank name, and 16-digit card number");
    if (value.isActive && !(accountName && bankName && cardNumber)) throw new ApiError(400, "INVALID_CARD_SETTINGS", "Complete real destination details before activation");
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.paymentCardSettings.upsert({ where: { id: "primary" }, create: { id: "primary", accountName, bankName, cardNumber, isActive: value.isActive }, update: { accountName, bankName, cardNumber, isActive: value.isActive } });
      await tx.activityLog.create({ data: { actorType: "admin", actorAdminId: adminId, action: "update", entity: "paymentCardSettings", entityId: "primary", detail: `active=${row.isActive}` } });
      return { accountName: row.accountName, bankName: row.bankName, cardNumber: row.cardNumber, isActive: row.isActive, updatedAt: row.updatedAt };
    });
  }

  async customerAttempts(customerId: string) {
    const [card, rows, bookings] = await Promise.all([
      this.publicCard(),
      this.prisma.paymentSubmission.findMany({ where: { customerProfileId: customerId }, include: { booking: { select: { customerName: true, customerPhone: true, jalaliDate: true, timeSlot: true, status: true, paymentStatus: true } } }, orderBy: [{ submittedAt: "desc" }, { id: "desc" }], take: 100 }),
      this.prisma.booking.findMany({ where: { customerProfileId: customerId, depositAmountToman: { gt: 0 }, paymentStatus: "unpaid", status: { in: [...DEPOSIT_ELIGIBLE_BOOKING_STATUSES] } }, select: { id: true, jalaliDate: true, timeSlot: true, depositAmountToman: true, paymentStatus: true, status: true }, orderBy: { createdAt: "desc" }, take: 100 }),
    ]);
    const pendingBookingIds = new Set(rows.filter((row: any) => row.status === "pending").map((row: any) => row.bookingId));
    return { card, attempts: rows.map(dto), eligibleBookings: bookings.filter((booking: any) => !pendingBookingIds.has(booking.id)) };
  }

  async submit(customerId: string, bookingId: string, mimeType: string, bytes: Buffer) {
    if (!idPattern.test(bookingId)) throw new ApiError(400, "INVALID_BOOKING_ID", "Booking id is invalid");
    if (!verifyReceiptContent(bytes, mimeType)) throw new ApiError(400, "INVALID_RECEIPT", "Upload a valid JPEG, PNG, or WebP image up to 8 MB");
    const stored = await this.storage.put(bytes);
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${bookingId} FOR UPDATE`;
        const booking = await tx.booking.findFirst({ where: { id: bookingId, customerProfileId: customerId }, select: { id: true, customerProfileId: true, depositAmountToman: true, paymentStatus: true, status: true } });
        if (!booking || !booking.customerProfileId) throw new ApiError(404, "BOOKING_NOT_FOUND", "Booking not found");
        if (booking.depositAmountToman <= 0 || booking.paymentStatus !== "unpaid" || !DEPOSIT_ELIGIBLE_BOOKING_STATUSES.includes(booking.status)) throw new ApiError(409, "PAYMENT_NOT_AVAILABLE", "This booking is not awaiting a deposit");
        const activeCard = await tx.paymentCardSettings.findUnique({ where: { id: "primary" }, select: { isActive: true } });
        if (!activeCard?.isActive) throw new ApiError(409, "PAYMENT_METHOD_UNAVAILABLE", "Manual card payment is not currently available");
        const pending = await tx.paymentSubmission.findFirst({ where: { bookingId, status: "pending" }, select: { id: true } });
        if (pending) throw new ApiError(409, "PAYMENT_REVIEW_PENDING", "A receipt is already awaiting review");
        const row = await tx.paymentSubmission.create({ data: { bookingId, customerProfileId: customerId, depositAmountToman: booking.depositAmountToman, receiptStorageKey: stored.storageKey, receiptMimeType: mimeType, receiptByteSize: stored.byteSize, receiptSha256: stored.sha256 } });
        await tx.activityLog.create({ data: { actorType: "customer", actorCustomerId: customerId, action: "submit", entity: "paymentSubmission", entityId: row.id } });
        return dto(row);
      });
    } catch (error) {
      await this.storage.remove(stored.storageKey).catch(() => undefined);
      if (isSerializationConflict(error)) throw new ApiError(409, "PAYMENT_REVIEW_PENDING", "A conflicting payment submission was processed; refresh and try again");
      throw error;
    }
  }

  private guestTokenHash(token: string) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new ApiError(404, "GUEST_PAYMENT_ACCESS_INVALID", "Guest payment access is invalid or expired");
    return createHash("sha256").update(token, "utf8").digest("hex");
  }

  async createGuestAccess(bookingId: string) {
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${bookingId} FOR UPDATE`;
      const booking = await tx.booking.findUnique({ where: { id: bookingId }, select: { id: true, customerProfileId: true, status: true, paymentStatus: true, depositAmountToman: true } });
      if (!booking || booking.customerProfileId || booking.depositAmountToman <= 0 || booking.paymentStatus !== "unpaid" || !DEPOSIT_ELIGIBLE_BOOKING_STATUSES.includes(booking.status)) {
        throw new ApiError(409, "GUEST_PAYMENT_NOT_AVAILABLE", "Guest payment access cannot be created for this reservation");
      }
      await tx.guestPaymentAccess.create({ data: { bookingId, tokenHash: this.guestTokenHash(token), expiresAt } });
    });
    return { token, expiresAt: expiresAt.toISOString() };
  }

  async reissueGuestAccess(bookingId: string, adminId: string) {
    if (!idPattern.test(bookingId)) throw new ApiError(400, "INVALID_BOOKING_ID", "Booking id is invalid");
    const token = randomBytes(32).toString("base64url");
    const tokenHash = this.guestTokenHash(token);
    const expiresAt = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${bookingId} FOR UPDATE`;
      const booking = await tx.booking.findUnique({ where: { id: bookingId }, select: { id: true, customerProfileId: true, status: true, paymentStatus: true, depositAmountToman: true } });
      if (!booking) throw new ApiError(404, "BOOKING_NOT_FOUND", "Booking not found");
      if (booking.customerProfileId !== null || booking.depositAmountToman <= 0 || booking.paymentStatus !== "unpaid" || !DEPOSIT_ELIGIBLE_BOOKING_STATUSES.includes(booking.status)) {
        throw new ApiError(409, "GUEST_PAYMENT_NOT_AVAILABLE", "Guest payment access cannot be issued for this reservation");
      }
      const issuedAt = new Date();
      const expiry = new Date(issuedAt.getTime() + 90 * 24 * 60 * 60 * 1000);
      const existing = await tx.guestPaymentAccess.findUnique({ where: { bookingId }, select: { id: true } });
      const access = existing
        ? await tx.guestPaymentAccess.update({ where: { id: existing.id }, data: { tokenHash, expiresAt: expiry, revokedAt: null, attemptWindowStartedAt: null, attemptCount: 0 } })
        : await tx.guestPaymentAccess.create({ data: { bookingId, tokenHash, expiresAt: expiry, revokedAt: null, attemptWindowStartedAt: null, attemptCount: 0 } });
      await tx.activityLog.create({ data: { actorType: "admin", actorAdminId: adminId, action: "reissue", entity: "guestPaymentAccess", entityId: access.id, detail: null } });
      return expiry;
    });
    return { token, expiresAt: expiresAt.toISOString() };
  }

  private async guestAccess(token: string, consumeAttempt = false) {
    const tokenHash = this.guestTokenHash(token);
    const access = await this.prisma.guestPaymentAccess.findUnique({ where: { tokenHash }, include: { booking: { select: { id: true, customerProfileId: true, jalaliDate: true, timeSlot: true, status: true, paymentStatus: true, depositAmountToman: true } } } });
    if (!access) throw new ApiError(404, "GUEST_PAYMENT_ACCESS_INVALID", "Guest payment access is invalid or expired");
    const now = new Date();
    if (access.revokedAt || access.expiresAt <= now || access.booking.customerProfileId || !DEPOSIT_ELIGIBLE_BOOKING_STATUSES.includes(access.booking.status) || access.booking.paymentStatus !== "unpaid" || access.booking.depositAmountToman <= 0) {
      if (!access.revokedAt && (access.expiresAt <= now || !DEPOSIT_ELIGIBLE_BOOKING_STATUSES.includes(access.booking.status) || access.booking.paymentStatus !== "unpaid")) {
        await this.prisma.guestPaymentAccess.updateMany({ where: { id: access.id, revokedAt: null }, data: { revokedAt: now } });
      }
      throw new ApiError(404, "GUEST_PAYMENT_ACCESS_INVALID", "Guest payment access is invalid or expired");
    }
    if (consumeAttempt) {
      return this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "GuestPaymentAccess" WHERE "id" = ${access.id} FOR UPDATE`;
        const current = await tx.guestPaymentAccess.findUnique({ where: { id: access.id }, include: { booking: { select: { id: true, customerProfileId: true, jalaliDate: true, timeSlot: true, status: true, paymentStatus: true, depositAmountToman: true } } } });
        if (!current || current.revokedAt || current.expiresAt <= now || current.booking.customerProfileId || !DEPOSIT_ELIGIBLE_BOOKING_STATUSES.includes(current.booking.status) || current.booking.paymentStatus !== "unpaid") throw new ApiError(404, "GUEST_PAYMENT_ACCESS_INVALID", "Guest payment access is invalid or expired");
        const windowStarted = current.attemptWindowStartedAt as Date | null;
        const inWindow = windowStarted && now.getTime() - windowStarted.getTime() < 60 * 60 * 1000;
        if (inWindow && current.attemptCount >= 10) throw new ApiError(429, "GUEST_PAYMENT_RATE_LIMITED", "Too many receipt submission attempts; try again later");
        await tx.guestPaymentAccess.update({ where: { id: current.id }, data: inWindow ? { attemptCount: { increment: 1 } } : { attemptWindowStartedAt: now, attemptCount: 1 } });
        return current;
      });
    }
    return access;
  }

  async guestPayment(token: string) {
    const access = await this.guestAccess(token);
    const [card, submissions] = await Promise.all([
      this.publicCard(),
      this.prisma.paymentSubmission.findMany({ where: { guestPaymentAccessId: access.id }, include: { booking: { select: { customerName: true, customerPhone: true, jalaliDate: true, timeSlot: true, status: true, paymentStatus: true } } }, orderBy: [{ submittedAt: "desc" }, { id: "desc" }], take: 100 }),
    ]);
    return {
      card,
      booking: { id: access.booking.id, jalaliDate: access.booking.jalaliDate, timeSlot: access.booking.timeSlot, status: access.booking.status, paymentStatus: access.booking.paymentStatus, depositAmountToman: access.booking.depositAmountToman },
      attempts: submissions.map(dto),
      expiresAt: access.expiresAt.toISOString(),
    };
  }

  async submitGuest(token: string, mimeType: string, encoded: string) {
    const access = await this.guestAccess(token, true);
    if (encoded.length % 4 !== 0 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) throw new ApiError(400, "INVALID_RECEIPT", "Receipt encoding is invalid");
    const bytes = Buffer.from(encoded, "base64");
    if (bytes.toString("base64") !== encoded) throw new ApiError(400, "INVALID_RECEIPT", "Receipt encoding is invalid");
    if (!verifyReceiptContent(bytes, mimeType)) throw new ApiError(400, "INVALID_RECEIPT", "Upload a valid JPEG, PNG, or WebP image up to 8 MB");
    const stored = await this.storage.put(bytes);
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${access.booking.id} FOR UPDATE`;
        const currentAccess = await tx.guestPaymentAccess.findUnique({ where: { id: access.id }, include: { booking: { select: { id: true, customerProfileId: true, status: true, paymentStatus: true, depositAmountToman: true } } } });
        if (!currentAccess || currentAccess.revokedAt || currentAccess.expiresAt <= new Date() || currentAccess.booking.customerProfileId || !DEPOSIT_ELIGIBLE_BOOKING_STATUSES.includes(currentAccess.booking.status) || currentAccess.booking.paymentStatus !== "unpaid" || currentAccess.booking.depositAmountToman <= 0) throw new ApiError(404, "GUEST_PAYMENT_ACCESS_INVALID", "Guest payment access is invalid or expired");
        const activeCard = await tx.paymentCardSettings.findUnique({ where: { id: "primary" }, select: { isActive: true } });
        if (!activeCard?.isActive) throw new ApiError(409, "PAYMENT_METHOD_UNAVAILABLE", "Manual card payment is not currently available");
        const pending = await tx.paymentSubmission.findFirst({ where: { bookingId: access.booking.id, status: "pending" }, select: { id: true } });
        if (pending) throw new ApiError(409, "PAYMENT_REVIEW_PENDING", "A receipt is already awaiting review");
        const row = await tx.paymentSubmission.create({ data: { bookingId: access.booking.id, customerProfileId: null, guestPaymentAccessId: access.id, depositAmountToman: currentAccess.booking.depositAmountToman, receiptStorageKey: stored.storageKey, receiptMimeType: mimeType, receiptByteSize: stored.byteSize, receiptSha256: stored.sha256 } });
        await tx.activityLog.create({ data: { actorType: "guest", action: "submit", entity: "paymentSubmission", entityId: row.id } });
        return dto(row);
      });
    } catch (error) {
      await this.storage.remove(stored.storageKey).catch(() => undefined);
      if (isSerializationConflict(error)) throw new ApiError(409, "PAYMENT_REVIEW_PENDING", "A conflicting payment submission was processed; refresh and try again");
      throw error;
    }
  }

  async guestReceiptForToken(token: string, submissionId: string) {
    const access = await this.guestAccess(token);
    const row = await this.prisma.paymentSubmission.findFirst({ where: { id: submissionId, guestPaymentAccessId: access.id }, select: { receiptStorageKey: true, receiptMimeType: true, receiptByteSize: true } });
    if (!row || !keyPattern.test(row.receiptStorageKey)) throw new ApiError(404, "RECEIPT_NOT_FOUND", "Receipt not found");
    return { ...row, bytes: await this.storage.get(row.receiptStorageKey) };
  }

  async listAdmin(status?: string) {
    if (status && !["pending", "approved", "rejected"].includes(status)) throw new ApiError(400, "INVALID_PAYMENT_STATUS", "Payment status is invalid");
    const rows = await this.prisma.paymentSubmission.findMany({ where: status ? { status } : {}, include: { booking: { select: { customerName: true, customerPhone: true, jalaliDate: true, timeSlot: true, status: true, paymentStatus: true } } }, orderBy: [{ submittedAt: "desc" }, { id: "desc" }], take: 200 });
    return rows.map(dto);
  }

  async receiptForCustomer(submissionId: string, customerId: string) {
    const row = await this.prisma.paymentSubmission.findFirst({ where: { id: submissionId, customerProfileId: customerId }, select: { receiptStorageKey: true, receiptMimeType: true, receiptByteSize: true } });
    if (!row || !keyPattern.test(row.receiptStorageKey)) throw new ApiError(404, "RECEIPT_NOT_FOUND", "Receipt not found");
    return { ...row, bytes: await this.storage.get(row.receiptStorageKey) };
  }

  async receiptForAdmin(submissionId: string) {
    const row = await this.prisma.paymentSubmission.findUnique({ where: { id: submissionId }, select: { receiptStorageKey: true, receiptMimeType: true, receiptByteSize: true } });
    if (!row || !keyPattern.test(row.receiptStorageKey)) throw new ApiError(404, "RECEIPT_NOT_FOUND", "Receipt not found");
    return { ...row, bytes: await this.storage.get(row.receiptStorageKey) };
  }

  async review(submissionId: string, adminId: string, decision: "approved" | "rejected", reason: string) {
    if (!idPattern.test(submissionId)) throw new ApiError(400, "INVALID_PAYMENT_ID", "Payment submission id is invalid");
    const note = reason.trim();
    if (decision === "rejected" && (note.length < 3 || note.length > 1000)) throw new ApiError(400, "REVIEW_REASON_REQUIRED", "A rejection reason of 3 to 1000 characters is required");
    if (decision === "approved" && note.length > 1000) throw new ApiError(400, "INVALID_REVIEW_REASON", "Review reason is too long");
    try {
      return await this.prisma.$transaction(async (tx) => {
      const current = await tx.paymentSubmission.findUnique({ where: { id: submissionId }, select: { id: true, bookingId: true, status: true, depositAmountToman: true } });
      if (!current) throw new ApiError(404, "PAYMENT_NOT_FOUND", "Payment submission not found");
      await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${current.bookingId} FOR UPDATE`;
      const submission = await tx.paymentSubmission.findUnique({ where: { id: submissionId } });
      if (!submission || submission.status !== "pending") throw new ApiError(409, "PAYMENT_ALREADY_REVIEWED", "This payment submission has already been reviewed");
      if (decision === "approved") {
        const booking = await tx.booking.findUnique({ where: { id: submission.bookingId }, select: { paymentStatus: true, depositAmountToman: true, status: true } });
        if (!booking || !DEPOSIT_ELIGIBLE_BOOKING_STATUSES.includes(booking.status) || booking.paymentStatus !== "unpaid" || booking.depositAmountToman !== submission.depositAmountToman || booking.depositAmountToman <= 0) throw new ApiError(409, "PAYMENT_STATE_CHANGED", "Booking payment state no longer matches this submission");
        await tx.booking.update({ where: { id: submission.bookingId }, data: { paymentStatus: "deposit_paid" } });
        await tx.guestPaymentAccess.updateMany({ where: { bookingId: submission.bookingId, revokedAt: null }, data: { revokedAt: new Date() } });
      }
      const changed = await tx.paymentSubmission.updateMany({ where: { id: submissionId, status: "pending" }, data: { status: decision, reviewReason: note || null, reviewedAt: new Date(), reviewedByAdminId: adminId } });
      if (changed.count !== 1) throw new ApiError(409, "PAYMENT_ALREADY_REVIEWED", "This payment submission has already been reviewed");
      await tx.activityLog.create({ data: { actorType: "admin", actorAdminId: adminId, action: decision, entity: "paymentSubmission", entityId: submissionId, detail: note || null } });
      return { id: submissionId, status: decision, reviewReason: note || null, reviewedAt: new Date().toISOString() };
      });
    } catch (error) {
      if (isSerializationConflict(error)) throw new ApiError(409, "PAYMENT_ALREADY_REVIEWED", "This payment submission was reviewed concurrently");
      throw error;
    }
  }
}
