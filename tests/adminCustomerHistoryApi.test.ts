import assert from "node:assert/strict";
import test from "node:test";
import { setAdminCsrfToken } from "../src/lib/adminAuthApi.ts";
import { listAdminCustomerHistory } from "../src/lib/adminManagementApi.ts";

test("admin customer history fetches every scoped page and maps private media identifiers", async (t) => {
  const originalFetch = globalThis.fetch;
  const requested: string[] = [];
  globalThis.fetch = async (input) => {
    const url = String(input); requested.push(url);
    const page = Number(new URL(url, "https://salon.test").searchParams.get("page"));
    const item = page === 1
      ? { id: "history-1", customerId: "customer-a", categoryId: "service-a", date: "2035-01-01T00:00:00.000Z", jalaliDate: "1413/10/12", specialistName: "One", serviceName: "Cut", beforeImage: "/api/admin/media/private-1/content", beforeMediaId: "private-1", pricePaidToman: 10, status: "completed" }
      : { id: "history-2", customerId: "customer-a", categoryId: "service-b", date: "2035-01-02T00:00:00.000Z", jalaliDate: "1413/10/13", specialistName: "Two", serviceName: "Color", afterImage: "/api/admin/media/private-2/content", afterMediaId: "private-2", pricePaidToman: 20, status: "in_progress" };
    return new Response(JSON.stringify({ data: { data: [item], total: 2, page, pageSize: 1 } }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  t.after(() => { globalThis.fetch = originalFetch; setAdminCsrfToken(null); });
  const rows = await listAdminCustomerHistory("customer-a");
  assert.equal(requested.length, 2);
  assert.ok(requested.every((url) => url.includes("/api/admin/customers/customer-a/history")));
  assert.deepEqual(rows.map((row) => row.id), ["history-1", "history-2"]);
  assert.equal(rows[0].beforeMediaId, "private-1");
  assert.equal(rows[1].afterMediaId, "private-2");
  assert.equal(rows[1].pricePaid, 20);
});
