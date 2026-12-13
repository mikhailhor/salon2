import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { createPrismaClient } from "../src/db.js";
import { PrismaAdminCategoryRepository } from "../src/repositories/prismaAdminCategoryRepository.js";
import type { PrismaClientLike } from "../src/repositories/prismaTypes.js";
import { AdminCategoryService } from "../src/services/adminCategoryService.js";
import { ApiError } from "../src/domain/errors.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

test("PostgreSQL Prisma admin category repository persists categories and protects booking references", { skip: !testDatabaseUrl }, async (t) => {
  const prisma = await createPrismaClient(testDatabaseUrl!) as PrismaClientLike;
  const repository = new PrismaAdminCategoryRepository(prisma);
  const service = new AdminCategoryService(repository);
  const suffix = randomUUID().replaceAll("-", "");
  const rootSlug = `ci-root-${suffix}`;
  const otherRootSlug = `ci-other-${suffix}`;
  const childSlug = `ci-child-${suffix}`;
  const specialistId = `ci-specialist-${suffix}`;
  const bookingId = `ci-booking-${suffix}`;
  let rootId: string | undefined;
  let otherRootId: string | undefined;
  let childId: string | undefined;

  t.after(async () => {
    await prisma.booking.deleteMany({ where: { id: bookingId } });
    await prisma.specialist.deleteMany({ where: { id: specialistId } });
    if (childId) await prisma.serviceCategory.deleteMany({ where: { id: childId } });
    if (rootId) await prisma.serviceCategory.deleteMany({ where: { id: rootId } });
    if (otherRootId) await prisma.serviceCategory.deleteMany({ where: { id: otherRootId } });
    await prisma.$disconnect();
  });

  const root = await service.create({ slug: rootSlug, nameFa: "ریشهٔ آزمایشی", nameEn: "CI Test Root", order: 11 });
  rootId = root.id;
  const otherRoot = await service.create({ slug: otherRootSlug, nameFa: "ریشهٔ دوم", nameEn: "CI Test Other Root", order: 12 });
  otherRootId = otherRoot.id;
  const child = await service.create({
    slug: childSlug,
    nameFa: "زیردستهٔ آزمایشی",
    nameEn: "CI Test Child",
    parentId: root.id,
    order: 23,
    priceToman: 225_000,
    durationMinutes: 60,
    image: "/ci/category-child.jpg",
  });
  childId = child.id;

  assert.equal(child.parentId, root.id);
  assert.equal(child.order, 23);
  assert.equal(child.priceToman, 225_000);
  assert.equal(child.durationMinutes, 60);
  assert.equal(await repository.hasActiveChildren(root.id), true);

  const listed = await service.listAll();
  assert.ok(listed.some((item) => item.id === child.id && item.slug === childSlug));

  const updated = await service.update(child.id, { nameFa: "نام ویرایش‌شده", order: 24, priceMaxToman: 250_000 });
  assert.equal(updated.nameFa, "نام ویرایش‌شده");
  assert.equal(updated.order, 24);
  assert.equal(updated.priceToman, 225_000);
  assert.equal(updated.priceMaxToman, 250_000);

  await prisma.specialist.create({ data: { id: specialistId, name: "CI Category Test Specialist" } });
  await prisma.booking.create({
    data: {
      id: bookingId,
      categoryId: root.id,
      subCategoryId: child.id,
      serviceId: child.id,
      specialistId,
      date: new Date("2036-03-10T00:00:00.000Z"),
      jalaliDate: "1414/12/20",
      timeSlot: "10:00",
      startMinute: 600,
      durationMinutes: 60,
      totalPriceToman: 225_000,
      remainingToman: 225_000,
      customerName: "CI Category Test Customer",
      customerPhone: "5550100",
    },
  });

  await assert.rejects(
    () => service.update(child.id, { parentId: otherRoot.id }),
    (error: unknown) => error instanceof ApiError && error.statusCode === 409 && error.code === "CATEGORY_HAS_BOOKINGS",
  );

  const unchanged = await repository.findCategory(child.id);
  assert.equal(unchanged?.parentId, root.id);
  assert.equal(unchanged?.nameFa, "نام ویرایش‌شده");
});
