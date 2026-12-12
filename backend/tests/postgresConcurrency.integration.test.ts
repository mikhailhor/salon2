import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { ApiError } from "../src/domain/errors.js";
import { createPrismaClient } from "../src/db.js";
import { PrismaSalonRepository } from "../src/repositories/prismaSalonRepository.js";
import type { PrismaClientLike } from "../src/repositories/prismaTypes.js";
import { SalonService } from "../src/services/salonService.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

test("PostgreSQL advisory lock allows only one overlapping concurrent booking", { skip: !testDatabaseUrl }, async (t) => {
  const prisma = await createPrismaClient(testDatabaseUrl!) as PrismaClientLike;
  const suffix = randomUUID();
  const rootId = `test-root-${suffix}`;
  const serviceId = `test-service-${suffix}`;
  const specialistId = `test-specialist-${suffix}`;
  const date = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  t.after(async () => {
    await prisma.booking.deleteMany({ where: { specialistId } });
    await prisma.specialist.deleteMany({ where: { id: specialistId } });
    await prisma.serviceCategory.deleteMany({ where: { id: serviceId } });
    await prisma.serviceCategory.deleteMany({ where: { id: rootId } });
    await prisma.$disconnect();
  });

  await prisma.serviceCategory.create({ data: {
    id: rootId,
    slug: rootId,
    nameFa: "Integration root",
    nameEn: "Integration root",
    parentId: null,
    sortOrder: 1,
    isActive: true,
    priceToman: null,
    durationMinutes: null,
    depositEnabled: false,
    depositValue: 0,
  } });
  await prisma.serviceCategory.create({ data: {
    id: serviceId,
    slug: serviceId,
    nameFa: "Integration service",
    nameEn: "Integration service",
    parentId: rootId,
    sortOrder: 1,
    isActive: true,
    priceToman: 100_000,
    durationMinutes: 60,
    depositEnabled: false,
    depositValue: 0,
  } });
  await prisma.specialist.create({ data: {
    id: specialistId,
    name: "Integration specialist",
    isActive: true,
    capacityPerSlot: 1,
  } });
  await prisma.specialistCategory.create({ data: { specialistId, categoryId: rootId } });
  await prisma.workingHour.createMany({ data: Array.from({ length: 7 }, (_, dayOfWeek) => ({
    specialistId,
    dayOfWeek,
    isWorking: true,
    startMinute: 9 * 60,
    endMinute: 19 * 60,
  })) });

  const salon = new SalonService(new PrismaSalonRepository(prisma), "Asia/Tehran");
  const payload = {
    serviceId,
    specialistId,
    date,
    timeSlot: "09:00",
    customerName: "Test Customer",
    customerPhone: "5550100",
  };
  const results = await Promise.allSettled([salon.createBooking(payload), salon.createBooking(payload)]);
  const successful = results.filter((result) => result.status === "fulfilled");
  const rejected = results.filter((result) => result.status === "rejected");
  assert.equal(successful.length, 1);
  assert.equal(rejected.length, 1);
  assert.ok(rejected[0].status === "rejected" && rejected[0].reason instanceof ApiError);
  assert.equal((rejected[0] as PromiseRejectedResult).reason.code, "SLOT_UNAVAILABLE");
});
