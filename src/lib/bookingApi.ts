import { getCustomerCsrfToken } from "./customerCsrf.ts";
import type { ServiceCategory, Specialist } from "../types/index.ts";

export interface BookingApiCategory {
  id: string;
  slug: string;
  nameFa: string;
  nameEn: string;
  descriptionFa: string;
  descriptionEn: string;
  image: string | null;
  icon: string | null;
  parentId: string | null;
  order: number;
  isActive: boolean;
  color: string | null;
  priceToman: number | null;
  priceMaxToman: number | null;
  durationMinutes: number | null;
  depositEnabled: boolean;
  depositType: "fixed" | "percent";
  depositValue: number;
}

export interface BookingApiSpecialist {
  id: string;
  name: string;
  nameEn: string | null;
  role: string;
  bio: string;
  image: string;
  isActive: boolean;
  capacityPerSlot: number;
  categoryIds: string[];
  workingHours: Array<{
    dayOfWeek: number;
    isWorking: boolean;
    startMinute: number;
    endMinute: number;
    breaks: Array<{ startMinute: number; endMinute: number }>;
  }>;
  daysOff: string[];
}

export interface BookingDepositSettings {
  enabled: boolean;
  type: "fixed" | "percent";
  value: number;
}

export interface BookingApiRecord {
  id: string;
  customerId?: string;
  customerProfileId?: string;
  categoryId: string;
  subCategoryId: string | null;
  serviceId: string;
  specialistId: string;
  date: string;
  jalaliDate: string;
  timeSlot: string;
  startMinute: number;
  durationMinutes: number;
  status: "pending" | "awaiting_payment" | "confirmed" | "completed" | "cancelled" | "rejected" | "no_show";
  totalPriceToman: number;
  depositAmountToman: number;
  remainingToman: number;
  paymentStatus: "unpaid" | "deposit_paid" | "paid" | "refunded";
  notes?: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  createdAt: string;
  updatedAt: string;
  guestPaymentUrl?: string;
  guestPaymentExpiresAt?: string;
  guestPaymentLinkStatus?: "issued" | "unavailable";
}

export interface CreateBookingRequest {
  serviceId: string;
  specialistId: string;
  date: string;
  timeSlot: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  notes?: string;
}

export interface BookingCatalog {
  categories: ServiceCategory[];
  services: ServiceCategory[];
  specialists: Specialist[];
  settings: BookingDepositSettings;
}

export class BookingApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "BookingApiError";
    this.status = status;
    this.code = code;
  }
}

type ApiEnvelope<T> = { data: T };
type FetchOptions = { fetcher?: typeof fetch; signal?: AbortSignal };

async function requestJson<T>(path: string, init: RequestInit = {}, options: FetchOptions = {}): Promise<T> {
  const fetcher = options.fetcher ?? fetch;
  let response: Response;
  try {
    response = await fetcher(path, { ...init, credentials: "include", cache: "no-store", signal: options.signal });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new BookingApiError(0, "NETWORK_ERROR", "Network request failed");
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (!response.ok) {
    const error = (body as { error?: { code?: string; message?: string } } | null)?.error;
    throw new BookingApiError(response.status, error?.code ?? "API_ERROR", error?.message ?? "API request failed");
  }
  return body as T;
}

export function mapApiCategory(category: BookingApiCategory): ServiceCategory {
  return {
    id: category.id,
    slug: category.slug,
    nameFa: category.nameFa,
    nameEn: category.nameEn,
    descriptionFa: category.descriptionFa,
    descriptionEn: category.descriptionEn,
    image: category.image ?? undefined,
    icon: category.icon ?? undefined,
    parentId: category.parentId,
    order: category.order,
    isActive: category.isActive,
    color: category.color ?? undefined,
    price: category.priceToman ?? undefined,
    priceMax: category.priceMaxToman,
    durationMinutes: category.durationMinutes ?? undefined,
    depositEnabled: category.depositEnabled,
    depositType: category.depositType,
    depositValue: category.depositValue,
  };
}

function minuteToTime(minute: number): string {
  const hours = Math.floor(minute / 60);
  const minutes = minute % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export function mapApiSpecialist(specialist: BookingApiSpecialist): Specialist {
  return {
    id: specialist.id,
    name: specialist.name,
    nameEn: specialist.nameEn ?? undefined,
    role: specialist.role,
    bio: specialist.bio,
    image: specialist.image,
    categoryIds: [...specialist.categoryIds],
    isActive: specialist.isActive,
    capacityPerSlot: specialist.capacityPerSlot,
    daysOff: [...specialist.daysOff],
    workingHours: specialist.workingHours.map((hours) => ({
      dayOfWeek: hours.dayOfWeek,
      isWorking: hours.isWorking,
      start: minuteToTime(hours.startMinute),
      end: minuteToTime(hours.endMinute),
      breaks: hours.breaks.map((breakTime) => ({
        start: minuteToTime(breakTime.startMinute),
        end: minuteToTime(breakTime.endMinute),
      })),
    })),
  };
}

export function bookingSuccessDetails(
  booking: Pick<BookingApiRecord, "serviceId" | "date" | "timeSlot">,
  services: ServiceCategory[],
): { serviceName: string; date: string; timeSlot: string } {
  return {
    serviceName: services.find((service) => service.id === booking.serviceId)?.nameFa ?? "",
    date: booking.date,
    timeSlot: booking.timeSlot,
  };
}

export function eligibleSpecialistsForService(specialists: Specialist[], service: ServiceCategory | undefined): Specialist[] {
  if (!service) return [];
  const rootCategoryId = service.parentId || service.id;
  return specialists.filter((specialist) => specialist.isActive && specialist.categoryIds.includes(rootCategoryId));
}

export function calculateBookingDeposit(service: ServiceCategory | undefined, settings: BookingDepositSettings | null): number {
  if (!service || !settings) return 0;
  const total = service.price ?? 0;
  const enabled = service.depositEnabled || settings.enabled;
  if (!enabled) return 0;
  const type = service.depositEnabled ? service.depositType ?? "percent" : settings.type;
  const value = service.depositEnabled ? service.depositValue ?? 0 : settings.value;
  return type === "percent" ? Math.round((total * value) / 100) : value;
}

export async function fetchBookingCatalog(options: FetchOptions = {}): Promise<BookingCatalog> {
  const [categoriesResponse, servicesResponse, specialistsResponse, settingsResponse] = await Promise.all([
    requestJson<ApiEnvelope<BookingApiCategory[]>>("/api/categories", {}, options),
    requestJson<ApiEnvelope<BookingApiCategory[]>>("/api/services", {}, options),
    requestJson<ApiEnvelope<BookingApiSpecialist[]>>("/api/specialists", {}, options),
    requestJson<ApiEnvelope<BookingDepositSettings>>("/api/booking-settings", {}, options),
  ]);
  return {
    categories: categoriesResponse.data.map(mapApiCategory),
    services: servicesResponse.data.map(mapApiCategory),
    specialists: specialistsResponse.data.map(mapApiSpecialist),
    settings: settingsResponse.data,
  };
}

export async function fetchAvailableSlots(
  query: { date: string; specialistId: string; serviceId: string },
  options: FetchOptions = {},
): Promise<string[]> {
  const params = new URLSearchParams(query);
  const response = await requestJson<{ availableSlots: string[] }>(`/api/availability?${params}`, {}, options);
  return response.availableSlots;
}

export async function postBooking(payload: CreateBookingRequest, options: FetchOptions = {}): Promise<BookingApiRecord> {
  const csrfToken = getCustomerCsrfToken();
  const response = await requestJson<ApiEnvelope<BookingApiRecord>>("/api/bookings", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(csrfToken ? { "X-CSRF-Token": csrfToken } : {}) },
    body: JSON.stringify(payload),
  }, options);
  return response.data;
}

export function createBookingSubmitter(options: FetchOptions = {}) {
  let pending = false;
  return async (payload: CreateBookingRequest): Promise<BookingApiRecord | null> => {
    if (pending) return null;
    pending = true;
    try {
      return await postBooking(payload, options);
    } finally {
      pending = false;
    }
  };
}

export function bookingErrorMessage(error: unknown): string {
  if (error instanceof BookingApiError && error.status === 409) {
    return "این زمان در دسترس نیست. تاریخ یا ساعت دیگری انتخاب کنید.";
  }
  if (error instanceof BookingApiError && error.status === 422) {
    return "دسته یا متخصص انتخاب‌شده در دسترس نیست.";
  }
  return "خطا در ثبت رزرو";
}
