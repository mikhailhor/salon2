import type {
  BookingContext,
  BookingRecord,
  CategoryRecord,
  NewBookingRecord,
  SpecialistRecord,
} from "../domain/models.js";

export interface BookingTransaction {
  getContext(date: string, specialistId: string): Promise<BookingContext>;
  createBooking(booking: NewBookingRecord, actorCustomerId?: string | null): Promise<BookingRecord>;
}

export interface SalonRepository {
  isDatabaseReady(): Promise<void>;
  listCategories(): Promise<CategoryRecord[]>;
  listServices(): Promise<CategoryRecord[]>;
  listSpecialists(): Promise<SpecialistRecord[]>;
  getBookingSettings(): Promise<BookingContext["settings"]>;
  getBookingContext(date: string, specialistId: string): Promise<BookingContext>;
  withBookingLock<T>(
    specialistId: string,
    date: string,
    work: (transaction: BookingTransaction) => Promise<T>,
  ): Promise<T>;
}
