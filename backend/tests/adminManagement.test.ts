import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../src/app.js";
import { AdminSpecialistService, type AdminSpecialistRepository } from "../src/services/adminSpecialistService.js";
import { AdminSettingsService, type AdminSettingsRepository } from "../src/services/adminSettingsService.js";
import { AdminBookingService, type AdminBooking, type AdminBookingRepository } from "../src/services/adminBookingService.js";
import type { SpecialistRecord, WorkingHourRecord } from "../src/domain/models.js";
import type { AdminAuthService } from "../src/services/adminAuthService.js";

const origin = "http://127.0.0.1:5173", token = "b".repeat(32);
const week = (): WorkingHourRecord[] => Array.from({ length: 7 }, (_, dayOfWeek) => ({ dayOfWeek, isWorking: dayOfWeek === 1, startMinute: 540, endMinute: 1020, breaks: dayOfWeek === 1 ? [{ startMinute: 720, endMinute: 750 }] : [] }));
class Specialists implements AdminSpecialistRepository {
  rows = new Map<string, SpecialistRecord>();
  categories = new Map([["root-cat", true], ["active-sub", true], ["inactive-cat", false]]);
  async listAllSpecialists() { return [...this.rows.values()]; }
  async validateCategoryIds(ids: string[]) { return ids.every((id) => this.categories.get(id) === true); }
  async specialistExists(id: string) { return this.rows.has(id); }
  async createSpecialist(input: any) { const row: SpecialistRecord = { id: "sp-1", name: input.name, nameEn: input.nameEn ?? null, role: input.role ?? "", bio: input.bio ?? "", image: input.image ?? "", phone: input.phone ?? null, isActive: input.isActive ?? true, capacityPerSlot: input.capacityPerSlot ?? 1, categoryIds: input.categoryIds ?? [], workingHours: input.workingHours ?? [], daysOff: [] }; this.rows.set(row.id, row); return row; }
  async updateSpecialist(id: string, patch: any) { const row = { ...this.rows.get(id)!, ...patch }; this.rows.set(id, row); return row; }
  async setWorkingHours(id: string, hours: WorkingHourRecord[]) { const row = { ...this.rows.get(id)!, workingHours: hours }; this.rows.set(id, row); return row; }
  async addDayOff(id: string, date: string) { const row = this.rows.get(id)!; row.daysOff = [...new Set([...row.daysOff, date])]; return row.daysOff; }
  async removeDayOff(id: string, date: string) { const row = this.rows.get(id)!; row.daysOff = row.daysOff.filter((value) => value !== date); return row.daysOff; }
}
class Settings implements AdminSettingsRepository {
  settings = { enabled: false, type: "percent" as const, value: 0 };
  holidays = new Map<string, string | null>();
  async getSettings() { return this.settings; }
  async saveSettings(value: any) { this.settings = value; return value; }
  async listHolidays() { return [...this.holidays].map(([date, label]) => ({ date, label })); }
  async addHoliday(date: string, label: string | null) { if (this.holidays.has(date)) throw new Error("duplicate"); this.holidays.set(date, label); return { date, label }; }
  async updateHoliday(date: string, label: string | null) { if (!this.holidays.has(date)) return null as never; this.holidays.set(date, label); return { date, label }; }
}
const booking: AdminBooking = { id: "book-1", customerId: null, categoryId: "cat", subCategoryId: null, serviceId: "service", specialistId: "sp-1", date: "2035-01-02", jalaliDate: "1413/10/12", timeSlot: "09:00", startMinute: 540, durationMinutes: 60, status: "pending", totalPriceToman: 300000, depositAmountToman: 50000, remainingToman: 250000, paymentStatus: "unpaid", notes: null, customerName: "Test customer", customerPhone: "5550100", customerEmail: null, createdAt: "2035-01-01T00:00:00.000Z", updatedAt: "2035-01-01T00:00:00.000Z" };
class Bookings implements AdminBookingRepository {
  row = { ...booking };
  async listBookings(query: any) { const rows = [this.row].filter((row) => (!query.status || row.status === query.status) && (!query.date || row.date === query.date) && (!query.specialistId || row.specialistId === query.specialistId) && (!query.customerId || row.customerId === query.customerId)); return { data: rows.slice((query.page - 1) * query.pageSize, query.page * query.pageSize), total: rows.length }; }
  async findBooking(id: string) { return id === this.row.id ? { ...this.row } : null; }
  async updateStatus(_id: string, from: any, status: any) { if (this.row.status !== from) return null; this.row = { ...this.row, status }; return { ...this.row }; }
}
function setup() {
  const specialists = new Specialists(), settings = new Settings(), bookings = new Bookings();
  const auth = { authenticate: async (raw?: string) => raw === token ? { id: "admin", username: "owner" } : null, verifyCsrf: async (raw?: string, csrf?: string) => raw === token && csrf === "valid-csrf" } as unknown as AdminAuthService;
  const app = buildApp({} as never, { adminAuth: auth, adminSpecialists: new AdminSpecialistService(specialists), adminSettings: new AdminSettingsService(settings), adminBookings: new AdminBookingService(bookings), allowedAdminOrigins: [origin] });
  const headers = { origin, cookie: `linda_admin_session=${token}`, "x-csrf-token": "valid-csrf" };
  return { app, specialists, settings, bookings, headers };
}

test("admin mutation routes require session, exact origin, and valid CSRF; unknown fields rejected", async (t) => {
  const { app, headers } = setup(); t.after(() => app.close());
  const unauth = await app.inject({ method: "POST", url: "/api/admin/specialists", payload: { name: "New" }, headers: { origin } });
  assert.equal(unauth.statusCode, 401);
  const originFail = await app.inject({ method: "POST", url: "/api/admin/specialists", payload: { name: "New" }, headers: { ...headers, origin: "https://evil.example" } });
  assert.equal(originFail.statusCode, 403);
  const csrfFail = await app.inject({ method: "POST", url: "/api/admin/specialists", payload: { name: "New" }, headers: { origin, cookie: headers.cookie } });
  assert.equal(csrfFail.statusCode, 403);
  const extra = await app.inject({ method: "POST", url: "/api/admin/specialists", payload: { name: "New", isOwner: true }, headers });
  assert.equal(extra.statusCode, 400);
});

test("specialist API creates unavailable-by-default profile, preserves omitted fields, and validates categories and capacity", async (t) => {
  const { app, headers, specialists } = setup(); t.after(() => app.close());
  const created = await app.inject({ method: "POST", url: "/api/admin/specialists", headers, payload: { name: "Test specialist", categoryIds: ["root-cat"] } });
  assert.equal(created.statusCode, 201);
  assert.equal(created.json().data.workingHours.length, 0);
  const updated = await app.inject({ method: "PATCH", url: "/api/admin/specialists/sp-1", headers, payload: { role: "Stylist" } });
  assert.equal(updated.statusCode, 200); assert.equal(updated.json().data.name, "Test specialist");
  assert.equal(updated.json().data.role, "Stylist");
  const missingCategory = await app.inject({ method: "PATCH", url: "/api/admin/specialists/sp-1", headers, payload: { categoryIds: ["missing"] } });
  assert.equal(missingCategory.statusCode, 422);
  assert.match(missingCategory.json().error.message, /missing or inactive/);
  const inactiveCategory = await app.inject({ method: "PATCH", url: "/api/admin/specialists/sp-1", headers, payload: { categoryIds: ["inactive-cat"] } });
  assert.equal(inactiveCategory.statusCode, 422);
  const activeSubcategory = await app.inject({ method: "PATCH", url: "/api/admin/specialists/sp-1", headers, payload: { categoryIds: ["active-sub"] } });
  assert.equal(activeSubcategory.statusCode, 200);
  assert.deepEqual(activeSubcategory.json().data.categoryIds, ["active-sub"]);
  const badCapacity = await app.inject({ method: "PATCH", url: "/api/admin/specialists/sp-1", headers, payload: { capacityPerSlot: 0 } });
  assert.equal(badCapacity.statusCode, 400);
  assert.equal((await specialists.listAllSpecialists()).length, 1);
});

test("weekly hours require seven unique days with valid ranges and non-overlapping contained breaks", async (t) => {
  const { app, headers } = setup(); t.after(() => app.close());
  await app.inject({ method: "POST", url: "/api/admin/specialists", headers, payload: { name: "Hours test" } });
  const valid = await app.inject({ method: "PUT", url: "/api/admin/specialists/sp-1/working-hours", headers, payload: { workingHours: week() } });
  assert.equal(valid.statusCode, 200); assert.equal(valid.json().data.workingHours.length, 7);
  const overlap = week(); overlap[1].breaks = [{ startMinute: 600, endMinute: 750 }, { startMinute: 700, endMinute: 800 }];
  const invalid = await app.inject({ method: "PUT", url: "/api/admin/specialists/sp-1/working-hours", headers, payload: { workingHours: overlap } });
  assert.equal(invalid.statusCode, 400); assert.equal(invalid.json().error.code, "OVERLAPPING_BREAKS");
  const fewer = await app.inject({ method: "PUT", url: "/api/admin/specialists/sp-1/working-hours", headers, payload: { workingHours: week().slice(1) } });
  assert.equal(fewer.statusCode, 400);
});

test("specialist day-off add/remove and settings/holiday APIs validate dates and deposit values", async (t) => {
  const { app, headers } = setup(); t.after(() => app.close());
  await app.inject({ method: "POST", url: "/api/admin/specialists", headers, payload: { name: "Day off test" } });
  assert.equal((await app.inject({ method: "POST", url: "/api/admin/specialists/sp-1/days-off", headers, payload: { date: "2036-04-12" } })).statusCode, 200);
  assert.equal((await app.inject({ method: "DELETE", url: "/api/admin/specialists/sp-1/days-off/2036-04-12", headers })).statusCode, 200);
  const badDate = await app.inject({ method: "POST", url: "/api/admin/holidays", headers, payload: { date: "2036-02-31" } }); assert.equal(badDate.statusCode, 400);
  const holiday = await app.inject({ method: "POST", url: "/api/admin/holidays", headers, payload: { date: "2036-04-12", label: "Holiday" } }); assert.equal(holiday.statusCode, 201);
  const updateHoliday = await app.inject({ method: "PATCH", url: "/api/admin/holidays/2036-04-12", headers, payload: { label: "New label" } }); assert.equal(updateHoliday.statusCode, 200);
  const settings = await app.inject({ method: "PUT", url: "/api/admin/booking-settings", headers, payload: { enabled: true, type: "percent", value: 25 } }); assert.equal(settings.statusCode, 200);
  const invalid = await app.inject({ method: "PUT", url: "/api/admin/booking-settings", headers, payload: { enabled: true, type: "percent", value: 101 } }); assert.equal(invalid.statusCode, 400);
  const read = await app.inject({ method: "GET", url: "/api/admin/holidays", headers }); assert.equal(read.statusCode, 200); assert.equal(read.headers["cache-control"], "no-store");
});

test("admin booking list scopes results by validated customerId through service and authenticated API", async (t) => {
  const { app, headers, bookings } = setup(); t.after(() => app.close());
  bookings.row = { ...booking, customerId: "customer-one" };

  const service = new AdminBookingService(bookings);
  const serviceResult = await service.list({ customerId: "customer-one", page: 1, pageSize: 10 });
  assert.deepEqual(serviceResult.data.map((row) => row.id), [booking.id]);
  await assert.rejects(() => service.list({ customerId: "" }), (error: any) => error.code === "INVALID_CUSTOMER_ID");
  await assert.rejects(() => service.list({ customerId: "c".repeat(101) }), (error: any) => error.code === "INVALID_CUSTOMER_ID");
  await assert.rejects(() => service.list({ customerId: "customer-one", unexpected: true }), (error: any) => error.code === "INVALID_BOOKING_FILTER");

  const scoped = await app.inject({ method: "GET", url: "/api/admin/bookings?customerId=customer-one&page=1&pageSize=1", headers });
  assert.equal(scoped.statusCode, 200);
  assert.equal(scoped.json().data.total, 1);
  assert.equal(scoped.json().data.data[0].customerId, "customer-one");
  const other = await app.inject({ method: "GET", url: "/api/admin/bookings?customerId=customer-two", headers });
  assert.equal(other.statusCode, 200);
  assert.equal(other.json().data.total, 0);
  assert.equal(other.json().data.data.length, 0);
  assert.equal((await app.inject({ method: "GET", url: "/api/admin/bookings?customerId=", headers })).statusCode, 400);
  assert.equal((await app.inject({ method: "GET", url: `/api/admin/bookings?customerId=${"c".repeat(101)}`, headers })).statusCode, 400);
});

test("admin booking list filters/paginates and only permits valid status changes, never payment or amount edits", async (t) => {
  const { app, headers, bookings } = setup(); t.after(() => app.close());
  const list = await app.inject({ method: "GET", url: "/api/admin/bookings?page=1&pageSize=1&status=pending", headers });
  assert.equal(list.statusCode, 200); assert.equal(list.json().data.total, 1); assert.equal(list.json().data.data[0].customerPhone, booking.customerPhone);
  const moved = await app.inject({ method: "PATCH", url: "/api/admin/bookings/book-1/status", headers, payload: { status: "confirmed", expectedStatus: "pending" } });
  assert.equal(moved.statusCode, 200); assert.equal(moved.json().data.paymentStatus, "unpaid"); assert.equal(moved.json().data.totalPriceToman, 300000);
  const invalid = await app.inject({ method: "PATCH", url: "/api/admin/bookings/book-1/status", headers, payload: { status: "paid", expectedStatus: "confirmed" } }); assert.equal(invalid.statusCode, 400);
  const amounts = await app.inject({ method: "PATCH", url: "/api/admin/bookings/book-1/status", headers, payload: { status: "cancelled", expectedStatus: "confirmed", totalPriceToman: 1 } }); assert.equal(amounts.statusCode, 400);
  const terminal = await app.inject({ method: "PATCH", url: "/api/admin/bookings/book-1/status", headers, payload: { status: "pending", expectedStatus: "confirmed" } }); assert.equal(terminal.statusCode, 409);
  assert.equal(bookings.row.totalPriceToman, booking.totalPriceToman);
});
