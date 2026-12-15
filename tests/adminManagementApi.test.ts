import assert from "node:assert/strict";
import test from "node:test";
import { adminAuthRequest, setAdminCsrfToken } from "../src/lib/adminAuthApi.ts";
import { fromApiBooking, fromApiCategory, fromApiSpecialist, toApiCategory, toApiHours } from "../src/lib/adminManagementApi.ts";

test("admin API adapters preserve database records and convert schedule/category fields explicitly", () => {
  const category = fromApiCategory({ id: "cat", slug: "cat", nameFa: "دسته", nameEn: "Category", descriptionFa: "", descriptionEn: "", image: null, icon: null, parentId: null, order: 4, isActive: false, color: null, priceToman: 1200, priceMaxToman: null, durationMinutes: 30, depositEnabled: false, depositType: "percent", depositValue: 0 });
  assert.equal(category.price, 1200); assert.equal(category.isActive, false); assert.equal(category.order, 4);
  assert.deepEqual(toApiCategory({ nameFa: "جدید", price: 2000, isActive: true }), { nameFa: "جدید", isActive: true, priceToman: 2000 });
  const specialist = fromApiSpecialist({ id: "sp", name: "Expert", nameEn: null, role: "", bio: "", image: "", phone: null, isActive: true, capacityPerSlot: 1, categoryIds: ["cat"], daysOff: [], workingHours: [{ dayOfWeek: 1, isWorking: true, startMinute: 540, endMinute: 1020, breaks: [{ startMinute: 720, endMinute: 750 }] }] });
  assert.equal(specialist.workingHours[0].start, "09:00"); assert.equal(specialist.workingHours[0].breaks?.[0].end, "12:30");
  assert.deepEqual(toApiHours(specialist.workingHours), [{ dayOfWeek: 1, isWorking: true, startMinute: 540, endMinute: 1020, breaks: [{ startMinute: 720, endMinute: 750 }] }]);
  const booking = fromApiBooking({ id: "b", customerId: null, customerProfileId: "account-1", categoryId: "cat", subCategoryId: null, serviceId: "service", specialistId: "sp", durationMinutes: 60, date: "2035-01-02", jalaliDate: "1413/10/12", timeSlot: "09:00", status: "pending", totalPriceToman: 300, depositAmountToman: 50, remainingToman: 250, paymentStatus: "unpaid", notes: null, customerName: "Test", customerPhone: "5550100", customerEmail: null, createdAt: "2035-01-01T00:00:00Z", updatedAt: "2035-01-01T00:00:00Z" });
  assert.equal(booking.customerId, ""); assert.equal(booking.customerProfileId, "account-1");
  assert.equal(booking.totalPrice, 300); assert.equal(booking.remainingAmount, 250); assert.equal(booking.paymentStatus, "unpaid");
  assert.equal(booking.serviceId, "service"); assert.equal(booking.durationMinutes, 60);
});

test("admin write requests include only the in-memory session CSRF token and suppress duplicate concurrent submits", async (t) => {
  const originalFetch = globalThis.fetch;
  let calls = 0; let observedToken = "";
  globalThis.fetch = async (_input, init) => { calls++; observedToken = new Headers(init?.headers).get("X-CSRF-Token") || ""; await new Promise((resolve) => setTimeout(resolve, 10)); return new Response(JSON.stringify({ data: { ok: true } }), { status: 200, headers: { "Content-Type": "application/json" } }); };
  t.after(() => { globalThis.fetch = originalFetch; setAdminCsrfToken(null); });
  setAdminCsrfToken("csrf-from-server-session");
  const input = { method: "PATCH", body: JSON.stringify({ isActive: false }) };
  const [first, second] = await Promise.all([adminAuthRequest<{ ok: boolean }>("/api/admin/specialists/sp-1", input), adminAuthRequest<{ ok: boolean }>("/api/admin/specialists/sp-1", input)]);
  assert.equal(calls, 1); assert.equal(observedToken, "csrf-from-server-session"); assert.deepEqual(first, { ok: true }); assert.deepEqual(second, { ok: true });
});
