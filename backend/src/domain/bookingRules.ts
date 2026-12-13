import type {
  BookingContext,
  CategoryRecord,
  ExistingBooking,
  WorkingHourRecord,
} from "./models.js";

// Mirrors src/lib/format.ts; these are existing start-time options, not generated business data.
export const TIME_SLOTS = [
  "09:00", "09:30", "10:00", "10:30", "11:00", "11:30", "12:00", "12:30",
  "13:00", "13:30", "14:00", "14:30", "15:00", "15:30", "16:00", "16:30",
  "17:00", "17:30", "18:00", "18:30", "19:00",
] as const;

const NON_BLOCKING_STATUSES = new Set(["cancelled", "rejected"]);

export function parseIsoDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null;
}

export function parseTimeSlot(value: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

export function salonDateParts(now: Date, timeZone: string): { date: string; minute: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return {
    date: `${values.year}-${values.month}-${values.day}`,
    minute: Number(values.hour) * 60 + Number(values.minute),
  };
}

export function formatJalaliDate(date: string, timeZone: string): string {
  const parsed = parseIsoDate(date);
  if (!parsed) throw new Error("Invalid ISO date");
  // Midday UTC remains on the same calendar date in the salon's timezone.
  const noonUtc = new Date(`${date}T12:00:00.000Z`);
  const parts = new Intl.DateTimeFormat("en-u-ca-persian-nu-latn", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(noonUtc);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}/${values.month}/${values.day}`;
}

export function getPersianWeekday(date: string): number {
  const parsed = parseIsoDate(date);
  if (!parsed) throw new Error("Invalid ISO date");
  // Persian week: Saturday=0 ... Friday=6. JS UTC Sunday=0.
  return (parsed.getUTCDay() + 1) % 7;
}

export function activeChildrenOf(categories: CategoryRecord[], parentId: string): CategoryRecord[] {
  return categories.filter((category) => category.parentId === parentId && category.isActive);
}

export function findBookableService(categories: CategoryRecord[], serviceId: string): CategoryRecord | null {
  const category = categories.find((item) => item.id === serviceId && item.isActive);
  if (!category) return null;
  if (activeChildrenOf(categories, category.id).length > 0) return null;
  if (category.parentId) {
    const parent = categories.find((item) => item.id === category.parentId);
    return parent?.isActive ? category : null;
  }
  return category;
}

export function listBookableServices(categories: CategoryRecord[]): CategoryRecord[] {
  return categories
    .filter((category) => category.isActive)
    .filter((category) => !category.parentId || categories.some((parent) => parent.id === category.parentId && parent.isActive))
    .filter((category) => activeChildrenOf(categories, category.id).length === 0)
    .sort((a, b) => a.order - b.order);
}

function overlapsBreak(start: number, end: number, hours: WorkingHourRecord): boolean {
  return hours.breaks.some((breakTime) => start < breakTime.endMinute && end > breakTime.startMinute);
}

export function bookingSlotIsAvailable(input: {
  context: BookingContext;
  date: string;
  timeSlot: string;
  service: CategoryRecord;
  timeZone: string;
  now?: Date;
}): boolean {
  const { context, date, timeSlot, service, timeZone } = input;
  const now = input.now ?? new Date();
  const specialist = context.specialist;
  const dateValue = parseIsoDate(date);
  const startMinute = parseTimeSlot(timeSlot);
  if (!dateValue || startMinute === null || !TIME_SLOTS.includes(timeSlot as typeof TIME_SLOTS[number])) return false;
  if (!specialist?.isActive || context.holiday) return false;
  if (!Number.isInteger(specialist.capacityPerSlot) || specialist.capacityPerSlot < 1) return false;
  if (service.durationMinutes === null || !Number.isInteger(service.durationMinutes) || service.durationMinutes <= 0) return false;

  const today = salonDateParts(now, timeZone);
  if (date < today.date || (date === today.date && startMinute < today.minute)) return false;
  if (specialist.daysOff.includes(date)) return false;

  const endMinute = startMinute + service.durationMinutes;
  const dayOfWeek = getPersianWeekday(date);
  // Missing schedule is not an implicit 24/7 schedule. New specialists stay
  // unavailable until a manager explicitly saves working hours.
  if (specialist.workingHours.length === 0) return false;
  const workHours = specialist.workingHours.find((hours) => hours.dayOfWeek === dayOfWeek);
  if (!workHours?.isWorking) return false;
  if (startMinute < workHours.startMinute || endMinute > workHours.endMinute) return false;
  if (overlapsBreak(startMinute, endMinute, workHours)) return false;

  const overlappingBookings = context.bookings.filter((booking: ExistingBooking) => {
    if (booking.specialistId !== specialist.id || NON_BLOCKING_STATUSES.has(booking.status)) return false;
    const bookedEnd = booking.startMinute + booking.durationMinutes;
    return startMinute < bookedEnd && endMinute > booking.startMinute;
  }).length;

  return overlappingBookings < specialist.capacityPerSlot;
}

export function availableTimeSlots(input: {
  context: BookingContext;
  date: string;
  service: CategoryRecord;
  timeZone: string;
  now?: Date;
}): string[] {
  return TIME_SLOTS.filter((timeSlot) => bookingSlotIsAvailable({ ...input, timeSlot }));
}

export function rootAndSubCategory(service: CategoryRecord, categories: CategoryRecord[]) {
  if (!service.parentId) return { categoryId: service.id, subCategoryId: null };
  const parent = categories.find((category) => category.id === service.parentId);
  if (!parent) return null;
  return { categoryId: parent.id, subCategoryId: service.id };
}

export function deriveDeposit(
  service: CategoryRecord,
  settings: BookingContext["settings"],
  totalPriceToman: number,
): number {
  let enabled = service.depositEnabled;
  let type = service.depositType;
  let value = service.depositValue;
  if (!enabled && settings.enabled) {
    enabled = true;
    type = settings.type;
    value = settings.value;
  }
  if (!enabled || value <= 0) return 0;
  if (!Number.isSafeInteger(value) || value < 0 || (type === "percent" && value > 100)) {
    throw new Error("Invalid deposit configuration");
  }
  const deposit = type === "percent" ? Math.round((totalPriceToman * value) / 100) : value;
  if (deposit > totalPriceToman) throw new Error("Deposit exceeds service price");
  return deposit;
}
