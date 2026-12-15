import { adminAuthRequest } from "./adminAuthApi.ts";
import type { BeautyHistory, Booking, ServiceCategory, Specialist, WorkingHour } from "@/types";

type ApiCategory = { id: string; slug: string; nameFa: string; nameEn: string; descriptionFa: string; descriptionEn: string; image: string | null; icon: string | null; parentId: string | null; order: number; isActive: boolean; color: string | null; priceToman: number | null; priceMaxToman: number | null; durationMinutes: number | null; depositEnabled: boolean; depositType: "fixed" | "percent"; depositValue: number };
export function fromApiCategory(row: ApiCategory): ServiceCategory {
  return { id: row.id, slug: row.slug, nameFa: row.nameFa, nameEn: row.nameEn, descriptionFa: row.descriptionFa, descriptionEn: row.descriptionEn, image: row.image ?? undefined, icon: row.icon ?? undefined, parentId: row.parentId, order: row.order, isActive: row.isActive, color: row.color ?? undefined, price: row.priceToman ?? undefined, priceMax: row.priceMaxToman, durationMinutes: row.durationMinutes ?? undefined, depositEnabled: row.depositEnabled, depositType: row.depositType, depositValue: row.depositValue };
}
export function toApiCategory(patch: Partial<ServiceCategory>): Record<string, unknown> {
  const allowed = new Set(["slug", "nameFa", "nameEn", "descriptionFa", "descriptionEn", "image", "icon", "parentId", "order", "isActive", "color", "durationMinutes", "depositEnabled", "depositType", "depositValue"]);
  const output: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) if (allowed.has(key)) output[key] = value;
  if (Object.prototype.hasOwnProperty.call(patch, "price")) output.priceToman = patch.price;
  if (Object.prototype.hasOwnProperty.call(patch, "priceMax")) output.priceMaxToman = patch.priceMax;
  return output;
}
export const listAdminCategories = async () => (await adminAuthRequest<ApiCategory[]>("/api/admin/categories")).map(fromApiCategory);

export type ApiSpecialist = { id: string; name: string; nameEn: string | null; role: string; bio: string; image: string; phone: string | null; isActive: boolean; capacityPerSlot: number; categoryIds: string[]; daysOff: string[]; workingHours: { dayOfWeek: number; isWorking: boolean; startMinute: number; endMinute: number; breaks: { startMinute: number; endMinute: number }[] }[] };
const time = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
const minute = (value: string) => { const [hour, min] = value.split(":").map(Number); return hour * 60 + min; };
export function fromApiSpecialist(row: ApiSpecialist): Specialist {
  return { ...row, nameEn: row.nameEn ?? undefined, phone: row.phone ?? undefined, workingHours: row.workingHours.map((hours) => ({ dayOfWeek: hours.dayOfWeek, isWorking: hours.isWorking, start: time(hours.startMinute), end: time(hours.endMinute), breaks: hours.breaks.map((item) => ({ start: time(item.startMinute), end: time(item.endMinute) })) })) };
}
export function toApiHours(rows: WorkingHour[]) {
  return rows.map((hours) => ({ dayOfWeek: hours.dayOfWeek, isWorking: hours.isWorking, startMinute: minute(hours.start), endMinute: minute(hours.end), breaks: (hours.breaks || []).map((item) => ({ startMinute: minute(item.start), endMinute: minute(item.end) })) }));
}
export const listAdminSpecialists = async () => (await adminAuthRequest<ApiSpecialist[]>("/api/admin/specialists")).map(fromApiSpecialist);

type ApiBooking = { id: string; customerId: string | null; customerProfileId: string | null; categoryId: string; subCategoryId: string | null; serviceId: string; specialistId: string; durationMinutes: number; date: string; jalaliDate: string; timeSlot: string; status: Booking["status"]; totalPriceToman: number; depositAmountToman: number; remainingToman: number; paymentStatus: Booking["paymentStatus"]; notes: string | null; customerName: string; customerPhone: string; customerEmail: string | null; createdAt: string; updatedAt: string };
export function fromApiBooking(row: ApiBooking): Booking {
  return { ...row, customerId: row.customerId || "", customerProfileId: row.customerProfileId ?? undefined, subCategoryId: row.subCategoryId, totalPrice: row.totalPriceToman, depositAmount: row.depositAmountToman, remainingAmount: row.remainingToman, notes: row.notes ?? undefined, customerEmail: row.customerEmail ?? undefined };
}
export async function listAdminBookings(params: URLSearchParams) {
  const result = await adminAuthRequest<{ data: ApiBooking[]; total: number }>(`/api/admin/bookings?${params.toString()}`);
  return { data: result.data.map(fromApiBooking), total: result.total };
}

/** Fetch every server-filtered page for one customer; never load the full booking set to filter locally. */
export async function listAdminCustomerHistory(customerId: string): Promise<BeautyHistory[]> {
  if (typeof customerId !== "string" || customerId.length < 1 || customerId.length > 100) throw new TypeError("customerId is invalid");
  const rows: BeautyHistory[] = []; let page = 1; let total = 0;
  do {
    const result = await adminAuthRequest<{ data: any[]; total: number }>(`/api/admin/customers/${encodeURIComponent(customerId)}/history?page=${page}&pageSize=100`);
    if (!Number.isInteger(result.total) || result.total < 0 || !Array.isArray(result.data)) throw new Error("Customer history response is invalid");
    total = result.total;
    rows.push(...result.data.map((row) => ({ id: row.id, customerId: row.customerId, bookingId: row.bookingId ?? undefined, categoryId: row.categoryId, date: typeof row.date === "string" ? row.date.slice(0, 10) : new Date(row.date).toISOString().slice(0, 10), jalaliDate: row.jalaliDate, specialistId: row.specialistId ?? "", specialistName: row.specialistName, serviceName: row.serviceName, beforeImage: row.beforeImage ?? row.beforeImageUrl ?? undefined, beforeMediaId: row.beforeMediaId ?? null, afterImage: row.afterImage ?? row.afterImageUrl ?? undefined, afterMediaId: row.afterMediaId ?? null, description: row.description ?? undefined, pricePaid: row.pricePaidToman ?? 0, status: row.status })));
    if (!result.data.length && rows.length < total) throw new Error("Customer history pagination ended early");
    page++; if (page > 1_000_000) throw new Error("Customer history pagination exceeded the supported limit");
  } while (rows.length < total);
  return rows;
}

export async function listAdminCustomerBookings(customerId: string): Promise<Booking[]> {
  if (typeof customerId !== "string" || customerId.length < 1 || customerId.length > 100) {
    throw new TypeError("customerId is invalid");
  }
  const pageSize = 100;
  const bookings: Booking[] = [];
  const seen = new Set<string>();
  let total = 0;
  let page = 1;
  let firstPage = true;

  do {
    if (page > 1_000_000) throw new Error("Customer booking pagination exceeded the supported limit");
    const result = await adminAuthRequest<{ data: ApiBooking[]; total: number }>(`/api/admin/customers/${encodeURIComponent(customerId)}/bookings?page=${page}&pageSize=${pageSize}`)
      .then((pageResult) => ({ data: pageResult.data.map(fromApiBooking), total: pageResult.total }));
    if (!Number.isInteger(result.total) || result.total < 0) throw new Error("Customer bookings response has an invalid total");
    if (result.data.some((booking) => booking.customerProfileId !== customerId)) {
      throw new Error("Customer bookings response contained a record for another customer");
    }
    total = result.total;
    for (const booking of result.data) {
      if (!seen.has(booking.id)) {
        seen.add(booking.id);
        bookings.push(booking);
      }
    }
    if (!result.data.length && bookings.length < total) {
      throw new Error("Customer booking pagination ended before all records were retrieved");
    }
    firstPage = false;
    page++;
  } while (firstPage || bookings.length < total);

  return bookings;
}
export const saveGlobalDeposit = (settings: { enabled: boolean; type: "fixed" | "percent"; value: number }) => adminAuthRequest<typeof settings>("/api/admin/booking-settings", { method: "PUT", body: JSON.stringify(settings) });
export const listGlobalHolidays = () => adminAuthRequest<{ date: string; label: string | null }[]>("/api/admin/holidays");
