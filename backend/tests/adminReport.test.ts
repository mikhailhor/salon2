import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../src/app.js";
import type { AdminDashboardReport, AdminFinanceReport, AdminReportRepository } from "../src/services/adminReportService.js";
import { AdminReportService } from "../src/services/adminReportService.js";
import type { AdminAuthService } from "../src/services/adminAuthService.js";

const token = "c".repeat(32);
const dashboard: AdminDashboardReport = { totalBookings: 18, todayBookings: 3, pendingBookings: 4, revenueToman: 1_250_000, depositsToman: 350_000, categories: 7, customers: 12, recentBookings: [{ id: "booking-a", customerName: "Recent customer", timeSlot: "10:30", status: "confirmed" }] };
const finance: AdminFinanceReport = { revenueToman: 1_250_000, depositsToman: 350_000, cancelledBookings: 2, revenueByService: [{ categoryId: "service-a", name: "Service A", revenueToman: 600_000 }], recentPayments: [{ id: "payment-a", customerName: "Recent customer", date: "2035-01-02", totalPriceToman: 250_000, paymentStatus: "unpaid" }] };
class Reports implements AdminReportRepository {
  requestedToday = "";
  async getDashboard(today: string) { this.requestedToday = today; return dashboard; }
  async getFinance() { return finance; }
}

test("dashboard and finance report routes require a server-admin session and return no-store projections", async (t) => {
  const repository = new Reports();
  const auth = { authenticate: async (raw?: string) => raw === token ? { id: "admin", username: "owner" } : null } as unknown as AdminAuthService;
  const app = buildApp({} as never, { adminAuth: auth, adminReports: new AdminReportService(repository, () => new Date("2036-04-05T23:30:00.000Z")), allowedAdminOrigins: ["https://salon.example"] });
  t.after(() => app.close());
  const deniedDashboard = await app.inject({ method: "GET", url: "/api/admin/dashboard" });
  const deniedFinance = await app.inject({ method: "GET", url: "/api/admin/finance" });
  const deniedCrossOrigin = await app.inject({ method: "GET", url: "/api/admin/dashboard", headers: { origin: "https://attacker.example" } });
  assert.equal(deniedDashboard.statusCode, 401); assert.equal(deniedFinance.statusCode, 401);
  assert.equal(deniedCrossOrigin.statusCode, 401, "an Origin header cannot replace the administrator session");
  const unsupportedMutation = await app.inject({ method: "POST", url: "/api/admin/dashboard", headers: { cookie: `linda_admin_session=${token}`, origin: "https://salon.example", "x-csrf-token": "invalid" } });
  assert.equal(unsupportedMutation.statusCode, 404, "reports expose no write method, so CSRF cannot mutate report data");
  const headers = { cookie: `linda_admin_session=${token}` };
  const dashboardResponse = await app.inject({ method: "GET", url: "/api/admin/dashboard", headers });
  assert.equal(dashboardResponse.statusCode, 200); assert.equal(dashboardResponse.headers["cache-control"], "no-store");
  assert.deepEqual(dashboardResponse.json().data, dashboard);
  assert.equal(repository.requestedToday, "2036-04-05");
  const financeResponse = await app.inject({ method: "GET", url: "/api/admin/finance", headers });
  assert.equal(financeResponse.statusCode, 200); assert.equal(financeResponse.headers["cache-control"], "no-store");
  assert.deepEqual(financeResponse.json().data, finance);
  assert.equal("customerPhone" in financeResponse.json().data.recentPayments[0], false);
  assert.equal("customerEmail" in dashboardResponse.json().data.recentBookings[0], false);
});
