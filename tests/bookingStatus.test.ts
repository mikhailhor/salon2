import assert from "node:assert/strict";
import test from "node:test";
import { BOOKING_STATUS_TRANSITIONS, canAccessCustomerDashboard } from "../src/lib/bookingStatus.ts";

test("management UI exposes only the documented targets and treats terminal booking states as final", () => {
  assert.deepEqual(BOOKING_STATUS_TRANSITIONS, {
    pending: ["awaiting_payment", "confirmed", "cancelled", "rejected"],
    awaiting_payment: ["pending", "confirmed", "cancelled", "rejected"],
    confirmed: ["completed", "cancelled", "no_show"],
    completed: [], cancelled: [], rejected: [], no_show: [],
  });
  assert.equal(BOOKING_STATUS_TRANSITIONS.cancelled.includes("completed"), false);
  assert.equal(BOOKING_STATUS_TRANSITIONS.rejected.includes("confirmed"), false);
  assert.equal(BOOKING_STATUS_TRANSITIONS.completed.includes("cancelled"), false);
  assert.equal(BOOKING_STATUS_TRANSITIONS.no_show.includes("completed"), false);
});

test("manager and customer identities remain separate for customer dashboard access", () => {
  assert.equal(canAccessCustomerDashboard({ role: "customer" }), true);
  assert.equal(canAccessCustomerDashboard({ role: "admin" }), false);
  assert.equal(canAccessCustomerDashboard(null), false);
  assert.equal(canAccessCustomerDashboard(undefined), false);
});
