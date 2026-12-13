import { useRef, useState } from "react";
import { adminAuthRequest } from "@/lib/adminAuthApi";

const MAX_BACKUP_BYTES = 8 * 1024 * 1024;
const ENTITY_LABELS: Record<string, string> = {
  categories: "دسته‌بندی‌ها", specialists: "متخصصان", bookings: "رزروها", customers: "مشتریان",
  history: "سوابق خدمات", lookbook: "Lookbook", media: "رسانه‌ها", sections: "بخش‌های CMS",
  settings: "تنظیمات سایت", notifications: "اعلان‌ها", audit: "گزارش فعالیت", services: "خدمات قدیمی",
  cmsContent: "کلید ترکیبی CMS", cleanupMarker: "نشانگر boot migration",
};
const REVIEW_LABELS: Record<string, string> = {
  categories: "دسته‌بندی‌های قدیمی", cmsContent: "محتوای ترکیبی CMS", "unknown-site-settings": "فیلدهای ناشناختهٔ تنظیمات",
  "specialist-field-conflicts": "تعارض فیلدهای متخصصان", "category-field-conflicts": "تعارض فیلدهای دسته‌بندی",
  "category-slug-unique-conflicts": "تعارض شناسهٔ یکتای دسته‌بندی", "customer-identity-conflicts": "تعارض هویت مشتری",
  "unsafe-media-paths": "مسیرهای رسانهٔ ناامن", "missing-static-media-paths": "مسیرهای رسانهٔ محلی حل‌نشده",
  "customer-comparison-incomplete": "مقایسهٔ ناقص پروفایل مشتری", "booking-comparison-incomplete": "مقایسهٔ ناقص رزرو", "history-comparison-incomplete": "مقایسهٔ ناقص سوابق", "media-comparison-incomplete": "مقایسهٔ ناقص رسانه", "audit-comparison-incomplete": "مقایسهٔ ناقص گزارش فعالیت",
};

type PreviewEntity = {
  sourceCount?: number;
  existingPostgresCount?: number;
  idMatchCount?: number;
  exactFieldMatchCount?: number;
  fieldConflictCount?: number;
  idMatchWithFieldConflictsCount?: number;
  idMatchIncompleteCount?: number;
  unverifiedFields?: string[];
  missingIdCount?: number;
  duplicateIdentifierCount?: number;
  invalidReferenceCount?: number;
  emptySource?: boolean;
  noImportProposed?: boolean;
  [key: string]: unknown;
};
type PreviewReport = {
  validation: { status: string; integrity: { exportedValues: number; verifiedSha256: number; unavailableSha256: number; tamperedValues: number } };
  sourceCounts: Record<string, number>;
  auxiliarySourceCounts: { settingsTopLevelFields: number; missingSupportedKeys: number; services: number; cmsSections: number; cleanupMarkerPresent: boolean; cmsContentPresent: boolean };
  existingPostgresCounts: Record<string, number>;
  entities: Record<string, PreviewEntity>;
  duplicateIdentifiers: Record<string, number>;
  customerIdentityConflicts: { count: number; automaticMergeProposed: boolean };
  passwordMigration: { eligibleCredentialRecordCount: number; plaintextValuesReturned: boolean; futurePolicy: string };
  mediaPathAnalysis: { applicationRelative: number; external: number; dataUrl: number; unsafe: number; checkedStatic: number; foundStatic: number; missingStatic: number; serverMediaReferences: number; externalNetworkRequestsMade: number };
  unknownFields: Record<string, string[]>;
  unknownLocalStorageKeyCount: number;
  references: { invalidReferenceCount: number; missingDependencyCount: number; invalidReferencesByField: Record<string, number> };
  recordsCannotYetBeSafelyMapped: string[];
  noImportProposed: boolean;
  noDatabaseWritesPerformed: boolean;
  confirmation: string;
  privacy: { customerNamesReturned: boolean; phonesReturned: boolean; emailsReturned: boolean; passwordsReturned: boolean; fullMediaUrlsReturned: boolean; requestBodyLogged: boolean; cacheControl: string };
};

const formatNumber = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value.toLocaleString("fa-IR") : "—";
const conflictDetailsFor = (entity: PreviewEntity): Array<{ ref: string; fields: string[] }> => Array.isArray(entity.fieldConflicts)
  ? entity.fieldConflicts.filter((item): item is { ref: string; fields: string[] } => Boolean(item && typeof item === "object" && "ref" in item && "fields" in item && typeof item.ref === "string" && Array.isArray(item.fields) && item.fields.every((field: unknown) => typeof field === "string")))
  : [];
const fieldNamesFrom = (value: unknown): string[] => Array.isArray(value)
  ? value.filter((field): field is string => typeof field === "string")
  : value && typeof value === "object" && "fieldConflicts" in value && Array.isArray(value.fieldConflicts)
    ? value.fieldConflicts.filter((field): field is string => typeof field === "string")
    : [];

export default function BrowserMigrationPreview() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<PreviewReport | null>(null);

  const runPreview = async () => {
    const file = selectedFile;
    setError(null);
    setReport(null);
    if (!file) { setError("ابتدا فایل پشتیبان JSON را انتخاب کنید."); return; }
    if (file.size > MAX_BACKUP_BYTES) { setError("حجم فایل از سقف ۸ مگابایت بیشتر است."); return; }

    let text: string;
    try { text = await file.text(); } catch {
      setError("خواندن فایل انتخاب‌شده ناموفق بود. فایل را دوباره از محل امن انتخاب کنید.");
      return;
    }
    let parsed: unknown;
    try { parsed = JSON.parse(text); } catch {
      setError("ساختار فایل JSON معتبر نیست.");
      return;
    }
    if (!parsed || typeof parsed !== "object" || (parsed as { format?: unknown }).format !== "salon2-browser-data-backup" || (parsed as { schemaVersion?: unknown }).schemaVersion !== 1) {
      setError("این فایل با قالب پشتیبان Salon2 سازگار نیست.");
      return;
    }

    setBusy(true);
    try {
      const data = await adminAuthRequest<PreviewReport>("/api/admin/migration-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: text,
      });
      setReport(data);
      setSelectedFile(null);
      if (inputRef.current) inputRef.current.value = "";
    } catch {
      setError("پیش‌نمایش انجام نشد یا نشست مدیر معتبر نیست. دوباره تلاش کنید؛ هیچ تغییری در داده‌ها اعمال نشده است.");
    } finally {
      setBusy(false);
    }
  };

  const sourceCountFor = (key: string) => {
    if (key === "settings") return report?.auxiliarySourceCounts.settingsTopLevelFields;
    if (key === "services") return report?.auxiliarySourceCounts.services;
    if (key === "cmsContent") return (report?.auxiliarySourceCounts.cmsSections ?? 0) + Number(report?.auxiliarySourceCounts.cmsContentPresent ?? false);
    if (key === "cleanupMarker") return Number(report?.auxiliarySourceCounts.cleanupMarkerPresent ?? false);
    return report?.sourceCounts[key];
  };
  const existingCountFor = (key: string, entity: PreviewEntity) => key === "settings"
    ? report?.existingPostgresCounts.siteConfiguration
    : (entity.existingPostgresCount ?? report?.existingPostgresCounts[key] ?? 0);

  return (
    <section className="space-y-5 rounded-2xl border border-white/10 bg-ink-2 p-4 sm:p-6">
      <div>
        <h3 className="font-serif text-xl text-ivory">پیش‌نمایش انتقال اطلاعات به دیتابیس</h3>
        <p className="mt-2 text-sm leading-7 text-mist">فایل انتخابی فقط برای همین درخواستِ مدیرِ احراز‌شده به API هم‌مبدأ Salon2 فرستاده و در حافظه مقایسه می‌شود. فایل روی سرور، دیتابیس، دیسک موقت، analytics یا سرویس ثالث ذخیره نمی‌شود؛ از ارسال آن به سرویس‌های ثالث خودداری کنید.</p>
      </div>

      <div role="alert" className="rounded-xl border border-amber-300/30 bg-amber-300/5 p-4 text-sm leading-7 text-amber-100">
        این نسخهٔ پشتیبان حاوی اطلاعات محرمانهٔ مشتری است و ممکن است رمزهای قدیمی را به‌صورت متن‌خام داشته باشد. فایل را فقط در محل امن انتخاب کنید. هیچ نام، شماره، ایمیل، رمز یا نشانی کامل رسانه در گزارش نمایش داده نمی‌شود.
      </div>

      <div className="grid gap-3">
        <label htmlFor="browser-migration-preview-file" className="text-sm font-medium text-ivory">فایل پشتیبان Salon2 (JSON)</label>
        <input
          ref={inputRef}
          id="browser-migration-preview-file"
          type="file"
          accept=".json,application/json"
          disabled={busy}
          onChange={(event) => { setError(null); setReport(null); setSelectedFile(event.target.files?.[0] ?? null); }}
          className="block w-full rounded-xl border border-white/10 bg-ink-3 p-3 text-sm text-mist file:me-3 file:rounded-full file:border-0 file:bg-champagne file:px-4 file:py-2 file:font-bold file:text-ink"
        />
        <p className="text-xs leading-6 text-mist">قالب مورد انتظار: <span dir="ltr">salon2-browser-data-backup</span>، نسخهٔ ۱؛ حداکثر اندازه ۸ مگابایت.</p>
      </div>

      {error && <p role="alert" className="rounded-xl border border-red-300/20 bg-red-300/5 p-3 text-sm leading-6 text-red-200">{error}</p>}
      <button type="button" disabled={busy || !selectedFile} onClick={() => void runPreview()} className="rounded-full bg-champagne px-5 py-3 text-sm font-bold text-ink disabled:cursor-not-allowed disabled:opacity-50">
        {busy ? "در حال بررسی آزمایشی…" : "بررسی آزمایشی اطلاعات (بدون انتقال)"}
      </button>

      <ul className="list-inside list-disc space-y-1 text-xs leading-6 text-mist">
        <li>این درخواست فقط queryهای خواندنی PostgreSQL اجرا می‌کند و هیچ ردیفی را درج، به‌روزرسانی، حذف یا جایگزین نمی‌کند.</li>
        <li>هیچ عملیات Import، Commit یا انتقال واقعی در این مرحله وجود ندارد؛ منبع خالی هرگز دستور حذف محسوب نمی‌شود.</li>
        <li>گزارش مقایسه‌ای و اطلاعات ارسالی cache نمی‌شوند؛ پشتیبان نباید به هیچ سرویس ثالثی ارسال شود.</li>
      </ul>

      {report && (
        <div className="space-y-5 border-t border-white/10 pt-5" aria-live="polite">
          <div role="status" className="rounded-xl border border-emerald-300/20 bg-emerald-300/5 p-4 text-sm leading-7 text-emerald-100">
            اعتبارسنجی: {report.validation.status === "valid" ? "موفق" : "موفق با هشدارِ checksum ناموجود"}؛ SHA-256 تأییدشده: {formatNumber(report.validation.integrity.verifiedSha256)} از {formatNumber(report.validation.integrity.exportedValues)}.
            <br />تأیید قطعی: <strong>{report.confirmation}</strong>. هیچ عملیات واردسازی پیشنهاد نشده است.
          </div>

          <div>
            <h4 className="mb-2 font-bold text-ivory">مقایسهٔ مجموعه‌ها</h4>
            <div className="overflow-x-auto rounded-xl border border-white/10">
              <table className="w-full min-w-[920px] text-right text-xs">
                <thead className="bg-white/5 text-mist"><tr><th className="p-3">مجموعه</th><th className="p-3">منبع</th><th className="p-3">PostgreSQL</th><th className="p-3">تطابق ID</th><th className="p-3">تطابق کامل</th><th className="p-3">تعارض</th><th className="p-3">مقایسهٔ ناقص</th><th className="p-3">ID غایب</th><th className="p-3">تکراری</th></tr></thead>
                <tbody>
                  {Object.entries(ENTITY_LABELS).map(([key, label]) => {
                    const entity = report.entities[key] ?? {};
                    return <tr key={key} className="border-t border-white/5 text-ivory">
                      <td className="p-3">{label}{entity.emptySource ? " · منبع خالی؛ بدون حذف" : ""}</td>
                      <td className="p-3">{formatNumber(sourceCountFor(key))}</td><td className="p-3">{formatNumber(existingCountFor(key, entity))}</td>
                      <td className="p-3">{formatNumber(entity.idMatchCount)}</td><td className="p-3">{formatNumber(entity.exactFieldMatchCount)}</td>
                      <td className="p-3">{formatNumber(entity.idMatchWithFieldConflictsCount ?? entity.fieldConflictCount)}</td><td className="p-3">{formatNumber(entity.idMatchIncompleteCount)}</td>
                      <td className="p-3">{formatNumber(entity.missingIdCount)}</td><td className="p-3">{formatNumber(entity.duplicateIdentifierCount ?? report.duplicateIdentifiers[key])}</td>
                    </tr>;
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-xl border border-white/10 p-4 text-sm leading-7 text-mist">
            <h4 className="font-bold text-ivory">جزئیات مقایسه (فقط نام فیلد و ارجاع بی‌نام)</h4>
            <p>«تطابق کامل» فقط وقتی ثبت می‌شود که همهٔ فیلدهای منبع قابل‌نگاشت و قابل‌مقایسه باشند و برابر باشند. ID منطبق با فیلد حذف‌شده یا نگاشت نامطمئن، تطابق کامل نیست.</p>
            {Object.entries(report.entities).flatMap(([key, entity]) => {
              const details = conflictDetailsFor(entity);
              const unverified = fieldNamesFrom(entity.unverifiedFields);
              return details.length || unverified.length ? [<p key={key}>{ENTITY_LABELS[key] ?? key}: {details.length ? `اختلاف ${details.map((item) => `${item.ref} (${item.fields.join("، ")})`).join("؛ ")}` : "بدون اختلاف فیلدِ مقایسه‌شده"}{unverified.length ? `؛ غیرقابل‌تأیید: ${unverified.join("، ")}` : ""}</p>] : [];
            })}
            {fieldNamesFrom(report.entities.settings?.fieldConflicts).length > 0 && <p>تنظیمات سایت: {fieldNamesFrom(report.entities.settings?.fieldConflicts).join("، ")}</p>}
            {fieldNamesFrom(report.entities.cmsContent?.hero).length > 0 && <p>Hero: {fieldNamesFrom(report.entities.cmsContent?.hero).join("، ")}</p>}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-white/10 p-4 text-sm leading-7 text-mist">
              <h4 className="font-bold text-ivory">مشتریان و اعتبارنامه‌ها</h4>
              <p>تعارض‌های هویتی نیازمند بازبینی: {formatNumber(report.customerIdentityConflicts.count)}؛ merge خودکار: خیر.</p>
              <p>رکورد دارای رمز قدیمیِ غیرخالی: {formatNumber(report.passwordMigration.eligibleCredentialRecordCount)}؛ مقدار رمز در پاسخ: خیر.</p>
              <p>تلفن/ایمیل برای تطبیق صرفاً جهت کشف تعارض بررسی شده‌اند؛ مقادیرشان در گزارش نیست.</p>
            </div>
            <div className="rounded-xl border border-white/10 p-4 text-sm leading-7 text-mist">
              <h4 className="font-bold text-ivory">مسیر رسانه و فایل</h4>
              <p>مسیر نسبی: {formatNumber(report.mediaPathAnalysis.applicationRelative)}؛ فایل محلی پیدا‌شده: {formatNumber(report.mediaPathAnalysis.foundStatic)}؛ گم‌شده/حل‌نشده: {formatNumber(report.mediaPathAnalysis.missingStatic)}.</p>
              <p>URL خارجی (بدون درخواست شبکه): {formatNumber(report.mediaPathAnalysis.external)}؛ data URL: {formatNumber(report.mediaPathAnalysis.dataUrl)}؛ مسیر ناامن: {formatNumber(report.mediaPathAnalysis.unsafe)}.</p>
              <p>بررسی URL به معنی وجود بایت فایل در PostgreSQL نیست؛ هیچ فایل آپلود یا visibilityای تغییر داده نشده.</p>
            </div>
          </div>

          <div className="rounded-xl border border-white/10 p-4 text-sm leading-7 text-mist">
            <h4 className="font-bold text-ivory">مراجع و فیلدهای نیازمند بررسی</h4>
            <p>کلیدهای پشتیبانی‌شدهٔ غایب از فایل: {formatNumber(report.auxiliarySourceCounts.missingSupportedKeys)}؛ در منبع خالی هیچ حذف یا جایگزینی پیشنهاد نمی‌شود.</p>
            <p>مراجع نامعتبر/وابستگی‌های حل‌نشده: {formatNumber(report.references?.invalidReferenceCount ?? 0)}؛ کلیدهای LocalStorage حل‌نشده در فایل: {formatNumber(report.unknownLocalStorageKeyCount)}.</p>
            <p>فیلدهای ناشناخته: {formatNumber(Object.values(report.unknownFields).reduce((sum, fields) => sum + fields.length, 0))}؛ رکورد/مجموعه‌های هنوز غیرقابل‌نگاشت امن: {formatNumber(report.recordsCannotYetBeSafelyMapped.length)}.</p>
            {Object.entries(report.unknownFields).length > 0 && <ul className="mt-2 list-inside list-disc">{Object.entries(report.unknownFields).map(([entity, fields]) => <li key={entity}>{ENTITY_LABELS[entity] ?? entity}: {fields.join("، ")}</li>)}</ul>}
            {report.recordsCannotYetBeSafelyMapped.length > 0 && <p className="mt-2">نیازمند بررسی: {report.recordsCannotYetBeSafelyMapped.map((key) => REVIEW_LABELS[key] ?? "نگاشت نامشخص").join("، ")}.</p>}
          </div>

          <p className="text-xs leading-6 text-mist">این گزارش صرفاً مقایسهٔ فنی است؛ تطابق شناسه به‌تنهایی به معنی ایمن‌بودن رکورد برای واردسازی نیست. مرحلهٔ Import باید در PR جداگانه با سیاست تعارض، هش رمز، مدیریت رسانه و بازیابیِ تأییدشده بررسی شود.</p>
        </div>
      )}
    </section>
  );
}
