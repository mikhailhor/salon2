import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../src/app.js";
import { SalonService } from "../src/services/salonService.js";
import type {
  BookingContext,
  BookingRecord,
  CategoryRecord,
  CreateBookingCommand,
  SpecialistRecord,
} from "../src/domain/models.js";
import type { BookingTransaction, SalonRepository } from "../src/repositories/types.js";

const appointmentDate = "2030-01-07";
const fixedNow = new Date("2030-01-01T08:00:00.000Z");
const root: CategoryRecord = {
  id: "test-root",
  slug: "test-root",
  nameFa: "test root",
  nameEn: "test root",
  descriptionFa: "",
  descriptionEn: "",
  image: null,
  icon: null,
  parentId: null,
  order: 1,
  isActive: true,
  color: null,
  priceToman: null,
  priceMaxToman: null,
  durationMinutes: null,
  depositEnabled: false,
  depositType: "percent",
  depositValue: 0,
};
const service: CategoryRecord = {
  ...root,
  id: "test-service",
  slug: "test-service",
  nameFa: "test service",
  nameEn: "test service",
  parentId: root.id,
  priceToman: 100_000,
  durationMinutes: 60,
  depositEnabled: true,
  depositType: "percent",
  depositValue: 20,
};
const specialist: SpecialistRecord = {
  id: "test-specialist",
  name: "Test specialist",
  nameEn: null,
  role: "",
  bio: "",
  image: "",
  phone: null,
  isActive: true,
  capacityPerSlot: 1,
  categoryIds: [root.id],
  workingHours: [{
    dayOfWeek: 2,
    isWorking: true,
    startMinute: 9 * 60,
    endMinute: 19 * 60,
    breaks: [],
  }],
  daysOff: [],
};

class InMemorySalonRepository implements SalonRepository {
  readonly categories = [root, service];
  readonly specialists = [{ ...specialist, categoryIds: [...specialist.categoryIds] }];
  readonly createdBookings: BookingRecord[] = [];
  bookingSettings = { enabled: false, type: "percent" as const, value: 0 };
  ready = true;
  private lockTail: Promise<void> = Promise.resolve();
  private sequence = 0;

  async isDatabaseReady() {
    if (!this.ready) throw new Error("not ready");
  }

  async listCategories() {
    return this.categories.filter((category) => category.isActive);
  }

  async listServices() {
    return [service];
  }

  async listSpecialists() {
    return this.specialists.filter((item) => item.isActive);
  }

  async getBookingSettings() {
    return this.bookingSettings;
  }

  async getBookingContext(date: string, specialistId: string): Promise<BookingContext> {
    return this.context(date, specialistId);
  }

  async withBookingLock<T>(_specialistId: string, _date: string, work: (transaction: BookingTransaction) => Promise<T>): Promise<T> {
    const previous = this.lockTail;
    let release!: () => void;
    this.lockTail = new Promise<void>((resolve) => { release = resolve; });
    await previous;
    try {
      const transaction: BookingTransaction = {
        getContext: async (date, specialistId) => this.context(date, specialistId),
        createBooking: async (booking) => {
          const createdAt = new Date("2030-01-01T00:00:00.000Z").toISOString();
          const record: BookingRecord = {
            ...booking,
            id: `test-booking-${++this.sequence}`,
            createdAt,
            updatedAt: createdAt,
          };
          this.createdBookings.push(record);
          return record;
        },
      };
      return await work(transaction);
    } finally {
      release();
    }
  }

  private context(date: string, specialistId: string): BookingContext {
    return {
      categories: this.categories,
      specialist: this.specialists.find((item) => item.id === specialistId) ?? null,
      holiday: false,
      settings: this.bookingSettings,
      bookings: this.createdBookings
        .filter((booking) => booking.date === date && booking.specialistId === specialistId)
        .map((booking) => ({
          specialistId: booking.specialistId,
          startMinute: booking.startMinute,
          durationMinutes: booking.durationMinutes,
          status: booking.status,
        })),
    };
  }
}

function setup() {
  const repository = new InMemorySalonRepository();
  const salon = new SalonService(repository, "Asia/Tehran", () => fixedNow);
  const app = buildApp(salon);
  return { app, repository };
}

const bookingBody = (patch: Partial<CreateBookingCommand> = {}) => ({
  serviceId: service.id,
  specialistId: specialist.id,
  date: appointmentDate,
  timeSlot: "09:00",
  customerName: "Test customer",
  customerPhone: "5550100",
  ...patch,
});

test("booking settings endpoint returns PostgreSQL-backed global deposit settings", async (t) => {
  const { app, repository } = setup();
  t.after(() => app.close());
  repository.bookingSettings = { enabled: true, type: "fixed", value: 25_000 };
  const response = await app.inject({ method: "GET", url: "/api/booking-settings" });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { data: { enabled: true, type: "fixed", value: 25_000 } });
});

test("health, category, service, specialist, and availability endpoints respond", async (t) => {
  const { app } = setup();
  t.after(() => app.close());
  const health = await app.inject({ method: "GET", url: "/health" });
  assert.equal(health.statusCode, 200);
  assert.deepEqual(health.json(), { status: "ok", database: "ready" });
  assert.equal((await app.inject({ method: "GET", url: "/api/categories" })).json().data.length, 2);
  assert.equal((await app.inject({ method: "GET", url: "/api/services" })).json().data[0].id, service.id);
  const specialists = (await app.inject({ method: "GET", url: "/api/specialists" })).json().data;
  assert.equal(specialists[0].id, specialist.id);
  assert.equal("phone" in specialists[0], false);
  const availability = await app.inject({
    method: "GET",
    url: `/api/availability?date=${appointmentDate}&specialistId=${specialist.id}&serviceId=${service.id}`,
  });
  assert.equal(availability.statusCode, 200);
  assert.ok(availability.json().availableSlots.includes("09:00"));
});

test("availability rejects a specialist not assigned to the service root category", async (t) => {
  const { app, repository } = setup();
  t.after(() => app.close());
  repository.specialists[0].categoryIds = [];
  const response = await app.inject({
    method: "GET",
    url: `/api/availability?date=${appointmentDate}&specialistId=${specialist.id}&serviceId=${service.id}`,
  });
  assert.equal(response.statusCode, 422);
  assert.equal(response.json().error.code, "SPECIALIST_NOT_ELIGIBLE");
});

test("a specialist assigned directly to a bookable subcategory is eligible for that service", async (t) => {
  const { app, repository } = setup();
  t.after(() => app.close());
  repository.specialists[0].categoryIds = [service.id];
  const response = await app.inject({ method: "GET", url: `/api/availability?date=${appointmentDate}&specialistId=${specialist.id}&serviceId=${service.id}` });
  assert.equal(response.statusCode, 200);
});

test("specialist without an explicitly configured weekly schedule has no bookable availability", async (t) => {
  const { app, repository } = setup();
  t.after(() => app.close());
  repository.specialists[0].workingHours = [];
  const availability = await app.inject({ method: "GET", url: `/api/availability?date=${appointmentDate}&specialistId=${specialist.id}&serviceId=${service.id}` });
  assert.equal(availability.statusCode, 200);
  assert.deepEqual(availability.json().availableSlots, []);
  const booking = await app.inject({ method: "POST", url: "/api/bookings", payload: bookingBody() });
  assert.equal(booking.statusCode, 409);
  assert.equal(booking.json().error.code, "SLOT_UNAVAILABLE");
});

test("booking creation rejects a specialist not assigned to the service root category", async (t) => {
  const { app, repository } = setup();
  t.after(() => app.close());
  repository.specialists[0].categoryIds = [];
  const response = await app.inject({ method: "POST", url: "/api/bookings", payload: bookingBody() });
  assert.equal(response.statusCode, 422);
  assert.equal(response.json().error.code, "SPECIALIST_NOT_ELIGIBLE");
  assert.equal(repository.createdBookings.length, 0);
});

test("server prices bookings and keeps deposits awaiting_payment/unpaid", async (t) => {
  const { app, repository } = setup();
  t.after(() => app.close());
  const response = await app.inject({ method: "POST", url: "/api/bookings", payload: bookingBody() });
  assert.equal(response.statusCode, 201);
  const booking = response.json().data;
  assert.equal(booking.totalPriceToman, 100_000);
  assert.equal(booking.depositAmountToman, 20_000);
  assert.equal(booking.remainingToman, 80_000);
  assert.equal(booking.status, "awaiting_payment");
  assert.equal(booking.paymentStatus, "unpaid");
  assert.equal(repository.createdBookings.length, 1);
});

test("rejects client-supplied price, payment, or status fields", async (t) => {
  const { app } = setup();
  t.after(() => app.close());
  const response = await app.inject({
    method: "POST",
    url: "/api/bookings",
    payload: { ...bookingBody(), totalPriceToman: 1, status: "confirmed", paymentStatus: "paid" },
  });
  assert.equal(response.statusCode, 400);
});

test("rejects invalid dates and unavailable appointment intervals", async (t) => {
  const { app } = setup();
  t.after(() => app.close());
  const invalidDate = await app.inject({ method: "POST", url: "/api/bookings", payload: bookingBody({ date: "2030-02-30" }) });
  assert.equal(invalidDate.statusCode, 400);
  const first = await app.inject({ method: "POST", url: "/api/bookings", payload: bookingBody() });
  assert.equal(first.statusCode, 201);
  const overlapping = await app.inject({ method: "POST", url: "/api/bookings", payload: bookingBody({ timeSlot: "09:30" }) });
  assert.equal(overlapping.statusCode, 409);
});

test("concurrent conflicting booking requests serialize and only one succeeds", async (t) => {
  const { app, repository } = setup();
  t.after(() => app.close());
  const [first, second] = await Promise.all([
    app.inject({ method: "POST", url: "/api/bookings", payload: bookingBody() }),
    app.inject({ method: "POST", url: "/api/bookings", payload: bookingBody() }),
  ]);
  assert.deepEqual([first.statusCode, second.statusCode].sort(), [201, 409]);
  assert.equal(repository.createdBookings.length, 1);
});
