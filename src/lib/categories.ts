import type { ServiceCategory, Service } from "@/types";

/**
 * منطق مشترک سلسله‌مراتب دسته‌بندی‌ها
 * همه‌ی صفحات (آتلیه خدمات، نمونه‌کارها، رزرو، پنل مدیریت) از همین توابع استفاده می‌کنند
 * تا «یک دسته‌بندی، یک منطق» در کل سایت تضمین شود.
 *
 * ساختار درختی با parentId پشتیبانی می‌شود؛ عمق بیش از یک سطح هم کار می‌کند
 * (دسته‌های جدید از پنل مدیریت می‌توانند خودشان زیردسته بگیرند).
 */

/** مجموعه‌ی id یک دسته + تمام زیرشاخه‌های آن (بازگشتی) */
export function categoryFamilyIds(categories: ServiceCategory[], rootId: string): Set<string> {
  const ids = new Set<string>([rootId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const c of categories) {
      if (c.parentId && ids.has(c.parentId) && !ids.has(c.id)) {
        ids.add(c.id);
        changed = true;
      }
    }
  }
  return ids;
}

/** آیا یک آیتم (خدمت / نمونه‌کار / رزرو) به خانواده‌ی یک دسته تعلق دارد؟ */
export function itemBelongsToCategory(
  categories: ServiceCategory[],
  categoryId: string | null | undefined,
  subCategoryId: string | null | undefined,
  rootId: string
): boolean {
  if (!rootId) return false;
  const ids = categoryFamilyIds(categories, rootId);
  return (!!categoryId && ids.has(categoryId)) || (!!subCategoryId && ids.has(subCategoryId));
}

export function sortCategories(categories: ServiceCategory[]): ServiceCategory[] {
  return [...categories].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

/** دسته‌های اصلی (بدون والد) — همان چیزی که به‌عنوان «دسته» در سراسر سایت نمایش داده می‌شود */
export function mainCategories(categories: ServiceCategory[]): ServiceCategory[] {
  return sortCategories(categories.filter((c) => !c.parentId && c.isActive));
}

/** زیردسته‌های مستقیم یک دسته */
export function subCategoriesOf(categories: ServiceCategory[], parentId: string): ServiceCategory[] {
  return sortCategories(categories.filter((c) => c.parentId === parentId && c.isActive));
}

/** خدمات متعلق به خانواده‌ی یک دسته (دسته + زیردسته‌هایش) */
export function servicesInCategory(services: Service[], categories: ServiceCategory[], rootId: string): Service[] {
  return services
    .filter((s) => itemBelongsToCategory(categories, s.categoryId, s.subCategoryId, rootId))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

export interface CategoryServiceGroup {
  /** null یعنی «بدون زیردسته / سایر خدمات» */
  sub: ServiceCategory | null;
  label: string | null;
  services: Service[];
}

/**
 * خدمات یک دسته را بر اساس زیردسته‌هایش گروه‌بندی می‌کند.
 * برای نمایش سلسله‌مراتب در آتلیه خدمات و مرحله‌ی انتخاب خدمت در رزرو.
 */
export function groupServicesBySubCategory(
  services: Service[],
  categories: ServiceCategory[],
  categoryId: string
): CategoryServiceGroup[] {
  const subs = subCategoriesOf(categories, categoryId);
  if (subs.length === 0) {
    return services.length > 0 ? [{ sub: null, label: null, services }] : [];
  }
  const groups: CategoryServiceGroup[] = [];
  const used = new Set<string>();
  for (const sub of subs) {
    const items = services.filter((s) => s.subCategoryId === sub.id);
    if (items.length > 0) {
      groups.push({ sub, label: sub.nameFa, services: items });
      items.forEach((i) => used.add(i.id));
    }
  }
  const rest = services.filter((s) => !used.has(s.id));
  if (rest.length > 0) {
    groups.push({ sub: null, label: "سایر خدمات", services: rest });
  }
  return groups;
}

/** برچسب کامل یک دسته: «دسته / زیردسته» */
export function categoryLabel(categories: ServiceCategory[], categoryId?: string | null, subCategoryId?: string | null): string {
  const cat = categories.find((c) => c.id === (subCategoryId || categoryId));
  if (cat && subCategoryId) return cat.nameFa;
  const main = categories.find((c) => c.id === categoryId);
  if (cat && main && cat.id !== main.id) return `${main.nameFa} / ${cat.nameFa}`;
  return main?.nameFa || cat?.nameFa || "—";
}
