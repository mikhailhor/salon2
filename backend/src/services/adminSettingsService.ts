import { ApiError } from "../domain/errors.js";
import type { DepositSettings, DepositType } from "../domain/models.js";

export interface AdminSettingsRepository {
  getSettings(): Promise<DepositSettings>;
  saveSettings(settings: DepositSettings): Promise<DepositSettings>;
  listHolidays(): Promise<{ date: string; label: string | null }[]>;
  addHoliday(date: string, label: string | null): Promise<{ date: string; label: string | null }>;
  updateHoliday(date: string, label: string | null): Promise<{ date: string; label: string | null } | null>;
  removeHoliday(date: string): Promise<boolean>;
}
function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`)) && new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value;
}
function validateSettings(input: unknown): DepositSettings {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new ApiError(400, "INVALID_SETTINGS", "Settings must be an object");
  const obj = input as Record<string, unknown>;
  if (Object.keys(obj).some((key) => !["enabled", "type", "value"].includes(key)) || Object.keys(obj).length !== 3) throw new ApiError(400, "INVALID_SETTINGS", "enabled, type, and value are required; unknown fields are forbidden");
  if (typeof obj.enabled !== "boolean" || (obj.type !== "fixed" && obj.type !== "percent")) throw new ApiError(400, "INVALID_SETTINGS", "Deposit enabled and type are invalid");
  if (!Number.isSafeInteger(obj.value) || (obj.value as number) < 0 || (obj.type === "percent" && (obj.value as number) > 100)) throw new ApiError(400, "INVALID_DEPOSIT_VALUE", "Deposit value must be non-negative and percentage cannot exceed 100");
  return { enabled: obj.enabled, type: obj.type as DepositType, value: obj.value as number };
}
export class AdminSettingsService {
  constructor(private readonly repository: AdminSettingsRepository) {}
  getSettings() { return this.repository.getSettings(); }
  saveSettings(input: unknown) { return this.repository.saveSettings(validateSettings(input)); }
  listHolidays() { return this.repository.listHolidays(); }
  async addHoliday(input: unknown) {
    const { date, label } = this.validateHoliday(input);
    return this.repository.addHoliday(date, label);
  }
  async removeHoliday(date: string) {
    if (!isIsoDate(date)) throw new ApiError(400, "INVALID_DATE", "date must be a valid ISO date");
    const removed = await this.repository.removeHoliday(date);
    if (!removed) throw new ApiError(404, "HOLIDAY_NOT_FOUND", "Holiday was not found");
    return { ok: true };
  }
  async updateHoliday(date: string, input: unknown) {
    if (!isIsoDate(date)) throw new ApiError(400, "INVALID_DATE", "date must be a valid ISO date");
    const { label } = this.validateHoliday(input, false);
    const updated = await this.repository.updateHoliday(date, label);
    if (!updated) throw new ApiError(404, "HOLIDAY_NOT_FOUND", "Holiday was not found");
    return updated;
  }
  private validateHoliday(input: unknown, needsDate = true): { date: string; label: string | null } {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new ApiError(400, "INVALID_HOLIDAY", "Holiday data must be an object");
    const obj = input as Record<string, unknown>;
    if (Object.keys(obj).some((key) => !["date", "label"].includes(key)) || (needsDate && !("date" in obj)) || (!needsDate && ("date" in obj || Object.keys(obj).length === 0))) throw new ApiError(400, "INVALID_HOLIDAY", "Holiday fields are invalid");
    const date = needsDate ? obj.date : "";
    if (needsDate && !isIsoDate(date)) throw new ApiError(400, "INVALID_DATE", "date must be a valid ISO date");
    const label = obj.label === undefined || obj.label === null ? null : obj.label;
    if (label !== null && (typeof label !== "string" || label.trim().length > 200)) throw new ApiError(400, "INVALID_HOLIDAY_LABEL", "label must be at most 200 characters");
    return { date: date as string, label: typeof label === "string" ? label.trim() || null : null };
  }
}
