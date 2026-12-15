import assert from "node:assert/strict";
import test from "node:test";
import { getCustomerDossier } from "../src/lib/customerDossier.ts";
import type { BeautyHistory, Booking, Customer, NotificationItem } from "../src/types/index.ts";

const customerOne: Customer = {
  id: "customer-one", role: "customer", name: "مینا", familyName: "رضایی", fullName: "مینا رضایی",
  phone: "09120000001", email: "mina@example.test", password: "must-not-leak", avatar: "/mina.jpg",
  createdAt: "2025-01-01T10:00:00.000Z", notes: "پرونده اول",
};
const customerTwo: Customer = {
  id: "customer-two", role: "customer", name: "سارا", fullName: "سارا احمدی", phone: "09120000002",
  password: "another-secret", createdAt: "2025-02-01T10:00:00.000Z",
};
const administrator: Customer = {
  id: "admin-one", role: "admin", name: "مدیر", fullName: "مدیر سالن", phone: "09120000003",
  password: "admin-secret", createdAt: "2025-03-01T10:00:00.000Z",
};

const booking = (id: string, customerId: string): Booking => ({
  id, customerId: "legacy-id", customerProfileId: customerId, categoryId: "root-service", subCategoryId: "service", serviceId: "service", specialistId: "specialist",
  date: "2025-06-01", jalaliDate: "۱۴۰۴/۰۳/۱۱", timeSlot: "10:00", status: "confirmed", totalPrice: 200_000,
  depositAmount: 50_000, remainingAmount: 150_000, paymentStatus: "deposit_paid", customerName: "مشتری",
  customerPhone: "09120000000", createdAt: "2025-05-01T10:00:00.000Z", updatedAt: "2025-05-01T10:00:00.000Z",
});
const historyEntry = (id: string, customerId: string): BeautyHistory => ({
  id, customerId, categoryId: "service", date: "2025-04-01", jalaliDate: "۱۴۰۴/۰۱/۱۲", specialistId: "specialist",
  specialistName: "متخصص", serviceName: "خدمت", pricePaid: 200_000, status: "completed",
});
const notification = (id: string, customerId: string): NotificationItem => ({
  id, customerId, title: "رزرو", message: "رزرو ثبت شد", read: false, createdAt: "2025-05-01T10:00:00.000Z", type: "booking",
});

test("customer dossier contains only the selected customer's profile, bookings, history, and notifications without credentials", () => {
  const dossier = getCustomerDossier(
    customerOne.id,
    [customerOne, customerTwo, administrator],
    [booking("booking-one", customerOne.id), booking("booking-two", customerTwo.id)],
    [historyEntry("history-one", customerOne.id), historyEntry("history-two", customerTwo.id)],
    [notification("notification-one", customerOne.id), notification("notification-two", customerTwo.id)],
  );

  assert.ok(dossier);
  assert.equal(dossier.customer.id, customerOne.id);
  assert.equal(dossier.customer.fullName, customerOne.fullName);
  assert.equal(Object.hasOwn(dossier.customer, "password"), false);
  assert.equal(customerOne.password, "must-not-leak", "building a safe profile does not mutate stored customer data");
  assert.deepEqual(dossier.bookings.map((item) => item.id), ["booking-one"]);
  assert.deepEqual(dossier.history.map((item) => item.id), ["history-one"]);
  assert.deepEqual(dossier.notifications.map((item) => item.id), ["notification-one"]);
});

test("switching selected customer recomputes every panel dataset without retaining the previous customer's data", () => {
  const customers = [customerOne, customerTwo];
  const bookings = [booking("booking-one", customerOne.id), booking("booking-two", customerTwo.id)];
  const history = [historyEntry("history-one", customerOne.id), historyEntry("history-two", customerTwo.id)];
  const notifications = [notification("notification-one", customerOne.id), notification("notification-two", customerTwo.id)];

  const firstSelection = getCustomerDossier(customerOne.id, customers, bookings, history, notifications);
  const secondSelection = getCustomerDossier(customerTwo.id, customers, bookings, history, notifications);
  assert.deepEqual(firstSelection?.bookings.map((item) => item.id), ["booking-one"]);
  assert.deepEqual(firstSelection?.history.map((item) => item.id), ["history-one"]);
  assert.deepEqual(firstSelection?.notifications.map((item) => item.id), ["notification-one"]);
  assert.deepEqual(secondSelection?.bookings.map((item) => item.id), ["booking-two"]);
  assert.deepEqual(secondSelection?.history.map((item) => item.id), ["history-two"]);
  assert.deepEqual(secondSelection?.notifications.map((item) => item.id), ["notification-two"]);
  assert.equal(secondSelection?.customer.id, customerTwo.id);
});

test("customer dossier rejects unknown identities and administrator records", () => {
  assert.equal(getCustomerDossier(administrator.id, [administrator], [], [], []), null);
  assert.equal(getCustomerDossier("missing", [customerOne], [], [], []), null);
});
