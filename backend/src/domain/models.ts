export type DepositType = "fixed" | "percent";
export type BookingStatus =
  | "pending"
  | "awaiting_payment"
  | "confirmed"
  | "completed"
  | "cancelled"
  | "rejected"
  | "no_show";
export type PaymentStatus = "unpaid" | "deposit_paid" | "paid" | "refunded";

export interface CategoryRecord {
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
  depositType: DepositType;
  depositValue: number;
}

export interface WorkingBreakRecord {
  startMinute: number;
  endMinute: number;
}

export interface WorkingHourRecord {
  dayOfWeek: number;
  isWorking: boolean;
  startMinute: number;
  endMinute: number;
  breaks: WorkingBreakRecord[];
}

export interface SpecialistRecord {
  id: string;
  name: string;
  nameEn: string | null;
  role: string;
  bio: string;
  image: string;
  phone: string | null;
  isActive: boolean;
  capacityPerSlot: number;
  categoryIds: string[];
  workingHours: WorkingHourRecord[];
  daysOff: string[];
}

export interface ExistingBooking {
  specialistId: string;
  startMinute: number;
  durationMinutes: number;
  status: BookingStatus;
}

export interface DepositSettings {
  enabled: boolean;
  type: DepositType;
  value: number;
}

export interface BookingContext {
  categories: CategoryRecord[];
  specialist: SpecialistRecord | null;
  holiday: boolean;
  settings: DepositSettings;
  bookings: ExistingBooking[];
}

export interface CreateBookingCommand {
  serviceId: string;
  specialistId: string;
  date: string;
  timeSlot: string;
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
  notes?: string;
}

export interface NewBookingRecord extends CreateBookingCommand {
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  customerProfileId: string | null;
  categoryId: string;
  subCategoryId: string | null;
  jalaliDate: string;
  startMinute: number;
  durationMinutes: number;
  status: BookingStatus;
  totalPriceToman: number;
  depositAmountToman: number;
  remainingToman: number;
  paymentStatus: "unpaid";
}

export interface BookingRecord extends NewBookingRecord {
  /** Legacy customer relation, intentionally independent from the authenticated account owner. */
  customerId?: string;
  id: string;
  createdAt: string;
  updatedAt: string;
}
