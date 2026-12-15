import assert from "node:assert/strict";
import test from "node:test";
import { deflateSync } from "node:zlib";
import { ManualCardPaymentService, verifyReceiptContent } from "../src/services/manualCardPaymentService.js";

const crcTable = Array.from({ length: 256 }, (_, index) => { let value = index; for (let bit = 0; bit < 8; bit++) value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1); return value >>> 0; });
function crc32(bytes: Buffer) { let crc = 0xffffffff; for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8); return (crc ^ 0xffffffff) >>> 0; }
function pngChunk(type: string, data: Buffer) { const header = Buffer.alloc(4); header.writeUInt32BE(data.length); const body = Buffer.concat([Buffer.from(type), data]); const checksum = Buffer.alloc(4); checksum.writeUInt32BE(crc32(body)); return Buffer.concat([header, body, checksum]); }
const header = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]);
const onePixelPng = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pngChunk("IHDR", header), pngChunk("IDAT", deflateSync(Buffer.from([0, 0, 0, 0, 0]))), pngChunk("IEND", Buffer.alloc(0))]);

test("manual payment receipt validation checks actual image structure and MIME rather than trusting the upload label", () => {
  assert.equal(verifyReceiptContent(onePixelPng, "image/png"), true);
  assert.equal(verifyReceiptContent(onePixelPng, "image/jpeg"), false);
  assert.equal(verifyReceiptContent(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(40).fill(0)]), "image/png"), false);
  assert.equal(verifyReceiptContent(Buffer.alloc(8 * 1024 * 1024 + 1), "image/png"), false);
  assert.equal(verifyReceiptContent(onePixelPng, "image/svg+xml"), false);
});

test("card settings stay inactive until a manager supplies valid destination details", async () => {
  let writes = 0;
  const prisma: any = {
    paymentCardSettings: { findUnique: async () => null, upsert: async () => { writes += 1; } },
    activityLog: { create: async () => { writes += 1; } },
    $transaction: async (callback: (tx: any) => Promise<unknown>) => callback(prisma),
  };
  const service = new ManualCardPaymentService(prisma, {} as never);
  assert.deepEqual(await service.publicCard(), null);
  assert.deepEqual(await service.getCardSettings(), { accountName: "", cardNumber: "", bankName: "", isActive: false, updatedAt: null });
  await assert.rejects(service.saveCardSettings({ accountName: "", cardNumber: "", bankName: "", isActive: true }, "admin-id"), { code: "INVALID_CARD_SETTINGS" });
  assert.equal(writes, 0, "invalid/incomplete settings must never be persisted");
});
