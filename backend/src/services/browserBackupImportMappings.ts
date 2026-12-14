import type { PrismaClientLike } from "../repositories/prismaTypes.js";

type Row = Record<string, any> & { id: string };
const minute = (value: string) => { const [hours, minutes] = value.split(":").map(Number); return hours * 60 + minutes; };
const dateOnly = (value: string) => new Date(`${value}T00:00:00.000Z`);

export function mapLegacyService(row: Row) {
  return { id: row.id, name: row.name ?? "", nameFa: row.nameFa ?? "", nameEn: row.nameEn ?? "", categoryId: row.categoryId ?? null, price: row.price ?? null, durationMinutes: row.durationMinutes ?? null };
}
export function mapSpecialist(row: Row) {
  return {
    id: row.id, name: row.name, nameEn: row.nameEn ?? null, role: row.role, bio: row.bio, image: row.image,
    phone: row.phone ?? null, isActive: row.isActive ?? true, capacityPerSlot: row.capacityPerSlot ?? 1,
    categoryLinks: { create: row.categoryIds.map((categoryId: string) => ({ categoryId })) },
    workingHours: { create: row.workingHours.map((hour: any) => ({
      dayOfWeek: hour.dayOfWeek, isWorking: hour.isWorking, startMinute: minute(hour.start), endMinute: minute(hour.end),
      breaks: { create: (hour.breaks ?? []).map((item: any) => ({ startMinute: minute(item.start), endMinute: minute(item.end) })) },
    })) },
    daysOff: { create: (row.daysOff ?? []).map((date: string) => ({ date: dateOnly(date) })) },
  };
}
export function mapBooking(row: Row, customerProfileId: string | null) {
  return {
    id: row.id, customerId: row.customerId, customerProfileId, categoryId: row.categoryId, subCategoryId: row.subCategoryId ?? null,
    serviceId: row.serviceId, specialistId: row.specialistId, date: dateOnly(row.date), jalaliDate: row.jalaliDate,
    timeSlot: row.timeSlot, startMinute: minute(row.timeSlot), durationMinutes: row.durationMinutes,
    status: row.status, totalPriceToman: row.totalPrice, depositAmountToman: row.depositAmount,
    remainingToman: row.remainingAmount, paymentStatus: row.paymentStatus ?? "unpaid", notes: row.notes ?? null,
    customerName: row.customerName, customerPhone: row.customerPhone, customerEmail: row.customerEmail ?? null,
    ...(row.createdAt ? { createdAt: new Date(row.createdAt) } : {}), ...(row.updatedAt ? { updatedAt: new Date(row.updatedAt) } : {}),
  };
}
export function mapHistory(row: Row) {
  return {
    id: row.id, customerId: row.customerId, bookingId: row.bookingId ?? null, categoryId: row.categoryId, specialistId: row.specialistId ?? null,
    date: dateOnly(row.date), jalaliDate: row.jalaliDate, specialistName: row.specialistName, serviceName: row.serviceName,
    description: row.description ?? null, pricePaidToman: row.pricePaid ?? 0, status: row.status ?? "completed",
    beforeImageUrl: row.beforeImage ?? null, afterImageUrl: row.afterImage ?? null,
    beforeMediaId: row.beforeMediaId ?? null, afterMediaId: row.afterMediaId ?? null,
  };
}
export function mapLookbook(row: Row) {
  return {
    id: row.id, titleFa: row.titleFa, titleEn: row.titleEn ?? null, description: row.description ?? "", categoryId: row.categoryId,
    subCategoryId: row.subCategoryId ?? null, mediaType: row.mediaType, imageUrl: row.image ?? null,
    beforeImageUrl: row.beforeImage ?? null, afterImageUrl: row.afterImage ?? null, videoUrl: row.videoUrl ?? null,
    videoThumbnailUrl: row.videoThumbnail ?? null, imageMediaId: row.imageMediaId ?? null, beforeMediaId: row.beforeMediaId ?? null,
    afterMediaId: row.afterMediaId ?? null, thumbnailMediaId: row.thumbnailMediaId ?? null, videoMediaId: row.videoMediaId ?? null, featured: row.featured ?? false, isActive: row.isActive ?? true,
    sortOrder: row.order ?? 0, ...(row.createdAt ? { createdAt: new Date(row.createdAt) } : {}),
  };
}
export function mapSection(row: Row) {
  return {
    id: row.id, key: row.key, titleFa: row.titleFa, titleEn: row.titleEn ?? null, subtitle: row.subtitle ?? null,
    description: row.description ?? null, imageUrl: row.image ?? null, videoUrl: row.video ?? null,
    imageMediaId: row.imageMediaId ?? null, videoMediaId: row.videoMediaId ?? null,
    buttonText: row.buttonText ?? null, buttonLink: row.buttonLink ?? null, sortOrder: row.order ?? 0,
    isActive: row.isActive ?? true, mode: row.mode ?? "both", bgColor: row.bgColor ?? null,
  };
}
export function mapHero(row: Row) {
  return { id: "hero", titleFa: row.titleFa, titleEn: row.titleEn ?? null, subtitle: row.subtitle, description: row.description, imageUrl: row.image, videoUrl: row.video, imageMediaId: row.imageMediaId ?? null, videoMediaId: row.videoMediaId ?? null, ctaPrimary: row.ctaPrimary, ctaSecondary: row.ctaSecondary };
}
export function mapNotification(row: Row) {
  return { id: row.id, customerId: row.customerId, title: row.title, message: row.message, read: row.read, createdAt: new Date(row.createdAt), type: row.type ?? "system" };
}
export function mapLegacyActivity(row: Row) {
  return { id: row.id, actorType: "legacy_import", legacyActorId: row.userId ?? null, actorAdminId: null, actorCustomerId: null, action: row.action, entity: row.entity, entityId: row.entityId, detail: row.detail ?? null, createdAt: row.timestamp ? new Date(row.timestamp) : new Date() };
}
export async function insertSettings(tx: PrismaClientLike, row: Row) {
  const { phones = [], socialLinks = [], holidays = [], depositGlobalEnabled = false, depositGlobalType = "percent", depositGlobalValue = 0, ...site } = row;
  await tx.siteConfiguration.create({ data: {
    id: "site", brandName: site.brandName ?? "", brandShort: site.brandShort ?? "", tagline: site.tagline ?? "", statement: site.statement ?? "",
    city: site.city ?? "", location: site.location ?? "", locationShort: site.locationShort ?? "", whatsapp: site.whatsapp ?? "",
    whatsappDisplay: site.whatsappDisplay ?? "", mapsQuery: site.mapsQuery ?? "", currency: site.currency ?? "TOMAN",
    workingHoursNote: site.workingHoursNote ?? "", seoTitle: site.seoTitle ?? "", seoDescription: site.seoDescription ?? "",
    phones: { create: phones.map((phone: any, sortOrder: number) => ({ label: phone.label, value: phone.value, telephone: phone.tel, whatsapp: phone.wa ?? null, sortOrder })) },
    socialLinks: { create: socialLinks.map((link: any, sortOrder: number) => ({ platform: link.platform, url: link.url, icon: link.icon, sortOrder })) },
  } });
  await tx.salonSettings.create({ data: { id: "salon", depositGlobalEnabled, depositGlobalType, depositGlobalValue } });
  for (const date of holidays as string[]) await tx.holiday.create({ data: { date: dateOnly(date), label: null } });
}
