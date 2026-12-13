import { ApiError } from "../domain/errors.js";
import type { CategoryRecord, DepositType } from "../domain/models.js";

export type AdminCategoryCreateInput = {
  slug: string;
  nameFa: string;
  nameEn: string;
  descriptionFa?: string;
  descriptionEn?: string;
  image?: string | null;
  icon?: string | null;
  parentId?: string | null;
  order?: number;
  isActive?: boolean;
  color?: string | null;
  priceToman?: number | null;
  priceMaxToman?: number | null;
  durationMinutes?: number | null;
  depositEnabled?: boolean;
  depositType?: DepositType;
  depositValue?: number;
};

export type AdminCategoryUpdateInput = Partial<AdminCategoryCreateInput>;

export interface AdminCategoryRepository {
  listAllCategories(): Promise<CategoryRecord[]>;
  findCategory(id: string): Promise<CategoryRecord | null>;
  findCategoryBySlug(slug: string): Promise<CategoryRecord | null>;
  hasActiveChildren(id: string): Promise<boolean>;
  hasChildren(id: string): Promise<boolean>;
  hasBookingReferences(id: string): Promise<boolean>;
  hasBookingsForService(id: string): Promise<boolean>;
  createCategory(input: Omit<CategoryRecord, "id">): Promise<CategoryRecord>;
  updateCategory(id: string, patch: AdminCategoryUpdateInput): Promise<CategoryRecord>;
}

const writableKeys = new Set([
  "slug", "nameFa", "nameEn", "descriptionFa", "descriptionEn", "image", "icon",
  "parentId", "order", "isActive", "color", "priceToman", "priceMaxToman",
  "durationMinutes", "depositEnabled", "depositType", "depositValue",
]);

function validateInput(input: AdminCategoryCreateInput | AdminCategoryUpdateInput, creating: boolean) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ApiError(400, "INVALID_CATEGORY", "Category data must be an object");
  }
  const raw = input as Record<string, unknown>;
  for (const key of Object.keys(raw)) {
    if (!writableKeys.has(key)) throw new ApiError(400, "INVALID_CATEGORY_FIELD", `Field ${key} cannot be changed`);
  }
  if (creating && (typeof raw.slug !== "string" || typeof raw.nameFa !== "string" || typeof raw.nameEn !== "string")) {
    throw new ApiError(400, "INVALID_CATEGORY", "slug, nameFa, and nameEn are required");
  }
  if (!creating && Object.keys(raw).length === 0) {
    throw new ApiError(400, "EMPTY_CATEGORY_UPDATE", "At least one category field is required");
  }

  const value: Record<string, unknown> = {};
  const has = (key: string) => Object.prototype.hasOwnProperty.call(raw, key);
  const textFields: Record<string, number> = {
    slug: 80, nameFa: 120, nameEn: 120, descriptionFa: 2000, descriptionEn: 2000,
    image: 2048, icon: 120, color: 80,
  };
  for (const [key, maxLength] of Object.entries(textFields)) {
    if (!has(key)) continue;
    const item = raw[key];
    if (item === null && ["image", "icon", "color"].includes(key)) {
      value[key] = null;
      continue;
    }
    if (typeof item !== "string") throw new ApiError(400, "INVALID_CATEGORY", `${key} must be a string`);
    const trimmed = item.trim();
    if (trimmed.length > maxLength || (["slug", "nameFa", "nameEn"].includes(key) && trimmed.length === 0)) {
      throw new ApiError(400, "INVALID_CATEGORY", `${key} has an invalid length`);
    }
    if (key === "slug" && !/^[a-z0-9][a-z0-9_-]{1,79}$/.test(trimmed)) {
      throw new ApiError(400, "INVALID_CATEGORY_SLUG", "slug must use lowercase ASCII letters, digits, hyphens, or underscores");
    }
    value[key] = trimmed;
  }

  if (has("parentId")) {
    const item = raw.parentId;
    if (item !== null && (typeof item !== "string" || item.trim().length === 0 || item.length > 100)) {
      throw new ApiError(400, "INVALID_CATEGORY_PARENT", "parentId must be a category id or null");
    }
    value.parentId = item === null ? null : (item as string).trim();
  }
  if (has("order")) {
    if (!Number.isInteger(raw.order) || (raw.order as number) < 0 || (raw.order as number) > 100_000) {
      throw new ApiError(400, "INVALID_CATEGORY_ORDER", "order must be an integer between 0 and 100000");
    }
    value.order = raw.order;
  }
  if (has("isActive")) {
    if (typeof raw.isActive !== "boolean") throw new ApiError(400, "INVALID_CATEGORY", "isActive must be boolean");
    value.isActive = raw.isActive;
  }
  if (has("depositEnabled")) {
    if (typeof raw.depositEnabled !== "boolean") throw new ApiError(400, "INVALID_CATEGORY", "depositEnabled must be boolean");
    value.depositEnabled = raw.depositEnabled;
  }
  if (has("depositType")) {
    if (raw.depositType !== "fixed" && raw.depositType !== "percent") {
      throw new ApiError(400, "INVALID_DEPOSIT_TYPE", "depositType must be fixed or percent");
    }
    value.depositType = raw.depositType;
  }
  for (const key of ["priceToman", "priceMaxToman", "durationMinutes", "depositValue"] as const) {
    if (!has(key)) continue;
    const item = raw[key];
    const nullable = key !== "depositValue";
    if (item === null && nullable) { value[key] = null; continue; }
    if (typeof item !== "number" || !Number.isSafeInteger(item) || item < (key === "durationMinutes" ? 1 : 0)) {
      throw new ApiError(400, "INVALID_CATEGORY_NUMBER", `${key} must be a valid non-negative integer`);
    }
    if (key === "durationMinutes" && item > 1440) {
      throw new ApiError(400, "INVALID_CATEGORY_DURATION", "durationMinutes cannot exceed one day");
    }
    value[key] = item;
  }
  const depositType = (value.depositType as DepositType | undefined);
  if (depositType === "percent" && typeof value.depositValue === "number" && value.depositValue > 100) {
    throw new ApiError(400, "INVALID_DEPOSIT_VALUE", "Percentage depositValue cannot exceed 100");
  }
  return value as unknown as AdminCategoryUpdateInput;
}

export class AdminCategoryService {
  constructor(private readonly repository: AdminCategoryRepository) {}

  listAll() {
    return this.repository.listAllCategories();
  }

  async create(input: AdminCategoryCreateInput): Promise<CategoryRecord> {
    const patch = validateInput(input, true);
    if (await this.repository.findCategoryBySlug(patch.slug!)) {
      throw new ApiError(409, "CATEGORY_SLUG_EXISTS", "A category with this slug already exists");
    }
    const parentId = patch.parentId ?? null;
    if (parentId) await this.assertValidParent(parentId, true);
    const price = patch.priceToman ?? null;
    const priceMax = patch.priceMaxToman ?? null;
    if (price !== null && priceMax !== null && priceMax < price) {
      throw new ApiError(400, "INVALID_CATEGORY_PRICE_RANGE", "priceMaxToman cannot be lower than priceToman");
    }
    const depositType = patch.depositType ?? "percent";
    const depositValue = patch.depositValue ?? 0;
    if (depositType === "percent" && depositValue > 100) {
      throw new ApiError(400, "INVALID_DEPOSIT_VALUE", "Percentage depositValue cannot exceed 100");
    }
    return this.repository.createCategory({
      slug: patch.slug!,
      nameFa: patch.nameFa!,
      nameEn: patch.nameEn!,
      descriptionFa: patch.descriptionFa ?? "",
      descriptionEn: patch.descriptionEn ?? "",
      image: patch.image ?? null,
      icon: patch.icon ?? null,
      parentId,
      order: patch.order ?? 0,
      isActive: patch.isActive ?? true,
      color: patch.color ?? null,
      priceToman: patch.priceToman ?? null,
      priceMaxToman: patch.priceMaxToman ?? null,
      durationMinutes: patch.durationMinutes ?? null,
      depositEnabled: patch.depositEnabled ?? false,
      depositType,
      depositValue,
    });
  }

  async update(id: string, input: AdminCategoryUpdateInput): Promise<CategoryRecord> {
    if (!id || id.length > 100) throw new ApiError(400, "INVALID_CATEGORY_ID", "Category id is invalid");
    const current = await this.repository.findCategory(id);
    if (!current) throw new ApiError(404, "CATEGORY_NOT_FOUND", "Category was not found");
    const patch = validateInput(input, false);
    if (patch.slug && patch.slug !== current.slug) {
      const existing = await this.repository.findCategoryBySlug(patch.slug);
      if (existing && existing.id !== id) throw new ApiError(409, "CATEGORY_SLUG_EXISTS", "A category with this slug already exists");
    }

    const nextParentId = Object.prototype.hasOwnProperty.call(patch, "parentId") ? patch.parentId! : current.parentId;
    if (nextParentId === id) {
      throw new ApiError(422, "INVALID_CATEGORY_PARENT", "A category cannot be its own parent");
    }
    if (nextParentId !== current.parentId) {
      if (await this.repository.hasChildren(id)) {
        throw new ApiError(409, "CATEGORY_HAS_CHILDREN", "A category with child categories cannot be moved");
      }
      if (await this.repository.hasBookingReferences(id)) {
        throw new ApiError(409, "CATEGORY_HAS_BOOKINGS", "A category referenced by existing bookings cannot be moved");
      }
      if (nextParentId) await this.assertValidParent(nextParentId, true);
    }

    const nextActive = patch.isActive ?? current.isActive;
    if (!nextActive && await this.repository.hasActiveChildren(id)) {
      throw new ApiError(409, "CATEGORY_HAS_ACTIVE_CHILDREN", "Deactivate or move active child categories first");
    }
    if (nextParentId && nextActive) await this.assertValidParent(nextParentId, false);

    const nextPrice = Object.prototype.hasOwnProperty.call(patch, "priceToman") ? patch.priceToman : current.priceToman;
    const nextMax = Object.prototype.hasOwnProperty.call(patch, "priceMaxToman") ? patch.priceMaxToman : current.priceMaxToman;
    if (nextPrice !== null && nextPrice !== undefined && nextMax !== null && nextMax !== undefined && nextMax < nextPrice) {
      throw new ApiError(400, "INVALID_CATEGORY_PRICE_RANGE", "priceMaxToman cannot be lower than priceToman");
    }
    const nextDepositType = patch.depositType ?? current.depositType;
    const nextDepositValue = patch.depositValue ?? current.depositValue;
    if (nextDepositType === "percent" && nextDepositValue > 100) {
      throw new ApiError(400, "INVALID_DEPOSIT_VALUE", "Percentage depositValue cannot exceed 100");
    }
    return this.repository.updateCategory(id, patch);
  }

  private async assertValidParent(parentId: string, rejectExistingServiceBookings: boolean) {
    const parent = await this.repository.findCategory(parentId);
    if (!parent || parent.parentId !== null) {
      throw new ApiError(422, "INVALID_CATEGORY_PARENT", "A subcategory must refer to an existing top-level category");
    }
    if (!parent.isActive) throw new ApiError(409, "INACTIVE_CATEGORY_PARENT", "An active subcategory requires an active parent");
    if (rejectExistingServiceBookings && await this.repository.hasBookingsForService(parentId)) {
      throw new ApiError(409, "CATEGORY_ALREADY_BOOKED", "A category already used as a bookable service cannot become a parent");
    }
  }
}
