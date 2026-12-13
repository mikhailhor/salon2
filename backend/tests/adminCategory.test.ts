import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../src/app.js";
import type { CategoryRecord } from "../src/domain/models.js";
import { AdminCategoryService, type AdminCategoryRepository } from "../src/services/adminCategoryService.js";
import type { AdminAuthService } from "../src/services/adminAuthService.js";
import { SalonService } from "../src/services/salonService.js";

const origin = "http://127.0.0.1:5173";
const token = "a".repeat(32);

const root: CategoryRecord = {
  id: "root-1", slug: "root-1", nameFa: "ریشه", nameEn: "Root",
  descriptionFa: "", descriptionEn: "", image: "/root.jpg", icon: null,
  parentId: null, order: 4, isActive: true, color: null,
  priceToman: null, priceMaxToman: null, durationMinutes: null,
  depositEnabled: false, depositType: "percent", depositValue: 0,
};

class MemoryCategoryRepository implements AdminCategoryRepository {
  rows = new Map<string, CategoryRecord>([[root.id, { ...root }]]);
  bookingReferences = new Set<string>();
  serviceBookings = new Set<string>();
  sequence = 0;

  async listAllCategories() { return [...this.rows.values()].sort((a, b) => a.order - b.order); }
  async findCategory(id: string) { const row = this.rows.get(id); return row ? { ...row } : null; }
  async findCategoryBySlug(slug: string) { const row = [...this.rows.values()].find((item) => item.slug === slug); return row ? { ...row } : null; }
  async hasActiveChildren(id: string) { return [...this.rows.values()].some((item) => item.parentId === id && item.isActive); }
  async hasChildren(id: string) { return [...this.rows.values()].some((item) => item.parentId === id); }
  async hasBookingReferences(id: string) { return this.bookingReferences.has(id); }
  async hasBookingsForService(id: string) { return this.serviceBookings.has(id); }
  async createCategory(input: Omit<CategoryRecord, "id">) {
    const row = { ...input, id: `category-${++this.sequence}` };
    this.rows.set(row.id, row);
    return { ...row };
  }
  async updateCategory(id: string, patch: Partial<CategoryRecord>) {
    const row = { ...this.rows.get(id)!, ...patch };
    this.rows.set(id, row);
    return { ...row };
  }
}

function setup() {
  const repository = new MemoryCategoryRepository();
  const adminCategories = new AdminCategoryService(repository);
  const auth = {
    authenticate: async (rawToken?: string) => rawToken === token ? { id: "admin-1", username: "owner" } : null,
    verifyCsrf: async (rawToken?: string, csrf?: string) => rawToken === token && csrf === "csrf-test-token",
  } as unknown as AdminAuthService;
  const app = buildApp(new SalonService({} as never), {
    adminAuth: auth, adminCategories, allowedAdminOrigins: [origin], production: false,
  });
  const cookie = `linda_admin_session=${token}`;
  const adminHeaders = { origin, cookie, "x-csrf-token": "csrf-test-token" };
  return { app, repository, adminHeaders, cookie };
}

test("admin category listing requires a server session and returns inactive rows for management", async (t) => {
  const { app, repository, cookie } = setup();
  t.after(() => app.close());
  await repository.createCategory({ ...root, slug: "inactive", nameFa: "غیرفعال", nameEn: "Inactive", parentId: null, isActive: false });
  const denied = await app.inject({ method: "GET", url: "/api/admin/categories" });
  assert.equal(denied.statusCode, 401);
  const response = await app.inject({ method: "GET", url: "/api/admin/categories", headers: { cookie } });
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers["cache-control"], "no-store");
  assert.equal(response.json().data.length, 2);
});

test("category creation requires exact Origin and CSRF, then stores only validated business input", async (t) => {
  const { app, adminHeaders } = setup();
  t.after(() => app.close());
  const body = { slug: "eyebrow-child", nameFa: "زیر دسته", nameEn: "Child", parentId: root.id, order: 8, priceToman: 250000, durationMinutes: 60 };
  const noOrigin = await app.inject({ method: "POST", url: "/api/admin/categories", payload: body, headers: { cookie: adminHeaders.cookie } });
  assert.equal(noOrigin.statusCode, 403);
  const noCsrf = await app.inject({ method: "POST", url: "/api/admin/categories", payload: body, headers: { origin, cookie: adminHeaders.cookie } });
  assert.equal(noCsrf.statusCode, 403);
  const created = await app.inject({ method: "POST", url: "/api/admin/categories", payload: body, headers: adminHeaders });
  assert.equal(created.statusCode, 201);
  assert.equal(created.json().data.parentId, root.id);
  assert.equal(created.json().data.priceToman, 250000);
  assert.equal(created.json().data.durationMinutes, 60);
});

test("partial category updates preserve omitted values and reject deactivating a parent with active children", async (t) => {
  const { app, adminHeaders } = setup();
  t.after(() => app.close());
  const child = await app.inject({
    method: "POST", url: "/api/admin/categories", headers: adminHeaders,
    payload: { slug: "child-one", nameFa: "زیرمجموعه", nameEn: "Child", parentId: root.id, priceToman: 300000, durationMinutes: 45 },
  });
  assert.equal(child.statusCode, 201);
  const id = child.json().data.id as string;
  const renamed = await app.inject({ method: "PATCH", url: `/api/admin/categories/${id}`, headers: adminHeaders, payload: { nameFa: "نام جدید" } });
  assert.equal(renamed.statusCode, 200);
  assert.equal(renamed.json().data.nameFa, "نام جدید");
  assert.equal(renamed.json().data.priceToman, 300000);
  const deactivateParent = await app.inject({ method: "PATCH", url: `/api/admin/categories/${root.id}`, headers: adminHeaders, payload: { isActive: false } });
  assert.equal(deactivateParent.statusCode, 409);
  assert.equal(deactivateParent.json().error.code, "CATEGORY_HAS_ACTIVE_CHILDREN");
});

test("category API rejects duplicate slugs, invalid parent nesting, and attempts to move booked categories", async (t) => {
  const { app, repository, adminHeaders } = setup();
  t.after(() => app.close());
  const first = await app.inject({ method: "POST", url: "/api/admin/categories", headers: adminHeaders, payload: { slug: "child-one", nameFa: "اول", nameEn: "One", parentId: root.id } });
  assert.equal(first.statusCode, 201);
  const duplicate = await app.inject({ method: "POST", url: "/api/admin/categories", headers: adminHeaders, payload: { slug: "child-one", nameFa: "تکراری", nameEn: "Duplicate" } });
  assert.equal(duplicate.statusCode, 409);
  const childId = first.json().data.id as string;
  const nested = await app.inject({ method: "POST", url: "/api/admin/categories", headers: adminHeaders, payload: { slug: "grandchild", nameFa: "نوه", nameEn: "Grandchild", parentId: childId } });
  assert.equal(nested.statusCode, 422);
  repository.bookingReferences.add(childId);
  const moveBooked = await app.inject({ method: "PATCH", url: `/api/admin/categories/${childId}`, headers: adminHeaders, payload: { parentId: null } });
  assert.equal(moveBooked.statusCode, 409);
  assert.equal(moveBooked.json().error.code, "CATEGORY_HAS_BOOKINGS");
});

test("category API rejects client-controlled ids, unknown fields, and invalid price ranges", async (t) => {
  const { app, adminHeaders } = setup();
  t.after(() => app.close());
  const extra = await app.inject({ method: "POST", url: "/api/admin/categories", headers: adminHeaders, payload: { slug: "new-one", nameFa: "جدید", nameEn: "New", id: "client-id" } });
  assert.equal(extra.statusCode, 400);
  const invalidRange = await app.inject({ method: "POST", url: "/api/admin/categories", headers: adminHeaders, payload: { slug: "new-two", nameFa: "جدید", nameEn: "New", priceToman: 300000, priceMaxToman: 200000 } });
  assert.equal(invalidRange.statusCode, 400);
});

test("category API rejects a top-level category from becoming its own parent", async (t) => {
  const { app, repository, adminHeaders } = setup();
  t.after(() => app.close());

  const response = await app.inject({
    method: "PATCH",
    url: `/api/admin/categories/${root.id}`,
    headers: adminHeaders,
    payload: { parentId: root.id },
  });

  assert.equal(response.statusCode, 422);
  assert.equal(response.json().error.code, "INVALID_CATEGORY_PARENT");
  assert.equal((await repository.findCategory(root.id))?.parentId, null);
});
