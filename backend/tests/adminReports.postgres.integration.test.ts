import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { createPrismaClient } from "../src/db.js";
import type { PrismaClientLike } from "../src/repositories/prismaTypes.js";
import { PrismaAdminReportRepository } from "../src/repositories/prismaAdminReportRepository.js";
import { AdminReportService } from "../src/services/adminReportService.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

test("PostgreSQL reports aggregate persisted booking metrics and return only minimal payment projections", { skip: !testDatabaseUrl }, async (t) => {
  const prisma = await createPrismaClient(testDatabaseUrl!) as PrismaClientLike;
  const suffix = randomUUID().replaceAll("-", "");
  const rootSlug = `ci-report-root-${suffix}`, subSlug = `ci-report-sub-${suffix}`;
  const bookingIds = ["confirmed", "completed", "pending", "awaiting"].map((status) => `ci-report-${status}-${suffix}`);
  const now = new Date(), today = now.toISOString().slice(0, 10);
  const preservedBefore = await prisma.booking.findUnique({ where: { id: "ci-preserve-booking" } });
  let rootId: string | undefined, subId: string | undefined, specialistId: string | undefined;
  t.after(async () => {
    await prisma.booking.deleteMany({ where: { id: { in: bookingIds } } });
    if (specialistId) await prisma.specialist.deleteMany({ where: { id: specialistId } });
    if (subId) await prisma.serviceCategory.deleteMany({ where: { id: subId } });
    if (rootId) await prisma.serviceCategory.deleteMany({ where: { id: rootId } });
    await prisma.$disconnect();
  });

  const root = await prisma.serviceCategory.create({ data: { slug: rootSlug, nameFa: "CI Report Root", nameEn: "CI Report Root" } }); rootId = root.id;
  const sub = await prisma.serviceCategory.create({ data: { slug: subSlug, nameFa: "CI Report Service", nameEn: "CI Report Service", parentId: root.id } }); subId = sub.id;
  const specialist = await prisma.specialist.create({ data: { name: `CI Report Specialist ${suffix}` } }); specialistId = specialist.id;
  const samples = [
    { id: bookingIds[0], status: "confirmed", totalPriceToman: 400_000, depositAmountToman: 100_000, timeSlot: "09:00" },
    { id: bookingIds[1], status: "completed", totalPriceToman: 300_000, depositAmountToman: 50_000, timeSlot: "10:00" },
    { id: bookingIds[2], status: "pending", totalPriceToman: 200_000, depositAmountToman: 0, timeSlot: "11:00" },
    { id: bookingIds[3], status: "awaiting_payment", totalPriceToman: 150_000, depositAmountToman: 25_000, timeSlot: "12:00" },
  ];
  for (const item of samples) await prisma.booking.create({ data: {
    id: item.id, categoryId: root.id, subCategoryId: sub.id, serviceId: sub.id, specialistId: specialist.id,
    date: new Date(`${today}T00:00:00.000Z`), jalaliDate: "1405/01/01", timeSlot: item.timeSlot,
    startMinute: Number(item.timeSlot.slice(0, 2)) * 60, durationMinutes: 60, status: item.status as any,
    totalPriceToman: item.totalPriceToman, depositAmountToman: item.depositAmountToman,
    remainingToman: item.totalPriceToman - item.depositAmountToman, paymentStatus: "unpaid",
    customerName: `CI Report Customer ${suffix}`, customerPhone: "5550100", customerEmail: `ci-${suffix}@example.invalid`, notes: "private fixture", createdAt: new Date(now.getTime() + 60_000),
  } });

  const report = new AdminReportService(new PrismaAdminReportRepository(prisma), () => now);
  const dashboard = await report.getDashboard();
  assert.ok(dashboard.totalBookings >= 4);
  assert.ok(dashboard.todayBookings >= 4);
  assert.ok(dashboard.pendingBookings >= 2);
  assert.ok(dashboard.revenueToman >= 700_000);
  assert.ok(dashboard.depositsToman >= 175_000);
  assert.ok(dashboard.categories >= 2);
  const recent = dashboard.recentBookings.find((row) => bookingIds.includes(row.id));
  assert.ok(recent);
  assert.deepEqual(Object.keys(recent).sort(), ["customerName", "id", "status", "timeSlot"]);

  const finance = await report.getFinance();
  assert.ok(finance.revenueToman >= 700_000);
  assert.ok(finance.depositsToman >= 175_000);
  assert.ok(finance.cancelledBookings >= 0);
  assert.equal(finance.revenueByService.find((item) => item.categoryId === sub.id)?.revenueToman, 300_000);
  const payment = finance.recentPayments.find((row) => bookingIds.includes(row.id));
  assert.ok(payment);
  assert.deepEqual(Object.keys(payment).sort(), ["customerName", "date", "id", "paymentStatus", "totalPriceToman"]);
  assert.equal((payment as any).customerPhone, undefined);
  assert.equal((payment as any).customerEmail, undefined);
  assert.equal((payment as any).notes, undefined);

  const preservedAfter = await prisma.booking.findUnique({ where: { id: "ci-preserve-booking" } });
  if (preservedBefore) assert.deepEqual(preservedAfter, preservedBefore, "report reads must not change pre-existing bookings or amounts");
});
