import test from "node:test";
import assert from "node:assert/strict";
import { planHolidaySettings, planPhoneSettings, planSocialLinkSettings, validSettingsSalonDeposit } from "../src/services/browserBackupSettingsPolicy.js";

test("shared settings planning rejects invalid fields, extras, duplicates, existing values and calendar-invalid holidays while preserving independent children", () => {
  const phones = planPhoneSettings([
    { label: "ok", value: "123", tel: "tel:123" },
    { label: 4, value: "bad", tel: "tel:bad" },
    { label: "extra", value: "456", tel: "tel:456", visibility: "public" },
    { label: "ok", value: "123", tel: "tel:123" },
  ], [{ label: "stored", value: "999", telephone: "tel:999", whatsapp: null }]);
  assert.deepEqual(phones.reviews.map((row) => row.status), ["importable", "unsupported", "unsupported", "conflicting"]);
  assert.equal(phones.candidates.length, 1);
  const existingPhone = planPhoneSettings([{ label: "stored", value: "999", tel: "tel:999" }], [{ label: "stored", value: "999", telephone: "tel:999", whatsapp: null }]);
  assert.equal(existingPhone.reviews[0].status, "conflicting");
  const socials = planSocialLinkSettings([{ platform: "site", url: "https://example.test", icon: "web", extra: true }, { platform: "site", url: "https://example.test", icon: "web" }], []);
  assert.deepEqual(socials.reviews.map((row) => row.status), ["unsupported", "importable"]);
  assert.deepEqual(planHolidaySettings(["2036-02-30", "2036-02-28", "2036-02-28", "2036-03-01"], new Set(["2036-03-01"])).reviews.map((row) => row.status), ["unsupported", "importable", "conflicting", "conflicting"]);
  assert.equal(validSettingsSalonDeposit({ depositGlobalValue: -1 }), false);
  assert.equal(validSettingsSalonDeposit({ depositGlobalEnabled: true, depositGlobalType: "fixed", depositGlobalValue: 100 }), true);
});
