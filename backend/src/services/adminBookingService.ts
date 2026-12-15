import { ApiError } from "../domain/errors.js";
import type { BookingStatus, PaymentStatus } from "../domain/models.js";
export type AdminBooking = {
  id: string; customerId: string | null; customerProfileId: string | null; categoryId: string; subCategoryId: string | null; serviceId: string; specialistId: string;
  date: string; jalaliDate: string; timeSlot: string; startMinute: number; durationMinutes: number; status: BookingStatus;
  totalPriceToman: number; depositAmountToman: number; remainingToman: number; paymentStatus: PaymentStatus;
  notes: string | null; customerName: string; customerPhone: string; customerEmail: string | null; createdAt: string; updatedAt: string;
};
export interface AdminBookingRepository {
  listBookings(query: { page: number; pageSize: number; date?: string; status?: BookingStatus; specialistId?: string; customerId?: string }): Promise<{ data: AdminBooking[]; total: number }>;
  findBooking(id: string): Promise<AdminBooking | null>;
  updateStatus(id: string, from: BookingStatus, status: BookingStatus, actorAdminId?: string): Promise<AdminBooking | null>;
}
export const ADMIN_BOOKING_STATUS_TRANSITIONS: Readonly<Record<BookingStatus, readonly BookingStatus[]>> = {
  pending: ["awaiting_payment", "confirmed", "cancelled", "rejected"],
  awaiting_payment: ["pending", "confirmed", "cancelled", "rejected"],
  confirmed: ["completed", "cancelled", "no_show"],
  completed: [], cancelled: [], rejected: [], no_show: [],
};
export class AdminBookingService {
  constructor(private readonly repository: AdminBookingRepository) {}
  async list(input: Record<string, unknown>) {
    const allowed = new Set(["page", "pageSize", "date", "status", "specialistId", "customerId"]);
    if (Object.keys(input).some((key) => !allowed.has(key))) throw new ApiError(400, "INVALID_BOOKING_FILTER", "Unknown booking filter");
    const page = input.page === undefined ? 1 : Number(input.page);
    const pageSize = input.pageSize === undefined ? 25 : Number(input.pageSize);
    if (!Number.isInteger(page) || page < 1 || page > 1_000_000 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) throw new ApiError(400, "INVALID_PAGINATION", "page must be positive and pageSize must be between 1 and 100");
    if (input.date !== undefined && (typeof input.date !== "string" || !this.validDate(input.date))) throw new ApiError(400, "INVALID_DATE", "date must be a valid ISO date");
    const statuses: BookingStatus[] = ["pending", "awaiting_payment", "confirmed", "completed", "cancelled", "rejected", "no_show"];
    if (input.status !== undefined && !statuses.includes(input.status as BookingStatus)) throw new ApiError(400, "INVALID_BOOKING_STATUS", "status is invalid");
    if (input.specialistId !== undefined && (typeof input.specialistId !== "string" || !input.specialistId || input.specialistId.length > 100)) throw new ApiError(400, "INVALID_SPECIALIST_ID", "specialistId is invalid");
    if (input.customerId !== undefined && (typeof input.customerId !== "string" || !input.customerId || input.customerId.length > 100)) throw new ApiError(400, "INVALID_CUSTOMER_ID", "customerId is invalid");
    return this.repository.listBookings({ page, pageSize, date: input.date as string | undefined, status: input.status as BookingStatus | undefined, specialistId: input.specialistId as string | undefined, customerId: input.customerId as string | undefined });
  }
  async get(id: string) {
    if (!id || id.length > 100) throw new ApiError(400, "INVALID_BOOKING_ID", "Booking id is invalid");
    const row = await this.repository.findBooking(id);
    if (!row) throw new ApiError(404, "BOOKING_NOT_FOUND", "Booking was not found");
    return row;
  }
  async changeStatus(id: string, input: unknown, actorAdminId?: string) {
    if (!id || id.length > 100) throw new ApiError(400, "INVALID_BOOKING_ID", "Booking id is invalid");
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new ApiError(400, "INVALID_BOOKING_UPDATE", "Booking update must be an object");
    const obj = input as Record<string, unknown>;
    if (Object.keys(obj).length !== 2 || !Object.hasOwn(obj, "status") || !Object.hasOwn(obj, "expectedStatus")) throw new ApiError(400, "BOOKING_FIELDS_FORBIDDEN", "Only status and expectedStatus can be changed by this API");
    const current = await this.repository.findBooking(id);
    if (!current) throw new ApiError(404, "BOOKING_NOT_FOUND", "Booking was not found");
    const next = obj.status as BookingStatus;
    const expectedStatus = obj.expectedStatus as BookingStatus;
    if (typeof next !== "string" || !Object.hasOwn(ADMIN_BOOKING_STATUS_TRANSITIONS, next)) throw new ApiError(400, "INVALID_BOOKING_STATUS", "status is invalid");
    if (typeof expectedStatus !== "string" || !Object.hasOwn(ADMIN_BOOKING_STATUS_TRANSITIONS, expectedStatus)) throw new ApiError(400, "INVALID_EXPECTED_BOOKING_STATUS", "expectedStatus is invalid");
    if (current.status !== expectedStatus) throw new ApiError(409, "BOOKING_STATUS_CHANGED", "Booking status changed concurrently; reload and retry");
    if (!ADMIN_BOOKING_STATUS_TRANSITIONS[current.status].includes(next)) throw new ApiError(409, "INVALID_STATUS_TRANSITION", `Cannot move booking from ${current.status} to ${next}`);
    const updated = await this.repository.updateStatus(id, expectedStatus, next, actorAdminId);
    if (!updated) throw new ApiError(409, "BOOKING_STATUS_CHANGED", "Booking status changed concurrently; reload and retry");
    return updated;
  }
  private validDate(value: string) { return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`)) && new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value; }
}
