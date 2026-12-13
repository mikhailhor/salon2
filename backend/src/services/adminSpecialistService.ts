import { ApiError } from "../domain/errors.js";
import type { SpecialistRecord, WorkingHourRecord } from "../domain/models.js";

export type SpecialistProfileInput = Partial<Pick<SpecialistRecord, "name" | "nameEn" | "role" | "bio" | "image" | "phone" | "isActive" | "capacityPerSlot">> & {
  categoryIds?: string[];
  workingHours?: WorkingHourRecord[];
};

export interface AdminSpecialistRepository {
  listAllSpecialists(): Promise<SpecialistRecord[]>;
  createSpecialist(input: SpecialistProfileInput): Promise<SpecialistRecord>;
  updateSpecialist(id: string, input: SpecialistProfileInput): Promise<SpecialistRecord>;
  setWorkingHours(id: string, hours: WorkingHourRecord[]): Promise<SpecialistRecord>;
  addDayOff(id: string, date: string): Promise<string[]>;
  removeDayOff(id: string, date: string): Promise<string[]>;
  validateCategoryIds(ids: string[]): Promise<boolean>;
  specialistExists(id: string): Promise<boolean>;
}

const profileKeys = new Set(["name", "nameEn", "role", "bio", "image", "phone", "isActive", "capacityPerSlot", "categoryIds", "workingHours"]);
const optionalText: Record<string, number> = { nameEn: 120, role: 160, bio: 4000, image: 2048, phone: 40 };

function validateProfile(input: unknown, creating: boolean): SpecialistProfileInput {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new ApiError(400, "INVALID_SPECIALIST", "Specialist data must be an object");
  const raw = input as Record<string, unknown>;
  for (const key of Object.keys(raw)) if (!profileKeys.has(key)) throw new ApiError(400, "INVALID_SPECIALIST_FIELD", `Field ${key} cannot be changed`);
  if (creating && (typeof raw.name !== "string" || !raw.name.trim())) throw new ApiError(400, "INVALID_SPECIALIST", "name is required");
  if (!creating && Object.keys(raw).length === 0) throw new ApiError(400, "EMPTY_SPECIALIST_UPDATE", "At least one specialist field is required");
  const value: Record<string, unknown> = {};
  for (const [key, max] of Object.entries({ name: 120, ...optionalText })) {
    if (!(key in raw)) continue;
    const item = raw[key];
    if (item === null && ["nameEn", "phone"].includes(key)) { value[key] = null; continue; }
    if (typeof item !== "string" || item.trim().length > max || (key === "name" && !item.trim())) throw new ApiError(400, "INVALID_SPECIALIST", `${key} is invalid`);
    value[key] = item.trim();
  }
  if ("isActive" in raw) {
    if (typeof raw.isActive !== "boolean") throw new ApiError(400, "INVALID_SPECIALIST", "isActive must be boolean");
    value.isActive = raw.isActive;
  }
  if ("capacityPerSlot" in raw) {
    if (!Number.isSafeInteger(raw.capacityPerSlot) || (raw.capacityPerSlot as number) < 1 || (raw.capacityPerSlot as number) > 50) throw new ApiError(400, "INVALID_SPECIALIST_CAPACITY", "capacityPerSlot must be an integer from 1 to 50");
    value.capacityPerSlot = raw.capacityPerSlot;
  }
  if ("categoryIds" in raw) {
    if (!Array.isArray(raw.categoryIds) || raw.categoryIds.some((id) => typeof id !== "string" || !id.trim()) || new Set(raw.categoryIds).size !== raw.categoryIds.length) throw new ApiError(400, "INVALID_SPECIALIST_CATEGORIES", "categoryIds must be unique category ids");
    value.categoryIds = raw.categoryIds;
  }
  if ("workingHours" in raw) value.workingHours = validateWeek(raw.workingHours);
  return value as SpecialistProfileInput;
}

export function validateWeek(raw: unknown): WorkingHourRecord[] {
  if (!Array.isArray(raw) || raw.length !== 7) throw new ApiError(400, "INVALID_WORKING_WEEK", "workingHours must contain exactly seven days");
  const seen = new Set<number>();
  return raw.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new ApiError(400, "INVALID_WORKING_HOUR", "Each day must be an object");
    const day = item as Record<string, unknown>;
    if (Object.keys(day).some((key) => !["dayOfWeek", "isWorking", "startMinute", "endMinute", "breaks"].includes(key))) throw new ApiError(400, "INVALID_WORKING_HOUR_FIELD", "Unknown working hour field");
    const dayOfWeek = day.dayOfWeek;
    if (!Number.isInteger(dayOfWeek) || (dayOfWeek as number) < 0 || (dayOfWeek as number) > 6 || seen.has(dayOfWeek as number)) throw new ApiError(400, "INVALID_WORKING_DAY", "Each weekday 0 through 6 must occur once");
    seen.add(dayOfWeek as number);
    if (typeof day.isWorking !== "boolean") throw new ApiError(400, "INVALID_WORKING_HOUR", "isWorking must be boolean");
    const validMinute = (n: unknown) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 1440;
    if (!validMinute(day.startMinute) || !validMinute(day.endMinute)) throw new ApiError(400, "INVALID_WORKING_TIME", "Start and end must be valid minutes in a day");
    const startMinute = day.startMinute as number, endMinute = day.endMinute as number;
    if (day.isWorking && endMinute <= startMinute) throw new ApiError(400, "INVALID_WORKING_RANGE", "Working end must be after start");
    if (!Array.isArray(day.breaks)) throw new ApiError(400, "INVALID_WORKING_BREAKS", "breaks must be an array");
    const breaks = day.breaks.map((entry) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new ApiError(400, "INVALID_WORKING_BREAK", "Each break must be an object");
      const b = entry as Record<string, unknown>;
      if (Object.keys(b).some((key) => !["startMinute", "endMinute"].includes(key)) || !validMinute(b.startMinute) || !validMinute(b.endMinute)) throw new ApiError(400, "INVALID_WORKING_BREAK", "Break minutes are invalid");
      const bs = b.startMinute as number, be = b.endMinute as number;
      if (!day.isWorking || bs < startMinute || be > endMinute || be <= bs) throw new ApiError(400, "BREAK_OUTSIDE_WORKING_HOURS", "Breaks must be within working hours");
      return { startMinute: bs, endMinute: be };
    }).sort((a, b) => a.startMinute - b.startMinute);
    for (let i = 1; i < breaks.length; i++) if (breaks[i].startMinute < breaks[i - 1].endMinute) throw new ApiError(400, "OVERLAPPING_BREAKS", "Breaks cannot overlap");
    return { dayOfWeek: dayOfWeek as number, isWorking: day.isWorking, startMinute, endMinute, breaks };
  }).sort((a, b) => a.dayOfWeek - b.dayOfWeek);
}

function validDate(date: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(`${date}T00:00:00.000Z`)) && new Date(`${date}T00:00:00.000Z`).toISOString().slice(0, 10) === date;
}

export class AdminSpecialistService {
  constructor(private readonly repository: AdminSpecialistRepository) {}
  listAll() { return this.repository.listAllSpecialists(); }
  async create(input: SpecialistProfileInput) {
    const clean = validateProfile(input, true);
    if (clean.categoryIds && !await this.repository.validateCategoryIds(clean.categoryIds)) throw new ApiError(422, "INVALID_SPECIALIST_CATEGORIES", "One or more categories are missing, inactive, or not top-level");
    return this.repository.createSpecialist(clean);
  }
  async update(id: string, input: SpecialistProfileInput) {
    if (!id || id.length > 100) throw new ApiError(400, "INVALID_SPECIALIST_ID", "Specialist id is invalid");
    const clean = validateProfile(input, false);
    if (!await this.repository.specialistExists(id)) throw new ApiError(404, "SPECIALIST_NOT_FOUND", "Specialist was not found");
    if (clean.categoryIds && !await this.repository.validateCategoryIds(clean.categoryIds)) throw new ApiError(422, "INVALID_SPECIALIST_CATEGORIES", "One or more categories are missing, inactive, or not top-level");
    return this.repository.updateSpecialist(id, clean);
  }
  async setHours(id: string, hours: unknown) {
    if (!await this.repository.specialistExists(id)) throw new ApiError(404, "SPECIALIST_NOT_FOUND", "Specialist was not found");
    return this.repository.setWorkingHours(id, validateWeek(hours));
  }
  async addDayOff(id: string, date: string) {
    if (!validDate(date)) throw new ApiError(400, "INVALID_DATE", "date must be a valid ISO date");
    if (!await this.repository.specialistExists(id)) throw new ApiError(404, "SPECIALIST_NOT_FOUND", "Specialist was not found");
    return this.repository.addDayOff(id, date);
  }
  async removeDayOff(id: string, date: string) {
    if (!validDate(date)) throw new ApiError(400, "INVALID_DATE", "date must be a valid ISO date");
    if (!await this.repository.specialistExists(id)) throw new ApiError(404, "SPECIALIST_NOT_FOUND", "Specialist was not found");
    return this.repository.removeDayOff(id, date);
  }
}
