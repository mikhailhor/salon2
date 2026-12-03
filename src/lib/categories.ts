import type { ServiceCategory } from "@/types";

/**
 * منطق مشترک سلسله‌مراتب دسته‌بندی‌ها
 * همه‌ی صفحات (آتلیه خدمات، نمونه‌کارها، رزرو، پنل مدیریت) از همین توابع استفاده می‌کنند
 * تا «یک دسته‌بندی، یک منطق» در کل سایت تضمین شود.
 *
 * مدل سایت: «خدمت» مقوله‌ی جداگانه نیست — هر دسته (یا زیردسته‌هایش) خودش قابل رزرو است.
 *   - دسته بدون زیردسته → خودش واحد قابل رزرو است.
 *   - دسته با زیردسته → فقط زیردسته‌ها قابل رزرو هستند.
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

/** آیا یک آیتم (نمونه‌کار / رزرو) به خانواده‌ی یک دسته تعلق دارد؟ */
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

/** دسته‌ی اصلیِ یک آیتم (دسته یا زیردسته) */
export function mainOf(categories: ServiceCategory[], id: string | null | undefined): ServiceCategory | undefined {
  let cur: ServiceCategory | undefined = categories.find((c) => c.id === id);
  while (cur && cur.parentId) {
    const parentId: string = cur.parentId;
    cur = categories.find((c) => c.id === parentId);
  }
  return cur;
}

/**
 * واحدهای قابل رزرو یک دسته: اگر زیردسته دارد، زیردسته‌ها؛ وگرنه خود دسته.
 */
export function bookableUnitsOf(categories: ServiceCategory[], categoryId: string): ServiceCategory[] {
  const subs = subCategoriesOf(categories, categoryId);
  if (subs.length > 0) return subs;
  const main = categories.find((c) => c.id === categoryId);
  return main && main.isActive ? [main] : [];
}

/** همه‌ی واحدهای قابل رزرو سایت (زیردسته‌ها + دسته‌های بدون زیردسته) */
export function allBookableUnits(categories: ServiceCategory[]): ServiceCategory[] {
  const units: ServiceCategory[] = [];
  for (const main of mainCategories(categories)) {
    units.push(...bookableUnitsOf(categories, main.id));
  }
  return units;
}

/** پیدا کردن واحد قابل رزرو با id (دسته یا زیردسته) */
export function getBookableById(categories: ServiceCategory[], id: string | null | undefined): ServiceCategory | undefined {
  return categories.find((c) => c.id === id);
}

/** برچسب یک واحد قابل رزرو: زیردسته‌ها با پیشوند «دسته‌ی مادر /» */
export function bookableLabel(categories: ServiceCategory[], id: string | null | undefined): string {
  const item = categories.find((c) => c.id === id);
  if (!item) return "—";
  const main = mainOf(categories, item.id);
  if (main && main.id !== item.id) return `${main.nameFa} / ${item.nameFa}`;
  return item.nameFa;
}
