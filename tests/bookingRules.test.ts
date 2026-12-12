import assert from "node:assert/strict";
import test from "node:test";
import { isBookingSlotAvailable } from "../src/lib/bookingRules.ts";

const saturday = "2030-01-05";
const now = new Date("2030-01-01T08:00:00");
const timeSlots = ["09:00", "09:30", "10:00", "12:30", "13:00", "18:00"];
const categories = [
  { id: "hair", durationMinutes: 120 },
  { id: "nails", durationMinutes: 60 },
];
const specialist = {
  id: "sp-1",
  isActive: true,
  capacityPerSlot: 1,
  daysOff: [],
  workingHours: [
    { dayOfWeek: 0, isWorking: true, start: "09:00", end: "19:00", breaks: [{ start: "13:00", end: "14:00" }] },
  ],
};

function available(overrides = {}) {
  return isBookingSlotAvailable({
    date: saturday,
    timeSlot: "09:00",
    specialist,
    holidays: [],
    bookings: [],
    categories,
    timeSlots,
    categoryId: "hair",
    now,
    ...overrides,
  });
}

test("allows a valid future appointment inside working hours", () => {
  assert.equal(available(), true);
});

test("blocks slots that fall outside working hours or overlap a break", () => {
  assert.equal(available({ timeSlot: "18:00" }), false);
  assert.equal(available({ timeSlot: "12:30" }), false);
});

test("blocks overlapping appointments for the same specialist", () => {
  const existing = {
    date: saturday,
    timeSlot: "09:30",
    specialistId: specialist.id,
    status: "confirmed",
    categoryId: "nails",
    subCategoryId: null,
  };
  assert.equal(available({ bookings: [existing] }), false);
  assert.equal(available({ bookings: [{ ...existing, status: "cancelled" }] }), true);
});

test("respects configured parallel capacity", () => {
  const existing = {
    date: saturday,
    timeSlot: "09:30",
    specialistId: specialist.id,
    status: "confirmed",
    categoryId: "nails",
    subCategoryId: null,
  };
  assert.equal(available({ specialist: { ...specialist, capacityPerSlot: 2 }, bookings: [existing] }), true);
});

test("blocks inactive specialists, holidays, days off and invalid dates", () => {
  assert.equal(available({ specialist: { ...specialist, isActive: false } }), false);
  assert.equal(available({ holidays: [saturday] }), false);
  assert.equal(available({ specialist: { ...specialist, daysOff: [saturday] } }), false);
  assert.equal(available({ date: "2030-02-30" }), false);
});

test("does not offer past times on the current date", () => {
  const sameDayNow = new Date(`${saturday}T09:15:00`);
  assert.equal(available({ timeSlot: "09:00", now: sameDayNow }), false);
  assert.equal(available({ timeSlot: "10:00", now: sameDayNow }), true);
});
