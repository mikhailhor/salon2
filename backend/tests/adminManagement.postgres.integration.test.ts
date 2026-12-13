import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { createPrismaClient } from "../src/db.js";
import type { PrismaClientLike } from "../src/repositories/prismaTypes.js";
import { PrismaAdminSpecialistRepository } from "../src/repositories/prismaAdminSpecialistRepository.js";
import { PrismaAdminSettingsRepository } from "../src/repositories/prismaAdminSettingsRepository.js";
import { PrismaAdminBookingRepository } from "../src/repositories/prismaAdminBookingRepository.js";
import { AdminSpecialistService } from "../src/services/adminSpecialistService.js";
import { AdminSettingsService } from "../src/services/adminSettingsService.js";
import { AdminBookingService } from "../src/services/adminBookingService.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const week = () => Array.from({ length: 7 }, (_, dayOfWeek) => ({ dayOfWeek, isWorking: dayOfWeek === 1, startMinute: 540, endMinute: 1020, breaks: dayOfWeek === 1 ? [{ startMinute: 720, endMinute: 750 }] : [] }));

test("PostgreSQL admin management persists specialists, schedules, holidays, settings and booking status without changing booking money", { skip: !testDatabaseUrl }, async (t) => {
  const prisma = await createPrismaClient(testDatabaseUrl!) as PrismaClientLike;
  const specialistRepo = new PrismaAdminSpecialistRepository(prisma), settingsRepo = new PrismaAdminSettingsRepository(prisma), bookingRepo = new PrismaAdminBookingRepository(prisma);
  const specialists = new AdminSpecialistService(specialistRepo), settings = new AdminSettingsService(settingsRepo), bookings = new AdminBookingService(bookingRepo);
  const suffix = randomUUID().replaceAll("-", "");
  const slug = `ci-admin-${suffix}`, bookingId = `ci-admin-booking-${suffix}`, secondBookingId = `ci-admin-booking-second-${suffix}`, otherBookingId = `ci-admin-booking-other-${suffix}`, customerId = `ci-admin-customer-${suffix}`, otherCustomerId = `ci-admin-customer-other-${suffix}`, rollbackName = `CI rollback ${suffix}`;
  let holidayDate = "2090-01-01";
  for (let day = 0; day < 3660 && await prisma.holiday.findUnique({ where: { date: new Date(`${holidayDate}T00:00:00.000Z`) } }); day++) {
    holidayDate = new Date(Date.parse(`${holidayDate}T00:00:00.000Z`) + 86_400_000).toISOString().slice(0, 10);
  }
  if (await prisma.holiday.findUnique({ where: { date: new Date(`${holidayDate}T00:00:00.000Z`) } })) throw new Error("Unable to find a unique disposable holiday date");
  let categoryId: string | undefined, serviceId: string | undefined, inactiveCategoryId: string | undefined, specialistId: string | undefined;
  t.after(async () => {
    await prisma.booking.deleteMany({ where: { id: { in: [bookingId, secondBookingId, otherBookingId] } } });
    if (specialistId) await prisma.specialist.deleteMany({ where: { id: specialistId } });
    if (serviceId) await prisma.serviceCategory.deleteMany({ where: { id: serviceId } });
    if (inactiveCategoryId) await prisma.serviceCategory.deleteMany({ where: { id: inactiveCategoryId } });
    if (categoryId) await prisma.serviceCategory.deleteMany({ where: { id: categoryId } });
    await prisma.holiday.deleteMany({ where: { date: new Date(`${holidayDate}T00:00:00.000Z`) } });
    await prisma.$disconnect();
  });

  const root = await prisma.serviceCategory.create({ data: { slug: `${slug}-root`, nameFa: "CI Specialist Root", nameEn: "CI Specialist Root" } }); categoryId = root.id;
  const service = await prisma.serviceCategory.create({ data: { slug: `${slug}-service`, nameFa: "CI Service", nameEn: "CI Service", parentId: root.id } }); serviceId = service.id;
  const inactiveCategory = await prisma.serviceCategory.create({ data: { slug: `${slug}-inactive`, nameFa: "CI Inactive", nameEn: "CI Inactive", isActive: false } }); inactiveCategoryId = inactiveCategory.id;
  const specialist = await specialists.create({ name: `CI Specialist ${suffix}`, categoryIds: [root.id] }); specialistId = specialist.id;
  assert.equal(specialist.workingHours.length, 0, "new specialists must not become schedulable by default");
  const working = await specialists.setHours(specialist.id, week());
  assert.equal(working.workingHours.length, 7);
  const changed = await specialists.update(specialist.id, { role: "CI role" });
  assert.equal(changed.name, specialist.name); assert.equal(changed.role, "CI role"); assert.equal(changed.categoryIds[0], root.id);
  const linkedSubcategory = await specialists.update(specialist.id, { categoryIds: [service.id] });
  assert.deepEqual(linkedSubcategory.categoryIds, [service.id], "active subcategories may be assigned");
  await assert.rejects(() => specialists.update(specialist.id, { categoryIds: [inactiveCategory.id] }));
  await assert.rejects(() => specialists.update(specialist.id, { categoryIds: [`missing-${suffix}`] }));
  assert.deepEqual((await specialists.listAll()).find((item) => item.id === specialist.id)?.categoryIds, [service.id], "invalid assignment attempts preserve the existing link");
  assert.deepEqual(await specialists.addDayOff(specialist.id, "2098-11-16"), ["2098-11-16"]);
  assert.deepEqual(await specialists.removeDayOff(specialist.id, "2098-11-16"), []);
  assert.equal((await specialists.listAll()).some((item) => item.id === specialist.id), true);

  // Exercise a genuine multi-table transaction failure: the profile insert must roll back
  // when the category join violates its FK. Only this unique test name is inspected.
  await assert.rejects(() => specialistRepo.createSpecialist({ name: rollbackName, categoryIds: [`missing-${suffix}`] }));
  assert.equal(await prisma.specialist.findFirst({ where: { name: rollbackName } }), null);

  const holiday = await settings.addHoliday({ date: holidayDate, label: `CI holiday ${suffix}` });
  assert.equal((await settings.listHolidays()).some((item) => item.date === holidayDate), true);
  await settings.updateHoliday(holidayDate, { label: `CI holiday updated ${suffix}` });
  assert.equal((await settings.listHolidays()).find((item) => item.date === holidayDate)?.label, `CI holiday updated ${suffix}`);
  const rollback = new Error("rollback disposable settings write");
  let rolledBack = false;
  try {
    await prisma.$transaction(async (tx) => {
      const transactionalSettings = new AdminSettingsService(new PrismaAdminSettingsRepository(tx));
      const saved = await transactionalSettings.saveSettings({ enabled: true, type: "fixed", value: 25_000 });
      assert.deepEqual(saved, { enabled: true, type: "fixed", value: 25_000 });
      assert.deepEqual(await transactionalSettings.getSettings(), saved);
      throw rollback;
    });
  } catch (error) { rolledBack = error === rollback; if (!rolledBack) throw error; }
  assert.equal(rolledBack, true, "the test write is rolled back and cannot affect preservation fixtures");

  await prisma.booking.create({ data: { id: bookingId, customerId, categoryId: root.id, serviceId: service.id, specialistId: specialist.id, date: new Date("2098-11-18T00:00:00.000Z"), jalaliDate: "1477/08/27", timeSlot: "09:00", startMinute: 540, durationMinutes: 60, status: "pending", totalPriceToman: 320_000, depositAmountToman: 50_000, remainingToman: 270_000, paymentStatus: "unpaid", customerName: `CI Customer ${suffix}`, customerPhone: "5550100" } });
  await prisma.booking.create({ data: { id: secondBookingId, customerId, categoryId: root.id, subCategoryId: service.id, serviceId: service.id, specialistId: specialist.id, date: new Date("2098-11-19T00:00:00.000Z"), jalaliDate: "1477/08/28", timeSlot: "10:00", startMinute: 600, durationMinutes: 90, status: "completed", totalPriceToman: 480_000, depositAmountToman: 80_000, remainingToman: 400_000, paymentStatus: "paid", customerName: `CI Customer ${suffix}`, customerPhone: "5550100" } });
  await prisma.booking.create({ data: { id: otherBookingId, customerId: otherCustomerId, categoryId: root.id, serviceId: service.id, specialistId: specialist.id, date: new Date("2098-11-20T00:00:00.000Z"), jalaliDate: "1477/08/29", timeSlot: "11:00", startMinute: 660, durationMinutes: 60, status: "pending", totalPriceToman: 999_000, depositAmountToman: 99_000, remainingToman: 900_000, paymentStatus: "unpaid", customerName: `Other CI Customer ${suffix}`, customerPhone: "5550101" } });
  const listed = await bookings.list({ page: 1, pageSize: 1, status: "pending", specialistId: specialist.id, customerId });
  assert.equal(listed.total, 2); assert.equal(listed.data[0].id, bookingId);
  assert.equal((await bookings.get(bookingId)).customerPhone, "5550100");
  const customerPageOne = await bookings.list({ page: 1, pageSize: 1, customerId });
  const customerPageTwo = await bookings.list({ page: 2, pageSize: 1, customerId });
  assert.equal(customerPageOne.total, 2); assert.equal(customerPageTwo.total, 2);
  assert.deepEqual(new Set([customerPageOne.data[0].id, customerPageTwo.data[0].id]), new Set([bookingId, secondBookingId]));
  assert.equal(customerPageOne.data[0].status, "completed");
  assert.equal(customerPageOne.data[0].paymentStatus, "paid");
  assert.equal(customerPageOne.data[0].serviceId, service.id);
  assert.equal(customerPageOne.data[0].totalPriceToman, 480_000);
  assert.equal((await bookings.list({ page: 1, pageSize: 10, customerId: otherCustomerId })).data[0].id, otherBookingId);
  const concurrentTransitions = await Promise.allSettled([
    bookings.changeStatus(bookingId, { status: "confirmed", expectedStatus: "pending" }),
    bookings.changeStatus(bookingId, { status: "cancelled", expectedStatus: "pending" }),
  ]);
  assert.equal(concurrentTransitions.filter((result) => result.status === "fulfilled").length, 1, "only one transition based on the same old status can win");
  assert.equal(concurrentTransitions.filter((result) => result.status === "rejected").length, 1);
  const finalBooking = await bookings.get(bookingId);
  assert.ok(["confirmed", "cancelled"].includes(finalBooking.status));
  assert.equal(finalBooking.paymentStatus, "unpaid");
  assert.equal(finalBooking.totalPriceToman, 320_000); assert.equal(finalBooking.depositAmountToman, 50_000); assert.equal(finalBooking.remainingToman, 270_000);
});
