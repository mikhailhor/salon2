import { ApiError } from "../domain/errors.js";
import type { DepositSettings } from "../domain/models.js";
import type { PrismaClientLike } from "./prismaTypes.js";
import type { AdminSettingsRepository } from "../services/adminSettingsService.js";
const iso = (date: Date) => date.toISOString().slice(0, 10);
const map = (row: any): DepositSettings => ({ enabled: row.depositGlobalEnabled, type: row.depositGlobalType, value: row.depositGlobalValue });
export class PrismaAdminSettingsRepository implements AdminSettingsRepository {
  constructor(private readonly prisma: PrismaClientLike) {}
  async getSettings() {
    const row = await this.prisma.salonSettings.findUnique({ where: { id: "salon" } });
    return row ? map(row) : { enabled: false, type: "percent" as const, value: 0 };
  }
  async saveSettings(settings: DepositSettings) {
    const row = await this.prisma.salonSettings.upsert({ where: { id: "salon" }, create: { id: "salon", depositGlobalEnabled: settings.enabled, depositGlobalType: settings.type, depositGlobalValue: settings.value }, update: { depositGlobalEnabled: settings.enabled, depositGlobalType: settings.type, depositGlobalValue: settings.value } });
    return map(row);
  }
  async listHolidays() {
    const rows = await this.prisma.holiday.findMany({ orderBy: { date: "asc" } });
    return rows.map((row: any) => ({ date: iso(row.date), label: row.label }));
  }
  async addHoliday(date: string, label: string | null) {
    try {
      const row = await this.prisma.holiday.create({ data: { date: new Date(`${date}T00:00:00.000Z`), label } });
      return { date: iso(row.date), label: row.label };
    } catch (error) {
      if ((error as any)?.code === "P2002") throw new ApiError(409, "HOLIDAY_EXISTS", "Holiday already exists");
      throw error;
    }
  }
  async removeHoliday(date: string) {
    const result = await this.prisma.holiday.deleteMany({ where: { date: new Date(`${date}T00:00:00.000Z`) } });
    return result.count === 1;
  }
  async updateHoliday(date: string, label: string | null) {
    try {
      const row = await this.prisma.holiday.update({ where: { date: new Date(`${date}T00:00:00.000Z`) }, data: { label } });
      return { date: iso(row.date), label: row.label };
    } catch (error) {
      if ((error as any)?.code === "P2025") return null as never;
      throw error;
    }
  }
}
