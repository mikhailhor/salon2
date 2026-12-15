import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { ManualCardPaymentService } from "../src/services/manualCardPaymentService.js";

function fakePrisma({ booking, existing = null }: { booking: Record<string, unknown> | null; existing?: Record<string, unknown> | null }) {
  const state: { booking: Record<string, unknown> | null; access: Record<string, unknown> | null; created: number; updated: number; logs: any[]; locked: string[] } = {
    booking, access: existing, created: 0, updated: 0, logs: [], locked: [],
  };
  const prisma: any = {
    booking: { findUnique: async () => state.booking },
    guestPaymentAccess: {
      findUnique: async () => state.access ? { id: state.access.id } : null,
      create: async ({ data }: any) => { state.created++; state.access = { id: "guest-access-created", ...data }; return state.access; },
      update: async ({ where, data }: any) => { state.updated++; state.access = { ...state.access, ...data }; return state.access; },
    },
    activityLog: { create: async ({ data }: any) => { state.logs.push(data); return data; } },
    $queryRaw: async (_strings: TemplateStringsArray, ...values: unknown[]) => { state.locked.push(String(values[0])); return []; },
    $transaction: async (callback: (tx: any) => Promise<unknown>) => callback(prisma),
  };
  return { prisma, state };
}

const eligibleBooking = () => ({ id: "guest-booking-1", customerProfileId: null, status: "pending", paymentStatus: "unpaid", depositAmountToman: 12000 });

test("admin guest-link reissue rotates an existing grant, resets its lifetime and rate limit, and audits no plaintext", async () => {
  const oldTokenHash = "a".repeat(64);
  const { prisma, state } = fakePrisma({ booking: eligibleBooking(), existing: {
    id: "guest-access-existing", bookingId: "guest-booking-1", tokenHash: oldTokenHash,
    expiresAt: new Date("2020-01-01T00:00:00.000Z"), revokedAt: new Date(),
    attemptWindowStartedAt: new Date("2020-01-01T00:00:00.000Z"), attemptCount: 10,
  } });
  const result = await new ManualCardPaymentService(prisma, {} as never).reissueGuestAccess("guest-booking-1", "admin-1");
  assert.match(result.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(state.locked[0], "guest-booking-1", "booking row is locked before it is revalidated");
  assert.equal(state.created, 0);
  assert.equal(state.updated, 1);
  assert.equal(state.access?.tokenHash, createHash("sha256").update(result.token).digest("hex"));
  assert.notEqual(state.access?.tokenHash, result.token);
  assert.notEqual(state.access?.tokenHash, oldTokenHash);
  assert.equal(state.access?.revokedAt, null);
  assert.equal(state.access?.attemptWindowStartedAt, null);
  assert.equal(state.access?.attemptCount, 0);
  const expiry = new Date(result.expiresAt).getTime();
  assert.ok(expiry - Date.now() > 89 * 24 * 60 * 60 * 1000);
  assert.ok(expiry - Date.now() <= 90 * 24 * 60 * 60 * 1000);
  assert.equal(state.logs.length, 1);
  assert.equal(state.logs[0].actorAdminId, "admin-1");
  assert.equal(state.logs[0].action, "reissue");
  assert.equal(state.logs[0].entity, "guestPaymentAccess");
  assert.equal(state.logs[0].detail, null);
  assert.equal(JSON.stringify(state).includes(result.token), false, "raw token is returned to caller but never appears in persistence or audit state");
});

test("admin guest-link reissue creates a grant only for an unpaid eligible guest booking", async () => {
  const { prisma, state } = fakePrisma({ booking: eligibleBooking() });
  const result = await new ManualCardPaymentService(prisma, {} as never).reissueGuestAccess("guest-booking-1", "admin-2");
  assert.equal(state.created, 1);
  assert.equal(state.updated, 0);
  assert.equal(state.access?.bookingId, "guest-booking-1");
  assert.equal(state.access?.tokenHash, createHash("sha256").update(result.token).digest("hex"));
});

test("admin guest-link reissue rechecks server-owned booking eligibility and changes nothing on rejection", async () => {
  for (const booking of [
    null,
    { ...eligibleBooking(), customerProfileId: "customer-profile-1" },
    { ...eligibleBooking(), paymentStatus: "deposit_paid" },
    { ...eligibleBooking(), depositAmountToman: 0 },
    ...["cancelled", "rejected", "completed", "no_show"].map((status) => ({ ...eligibleBooking(), status })),
  ]) {
    const { prisma, state } = fakePrisma({ booking });
    const service = new ManualCardPaymentService(prisma, {} as never);
    await assert.rejects(service.reissueGuestAccess("guest-booking-1", "admin-3"), (error: any) => [404, 409].includes(error.statusCode));
    assert.equal(state.created, 0);
    assert.equal(state.updated, 0);
    assert.equal(state.logs.length, 0);
    assert.equal(state.locked[0], "guest-booking-1");
  }
});
