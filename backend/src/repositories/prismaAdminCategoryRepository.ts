import { ApiError } from "../domain/errors.js";
import type { CategoryRecord } from "../domain/models.js";
import type { PrismaClientLike } from "./prismaTypes.js";
import { mapCategory } from "./prismaSalonRepository.js";
import type { AdminCategoryRepository, AdminCategoryUpdateInput } from "../services/adminCategoryService.js";

function translateCategoryWriteError(error: unknown): never {
  if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
    throw new ApiError(409, "CATEGORY_SLUG_EXISTS", "A category with this slug already exists");
  }
  throw error;
}

export class PrismaAdminCategoryRepository implements AdminCategoryRepository {
  constructor(private readonly prisma: PrismaClientLike) {}

  async listAllCategories(): Promise<CategoryRecord[]> {
    const rows = await this.prisma.serviceCategory.findMany({
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    });
    return rows.map(mapCategory);
  }

  async findCategory(id: string): Promise<CategoryRecord | null> {
    const row = await this.prisma.serviceCategory.findUnique({ where: { id } });
    return row ? mapCategory(row) : null;
  }

  async findCategoryBySlug(slug: string): Promise<CategoryRecord | null> {
    const row = await this.prisma.serviceCategory.findUnique({ where: { slug } });
    return row ? mapCategory(row) : null;
  }

  async hasActiveChildren(id: string): Promise<boolean> {
    return Boolean(await this.prisma.serviceCategory.findFirst({ where: { parentId: id, isActive: true }, select: { id: true } }));
  }

  async hasChildren(id: string): Promise<boolean> {
    return Boolean(await this.prisma.serviceCategory.findFirst({ where: { parentId: id }, select: { id: true } }));
  }

  async hasBookingReferences(id: string): Promise<boolean> {
    return Boolean(await this.prisma.booking.findFirst({
      where: { OR: [{ categoryId: id }, { subCategoryId: id }, { serviceId: id }] },
      select: { id: true },
    }));
  }

  async hasBookingsForService(id: string): Promise<boolean> {
    return Boolean(await this.prisma.booking.findFirst({ where: { serviceId: id }, select: { id: true } }));
  }

  async createCategory(input: Omit<CategoryRecord, "id">): Promise<CategoryRecord> {
    let row: any;
    try {
      row = await this.prisma.serviceCategory.create({
        data: {
        slug: input.slug,
        nameFa: input.nameFa,
        nameEn: input.nameEn,
        descriptionFa: input.descriptionFa,
        descriptionEn: input.descriptionEn,
        image: input.image,
        icon: input.icon,
        parentId: input.parentId,
        sortOrder: input.order,
        isActive: input.isActive,
        color: input.color,
        priceToman: input.priceToman,
        priceMaxToman: input.priceMaxToman,
        durationMinutes: input.durationMinutes,
        depositEnabled: input.depositEnabled,
        depositType: input.depositType,
          depositValue: input.depositValue,
        },
      });
    } catch (error) {
      translateCategoryWriteError(error);
    }
    return mapCategory(row);
  }

  async updateCategory(id: string, patch: AdminCategoryUpdateInput): Promise<CategoryRecord> {
    const data: Record<string, unknown> = { ...patch };
    if (Object.prototype.hasOwnProperty.call(data, "order")) {
      data.sortOrder = data.order;
      delete data.order;
    }
    // Never pass ids, relation objects, or any non-whitelisted value to Prisma.
    const allowed = new Set(Object.keys({
      slug: true, nameFa: true, nameEn: true, descriptionFa: true, descriptionEn: true,
      image: true, icon: true, parentId: true, isActive: true, color: true,
      priceToman: true, priceMaxToman: true, durationMinutes: true,
      depositEnabled: true, depositType: true, depositValue: true, sortOrder: true,
    }));
    for (const key of Object.keys(data)) if (!allowed.has(key)) delete data[key];
    let row: any;
    try {
      row = await this.prisma.serviceCategory.update({ where: { id }, data });
    } catch (error) {
      translateCategoryWriteError(error);
    }
    return mapCategory(row);
  }
}
