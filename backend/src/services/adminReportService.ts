import type { BookingStatus, PaymentStatus } from "../domain/models.js";

export type AdminDashboardReport = {
  totalBookings: number;
  todayBookings: number;
  pendingBookings: number;
  revenueToman: number;
  depositsToman: number;
  categories: number;
  customers: number;
  recentBookings: { id: string; customerName: string; timeSlot: string; status: BookingStatus }[];
};
export type AdminFinanceReport = {
  revenueToman: number;
  depositsToman: number;
  cancelledBookings: number;
  revenueByService: { categoryId: string; name: string; revenueToman: number }[];
  recentPayments: { id: string; customerName: string; date: string; totalPriceToman: number; paymentStatus: PaymentStatus }[];
};
export interface AdminReportRepository {
  getDashboard(today: string): Promise<AdminDashboardReport>;
  getFinance(): Promise<AdminFinanceReport>;
}
export class AdminReportService {
  constructor(
    private readonly repository: AdminReportRepository,
    private readonly clock: () => Date = () => new Date(),
  ) {}
  getDashboard() {
    return this.repository.getDashboard(this.clock().toISOString().slice(0, 10));
  }
  getFinance() {
    return this.repository.getFinance();
  }
}
