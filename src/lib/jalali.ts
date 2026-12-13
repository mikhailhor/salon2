// Date-only conversions between the Persian (Jalali) and Gregorian calendars.
// ISO dates are treated as calendar dates (not instants), avoiding timezone shifts.

const G_DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;
const J_DAYS_IN_MONTH = [31, 31, 31, 31, 31, 31, 30, 30, 30, 30, 30, 29] as const;
const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

function div(a: number, b: number) {
  return Math.floor(a / b);
}

function toFaDigits(value: number | string) {
  return String(value).replace(/[0-9]/g, (digit) => FA_DIGITS[Number(digit)]);
}

function isLeapGregorian(year: number) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function gregorianToJalali(year: number, month: number, day: number): [number, number, number] {
  const gregorianMonthDays = [...G_DAYS_IN_MONTH];
  let gy = year - 1600;
  const gm = month - 1;
  const gd = day - 1;
  let gDayNo = 365 * gy + div(gy + 3, 4) - div(gy + 99, 100) + div(gy + 399, 400);
  for (let index = 0; index < gm; index++) gDayNo += gregorianMonthDays[index];
  if (gm > 1 && isLeapGregorian(year)) gDayNo++;
  gDayNo += gd;

  let jDayNo = gDayNo - 79;
  const jNp = div(jDayNo, 12053);
  jDayNo %= 12053;
  let jy = 979 + 33 * jNp + 4 * div(jDayNo, 1461);
  jDayNo %= 1461;
  if (jDayNo >= 366) {
    jy += div(jDayNo - 1, 365);
    jDayNo = (jDayNo - 1) % 365;
  }
  let jm = 1;
  for (let index = 0; index < 11 && jDayNo >= J_DAYS_IN_MONTH[index]; index++) {
    jDayNo -= J_DAYS_IN_MONTH[index];
    jm++;
  }
  return [jy, jm, jDayNo + 1];
}

function jalaliToGregorian(jy: number, jm: number, jd: number): [number, number, number] {
  const jy2 = jy - 979;
  let jDayNo = 365 * jy2 + div(jy2, 33) * 8 + div((jy2 % 33 + 3), 4);
  for (let index = 0; index < jm - 1; index++) jDayNo += J_DAYS_IN_MONTH[index];
  jDayNo += jd - 1;

  let gDayNo = jDayNo + 79;
  let gy = 1600 + 400 * div(gDayNo, 146097);
  gDayNo %= 146097;
  let leap = true;
  if (gDayNo >= 36525) {
    gDayNo--;
    gy += 100 * div(gDayNo, 36524);
    gDayNo %= 36524;
    if (gDayNo >= 365) gDayNo++;
    else leap = false;
  }
  gy += 4 * div(gDayNo, 1461);
  gDayNo %= 1461;
  if (gDayNo >= 366) {
    leap = false;
    gDayNo--;
    gy += div(gDayNo, 365);
    gDayNo %= 365;
  }
  let gm = 1;
  for (let index = 0; gDayNo >= G_DAYS_IN_MONTH[index] + (index === 1 && leap ? 1 : 0); index++) {
    gDayNo -= G_DAYS_IN_MONTH[index] + (index === 1 && leap ? 1 : 0);
    gm++;
  }
  return [gy, gm, gDayNo + 1];
}

function gregorianSerial([year, month, day]: [number, number, number]) {
  return Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
}

export function toJalali(date: Date): { jy: number; jm: number; jd: number } {
  const [jy, jm, jd] = gregorianToJalali(date.getFullYear(), date.getMonth() + 1, date.getDate());
  return { jy, jm, jd };
}

export function toJalaliString(date: Date): string {
  const { jy, jm, jd } = toJalali(date);
  return `${toFaDigits(jy)}/${toFaDigits(String(jm).padStart(2, "0"))}/${toFaDigits(String(jd).padStart(2, "0"))}`;
}

export const JALALI_MONTHS = [
  "فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور",
  "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند",
] as const;

export const JALALI_WEEKDAYS = ["شنبه", "یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنج‌شنبه", "جمعه"] as const;

// JS getDay(): Sunday=0 ... Saturday=6. Persian week starts on Saturday.
export function persianDayIndex(jsDay: number) {
  return (jsDay + 1) % 7;
}

export function jalaliWeekdayName(date: Date) {
  return JALALI_WEEKDAYS[persianDayIndex(date.getDay())];
}

export function formatJalali(date: Date) {
  const { jy, jm, jd } = toJalali(date);
  return `${toFaDigits(jd)} ${JALALI_MONTHS[jm - 1]} ${toFaDigits(jy)}`;
}

export function formatJalaliFull(date: Date) {
  const { jy, jm, jd } = toJalali(date);
  return `${jalaliWeekdayName(date)}، ${toFaDigits(jd)} ${JALALI_MONTHS[jm - 1]} ${toFaDigits(jy)}`;
}

export function isSameJalaliDay(a: Date, b: Date) {
  const ja = toJalali(a);
  const jb = toJalali(b);
  return ja.jy === jb.jy && ja.jm === jb.jm && ja.jd === jb.jd;
}

export function isJalaliLeap(jy: number) {
  const start = jalaliToGregorian(jy, 1, 1);
  const nextStart = jalaliToGregorian(jy + 1, 1, 1);
  return gregorianSerial(nextStart) - gregorianSerial(start) === 366;
}

export function getJalaliMonthDays(jy: number, jm: number) {
  if (!Number.isInteger(jm) || jm < 1 || jm > 12) return 0;
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  return isJalaliLeap(jy) ? 30 : 29;
}

export function fromJalali(jy: number, jm: number, jd: number): Date {
  const monthDays = getJalaliMonthDays(jy, jm);
  if (!Number.isInteger(jy) || jy < 979 || !Number.isInteger(jd) || jd < 1 || jd > monthDays) {
    throw new RangeError("Invalid Jalali date");
  }
  const [gy, gm, gd] = jalaliToGregorian(jy, jm, jd);
  return new Date(gy, gm - 1, gd);
}

export function addJalaliMonths(date: Date, months: number) {
  if (!Number.isInteger(months)) throw new RangeError("Month offset must be an integer");
  const { jy, jm, jd } = toJalali(date);
  const absoluteMonth = jy * 12 + jm - 1 + months;
  const nextYear = Math.floor(absoluteMonth / 12);
  const nextMonth = absoluteMonth - nextYear * 12 + 1;
  return fromJalali(nextYear, nextMonth, Math.min(jd, getJalaliMonthDays(nextYear, nextMonth)));
}

export function jalaliToIso(jy: number, jm: number, jd: number) {
  const monthDays = getJalaliMonthDays(jy, jm);
  if (!Number.isInteger(jy) || jy < 979 || !Number.isInteger(jd) || jd < 1 || jd > monthDays) {
    throw new RangeError("Invalid Jalali date");
  }
  const [gy, gm, gd] = jalaliToGregorian(jy, jm, jd);
  return `${String(gy).padStart(4, "0")}-${String(gm).padStart(2, "0")}-${String(gd).padStart(2, "0")}`;
}

function parseIsoDate(iso: string): [number, number, number] | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  if (year < 1600 || month < 1 || month > 12) return null;
  const maxDay = G_DAYS_IN_MONTH[month - 1] + (month === 2 && isLeapGregorian(year) ? 1 : 0);
  return day >= 1 && day <= maxDay ? [year, month, day] : null;
}

export function isoToJalaliParts(iso: string): { jy: number; jm: number; jd: number } | null {
  const gregorian = parseIsoDate(iso);
  if (!gregorian) return null;
  const [jy, jm, jd] = gregorianToJalali(...gregorian);
  return { jy, jm, jd };
}

export function isoToJalaliString(iso: string) {
  const parts = isoToJalaliParts(iso);
  if (!parts) return "—";
  return `${toFaDigits(parts.jy)}/${toFaDigits(String(parts.jm).padStart(2, "0"))}/${toFaDigits(String(parts.jd).padStart(2, "0"))}`;
}

export function isoToJalaliDisplay(iso: string) {
  const gregorian = parseIsoDate(iso);
  if (!gregorian) return "—";
  const [jy, jm, jd] = gregorianToJalali(...gregorian);
  const weekday = JALALI_WEEKDAYS[persianDayIndex(new Date(Date.UTC(gregorian[0], gregorian[1] - 1, gregorian[2])).getUTCDay())];
  return `${weekday}، ${toFaDigits(jd)} ${JALALI_MONTHS[jm - 1]} ${toFaDigits(jy)}`;
}

export function formatJalaliDateTime(isoTimestamp: string) {
  const instant = new Date(isoTimestamp);
  if (!Number.isFinite(instant.getTime())) return "—";
  return new Intl.DateTimeFormat("fa-IR-u-ca-persian-nu-arabext", {
    year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit",
  }).format(instant);
}
