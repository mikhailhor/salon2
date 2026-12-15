import assert from "node:assert/strict";
import test from "node:test";
import { listAdminCustomerBookings } from "../src/lib/adminManagementApi.ts";

const bookingRow = (index: number, customerId = "customer-42") => ({
  id: `pg-booking-${index}`, customerId: null, customerProfileId: customerId, categoryId: "root", subCategoryId: "service", serviceId: "service", specialistId: "specialist",
  durationMinutes: 75, date: "2035-01-02", jalaliDate: "1413/10/12", timeSlot: "09:00", status: index === 100 ? "completed" : "confirmed",
  totalPriceToman: 300_000 + index, depositAmountToman: 50_000, remainingToman: 250_000 + index,
  paymentStatus: index === 100 ? "paid" : "deposit_paid", notes: null, customerName: "Test customer", customerPhone: "5550100",
  customerEmail: null, createdAt: "2035-01-01T00:00:00.000Z", updatedAt: "2035-01-01T00:00:00.000Z",
});

test("customer dossier booking client fetches account-scoped pages and preserves separate account-owner IDs", async (t) => {
  const originalFetch = globalThis.fetch;
  const requested: URL[] = [];
  const requestInit: RequestInit[] = [];
  globalThis.fetch = async (input, init) => {
    requested.push(new URL(String(input), "http://salon.test"));
    requestInit.push(init || {});
    const page = Number(requested.at(-1)?.searchParams.get("page"));
    const rows = page === 1
      ? Array.from({ length: 100 }, (_, index) => bookingRow(index))
      : [bookingRow(100)];
    return new Response(JSON.stringify({ data: { data: rows, total: 101 } }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  const bookings = await listAdminCustomerBookings("customer-42");
  assert.equal(bookings.length, 101);
  assert.deepEqual(bookings.map((booking) => booking.id).slice(-2), ["pg-booking-99", "pg-booking-100"]);
  assert.equal(bookings[100].status, "completed");
  assert.equal(bookings[100].paymentStatus, "paid");
  assert.equal(bookings[100].serviceId, "service");
  assert.equal(bookings[100].date, "2035-01-02");
  assert.equal(bookings[100].totalPrice, 300_100);
  assert.equal(bookings[100].depositAmount, 50_000);
  assert.equal(bookings[100].remainingAmount, 250_100);
  assert.equal(requested.length, 2);
  assert.deepEqual(requested.map((url) => url.pathname), ["/api/admin/customers/customer-42/bookings", "/api/admin/customers/customer-42/bookings"]);
  assert.deepEqual(requested.map((url) => url.searchParams.get("customerId")), [null, null]);
  assert.deepEqual(requested.map((url) => url.searchParams.get("page")), ["1", "2"]);
  assert.deepEqual(requested.map((url) => url.searchParams.get("pageSize")), ["100", "100"]);
  assert.equal(requestInit.every((init) => init.credentials === "include" && init.cache === "no-store"), true);
});

test("customer booking client rejects invalid IDs and refuses cross-customer API rows", async (t) => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response(JSON.stringify({ data: { data: [bookingRow(1, "another-customer")], total: 1 } }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  await assert.rejects(() => listAdminCustomerBookings(""), /customerId is invalid/);
  await assert.rejects(() => listAdminCustomerBookings("x".repeat(101)), /customerId is invalid/);
  assert.equal(calls, 0);
  await assert.rejects(() => listAdminCustomerBookings("customer-42"), /another customer/);
});
