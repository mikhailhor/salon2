import assert from "node:assert/strict";
import test from "node:test";
import {
  BookingApiError,
  bookingSuccessDetails,
  calculateBookingDeposit,
  createBookingSubmitter,
  eligibleSpecialistsForService,
  fetchAvailableSlots,
  fetchBookingCatalog,
  mapApiCategory,
  mapApiSpecialist,
  postBooking,
  type BookingApiCategory,
  type BookingApiRecord,
  type BookingApiSpecialist,
  type CreateBookingRequest,
} from "../src/lib/bookingApi.ts";
import { jalaliToIso } from "../src/lib/jalali.ts";
import { setCustomerCsrfToken } from "../src/lib/customerCsrf.ts";

const rootCategory: BookingApiCategory = {
  id: "root-beauty",
  slug: "root-beauty",
  nameFa: "زیبایی",
  nameEn: "Beauty",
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
const bookableService: BookingApiCategory = {
  ...rootCategory,
  id: "service-lash",
  slug: "service-lash",
  nameFa: "لیفت مژه",
  parentId: rootCategory.id,
  priceToman: 1_500_000,
  priceMaxToman: null,
  durationMinutes: 60,
  depositEnabled: false,
};
const apiSpecialist: BookingApiSpecialist = {
  id: "specialist-1",
  name: "متخصص",
  nameEn: null,
  role: "هنرمند",
  bio: "",
  image: "/specialist.jpg",
  isActive: true,
  capacityPerSlot: 1,
  categoryIds: [rootCategory.id],
  workingHours: [{
    dayOfWeek: 0,
    isWorking: true,
    startMinute: 540,
    endMinute: 1_140,
    breaks: [{ startMinute: 720, endMinute: 750 }],
  }],
  daysOff: ["2030-01-08"],
};
const bookingResponse: BookingApiRecord = {
  id: "booking-1",
  categoryId: rootCategory.id,
  subCategoryId: bookableService.id,
  serviceId: bookableService.id,
  specialistId: apiSpecialist.id,
  date: "2030-01-07",
  jalaliDate: "1408/10/17",
  timeSlot: "09:00",
  startMinute: 540,
  durationMinutes: 60,
  status: "awaiting_payment",
  totalPriceToman: 1_500_000,
  depositAmountToman: 300_000,
  remainingToman: 1_200_000,
  paymentStatus: "unpaid",
  customerName: "مشتری آزمایشی",
  customerPhone: "09120000000",
  createdAt: "2030-01-01T00:00:00.000Z",
  updatedAt: "2030-01-01T00:00:00.000Z",
};

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function mockFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => handler(String(input), init)) as typeof fetch;
}

test("booking catalog loads API categories, bookable services, specialists and deposit settings", async () => {
  const calls: string[] = [];
  const catalog = await fetchBookingCatalog({ fetcher: mockFetch((url) => {
    calls.push(url);
    if (url === "/api/categories") return response({ data: [rootCategory, bookableService] });
    if (url === "/api/services") return response({ data: [bookableService] });
    if (url === "/api/specialists") return response({ data: [apiSpecialist] });
    if (url === "/api/booking-settings") return response({ data: { enabled: true, type: "percent", value: 10 } });
    throw new Error(`Unexpected request: ${url}`);
  }) });

  assert.deepEqual(calls.sort(), ["/api/booking-settings", "/api/categories", "/api/services", "/api/specialists"]);
  assert.equal(catalog.categories.length, 2);
  assert.equal(catalog.services[0].id, bookableService.id);
  assert.equal(catalog.services[0].price, 1_500_000);
  assert.equal(catalog.services[0].priceMax, null);
  assert.deepEqual(catalog.settings, { enabled: true, type: "percent", value: 10 });
});

test("category and specialist API records map to modal types", () => {
  const category = mapApiCategory({ ...bookableService, priceToman: 1_500_000 });
  assert.equal(category.price, 1_500_000);
  assert.equal(category.parentId, rootCategory.id);
  assert.equal(category.durationMinutes, 60);
  assert.equal(category.image, undefined);

  const specialist = mapApiSpecialist(apiSpecialist);
  assert.deepEqual(specialist.workingHours[0], {
    dayOfWeek: 0,
    isWorking: true,
    start: "09:00",
    end: "19:00",
    breaks: [{ start: "12:00", end: "12:30" }],
  });
  assert.deepEqual(specialist.daysOff, ["2030-01-08"]);
});

test("success details use the server booking when the draft changes before the response", () => {
  const currentDraft = { serviceId: "service-changed", date: "2030-02-01", timeSlot: "14:30" };
  const services = [
    mapApiCategory(bookableService),
    mapApiCategory({ ...bookableService, id: currentDraft.serviceId, nameFa: "خدمت انتخاب‌شده بعدی" }),
  ];

  const details = bookingSuccessDetails(bookingResponse, services);

  assert.notEqual(currentDraft.serviceId, bookingResponse.serviceId);
  assert.notEqual(currentDraft.date, bookingResponse.date);
  assert.notEqual(currentDraft.timeSlot, bookingResponse.timeSlot);
  assert.deepEqual(details, { serviceName: "لیفت مژه", date: "2030-01-07", timeSlot: "09:00" });
});

test("subservice eligibility uses its root category and never falls back to all specialists", () => {
  const eligible = mapApiSpecialist(apiSpecialist);
  const ineligible = { ...eligible, id: "other", categoryIds: ["another-root"] };
  const inactive = { ...eligible, id: "inactive", isActive: false };
  const service = mapApiCategory(bookableService);
  assert.deepEqual(eligibleSpecialistsForService([eligible, ineligible, inactive], service).map((item) => item.id), [eligible.id]);
  assert.deepEqual(eligibleSpecialistsForService([eligible], undefined), []);
});

test("preview deposit uses service-specific settings before global PostgreSQL settings", () => {
  const service = mapApiCategory({ ...bookableService, priceToman: 1_500_000, depositEnabled: true, depositType: "percent", depositValue: 20 });
  assert.equal(calculateBookingDeposit(service, { enabled: true, type: "fixed", value: 500_000 }), 300_000);
  assert.equal(calculateBookingDeposit(mapApiCategory({ ...service, depositEnabled: false }), { enabled: true, type: "fixed", value: 500_000 }), 500_000);
  assert.equal(calculateBookingDeposit(service, null), 0);
});

test("availability request includes ISO date, specialist and bookable service IDs", async () => {
  let requestedUrl = "";
  const slots = await fetchAvailableSlots({
    date: "2030-01-07",
    specialistId: "specialist-1",
    serviceId: "service-lash",
  }, { fetcher: mockFetch((url) => {
    requestedUrl = url;
    return response({ date: "2030-01-07", specialistId: "specialist-1", serviceId: "service-lash", availableSlots: ["09:00", "10:00"] });
  }) });
  assert.equal(requestedUrl, "/api/availability?date=2030-01-07&specialistId=specialist-1&serviceId=service-lash");
  assert.deepEqual(slots, ["09:00", "10:00"]);
});

test("booking POST carries the authenticated customer's CSRF token but never a body owner ID", async (t) => {
  setCustomerCsrfToken("csrf-from-current-customer-session");
  t.after(() => setCustomerCsrfToken(null));
  const payload: CreateBookingRequest = {
    serviceId: "service-lash",
    specialistId: "specialist-1",
    date: "2030-01-07",
    timeSlot: "09:00",
    customerName: "مشتری آزمایشی",
    customerPhone: "09120000000",
    customerEmail: "customer@example.test",
    notes: "درخواست",
  };
  let captured: RequestInit | undefined;
  const created = await postBooking(payload, { fetcher: mockFetch((url, init) => {
    assert.equal(url, "/api/bookings");
    captured = init;
    return response({ data: bookingResponse }, 201);
  }) });
  assert.equal(captured?.method, "POST");
  assert.equal(new Headers(captured?.headers).get("X-CSRF-Token"), "csrf-from-current-customer-session");
  assert.equal(captured?.credentials, "include");
  assert.deepEqual(JSON.parse(String(captured?.body)), payload);
  assert.equal("customerId" in JSON.parse(String(captured?.body)), false);
  assert.equal("totalPriceToman" in JSON.parse(String(captured?.body)), false);
  assert.equal("status" in JSON.parse(String(captured?.body)), false);
  assert.equal(created.depositAmountToman, 300_000);
  assert.equal(created.status, "awaiting_payment");
});

test("booking API preserves 409 and 422 error codes for modal handling", async () => {
  for (const [status, code] of [[409, "SLOT_UNAVAILABLE"], [422, "SPECIALIST_NOT_ELIGIBLE"]] as const) {
    await assert.rejects(
      postBooking({ serviceId: "service-lash", specialistId: "specialist-1", date: "2030-01-07", timeSlot: "09:00", customerName: "مشتری آزمایشی", customerPhone: "09120000000" }, {
        fetcher: mockFetch(() => response({ error: { code, message: "Rejected" } }, status)),
      }),
      (error: unknown) => error instanceof BookingApiError && error.status === status && error.code === code,
    );
  }
});

test("network failures reject rather than producing a booking success result", async () => {
  await assert.rejects(
    postBooking({ serviceId: "service-lash", specialistId: "specialist-1", date: "2030-01-07", timeSlot: "09:00", customerName: "مشتری آزمایشی", customerPhone: "09120000000" }, {
      fetcher: mockFetch(() => { throw new TypeError("offline"); }),
    }),
    (error: unknown) => error instanceof BookingApiError && error.code === "NETWORK_ERROR",
  );
});

test("booking submitter ignores duplicate submits while the first request is pending", async () => {
  let calls = 0;
  let finish!: (value: Response) => void;
  const fetcher = mockFetch(() => {
    calls += 1;
    return new Promise<Response>((resolve) => { finish = resolve; });
  });
  const submit = createBookingSubmitter({ fetcher });
  const payload: CreateBookingRequest = {
    serviceId: "service-lash",
    specialistId: "specialist-1",
    date: "2030-01-07",
    timeSlot: "09:00",
    customerName: "مشتری آزمایشی",
    customerPhone: "09120000000",
  };
  const first = submit(payload);
  const second = await submit(payload);
  assert.equal(second, null);
  assert.equal(calls, 1);
  finish(response({ data: bookingResponse }, 201));
  assert.equal((await first)?.id, bookingResponse.id);
});


test("the date selected in Jalali is sent to the booking API as the matching ISO Gregorian date", async () => {
  const date = jalaliToIso(1403, 1, 1);
  assert.equal(date, "2024-03-20");
  let captured: CreateBookingRequest | undefined;
  await postBooking({ serviceId: "service-lash", specialistId: "specialist-1", date, timeSlot: "09:00", customerName: "مشتری آزمایشی", customerPhone: "09120000000" }, {
    fetcher: mockFetch((_url, init) => { captured = JSON.parse(String(init?.body)) as CreateBookingRequest; return response({ data: bookingResponse }, 201); }),
  });
  assert.equal(captured?.date, "2024-03-20");
});
