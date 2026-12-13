import type { BookingStatus } from "../domain/models.js";
import type { PrismaClientLike } from "./prismaTypes.js";
import type { AdminDashboardReport, AdminFinanceReport, AdminReportRepository } from "../services/adminReportService.js";
const isoDate = (date: Date) => date.toISOString().slice(0, 10);
const amount = (value: number | null | undefined) => value ?? 0;
const revenueStatuses: BookingStatus[] = ["confirmed", "completed"];

export class PrismaAdminReportRepository implements AdminReportRepository {
  constructor(private readonly prisma: PrismaClientLike) {}

  async getDashboard(today: string): Promise<AdminDashboardReport> {
    const [totalBookings, todayBookings, pendingBookings, revenue, depositsToman, categories, customerGroups, recent] = await Promise.all([
      this.prisma.booking.count(),
      this.prisma.booking.count({ where: { date: new Date(`${today}T00:00:00.000Z`) } }),
      this.prisma.booking.count({ where: { status: { in: ["pending", "awaiting_payment"] } } }),
      this.prisma.booking.aggregate({ where: { status: { in: revenueStatuses } }, _sum: { totalPriceToman: true } }),
      this.prisma.booking.aggregate({ _sum: { depositAmountToman: true } }),
      this.prisma.serviceCategory.count(),
      this.prisma.booking.groupBy({ by: ["customerId"], where: { customerId: { not: null } } }),
      this.prisma.booking.findMany({ orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 5, select: { id: true, customerName: true, timeSlot: true, status: true } }),
    ]);
    return {
      totalBookings, todayBookings, pendingBookings,
      revenueToman: amount(revenue._sum.totalPriceToman), depositsToman: amount(depositsToman._sum.depositAmountToman), categories, customers: customerGroups.length,
      recentBookings: recent.map((row: any) => ({ id: row.id, customerName: row.customerName, timeSlot: row.timeSlot, status: row.status })),
    };
  }

  async getFinance(): Promise<AdminFinanceReport> {
    const [revenue, deposits, cancelledBookings, grouped, recentPayments] = await Promise.all([
      this.prisma.booking.aggregate({ where: { status: { in: revenueStatuses } }, _sum: { totalPriceToman: true } }),
      this.prisma.booking.aggregate({ _sum: { depositAmountToman: true } }),
      this.prisma.booking.count({ where: { status: "cancelled" } }),
      this.prisma.booking.groupBy({ by: ["categoryId", "subCategoryId"], where: { status: "completed" }, _sum: { totalPriceToman: true } }),
      this.prisma.booking.findMany({ orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 20, select: { id: true, customerName: true, date: true, totalPriceToman: true, paymentStatus: true } }),
    ]);
    const groupedRevenue = new Map<string, number>();
    for (const row of grouped as any[]) {
      const categoryId = row.subCategoryId || row.categoryId;
      groupedRevenue.set(categoryId, (groupedRevenue.get(categoryId) ?? 0) + amount(row._sum.totalPriceToman));
    }
    const ranked = [...groupedRevenue].sort((a, b) => b[1] - a[1]).slice(0, 5);
    const categories = ranked.length ? await this.prisma.serviceCategory.findMany({ where: { id: { in: ranked.map(([id]) => id) } }, select: { id: true, nameFa: true } }) : [];
    const names = new Map(categories.map((row: any) => [row.id, row.nameFa]));
    return {
      revenueToman: amount(revenue._sum.totalPriceToman), depositsToman: amount(deposits._sum.depositAmountToman), cancelledBookings,
      revenueByService: ranked.map(([categoryId, revenueToman]) => ({ categoryId, name: names.get(categoryId) ?? categoryId, revenueToman })),
      // Customer name is the only personal field needed to preserve the existing payment-history rows.
      // Phone, email, notes, and IDs for customers are deliberately not selected.
      recentPayments: recentPayments.map((row: any) => ({ id: row.id, customerName: row.customerName, date: isoDate(row.date), totalPriceToman: row.totalPriceToman, paymentStatus: row.paymentStatus })),
    };
  }
}
