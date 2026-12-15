export const GUEST_DEPOSIT_ELIGIBLE_BOOKING_STATUSES = ["pending", "awaiting_payment", "confirmed"] as const;

export function guestCanUploadReceipt(input: {
  bookingStatus: string;
  paymentStatus: string;
  cardAvailable: boolean;
  hasPendingReceipt: boolean;
}): boolean {
  return GUEST_DEPOSIT_ELIGIBLE_BOOKING_STATUSES.includes(input.bookingStatus as (typeof GUEST_DEPOSIT_ELIGIBLE_BOOKING_STATUSES)[number])
    && input.paymentStatus === "unpaid"
    && input.cardAvailable
    && !input.hasPendingReceipt;
}
