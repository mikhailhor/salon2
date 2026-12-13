import type { Booking, BookingStatus } from "@/types";

/** UI mirrors the server-enforced status graph; the server remains authoritative. */
export const BOOKING_STATUS_TRANSITIONS: Readonly<Record<BookingStatus, readonly BookingStatus[]>> = {
  pending: ["awaiting_payment", "confirmed", "cancelled", "rejected"],
  awaiting_payment: ["pending", "confirmed", "cancelled", "rejected"],
  confirmed: ["completed", "cancelled", "no_show"],
  completed: [],
  cancelled: [],
  rejected: [],
  no_show: [],
};

export const PAYMENT_STATUS_LABELS: Record<Booking["paymentStatus"], string> = {
  unpaid: "پرداخت‌نشده",
  deposit_paid: "بیعانه پرداخت‌شده",
  paid: "پرداخت‌شده",
  refunded: "بازپرداخت‌شده",
};

export function canAccessCustomerDashboard<T extends { role?: string }>(user: T | null | undefined): user is T & { role: "customer" } {
  return user?.role === "customer";
}
