import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path: string) => readFile(new URL(path, import.meta.url), "utf8");

test("customer payment UI is authenticated, displays server-owned deposit values and keeps receipt viewing private", async () => {
  const [dashboard, client, backend] = await Promise.all([
    read("../src/components/customer/CustomerDashboard.tsx"),
    read("../src/lib/customerAuthApi.ts"),
    read("../backend/src/app.ts"),
  ]);
  assert.match(dashboard, /\/api\/customer\/payment-submissions/);
  assert.match(dashboard, /formatToman\(booking\.depositAmountToman\)/);
  assert.match(dashboard, /image\/jpeg,image\/png,image\/webp/);
  assert.match(dashboard, /ارسال رسید فقط درخواست بررسی است/);
  assert.match(dashboard, /\/api\/customer\/payment-submissions\/\$\{encodeURIComponent\(attempt\.id\)\}\/receipt/);
  assert.match(client, /X-CSRF-Token/);
  assert.match(backend, /preHandler: requireCustomerCsrf/);
  assert.match(backend, /receiptForCustomer\(request\.params\.id, request\.customer!\.id\)/);
});

test("guest payment link is a fragment capability and guest uploads use only a bearer header", async () => {
  const [app, page, bookingModal, service, schema, migration] = await Promise.all([
    read("../src/App.tsx"),
    read("../src/components/guest/GuestPaymentPage.tsx"),
    read("../src/components/booking/NewBookingModal.tsx"),
    read("../backend/src/services/manualCardPaymentService.ts"),
    read("../backend/prisma/schema.prisma"),
    read("../backend/prisma/migrations/20261220000000_guest_manual_card_payment_access/migration.sql"),
  ]);
  assert.match(bookingModal, /guestPaymentUrl/);
  assert.match(app, /#guest-payment\//);
  assert.match(page, /Authorization: `Bearer \$\{token\}`/);
  assert.match(page, /\/api\/guest\/payment-submissions/);
  assert.match(page, /image\/jpeg,image\/png,image\/webp/);
  assert.match(service, /randomBytes\(32\)\.toString\("base64url"\)/);
  assert.match(service, /createHash\("sha256"\)/);
  assert.match(service, /attemptCount >= 10/);
  assert.match(service, /90 \* 24 \* 60 \* 60 \* 1000/);
  assert.match(schema, /tokenHash\s+String\s+@unique/);
  assert.match(migration, /CHECK \(\("customerProfileId" IS NOT NULL\) <> \("guestPaymentAccessId" IS NOT NULL\)\)/);
  assert.doesNotMatch(page, /localStorage|sessionStorage/);
});

test("admin payment UI requires explicit activation and records manager review decisions without mixing booking status", async () => {
  const [admin, service, backend, schema, migration] = await Promise.all([
    read("../src/components/admin/AdminPanel.tsx"),
    read("../backend/src/services/manualCardPaymentService.ts"),
    read("../backend/src/app.ts"),
    read("../backend/prisma/schema.prisma"),
    read("../backend/prisma/migrations/20261219000000_manual_card_payments/migration.sql"),
  ]);
  assert.match(admin, /فعال‌سازی نمایش به مشتری/);
  assert.match(admin, /تأیید بیعانه/);
  assert.match(admin, /رد با ذکر دلیل/);
  assert.match(admin, /\/api\/admin\/payment-submissions\/\$\{encodeURIComponent\(id\)\}\/review/);
  assert.match(backend, /preHandler: requireAdminCsrf/);
  assert.match(service, /status: \{ in: \[\.\.\.DEPOSIT_ELIGIBLE_BOOKING_STATUSES\] \}/);
  assert.match(service, /DEPOSIT_ELIGIBLE_BOOKING_STATUSES\.includes\(booking\.status\)/);
  assert.match(service, /paymentStatus: "deposit_paid"/);
  assert.doesNotMatch(service, /status: "confirmed"/);
  assert.match(admin, /attempt\.booking\?\.status/);
  assert.match(service, /actorAdminId: adminId/);
  assert.match(schema, /model PaymentCardSettings/);
  assert.match(schema, /model PaymentSubmission/);
  assert.match(migration, /ON DELETE RESTRICT/);
  assert.doesNotMatch(migration, /INSERT INTO "PaymentCardSettings"/);
});
