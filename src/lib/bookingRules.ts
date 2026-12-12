import type { Booking, ServiceCategory, Specialist } from "@/types";

export interface BookingRuleInput {
  date: string;
  timeSlot: string;
  specialist: Specialist | undefined;
  holidays: string[];
  bookings: Pick<Booking, "date" | "timeSlot" | "specialistId" | "status" | "categoryId" | "subCategoryId">[];
  categories: Pick<ServiceCategory, "id" | "durationMinutes">[];
  timeSlots: string[];
  categoryId?: string;
  now?: Date;
}

const INACTIVE_STATUSES = new Set<Booking["status"]>(["cancelled", "rejected"]);
const SLOT_MINUTES = 30;

function parseMinutes(value: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function localIsoDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function durationForBooking(
  booking: BookingRuleInput["bookings"][number],
  categories: BookingRuleInput["categories"],
): number {
  const categoryId = booking.subCategoryId || booking.categoryId;
  const duration = categories.find((category) => category.id === categoryId)?.durationMinutes;
  return Number.isFinite(duration) && (duration ?? 0) > 0 ? duration! : SLOT_MINUTES;
}

/**
 * Shared booking guard for the availability display and booking creation.
 * The local application has no server/database, so this only prevents invalid
 * bookings within the current browser's data store; it is not a server-side lock.
 */
export function isBookingSlotAvailable(input: BookingRuleInput): boolean {
  const { date, timeSlot, specialist, holidays, bookings, categories, timeSlots } = input;
  const now = input.now ?? new Date();
  if (!isValidIsoDate(date) || !specialist?.isActive || !timeSlots.includes(timeSlot)) return false;
  if (date < localIsoDate(now) || holidays.includes(date)) return false;
  if (!Number.isInteger(specialist.capacityPerSlot) || specialist.capacityPerSlot < 1) return false;
  if (specialist.daysOff?.includes(date)) return false;

  const start = parseMinutes(timeSlot);
  if (start === null) return false;
  const requestedDuration = categories.find((category) => category.id === input.categoryId)?.durationMinutes;
  const duration = Number.isFinite(requestedDuration) && (requestedDuration ?? 0) > 0
    ? requestedDuration!
    : SLOT_MINUTES;
  const end = start + duration;

  const persianDay = (new Date(`${date}T00:00:00.000Z`).getUTCDay() + 1) % 7;
  if (specialist.workingHours?.length) {
    const workingDay = specialist.workingHours.find((hours) => hours.dayOfWeek === persianDay);
    if (!workingDay?.isWorking) return false;
    const shiftStart = parseMinutes(workingDay.start);
    const shiftEnd = parseMinutes(workingDay.end);
    if (shiftStart === null || shiftEnd === null || start < shiftStart || end > shiftEnd) return false;
    if (workingDay.breaks?.some((breakTime) => {
      const breakStart = parseMinutes(breakTime.start);
      const breakEnd = parseMinutes(breakTime.end);
      return breakStart === null || breakEnd === null || (start < breakEnd && end > breakStart);
    })) return false;
  }

  if (date === localIsoDate(now) && start < now.getHours() * 60 + now.getMinutes()) return false;

  const overlaps = bookings.filter((booking) => {
    if (
      booking.date !== date ||
      booking.specialistId !== specialist.id ||
      INACTIVE_STATUSES.has(booking.status)
    ) return false;
    const existingStart = parseMinutes(booking.timeSlot);
    if (existingStart === null) return false;
    const existingEnd = existingStart + durationForBooking(booking, categories);
    return start < existingEnd && end > existingStart;
  }).length;

  return overlaps < specialist.capacityPerSlot;
}

