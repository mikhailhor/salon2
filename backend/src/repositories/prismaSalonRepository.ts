import type { PrismaClientLike } from "./prismaTypes.js";
import type {
  BookingContext,
  BookingRecord,
  CategoryRecord,
  DepositSettings,
  NewBookingRecord,
  SpecialistRecord,
} from "../domain/models.js";
import type { BookingTransaction, SalonRepository } from "./types.js";

type DbClient = PrismaClientLike;

function isoDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

export function mapCategory(row: {
  id: string;
  slug: string;
  nameFa: string;
  nameEn: string;
  descriptionFa: string;
  descriptionEn: string;
  image: string | null;
  icon: string | null;
  parentId: string | null;
  sortOrder: number;
  isActive: boolean;
  color: string | null;
  priceToman: number | null;
  priceMaxToman: number | null;
  durationMinutes: number | null;
  depositEnabled: boolean;
  depositType: "fixed" | "percent";
  depositValue: number;
}): CategoryRecord {
  return {
    id: row.id,
    slug: row.slug,
    nameFa: row.nameFa,
    nameEn: row.nameEn,
    descriptionFa: row.descriptionFa,
    descriptionEn: row.descriptionEn,
    image: row.image,
    icon: row.icon,
    parentId: row.parentId,
    order: row.sortOrder,
    isActive: row.isActive,
    color: row.color,
    priceToman: row.priceToman,
    priceMaxToman: row.priceMaxToman,
    durationMinutes: row.durationMinutes,
    depositEnabled: row.depositEnabled,
    depositType: row.depositType,
    depositValue: row.depositValue,
  };
}

async function loadContext(client: DbClient, date: string, specialistId: string): Promise<BookingContext> {
  const dateValue = new Date(`${date}T00:00:00.000Z`);
  const [categoryRows, specialistRow, holidayRow, settingsRow, bookingRows] = await Promise.all([
    client.serviceCategory.findMany({ orderBy: [{ sortOrder: "asc" }, { id: "asc" }] }),
    client.specialist.findUnique({
      where: { id: specialistId },
      include: {
        categoryLinks: { select: { categoryId: true } },
        workingHours: { include: { breaks: true }, orderBy: { dayOfWeek: "asc" } },
        daysOff: { select: { date: true } },
      },
    }),
    client.holiday.findUnique({ where: { date: dateValue }, select: { date: true } }),
    client.salonSettings.findUnique({ where: { id: "salon" } }),
    client.booking.findMany({
      where: {
        date: dateValue,
        specialistId,
        status: { notIn: ["cancelled", "rejected"] },
      },
      select: { specialistId: true, startMinute: true, durationMinutes: true, status: true },
    }),
  ]);

  const specialist: SpecialistRecord | null = specialistRow ? {
    id: specialistRow.id,
    name: specialistRow.name,
    nameEn: specialistRow.nameEn,
    role: specialistRow.role,
    bio: specialistRow.bio,
    image: specialistRow.image,
    phone: specialistRow.phone,
    isActive: specialistRow.isActive,
    capacityPerSlot: specialistRow.capacityPerSlot,
    categoryIds: specialistRow.categoryLinks.map((link: { categoryId: string }) => link.categoryId),
    workingHours: specialistRow.workingHours.map((hours: any) => ({
      dayOfWeek: hours.dayOfWeek,
      isWorking: hours.isWorking,
      startMinute: hours.startMinute,
      endMinute: hours.endMinute,
      breaks: hours.breaks.map((breakTime: { startMinute: number; endMinute: number }) => ({
        startMinute: breakTime.startMinute,
        endMinute: breakTime.endMinute,
      })),
    })),
    daysOff: specialistRow.daysOff.map((dayOff: { date: Date }) => isoDate(dayOff.date)),
  } : null;

  const settings: DepositSettings = settingsRow ? {
    enabled: settingsRow.depositGlobalEnabled,
    type: settingsRow.depositGlobalType,
    value: settingsRow.depositGlobalValue,
  } : { enabled: false, type: "percent", value: 0 };

  return {
    categories: categoryRows.map(mapCategory),
    specialist,
    holiday: Boolean(holidayRow),
    settings,
    bookings: bookingRows.map((booking) => ({
      specialistId: booking.specialistId,
      startMinute: booking.startMinute,
      durationMinutes: booking.durationMinutes,
      status: booking.status,
    })),
  };
}

function mapBooking(row: {
  id: string;
  customerId: string | null;
  customerProfileId: string | null;
  categoryId: string;
  subCategoryId: string | null;
  serviceId: string;
  specialistId: string;
  date: Date;
  jalaliDate: string;
  timeSlot: string;
  startMinute: number;
  durationMinutes: number;
  status: BookingRecord["status"];
  totalPriceToman: number;
  depositAmountToman: number;
  remainingToman: number;
  paymentStatus: BookingRecord["paymentStatus"];
  notes: string | null;
  customerName: string;
  customerPhone: string;
  customerEmail: string | null;
  createdAt: Date;
  updatedAt: Date;
}): BookingRecord {
  return {
    id: row.id,
    customerId: row.customerId ?? undefined,
    customerProfileId: row.customerProfileId ?? null,
    categoryId: row.categoryId,
    subCategoryId: row.subCategoryId,
    serviceId: row.serviceId,
    specialistId: row.specialistId,
    date: isoDate(row.date),
    jalaliDate: row.jalaliDate,
    timeSlot: row.timeSlot,
    startMinute: row.startMinute,
    durationMinutes: row.durationMinutes,
    status: row.status,
    totalPriceToman: row.totalPriceToman,
    depositAmountToman: row.depositAmountToman,
    remainingToman: row.remainingToman,
    paymentStatus: row.paymentStatus,
    notes: row.notes ?? undefined,
    customerName: row.customerName,
    customerPhone: row.customerPhone,
    customerEmail: row.customerEmail ?? undefined,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class PrismaSalonRepository implements SalonRepository {
  constructor(private readonly prisma: PrismaClientLike) {}

  async isDatabaseReady(): Promise<void> {
    await this.prisma.$queryRaw`SELECT 1`;
  }

  async listCategories(): Promise<CategoryRecord[]> {
    const rows = await this.prisma.serviceCategory.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    });
    return rows.map(mapCategory);
  }

  async listServices(): Promise<CategoryRecord[]> {
    const categories = await this.listCategories();
    const active = new Set(categories.map((category) => category.id));
    return categories
      .filter((category) => !category.parentId || active.has(category.parentId))
      .filter((category) => category.parentId || !categories.some((child) => child.parentId === category.id))
      .sort((a, b) => a.order - b.order);
  }

  async listSpecialists(): Promise<SpecialistRecord[]> {
    const rows = await this.prisma.specialist.findMany({
      where: { isActive: true },
      include: {
        categoryLinks: { select: { categoryId: true } },
        workingHours: { include: { breaks: true }, orderBy: { dayOfWeek: "asc" } },
        daysOff: { select: { date: true } },
      },
      orderBy: { name: "asc" },
    });
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      nameEn: row.nameEn,
      role: row.role,
      bio: row.bio,
      image: row.image,
      phone: row.phone,
      isActive: row.isActive,
      capacityPerSlot: row.capacityPerSlot,
      categoryIds: row.categoryLinks.map((link: { categoryId: string }) => link.categoryId),
      workingHours: row.workingHours.map((hours: any) => ({
        dayOfWeek: hours.dayOfWeek,
        isWorking: hours.isWorking,
        startMinute: hours.startMinute,
        endMinute: hours.endMinute,
        breaks: hours.breaks.map((breakTime: { startMinute: number; endMinute: number }) => ({
          startMinute: breakTime.startMinute,
          endMinute: breakTime.endMinute,
        })),
      })),
      daysOff: row.daysOff.map((dayOff: { date: Date }) => isoDate(dayOff.date)),
    }));
  }

  async getBookingSettings(): Promise<BookingContext["settings"]> {
    const settingsRow = await this.prisma.salonSettings.findUnique({ where: { id: "salon" } });
    return settingsRow ? {
      enabled: settingsRow.depositGlobalEnabled,
      type: settingsRow.depositGlobalType,
      value: settingsRow.depositGlobalValue,
    } : { enabled: false, type: "percent", value: 0 };
  }

  async getBookingContext(date: string, specialistId: string): Promise<BookingContext> {
    return this.prisma.$transaction((tx) => loadContext(tx, date, specialistId));
  }

  async withBookingLock<T>(
    specialistId: string,
    date: string,
    work: (transaction: BookingTransaction) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      // Serialize all booking writes for this specialist/day across API instances.
      // The lock is transaction-scoped; availability is re-read after acquiring it.
      await tx.$queryRaw`WITH lock AS MATERIALIZED (SELECT pg_advisory_xact_lock(hashtext(${specialistId}), hashtext(${date}))) SELECT 1::integer FROM lock`;
      const transaction: BookingTransaction = {
        getContext: (requestedDate, requestedSpecialistId) => loadContext(tx, requestedDate, requestedSpecialistId),
        createBooking: async (booking, actorCustomerId = null) => {
          const row = await tx.booking.create({
            data: {
              customerId: null,
              customerProfileId: booking.customerProfileId,
              categoryId: booking.categoryId,
              subCategoryId: booking.subCategoryId,
              serviceId: booking.serviceId,
              specialistId: booking.specialistId,
              date: new Date(`${booking.date}T00:00:00.000Z`),
              jalaliDate: booking.jalaliDate,
              timeSlot: booking.timeSlot,
              startMinute: booking.startMinute,
              durationMinutes: booking.durationMinutes,
              status: booking.status,
              totalPriceToman: booking.totalPriceToman,
              depositAmountToman: booking.depositAmountToman,
              remainingToman: booking.remainingToman,
              paymentStatus: "unpaid",
              notes: booking.notes ?? null,
              customerName: booking.customerName,
              customerPhone: booking.customerPhone,
              customerEmail: booking.customerEmail ?? null,
            },
          });
          await tx.activityLog.create({ data: { actorType: actorCustomerId ? "customer" : "guest", actorCustomerId, action: "create", entity: "booking", entityId: row.id } });
          return mapBooking(row);
        },
      };
      return work(transaction);
    }, { maxWait: 10_000, timeout: 15_000, isolationLevel: "ReadCommitted" });
  }
}
