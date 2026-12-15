import {
  availableTimeSlots,
  deriveDeposit,
  findBookableService,
  formatJalaliDate,
  parseIsoDate,
  parseTimeSlot,
  rootAndSubCategory,
} from "../domain/bookingRules.js";
import { ApiError } from "../domain/errors.js";
import type { BookingContext, BookingRecord, CategoryRecord, CreateBookingCommand, NewBookingRecord } from "../domain/models.js";
import type { SalonRepository } from "../repositories/types.js";

export class SalonService {
  constructor(
    private readonly repository: SalonRepository,
    private readonly timeZone = process.env.SALON_TIME_ZONE || "Asia/Tehran",
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async health(): Promise<void> {
    await this.repository.isDatabaseReady();
  }

  listCategories() {
    return this.repository.listCategories();
  }

  listServices() {
    return this.repository.listServices();
  }

  getBookingSettings() {
    return this.repository.getBookingSettings();
  }

  async listSpecialists() {
    const specialists = await this.repository.listSpecialists();
    // Phone numbers are not needed to book and should not be exposed by this public read API.
    return specialists.map(({ phone: _phone, ...specialist }) => specialist);
  }

  async getAvailability(input: { date: string; specialistId: string; serviceId: string }) {
    if (!parseIsoDate(input.date)) throw new ApiError(400, "INVALID_DATE", "date must be a valid YYYY-MM-DD date");
    const context = await this.repository.getBookingContext(input.date, input.specialistId);
    if (!context.specialist) throw new ApiError(404, "SPECIALIST_NOT_FOUND", "Specialist was not found");
    const service = findBookableService(context.categories, input.serviceId);
    if (!service) throw new ApiError(404, "SERVICE_NOT_FOUND", "Bookable service was not found");
    this.assertSpecialistEligible(context, service);
    return {
      date: input.date,
      specialistId: input.specialistId,
      serviceId: service.id,
      availableSlots: availableTimeSlots({
        context,
        date: input.date,
        service,
        timeZone: this.timeZone,
        now: this.clock(),
      }),
    };
  }

  private assertSpecialistEligible(context: BookingContext, service: CategoryRecord) {
    const categoryIds = rootAndSubCategory(service, context.categories);
    if (!categoryIds) throw new ApiError(422, "INVALID_CATEGORY_TREE", "The selected service has no valid parent category");
    if (!context.specialist?.categoryIds.includes(categoryIds.categoryId) && !context.specialist?.categoryIds.includes(service.id)) {
      throw new ApiError(422, "SPECIALIST_NOT_ELIGIBLE", "The selected specialist is not assigned to the service category");
    }
    return categoryIds;
  }

  async createBooking(command: CreateBookingCommand, owner?: { id: string; fullName: string; phone: string; email: string | null }): Promise<BookingRecord> {
    if (!parseIsoDate(command.date)) throw new ApiError(400, "INVALID_DATE", "date must be a valid YYYY-MM-DD date");
    const startMinute = parseTimeSlot(command.timeSlot);
    if (startMinute === null) throw new ApiError(400, "INVALID_TIME", "timeSlot must use HH:mm format");
    const normalized = {
      ...command,
      customerName: (owner?.fullName ?? command.customerName ?? "").trim(),
      customerPhone: (owner?.phone ?? command.customerPhone ?? "").trim(),
      customerEmail: (owner ? owner.email ?? undefined : command.customerEmail)?.trim() || undefined,
      notes: command.notes?.trim() || undefined,
    };
    if (normalized.customerName.length < 2 || normalized.customerPhone.length < 5) {
      throw new ApiError(400, "INVALID_CUSTOMER", "customerName and customerPhone are required");
    }

    return this.repository.withBookingLock(command.specialistId, command.date, async (transaction) => {
      const context = await transaction.getContext(command.date, command.specialistId);
      const specialist = context.specialist;
      if (!specialist?.isActive) throw new ApiError(404, "SPECIALIST_NOT_FOUND", "Active specialist was not found");
      const service = findBookableService(context.categories, command.serviceId);
      if (!service) throw new ApiError(404, "SERVICE_NOT_FOUND", "Active bookable service was not found");
      const categoryIds = this.assertSpecialistEligible(context, service);
      if (!Number.isSafeInteger(service.priceToman) || service.priceToman === null || service.priceToman < 0) {
        throw new ApiError(422, "SERVICE_PRICE_UNAVAILABLE", "The selected service has no valid stored Toman price");
      }
      if (!Number.isInteger(service.durationMinutes) || service.durationMinutes === null || service.durationMinutes <= 0) {
        throw new ApiError(422, "SERVICE_DURATION_UNAVAILABLE", "The selected service has no valid stored duration");
      }

      const timeIsAvailable = availableTimeSlots({
        context,
        date: command.date,
        service,
        timeZone: this.timeZone,
        now: this.clock(),
      }).includes(command.timeSlot);
      if (!timeIsAvailable) {
        throw new ApiError(409, "SLOT_UNAVAILABLE", "This appointment time is unavailable");
      }

      let depositAmountToman: number;
      try {
        depositAmountToman = deriveDeposit(service, context.settings, service.priceToman);
      } catch {
        throw new ApiError(422, "INVALID_DEPOSIT_CONFIGURATION", "The stored deposit configuration is invalid");
      }

      const record: NewBookingRecord = {
        ...normalized,
        customerProfileId: owner?.id ?? null,
        ...categoryIds,
        jalaliDate: formatJalaliDate(command.date, this.timeZone),
        startMinute,
        durationMinutes: service.durationMinutes,
        status: depositAmountToman > 0 ? "awaiting_payment" : "pending",
        totalPriceToman: service.priceToman,
        depositAmountToman,
        remainingToman: service.priceToman - depositAmountToman,
        paymentStatus: "unpaid",
      };
      return transaction.createBooking(record, owner?.id ?? null);
    });
  }
}
