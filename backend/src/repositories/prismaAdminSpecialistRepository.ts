import { ApiError } from "../domain/errors.js";
import type { SpecialistRecord, WorkingHourRecord } from "../domain/models.js";
import type { PrismaClientLike } from "./prismaTypes.js";
import type { AdminSpecialistRepository, SpecialistProfileInput } from "../services/adminSpecialistService.js";

const dateString = (value: Date) => value.toISOString().slice(0, 10);
function mapSpecialist(row: any): SpecialistRecord {
  return {
    id: row.id, name: row.name, nameEn: row.nameEn, role: row.role, bio: row.bio, image: row.image,
    phone: row.phone, isActive: row.isActive, capacityPerSlot: row.capacityPerSlot,
    categoryIds: row.categoryLinks.map((link: any) => link.categoryId),
    workingHours: row.workingHours.map((hours: any) => ({
      dayOfWeek: hours.dayOfWeek, isWorking: hours.isWorking,
      startMinute: hours.startMinute, endMinute: hours.endMinute,
      breaks: hours.breaks.map((item: any) => ({ startMinute: item.startMinute, endMinute: item.endMinute })),
    })),
    daysOff: row.daysOff.map((item: any) => dateString(item.date)),
  };
}
const include = { categoryLinks: { select: { categoryId: true } }, workingHours: { include: { breaks: true }, orderBy: { dayOfWeek: "asc" } }, daysOff: { select: { date: true }, orderBy: { date: "asc" } } };

export class PrismaAdminSpecialistRepository implements AdminSpecialistRepository {
  constructor(private readonly prisma: PrismaClientLike) {}
  async listAllSpecialists() {
    const rows = await this.prisma.specialist.findMany({ include, orderBy: [{ name: "asc" }, { id: "asc" }] });
    return rows.map(mapSpecialist);
  }
  async specialistExists(id: string) { return Boolean(await this.prisma.specialist.findUnique({ where: { id }, select: { id: true } })); }
  async validateCategoryIds(ids: string[]) {
    if (!ids.length) return true;
    const rows = await this.prisma.serviceCategory.findMany({ where: { id: { in: ids }, isActive: true, parentId: null }, select: { id: true } });
    return rows.length === ids.length;
  }
  async createSpecialist(input: SpecialistProfileInput) {
    const { categoryIds, workingHours, ...profile } = input;
    const result = await this.prisma.$transaction(async (tx) => {
      const row = await tx.specialist.create({ data: { ...profile, name: profile.name!, role: profile.role ?? "", bio: profile.bio ?? "", image: profile.image ?? "", phone: profile.phone ?? null, nameEn: profile.nameEn ?? null, isActive: profile.isActive ?? true, capacityPerSlot: profile.capacityPerSlot ?? 1 } });
      if (categoryIds?.length) await tx.specialistCategory.createMany({ data: categoryIds.map((categoryId) => ({ specialistId: row.id, categoryId })) });
      if (workingHours) await this.replaceHours(tx, row.id, workingHours);
      return tx.specialist.findUnique({ where: { id: row.id }, include });
    });
    return mapSpecialist(result);
  }
  async updateSpecialist(id: string, input: SpecialistProfileInput) {
    const { categoryIds, workingHours, ...profile } = input;
    try {
      const result = await this.prisma.$transaction(async (tx) => {
        if (Object.keys(profile).length) await tx.specialist.update({ where: { id }, data: profile });
        if (categoryIds !== undefined) {
          await tx.specialistCategory.deleteMany({ where: { specialistId: id } });
          if (categoryIds.length) await tx.specialistCategory.createMany({ data: categoryIds.map((categoryId) => ({ specialistId: id, categoryId })) });
        }
        if (workingHours !== undefined) await this.replaceHours(tx, id, workingHours);
        return tx.specialist.findUnique({ where: { id }, include });
      });
      return mapSpecialist(result);
    } catch (error) { this.mapError(error); }
  }
  async setWorkingHours(id: string, hours: WorkingHourRecord[]) {
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        await this.replaceHours(tx, id, hours);
        return tx.specialist.findUnique({ where: { id }, include });
      });
      return mapSpecialist(row);
    } catch (error) { this.mapError(error); }
  }
  private async replaceHours(tx: PrismaClientLike, specialistId: string, hours: WorkingHourRecord[]) {
    await tx.workingHour.deleteMany({ where: { specialistId } });
    for (const day of hours) {
      const row = await tx.workingHour.create({ data: { specialistId, dayOfWeek: day.dayOfWeek, isWorking: day.isWorking, startMinute: day.startMinute, endMinute: day.endMinute } });
      if (day.breaks.length) await tx.workingBreak.createMany({ data: day.breaks.map((item) => ({ workingHourId: row.id, ...item })) });
    }
  }
  async addDayOff(id: string, date: string) {
    try { await this.prisma.specialistDayOff.create({ data: { specialistId: id, date: new Date(`${date}T00:00:00.000Z`) } }); }
    catch (error) { if ((error as any)?.code !== "P2002") throw error; }
    return this.getDayOffs(id);
  }
  async removeDayOff(id: string, date: string) {
    await this.prisma.specialistDayOff.deleteMany({ where: { specialistId: id, date: new Date(`${date}T00:00:00.000Z`) } });
    return this.getDayOffs(id);
  }
  private async getDayOffs(id: string) {
    const rows = await this.prisma.specialistDayOff.findMany({ where: { specialistId: id }, select: { date: true }, orderBy: { date: "asc" } });
    return rows.map((row: any) => dateString(row.date));
  }
  private mapError(error: unknown): never {
    if ((error as any)?.code === "P2025") throw new ApiError(404, "SPECIALIST_NOT_FOUND", "Specialist was not found");
    throw error;
  }
}
