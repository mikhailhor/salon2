import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../src/app.js";
import type { AdminAuthService } from "../src/services/adminAuthService.js";
import { AdminBookingService, ADMIN_BOOKING_STATUS_TRANSITIONS, type AdminBooking, type AdminBookingRepository } from "../src/services/adminBookingService.js";
import type { BookingStatus } from "../src/domain/models.js";

const origin = "http://127.0.0.1:5173";
const token = "d".repeat(32);
const initial: AdminBooking = {
  id: "matrix-booking", customerId: null, categoryId: "cat", subCategoryId: "sub", serviceId: "sub", specialistId: "sp",
  date: "2035-01-02", jalaliDate: "1413/10/12", timeSlot: "09:00", startMinute: 540, durationMinutes: 60,
  status: "pending", totalPriceToman: 300_000, depositAmountToman: 50_000, remainingToman: 250_000,
  paymentStatus: "unpaid", notes: null, customerName: "Test customer", customerPhone: "5550100", customerEmail: null,
  createdAt: "2035-01-01T00:00:00.000Z", updatedAt: "2035-01-01T00:00:00.000Z",
};
class MemoryBookings implements AdminBookingRepository {
  row = { ...initial };
  async listBookings() { return { data: [this.row], total: 1 }; }
  async findBooking(id: string) { return id === this.row.id ? { ...this.row } : null; }
  async updateStatus(id: string, from: BookingStatus, status: BookingStatus) {
    if (id !== this.row.id || this.row.status !== from) return null;
    this.row = { ...this.row, status };
    return { ...this.row };
  }
}
function setup() {
  const bookings = new MemoryBookings();
  const auth = { authenticate: async (raw?: string) => raw === token ? { id: "admin", username: "owner" } : null, verifyCsrf: async (raw?: string, csrf?: string) => raw === token && csrf === "valid" } as unknown as AdminAuthService;
  const app = buildApp({} as never, { adminAuth: auth, adminBookings: new AdminBookingService(bookings), allowedAdminOrigins: [origin] });
  return { app, bookings, headers: { origin, cookie: `linda_admin_session=${token}`, "x-csrf-token": "valid" } };
}

test("admin booking API accepts exactly the explicit transition matrix and rejects every other pair", async (t) => {
  const { app, bookings, headers } = setup();
  t.after(() => app.close());
  const statuses = Object.keys(ADMIN_BOOKING_STATUS_TRANSITIONS) as BookingStatus[];
  for (const from of statuses) {
    for (const to of statuses) {
      bookings.row = { ...initial, status: from };
      const response = await app.inject({
        method: "PATCH", url: `/api/admin/bookings/${initial.id}/status`, headers,
        payload: { status: to, expectedStatus: from },
      });
      const allowed = ADMIN_BOOKING_STATUS_TRANSITIONS[from].includes(to);
      assert.equal(response.statusCode, allowed ? 200 : 409, `${from} -> ${to}`);
      assert.equal(bookings.row.status, allowed ? to : from, `${from} -> ${to} must not apply an illegal state`);
      assert.equal(bookings.row.paymentStatus, initial.paymentStatus);
      assert.equal(bookings.row.totalPriceToman, initial.totalPriceToman);
      assert.equal(bookings.row.depositAmountToman, initial.depositAmountToman);
      assert.equal(bookings.row.remainingToman, initial.remainingToman);
    }
  }
  assert.equal(ADMIN_BOOKING_STATUS_TRANSITIONS.cancelled.includes("completed"), false);
  assert.equal(ADMIN_BOOKING_STATUS_TRANSITIONS.rejected.includes("confirmed"), false);
  assert.equal(ADMIN_BOOKING_STATUS_TRANSITIONS.completed.includes("cancelled"), false);
  assert.equal(ADMIN_BOOKING_STATUS_TRANSITIONS.no_show.includes("completed"), false);
});

test("parallel conflicting status changes with the same expected status allow only one request", async (t) => {
  const { app, bookings, headers } = setup();
  t.after(() => app.close());
  const [confirm, cancel] = await Promise.all([
    app.inject({ method: "PATCH", url: `/api/admin/bookings/${initial.id}/status`, headers, payload: { status: "confirmed", expectedStatus: "pending" } }),
    app.inject({ method: "PATCH", url: `/api/admin/bookings/${initial.id}/status`, headers, payload: { status: "cancelled", expectedStatus: "pending" } }),
  ]);
  assert.deepEqual([confirm.statusCode, cancel.statusCode].sort(), [200, 409]);
  assert.ok(["confirmed", "cancelled"].includes(bookings.row.status));
  const stale = await app.inject({ method: "PATCH", url: `/api/admin/bookings/${initial.id}/status`, headers, payload: { status: "completed", expectedStatus: "pending" } });
  assert.equal(stale.statusCode, 409);
});
