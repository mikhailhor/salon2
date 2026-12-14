export type SettingsItemStatus = "importable" | "conflicting" | "unsupported";
export type SettingsItemReview = { status: SettingsItemStatus; reasonCode: string; fields: string[] };
export type PhoneSetting = { label: string; value: string; tel: string; wa?: string };
export type SocialLinkSetting = { platform: string; url: string; icon: string };
export type PlannedPhoneSetting = { label: string; value: string; telephone: string; whatsapp: string | null };
export type PlannedSocialLinkSetting = { platform: string; url: string; icon: string };

const safeString = (value: unknown, max: number) => typeof value === "string" && value.length <= max;
const safeField = (value: string) => /^[A-Za-z][A-Za-z0-9_]{0,59}$/.test(value) ? value : "unknown-field";
const phoneFields = new Set(["label", "value", "tel", "wa"]);
const socialFields = new Set(["platform", "url", "icon"]);

export function validSettingsPhone(value: unknown): value is PhoneSetting {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    && safeString((value as any).label, 500) && safeString((value as any).value, 500)
    && safeString((value as any).tel, 500) && ((value as any).wa === undefined || safeString((value as any).wa, 500))
    && Object.keys(value).every((key) => phoneFields.has(key));
}
export function validSettingsSocialLink(value: unknown): value is SocialLinkSetting {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    && safeString((value as any).platform, 200) && safeString((value as any).url, 2048)
    && safeString((value as any).icon, 200) && Object.keys(value).every((key) => socialFields.has(key));
}
export function validSettingsSalonDeposit(source: Record<string, unknown>) {
  return (source.depositGlobalEnabled === undefined || typeof source.depositGlobalEnabled === "boolean")
    && (source.depositGlobalType === undefined || source.depositGlobalType === "fixed" || source.depositGlobalType === "percent")
    && (source.depositGlobalValue === undefined || Number.isSafeInteger(source.depositGlobalValue) && (source.depositGlobalValue as number) >= 0);
}
export function strictSettingsDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function settingsPhoneKey(row: any) { return JSON.stringify([row.label, row.value, row.telephone ?? row.tel, row.whatsapp ?? row.wa ?? null]); }
export function settingsSocialKey(row: any) { return JSON.stringify([row.platform, row.url, row.icon]); }
const sourcePhoneKey = (row: PhoneSetting) => settingsPhoneKey(row);
const sourceSocialKey = (row: SocialLinkSetting) => settingsSocialKey(row);

export function planPhoneSettings(sourceRows: unknown[], existingRows: any[]) {
  const existing = new Set(existingRows.map(settingsPhoneKey));
  const seen = new Set<string>();
  const reviews: SettingsItemReview[] = [];
  const candidates: PlannedPhoneSetting[] = [];
  for (const source of sourceRows) {
    if (!validSettingsPhone(source)) {
      const fields = source && typeof source === "object" && !Array.isArray(source)
        ? Object.keys(source).filter((key) => !phoneFields.has(key) || !safeString((source as any)[key], 500)).map(safeField)
        : ["phones"];
      reviews.push({ status: "unsupported", reasonCode: "invalid-phone-fields", fields: fields.length ? fields : ["phones"] });
      continue;
    }
    const key = sourcePhoneKey(source);
    if (existing.has(key) || seen.has(key)) {
      reviews.push({ status: "conflicting", reasonCode: "phone-already-exists-or-duplicates", fields: [] });
    } else {
      candidates.push({ label: source.label, value: source.value, telephone: source.tel, whatsapp: source.wa ?? null });
      reviews.push({ status: "importable", reasonCode: "phone-will-insert", fields: [] });
    }
    seen.add(key);
  }
  return { candidates, reviews };
}

export function planSocialLinkSettings(sourceRows: unknown[], existingRows: any[]) {
  const existing = new Set(existingRows.map(settingsSocialKey));
  const seen = new Set<string>();
  const reviews: SettingsItemReview[] = [];
  const candidates: PlannedSocialLinkSetting[] = [];
  for (const source of sourceRows) {
    if (!validSettingsSocialLink(source)) {
      const fields = source && typeof source === "object" && !Array.isArray(source)
        ? Object.keys(source).filter((key) => !socialFields.has(key) || !safeString((source as any)[key], key === "url" ? 2048 : 200)).map(safeField)
        : ["socialLinks"];
      reviews.push({ status: "unsupported", reasonCode: "invalid-social-link-fields", fields: fields.length ? fields : ["socialLinks"] });
      continue;
    }
    const key = sourceSocialKey(source);
    if (existing.has(key) || seen.has(key)) {
      reviews.push({ status: "conflicting", reasonCode: "social-link-already-exists-or-duplicates", fields: [] });
    } else {
      candidates.push({ platform: source.platform, url: source.url, icon: source.icon });
      reviews.push({ status: "importable", reasonCode: "social-link-will-insert", fields: [] });
    }
    seen.add(key);
  }
  return { candidates, reviews };
}

export function planHolidaySettings(sourceRows: unknown[], existingDates: Set<string>) {
  const seen = new Set<string>();
  const reviews: SettingsItemReview[] = [];
  const candidates: string[] = [];
  for (const source of sourceRows) {
    if (!strictSettingsDate(source)) {
      reviews.push({ status: "unsupported", reasonCode: "invalid-holiday-date", fields: ["holidays"] });
      continue;
    }
    if (seen.has(source)) reviews.push({ status: "conflicting", reasonCode: "duplicate-source-holiday-date", fields: ["holidays"] });
    else if (existingDates.has(source)) reviews.push({ status: "conflicting", reasonCode: "holiday-already-exists-preserved", fields: ["holidays"] });
    else {
      candidates.push(source);
      reviews.push({ status: "importable", reasonCode: "holiday-will-insert", fields: [] });
    }
    seen.add(source);
  }
  return { candidates, reviews };
}
