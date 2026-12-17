import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("narrow viewport layouts keep modal content scrollable and flex panels shrink within their viewport", () => {
  const auth = read("src/components/auth/AuthModal.tsx");
  const booking = read("src/components/booking/NewBookingModal.tsx");
  const gallery = read("src/components/lookbook/GalleryPage.tsx");
  const admin = read("src/components/admin/AdminPanel.tsx");
  const customer = read("src/components/customer/CustomerDashboard.tsx");
  const services = read("src/components/atelier/ServiceAtelier.tsx");

  assert.match(auth, /overflow-y-auto bg-ink\/80/);
  assert.match(auth, /max-h-\[calc\(100dvh-2rem\)\].*overflow-y-auto/);
  assert.match(booking, /h-\[100dvh\].*lg:h-auto/);
  assert.match(booking, /min-h-0 min-w-0 flex-1 flex-col overflow-hidden/);
  assert.match(booking, /min-h-0 min-w-0 flex-1 flex-col overflow-y-auto/);
  assert.match(gallery, /max-h-\[calc\(100dvh-1rem\)\].*min-h-0/);
  assert.match(admin, /<div className="flex min-w-0">/);
  assert.match(admin, /<div className="min-w-0 flex-1">/);
  assert.match(customer, /className={cn\("min-w-0", managerMode/);
  assert.match(services, /grid-cols-1 gap-3 sm:grid-cols-2/);
});
