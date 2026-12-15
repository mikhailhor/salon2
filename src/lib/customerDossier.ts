import type { BeautyHistory, Booking, Customer, NotificationItem } from "@/types";

export type SafeCustomerProfile = Omit<Customer, "password">;

export interface CustomerDossier {
  customer: SafeCustomerProfile;
  bookings: Booking[];
  history: BeautyHistory[];
  notifications: NotificationItem[];
}

/** Build a read-only, customer-scoped management view without exposing credentials. */
export function getCustomerDossier(
  customerId: string,
  customers: readonly Customer[],
  bookings: readonly Booking[],
  history: readonly BeautyHistory[],
  notifications: readonly NotificationItem[],
): CustomerDossier | null {
  const customer = customers.find((item) => item.id === customerId && item.role === "customer");
  if (!customer) return null;

  const safeCustomer = { ...customer };
  delete safeCustomer.password;
  return {
    customer: safeCustomer,
    bookings: bookings.filter((booking) => booking.customerProfileId === customer.id),
    history: history.filter((entry) => entry.customerId === customer.id),
    notifications: notifications.filter((notification) => notification.customerId === customer.id),
  };
}
