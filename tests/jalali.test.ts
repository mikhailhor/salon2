import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fromJalali, getJalaliMonthDays, isJalaliLeap, isoToJalaliDisplay, isoToJalaliParts, isoToJalaliString, jalaliToIso, toJalali } from "../src/lib/jalali.ts";

test("known Gregorian/Jalali new-year dates and leap Esfand boundaries round-trip", () => {
  assert.deepEqual(isoToJalaliParts("2024-03-20"), { jy: 1403, jm: 1, jd: 1 });
  assert.equal(jalaliToIso(1403, 1, 1), "2024-03-20");
  assert.equal(isJalaliLeap(1403), true);
  assert.equal(getJalaliMonthDays(1403, 12), 30);
  assert.equal(jalaliToIso(1403, 12, 30), "2025-03-20");
  assert.deepEqual(isoToJalaliParts("2025-03-20"), { jy: 1403, jm: 12, jd: 30 });
  assert.equal(isJalaliLeap(1402), false);
  assert.equal(getJalaliMonthDays(1402, 12), 29);
  assert.equal(jalaliToIso(1402, 12, 29), "2024-03-19");
  assert.deepEqual(isoToJalaliParts("2025-03-21"), { jy: 1404, jm: 1, jd: 1 });
  assert.throws(() => jalaliToIso(1402, 12, 30), RangeError);
  assert.equal(isoToJalaliParts("2024-02-30"), null);
});

test("month beginnings and ends map to valid dates without changing their Jalali parts", () => {
  for (let year = 1400; year <= 1410; year++) {
    for (let month = 1; month <= 12; month++) {
      for (const day of [1, getJalaliMonthDays(year, month)]) {
        const iso = jalaliToIso(year, month, day);
        assert.deepEqual(isoToJalaliParts(iso), { jy: year, jm: month, jd: day }, `${year}/${month}/${day}`);
      }
    }
  }
  assert.equal(isoToJalaliString("2024-03-20"), "۱۴۰۳/۰۱/۰۱");
  assert.match(isoToJalaliDisplay("2024-03-20"), /چهارشنبه.*فروردین.*۱۴۰۳/);
});

test("date-only conversion is timezone-independent and fromJalali represents the requested local calendar day", () => {
  const dates: string[] = [];
  const moduleUrl = new URL("../src/lib/jalali.ts", import.meta.url).href;
  for (const timezone of ["UTC", "America/Los_Angeles", "Pacific/Kiritimati"]) {
    const script = `import { jalaliToIso, isoToJalaliString, isoToJalaliDisplay } from ${JSON.stringify(moduleUrl)}; console.log(JSON.stringify([jalaliToIso(1403,12,30),isoToJalaliString("2025-03-20"),isoToJalaliDisplay("2025-03-20")]))`;
    const child = spawnSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", script], { encoding: "utf8", env: { ...process.env, TZ: timezone } });
    assert.equal(child.status, 0, child.stderr);
    dates.push(child.stdout.trim());
  }
  assert.equal(new Set(dates).size, 1);
  const localDate = fromJalali(1403, 1, 1);
  assert.deepEqual(toJalali(localDate), { jy: 1403, jm: 1, jd: 1 });
});
