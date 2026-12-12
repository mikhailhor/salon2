import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.js";
import { seedCategories, seedSettings, seedSpecialists } from "../../src/lib/seed.ts";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required to seed the backend");

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });

function toMinute(value: string): number {
  const [hours, minutes] = value.split(":").map(Number);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes) || hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    throw new Error(`Invalid working-hour time in source seed: ${value}`);
  }
  return hours * 60 + minutes;
}

async function main() {
  // Import the existing project seed as-is. This script adds no new business rows
  // and intentionally does not overwrite records already edited in PostgreSQL.
  for (const category of seedCategories()) {
    await prisma.serviceCategory.upsert({
      where: { id: category.id },
      create: {
        id: category.id,
        slug: category.slug,
        nameFa: category.nameFa,
        nameEn: category.nameEn,
        descriptionFa: category.descriptionFa,
        descriptionEn: category.descriptionEn,
        image: category.image ?? null,
        icon: category.icon ?? null,
        parentId: category.parentId,
        sortOrder: category.order,
        isActive: category.isActive,
        color: category.color ?? null,
        priceToman: category.price ?? null,
        priceMaxToman: category.priceMax ?? null,
        durationMinutes: category.durationMinutes ?? null,
        depositEnabled: category.depositEnabled ?? false,
        depositType: category.depositType ?? "percent",
        depositValue: category.depositValue ?? 0,
      },
      update: {},
    });
  }

  for (const specialist of seedSpecialists()) {
    await prisma.specialist.upsert({
      where: { id: specialist.id },
      create: {
        id: specialist.id,
        name: specialist.name,
        nameEn: specialist.nameEn ?? null,
        role: specialist.role,
        bio: specialist.bio,
        image: specialist.image,
        phone: specialist.phone ?? null,
        isActive: specialist.isActive,
        capacityPerSlot: specialist.capacityPerSlot,
      },
      update: {},
    });
    await prisma.specialistCategory.createMany({
      data: specialist.categoryIds.map((categoryId) => ({ specialistId: specialist.id, categoryId })),
      skipDuplicates: true,
    });
    for (const hours of specialist.workingHours) {
      const workingHour = await prisma.workingHour.upsert({
        where: { specialistId_dayOfWeek: { specialistId: specialist.id, dayOfWeek: hours.dayOfWeek } },
        create: {
          specialistId: specialist.id,
          dayOfWeek: hours.dayOfWeek,
          isWorking: hours.isWorking,
          startMinute: toMinute(hours.start),
          endMinute: toMinute(hours.end),
        },
        update: {},
      });
      for (const breakTime of hours.breaks ?? []) {
        const startMinute = toMinute(breakTime.start);
        const endMinute = toMinute(breakTime.end);
        const existing = await prisma.workingBreak.findFirst({
          where: { workingHourId: workingHour.id, startMinute, endMinute },
        });
        if (!existing) await prisma.workingBreak.create({ data: { workingHourId: workingHour.id, startMinute, endMinute } });
      }
    }
    for (const date of specialist.daysOff ?? []) {
      await prisma.specialistDayOff.upsert({
        where: { specialistId_date: { specialistId: specialist.id, date: new Date(`${date}T00:00:00.000Z`) } },
        create: { specialistId: specialist.id, date: new Date(`${date}T00:00:00.000Z`) },
        update: {},
      });
    }
  }

  const settings = seedSettings();
  await prisma.salonSettings.upsert({
    where: { id: "salon" },
    create: {
      id: "salon",
      depositGlobalEnabled: settings.depositGlobalEnabled,
      depositGlobalType: settings.depositGlobalType,
      depositGlobalValue: settings.depositGlobalValue,
    },
    update: {},
  });
  for (const date of settings.holidays) {
    const holidayDate = new Date(`${date}T00:00:00.000Z`);
    await prisma.holiday.upsert({ where: { date: holidayDate }, create: { date: holidayDate }, update: {} });
  }
}

main()
  .catch((error) => {
    console.error("Backend seed failed", error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
