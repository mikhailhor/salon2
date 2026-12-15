import type { BookingStatus } from "../domain/models.js";
import type { PrismaClientLike } from "./prismaTypes.js";
import type { AdminBooking, AdminBookingRepository } from "../services/adminBookingService.js";
const isoDate = (date: Date) => date.toISOString().slice(0, 10);
function map(row: any): AdminBooking {
  return { id: row.id, customerId: row.customerId, customerProfileId: row.customerProfileId, categoryId: row.categoryId, subCategoryId: row.subCategoryId, serviceId: row.serviceId, specialistId: row.specialistId,
    date: isoDate(row.date), jalaliDate: row.jalaliDate, timeSlot: row.timeSlot, startMinute: row.startMinute, durationMinutes: row.durationMinutes,
    status: row.status, totalPriceToman: row.totalPriceToman, depositAmountToman: row.depositAmountToman, remainingToman: row.remainingToman,
    paymentStatus: row.paymentStatus, notes: row.notes, customerName: row.customerName, customerPhone: row.customerPhone, customerEmail: row.customerEmail,
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}
export class PrismaAdminBookingRepository implements AdminBookingRepository {
  constructor(private readonly prisma: PrismaClientLike) {}
  async listBookings(query: { page: number; pageSize: number; date?: string; status?: BookingStatus; specialistId?: string; customerId?: string }) {
    const where: Record<string, unknown> = {};
    if (query.date) where.date = new Date(`${query.date}T00:00:00.000Z`);
    if (query.status) where.status = query.status;
    if (query.specialistId) where.specialistId = query.specialistId;
    if (query.customerId) where.customerId = query.customerId;
    const [rows, total] = await Promise.all([
      this.prisma.booking.findMany({ where, orderBy: [{ date: "desc" }, { timeSlot: "asc" }, { id: "asc" }], skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
      this.prisma.booking.count({ where }),
    ]);
    return { data: rows.map(map), total };
  }
  async findBooking(id: string) { const row = await this.prisma.booking.findUnique({ where: { id } }); return row ? map(row) : null; }
  async updateStatus(id: string, from: BookingStatus, status: BookingStatus, actorAdminId?: string) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${id} FOR UPDATE`;
      const result = await tx.booking.updateMany({ where: { id, status: from }, data: { status } });
      if (result.count !== 1) return null;
      if (["completed", "cancelled", "rejected", "no_show"].includes(status)) {
        await tx.guestPaymentAccess.updateMany({ where: { bookingId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      }
      const row = await tx.booking.findUnique({ where: { id } });
      if (!row) return null;
      await tx.activityLog.create({ data: { actorType: actorAdminId ? "admin" : "system", actorAdminId: actorAdminId ?? null, action: "status_change", entity: "booking", entityId: id, detail: `${from}->${status}` } });
      return map(row);
    });
  }
}
