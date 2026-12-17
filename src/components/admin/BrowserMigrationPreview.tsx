import { useRef, useState } from "react";
import { adminAuthRequest } from "@/lib/adminAuthApi";
import { cn } from "@/utils/cn";

const MAX_BACKUP_BYTES = 8 * 1024 * 1024;
const ENTITY_LABELS: Record<string, string> = {
  categories: "دسته‌بندی‌ها", specialists: "متخصصان", bookings: "رزروها", customers: "مشتریان",
  history: "سوابق خدمات", lookbook: "Lookbook", media: "رسانه‌ها", sections: "بخش‌های CMS",
  settings: "تنظیمات سایت", hero: "Hero سایت", cmsSections: "بخش‌های CMS", cmsHero: "Hero سایت", notifications: "اعلان‌ها", audit: "گزارش فعالیت", services: "خدمات مستقل قدیمی",
  cmsContent: "کلید ترکیبی CMS", cleanupMarker: "نشانگر boot migration", "legacy-services": "خدمات مستقل قدیمی", "compound-cms": "کلید ترکیبی CMS",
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
  passwordMigration: { eligibleCredentialRecordCount: number; plaintextValuesReturned: boolean; importPolicy: string };
  mediaPathAnalysis: { applicationRelative: number; external: number; dataUrl: number; unsafe: number; checkedStatic: number; foundStatic: number; missingStatic: number; serverMediaReferences: number; externalNetworkRequestsMade: number; videoAssetDiagnostics?: Array<{ sourceRef: string; collection: string; field: string; status: string; reasonCode: string }>; mediaPolicyDiagnostics?: Array<{ sourceRef: string; reasonCode: string; relationEvidence: string[] }> };
  customerRoleDiagnostics?: Array<{ sourceRef: string; reasonCode: string; safeMapping: string }>;
  mappingDiagnostics?: Array<{ collection: string; sourceRef: string; reasonCode: string }>;
  settingsImportabilityAssessment?: { comparisonConflictFieldCount: number; independentlyImportableCount: number; components: Record<string, number>; existingValuesPreserved: boolean; noOverwriteProposed: boolean };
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

type ImportCounts = { importable: number; imported: number; skipped: number; conflicting: number; unsupported: number };
type PlanRecordReview = { sourceRef: string; entity: string; status: string; reasonCode: string; fields: string[] };
type SettingsReview = Record<string, { source: number; importable: number; conflicting: number; unsupported: number; skipped: number; reasonCodes: string[] }>;
type ImportPlan = { backupSha256: string; planToken: string; expiresAt: string; alreadyImported: boolean; phase1AlreadyCommitted?: boolean; noOpEligible?: boolean; byEntity: Record<string, ImportCounts>; totals: ImportCounts; existingResult?: ImportResult; review: { supportedEntityGroups?: string[]; unsupportedReason?: string; reason?: string; records?: PlanRecordReview[]; recordReviewOmitted?: number; settings?: SettingsReview } };
type ImportResult = { imported: number; skipped: number; conflicting: number; unsupported: number; alreadyImported?: boolean; byEntity: Record<string, ImportCounts>; phase1NoopAttestation?: { status: "no-op-attested"; attestedAt: string; expiresAt: string; attestedBy: string; planFingerprint: string }; verification?: { status: "verified" | "pending" | "not-applicable"; checksPassed: number; checksTotal: number; failedCheckGroups: string[]; verifiedAt: string | null } };
type MediaAuditStatus = "exact-match-already-linked" | "exact-match-safe-link-candidate" | "source-file-missing" | "asset-record-missing" | "stored-bytes-missing" | "hash-mismatch" | "metadata-mismatch" | "multiple-exact-candidates" | "existing-relation-conflict" | "external-url-not-verified" | "visibility-unknown" | "manual-review-required";
type MediaAuditReport = { readOnly: true; externalNetworkRequestsMade: 0; databaseWritesPerformed: false; sourceBackupStored: false; sourceScan: { complete: boolean; sourceBytesRead: number }; assetScan: { complete: boolean; assetsRead: number; assetsTotalConsidered: number; reason: string | null }; totalReferences: number; inspectedReferences: number; omittedReferences: number; counts: { total: number; byStatus: Record<MediaAuditStatus, number> }; details: Array<{ collection: string; field: string; recordId: string; databaseRecordId: string | null; sourceFile: { status: string; sha256?: string; byteSize?: number; mimeType?: string }; mediaAssets: Array<{ id: string; recordedSha256: string; recordedByteSize: number; recordedMimeType: string; storedBytesStatus: string; actualSha256: string | null; actualByteSize: number | null; actualMimeType: string | null; visibilityEvidence: string }>; currentForeignKey: string | null; mediaUsage: { count: number; conflict: boolean; mediaIds: string[] }; status: MediaAuditStatus; exactCandidateIds: string[] }> };
type CompletionStatus = "source-has-value-db-empty" | "both-have-same-value" | "both-have-different-values" | "source-empty" | "unsupported-or-ambiguous" | "sensitive-field-excluded";
type CompletionPlan = { policyVersion: string; backupSha256Prefix: string; planFingerprint: string; planToken: string; expiresAt: string; totalReviewedFields: number; candidateFieldCount: number; sourceRecords: number; statusCounts: Record<CompletionStatus, number>; details: Array<{ recordRef: string; collection: string; field: string; status: CompletionStatus; reasonCode: string }>; detailsOmitted: number; noRecordsCreated: true; noRecordsDeleted: true; existingValuesOverwritten: false; sensitiveFieldsExcluded: true; managerConfirmation: string | null };
type CompletionResult = { updated: number; alreadyApplied: true; appliedAt: string };
const COMPLETION_LABELS: Record<CompletionStatus, string> = {
  "source-has-value-db-empty": "منبع معتبر؛ فیلد دیتابیس خالی (نامزد تکمیل)", "both-have-same-value": "مقدارها یکسان", "both-have-different-values": "متفاوت؛ مقدار دیتابیس حفظ می‌شود", "source-empty": "منبع خالی", "unsupported-or-ambiguous": "نامطمئن/پشتیبانی‌نشده", "sensitive-field-excluded": "حساس یا محافظت‌شده؛ انتقال ممنوع",
};
const MEDIA_AUDIT_LABELS: Record<MediaAuditStatus, string> = {
  "exact-match-already-linked": "تطبیق دقیق؛ از قبل متصل", "exact-match-safe-link-candidate": "نامزد اتصال دقیق (بدون اعمال)",
  "source-file-missing": "فایل منبع یافت نشد", "asset-record-missing": "MediaAsset متناظر یافت نشد", "stored-bytes-missing": "بایت‌های ذخیره‌شده در دسترس نیست", "hash-mismatch": "هش بایت‌ها متفاوت است", "metadata-mismatch": "فراداده با بایت‌ها/منبع سازگار نیست", "multiple-exact-candidates": "چند دارایی با تطبیق دقیق", "existing-relation-conflict": "تعارض رابطهٔ موجود", "external-url-not-verified": "نشانی خارجی بررسی نشد", "visibility-unknown": "وضعیت انتشار نامعلوم", "manual-review-required": "نیازمند بررسی دستی",
};

export default function BrowserMigrationPreview() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [backup, setBackup] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<PreviewReport | null>(null);
  const [importPlan, setImportPlan] = useState<ImportPlan | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [attestationConfirmation, setAttestationConfirmation] = useState("");
  const [acceptConflicts, setAcceptConflicts] = useState(false);
  const [acceptUnsupported, setAcceptUnsupported] = useState(false);
  const [mediaAudit, setMediaAudit] = useState<MediaAuditReport | null>(null);
  const [completionPlan, setCompletionPlan] = useState<CompletionPlan | null>(null);
  const [completionResult, setCompletionResult] = useState<CompletionResult | null>(null);
  const [completionConfirmation, setCompletionConfirmation] = useState("");

  const runPreview = async () => {
    const file = selectedFile;
    setError(null);
    setReport(null);
    setMediaAudit(null);
    setCompletionPlan(null); setCompletionResult(null); setCompletionConfirmation("");
    setImportPlan(null);
    setImportResult(null);
    setConfirmation(""); setAttestationConfirmation(""); setAcceptConflicts(false); setAcceptUnsupported(false);
    setBackup(null);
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
      setBackup(parsed);
    } catch {
      setError("پیش‌نمایش انجام نشد یا نشست مدیر معتبر نیست. دوباره تلاش کنید؛ هیچ تغییری در داده‌ها اعمال نشده است.");
    } finally {
      setBusy(false);
    }
  };

  const runMediaAudit = async () => {
    if (!backup) return;
    setError(null); setMediaAudit(null); setBusy(true);
    try {
      const response = await adminAuthRequest<MediaAuditReport>("/api/admin/media-reference-audit", { method: "POST", body: JSON.stringify(backup) });
      setMediaAudit(response);
    } catch {
      setError("ممیزی رسانه انجام نشد یا نشست مدیر معتبر نیست. گزارش فقط‌خواندنی بود و هیچ تغییری اعمال نشد.");
    } finally { setBusy(false); }
  };

  const createCompletionPlan = async () => {
    if (!backup) return;
    setError(null); setCompletionPlan(null); setCompletionResult(null); setCompletionConfirmation(""); setBusy(true);
    try {
      const plan = await adminAuthRequest<CompletionPlan>("/api/admin/field-completion/plan", { method: "POST", body: JSON.stringify({ backup }) });
      setCompletionPlan(plan);
    } catch {
      setError("طرح تکمیل امن ساخته نشد یا نشست مدیر معتبر نیست؛ هیچ تغییری اعمال نشده است.");
    } finally { setBusy(false); }
  };

  const applyCompletionPlan = async () => {
    if (!backup || !completionPlan || completionPlan.candidateFieldCount < 1 || !completionPlan.planToken || !completionPlan.managerConfirmation) return;
    if (completionConfirmation.trim() !== completionPlan.managerConfirmation) { setError("عبارت تأیید با طرح مطابقت ندارد؛ هیچ تغییری اعمال نشده است."); return; }
    if (!window.confirm(`فقط ${completionPlan.candidateFieldCount} فیلد خالیِ تأییدشده تکمیل می‌شود. رکورد موجود بازنویسی/حذف یا دوباره ایجاد نمی‌شود؛ مشتری، رزرو، پرداخت و رسانه تغییر نمی‌کنند. ادامه می‌دهید؟`)) return;
    setError(null); setBusy(true);
    try {
      const result = await adminAuthRequest<CompletionResult>("/api/admin/field-completion/commit", { method: "POST", body: JSON.stringify({ backup, planToken: completionPlan.planToken, confirmation: completionConfirmation.trim() }) });
      setCompletionResult(result);
      setCompletionPlan(null); setCompletionConfirmation("");
    } catch {
      setError("اعمال طرح کامل نشد. تراکنش به‌صورت یکپارچه rollback شده یا طرح نیازمند بازسازی است؛ وضعیت داده‌ها را با طرح تازه بررسی کنید.");
    } finally { setBusy(false); }
  };

  const createImportPlan = async () => {
    if (!backup || !report) return;
    setError(null); setImportPlan(null); setImportResult(null); setConfirmation(""); setAttestationConfirmation(""); setAcceptConflicts(false); setAcceptUnsupported(false); setBusy(true);
    try {
      const plan = await adminAuthRequest<ImportPlan>("/api/admin/migration-import/plan", { method: "POST", body: JSON.stringify({ backup }) });
      setImportPlan(plan);
      if (plan.existingResult && plan.existingResult.imported === 0 && plan.existingResult.verification?.status === "not-applicable") setImportResult(plan.existingResult);
    } catch {
      setError("طرح واردسازی ساخته نشد یا نشست مدیر معتبر نیست. هیچ داده‌ای تغییر نکرده است.");
    } finally { setBusy(false); }
  };

  const commitImport = async () => {
    if (!backup || !importPlan || importPlan.alreadyImported || !confirmation.trim()) return;
    const expected = `IMPORT ${importPlan.backupSha256.slice(0, 12)}`;
    if (confirmation.trim() !== expected) { setError(`برای ادامه دقیقاً این عبارت را وارد کنید: ${expected}`); return; }
    const accepted = window.confirm("واردسازی فقط ردیف‌هایی را درج می‌کند که طرح ایمن تشخیص داده است. ردیف موجود بازنویسی یا حذف نمی‌شود. ادامه می‌دهید؟");
    if (!accepted) return;
    setError(null); setBusy(true);
    try {
      const result = await adminAuthRequest<ImportResult>("/api/admin/migration-import/commit", {
        method: "POST", body: JSON.stringify({ backup, planToken: importPlan.planToken, confirmation: confirmation.trim() }),
      });
      setImportResult(result);
      if (result.imported !== 0 || result.verification?.status !== "not-applicable") setImportPlan(null);
    } catch {
      setError("واردسازی تأیید نشد. نتیجه را از پایگاه‌داده بررسی کنید و در صورت نیاز طرح را دوباره بسازید.");
    } finally { setBusy(false); }
  };

  const attestNoop = async () => {
    if (!backup || !importPlan || !importResult || !acceptConflicts || !acceptUnsupported) return;
    const expected = `ATTEST NO-OP ${importPlan.backupSha256.slice(0, 12)}`;
    if (attestationConfirmation.trim() !== expected) { setError(`برای ثبت تأیید باید دقیقاً این عبارت را وارد کنید: ${expected}`); return; }
    if (!window.confirm("این اقدام فقط وضعیت مستقل no-op را ثبت می‌کند؛ verification همچنان not-applicable می‌ماند و هیچ دادهٔ کاری ساخته نمی‌شود. تعارض‌ها و موارد پشتیبانی‌نشده را می‌پذیرید؟")) return;
    setError(null); setBusy(true);
    try {
      const result = await adminAuthRequest<ImportResult>("/api/admin/migration-import/attest-noop", {
        method: "POST", body: JSON.stringify({ backup, planToken: importPlan.planToken, confirmation: attestationConfirmation.trim(), acceptance: { conflicts: acceptConflicts, unsupported: acceptUnsupported } }),
      });
      setImportResult(result);
    } catch {
      setError("تأیید no-op ثبت نشد یا طرح منقضی شده است؛ هیچ وضعیت موفقی فرض نکنید و طرح را دوباره بسازید.");
    } finally { setBusy(false); }
  };

  const sourceCountFor = (key: string) => {
    if (key === "settings") return report?.auxiliarySourceCounts.settingsTopLevelFields;
    if (key === "hero") return Number((report?.auxiliarySourceCounts as any).cmsHeroPresent ?? false);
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
          onChange={(event) => { setError(null); setReport(null); setMediaAudit(null); setCompletionPlan(null); setCompletionResult(null); setCompletionConfirmation(""); setBackup(null); setImportPlan(null); setImportResult(null); setConfirmation(""); setAttestationConfirmation(""); setAcceptConflicts(false); setAcceptUnsupported(false); setSelectedFile(event.target.files?.[0] ?? null); }}
          className="block w-full rounded-xl border border-white/10 bg-ink-3 p-3 text-sm text-mist file:me-3 file:rounded-full file:border-0 file:bg-champagne file:px-4 file:py-2 file:font-bold file:text-ink"
        />
        <p className="text-xs leading-6 text-mist">قالب مورد انتظار: <span dir="ltr">salon2-browser-data-backup</span>، نسخهٔ ۱؛ حداکثر اندازه ۸ مگابایت.</p>
      </div>

      {error && <p role="alert" className="rounded-xl border border-red-300/20 bg-red-300/5 p-3 text-sm leading-6 text-red-200">{error}</p>}
      <button type="button" disabled={busy || !selectedFile} onClick={() => void runPreview()} className="rounded-full bg-champagne px-5 py-3 text-sm font-bold text-ink disabled:cursor-not-allowed disabled:opacity-50">
        {busy ? "در حال بررسی آزمایشی…" : "بررسی آزمایشی اطلاعات (بدون انتقال)"}
      </button>

      <ul className="list-inside list-disc space-y-1 text-xs leading-6 text-mist">
        <li>درخواست Preview و ممیزی رسانه فقط query خواندنی PostgreSQL اجرا می‌کنند و هیچ ردیفی را درج، به‌روزرسانی، حذف یا جایگزین نمی‌کند؛ تکمیل فیلدها مسیر Plan/Apply جداگانه و محدود دارد.</li>
        <li>هیچ Import یا Apply خودکاری انجام نمی‌شود؛ تکمیل فقط پس از Plan مستقل و تأیید صریح مدیر ممکن است و منبع خالی هرگز دستور حذف محسوب نمی‌شود.</li>
        <li>گزارش مقایسه‌ای و اطلاعات ارسالی cache نمی‌شوند؛ پشتیبان نباید به هیچ سرویس ثالثی ارسال شود.</li>
      </ul>

      {report && <button type="button" disabled={busy || !backup} onClick={() => void runMediaAudit()} className="rounded-full border border-champagne/40 px-5 py-3 text-sm font-bold text-champagne disabled:opacity-50">{busy ? "در حال ممیزی فقط‌خواندنی…" : "ممیزی بایت‌به‌بایت ارجاع‌های Lookbook و CMS"}</button>}

      {mediaAudit && <section className="space-y-4 rounded-xl border border-champagne/30 bg-champagne/5 p-4" aria-live="polite">
        <div><h4 className="font-bold text-ivory">گزارش ممیزی رسانه (فقط‌خواندنی)</h4><p className="text-xs leading-6 text-mist">فایل پشتیبان در حافظه پردازش شد؛ درخواست شبکهٔ خارجی: صفر؛ نوشتن در پایگاه‌داده: خیر. هیچ URL یا محتوای فایل نمایش داده نمی‌شود. وضعیت انتشار از رابطه استنتاج نشده است.</p><p className="text-xs text-mist">پویش فایل منبع: {mediaAudit.sourceScan.complete ? "کامل" : "محدود"} · بایت خوانده‌شده: {formatNumber(mediaAudit.sourceScan.sourceBytesRead)} · پویش MediaAsset: {mediaAudit.assetScan.complete ? "کامل" : `محدود؛ ${mediaAudit.assetScan.reason ?? "نیازمند بررسی"}`} · رکورد بررسی‌شده: {formatNumber(mediaAudit.assetScan.assetsRead)} از {formatNumber(mediaAudit.assetScan.assetsTotalConsidered)}.</p><p className="text-sm text-ivory">کل ارجاع: {formatNumber(mediaAudit.totalReferences)} · بررسی‌شده: {formatNumber(mediaAudit.inspectedReferences)} · خارج از سقف گزارش: {formatNumber(mediaAudit.omittedReferences)}</p></div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{Object.entries(mediaAudit.counts.byStatus).map(([status, count]) => <div key={status} className="rounded-lg bg-ink-3 p-2 text-xs text-mist"><span>{MEDIA_AUDIT_LABELS[status as MediaAuditStatus]}</span><strong className="ms-2 text-ivory">{formatNumber(count)}</strong></div>)}</div>
        <div className="max-h-[32rem] space-y-2 overflow-auto">{mediaAudit.details.map((item, index) => <details key={`${item.collection}-${item.recordId}-${item.field}-${index}`} className="rounded-lg border border-white/10 bg-ink-3 p-3 text-xs text-mist"><summary className="cursor-pointer text-ivory">{item.collection} · {item.recordId} · {item.field} · {MEDIA_AUDIT_LABELS[item.status]}</summary><div className="mt-2 space-y-1 break-all font-mono" dir="ltr"><p>Database record: {item.databaseRecordId ?? "missing / unresolved"}</p><p>Source: {item.sourceFile.status}{item.sourceFile.sha256 ? ` · sha256 ${item.sourceFile.sha256} · ${item.sourceFile.byteSize} bytes · ${item.sourceFile.mimeType}` : ""}</p><p>FK: {item.currentForeignKey ?? "NULL"} · MediaUsage: {item.mediaUsage.count} · conflict {item.mediaUsage.conflict ? "yes" : "no"} {item.mediaUsage.mediaIds.length ? `(${item.mediaUsage.mediaIds.join(", ")})` : ""}</p>{item.exactCandidateIds.length > 0 && <p>Exact candidates: {item.exactCandidateIds.join(", ")}</p>}{item.mediaAssets.map((asset) => <p key={asset.id} className="border-t border-white/10 pt-1">MediaAsset {asset.id} · bytes {asset.storedBytesStatus} · actual {asset.actualSha256 ?? "—"} / {asset.actualByteSize ?? "—"} / {asset.actualMimeType ?? "—"} · recorded {asset.recordedSha256} / {asset.recordedByteSize} / {asset.recordedMimeType} · visibility {asset.visibilityEvidence}</p>)}</div></details>)}</div>
      </section>}

      {report && <button type="button" disabled={busy || !backup} onClick={() => void createCompletionPlan()} className="rounded-full border border-emerald-300/40 px-5 py-3 text-sm font-bold text-emerald-100 disabled:opacity-50">{busy ? "در حال مقایسهٔ فیلدها…" : "ساخت Dry-run مستقل تکمیل فیلدهای خالی"}</button>}
      {completionResult && <div role="status" className="rounded-xl border border-emerald-300/30 bg-emerald-300/5 p-4 text-sm text-emerald-100">Apply تأییدشده تکمیل شد: {formatNumber(completionResult.updated)} فیلد؛ زمان: {new Date(completionResult.appliedAt).toLocaleString("fa-IR")}.</div>}
      {completionPlan && <section className="space-y-4 rounded-xl border border-emerald-300/30 bg-emerald-300/5 p-4" aria-live="polite">
        <div><h4 className="font-bold text-ivory">طرح مستقل تکمیل فیلدهای خالی (Dry-run)</h4><p className="text-xs leading-6 text-mist">هیچ مقدار منبع یا مقدار شخصی نمایش داده نمی‌شود؛ فقط ارجاع بی‌نام، مجموعه، فیلد، وضعیت و دلیل فنی نشان داده می‌شوند. مشتریان، رمزها، role، تلفن/ایمیل، تاریخ ایجاد، وضعیت انتشار و فیلدهای رسانه از طرح Apply خارج‌اند. هیچ رکورد تازه‌ای ساخته یا حذف نمی‌شود.</p><p className="text-sm text-ivory">رکوردهای منبع: {formatNumber(completionPlan.sourceRecords)} · فیلدهای مقایسه‌شده: {formatNumber(completionPlan.totalReviewedFields)} · نامزدهای خالی معتبر: {formatNumber(completionPlan.candidateFieldCount)} · اثر در Apply: فقط فیلدهای نامزد.</p></div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{Object.entries(completionPlan.statusCounts).map(([status, count]) => <div key={status} className="rounded-lg bg-ink-3 p-2 text-xs text-mist"><span>{COMPLETION_LABELS[status as CompletionStatus]}</span><strong className="ms-2 text-ivory">{formatNumber(count)}</strong></div>)}</div>
        <div className="max-h-80 space-y-2 overflow-auto">{completionPlan.details.map((item, index) => <div key={`${item.recordRef}-${item.field}-${index}`} className="grid gap-1 rounded-lg border border-white/10 bg-ink-3 p-2 text-xs text-mist sm:grid-cols-[7rem_8rem_minmax(6rem,1fr)_minmax(12rem,2fr)]"><span dir="ltr">{item.recordRef}</span><span>{ENTITY_LABELS[item.collection] ?? item.collection}</span><span dir="ltr">{item.field}</span><span>{COMPLETION_LABELS[item.status]} <code dir="ltr" className="ms-1 text-[10px]">{item.reasonCode}</code></span></div>)}</div>
        {completionPlan.detailsOmitted > 0 && <p className="text-xs text-amber-200">فیلدهای خارج از سقف نمایش: {formatNumber(completionPlan.detailsOmitted)}.</p>}
        {completionPlan.candidateFieldCount === 0 ? <p className="rounded-lg bg-ink-3 p-3 text-sm leading-6 text-ivory">هیچ نامزد امنی برای پرکردن فیلد خالی پیدا نشد؛ Apply لازم نیست. اختلاف‌ها، فیلدهای حساس و موارد نامطمئن همچنان جداگانه گزارش شده‌اند و مقدارهای فعلی دیتابیس حفظ می‌شوند.</p> : <div className="space-y-3 rounded-lg border border-amber-300/30 bg-amber-300/5 p-3"><p className="text-sm text-amber-100">Apply هنوز انجام نشده است. طرح تا {new Date(completionPlan.expiresAt).toLocaleString("fa-IR")} معتبر است. بررسی کنید نامزدها درست باشند؛ هیچ مقدار فعلی غیرخالی بازنویسی نمی‌شود.</p><label className="block text-sm text-ivory">برای Apply تأییدشده، این عبارت را دقیقاً وارد کنید: <code dir="ltr" className="mx-1 rounded bg-ink px-2 py-1">{completionPlan.managerConfirmation}</code><input value={completionConfirmation} onChange={(event) => setCompletionConfirmation(event.target.value)} dir="ltr" autoComplete="off" className="mt-2 w-full rounded-lg border border-white/10 bg-ink-3 p-3 font-mono text-sm text-ivory" /></label><button type="button" disabled={busy || completionConfirmation.trim() !== completionPlan.managerConfirmation} onClick={() => void applyCompletionPlan()} className="rounded-full border border-amber-200/50 px-5 py-3 text-sm font-bold text-amber-100 disabled:opacity-50">Apply تکمیل فیلدهای خالی (نیازمند تأیید مدیر)</button></div>}
      </section>}

      {report && (
        <div className="space-y-5 border-t border-white/10 pt-5" aria-live="polite">
          <div role="status" className="rounded-xl border border-emerald-300/20 bg-emerald-300/5 p-4 text-sm leading-7 text-emerald-100">
            اعتبارسنجی: {report.validation.status === "valid" ? "موفق" : "موفق با هشدارِ checksum ناموجود"}؛ SHA-256 تأییدشده: {formatNumber(report.validation.integrity.verifiedSha256)} از {formatNumber(report.validation.integrity.exportedValues)}.
            <br />تأیید قطعی: <strong>{report.confirmation}</strong>. این Preview فقط خواندنی است؛ برای مشاهدهٔ رکوردهای امن، طرح Import جداگانه بسازید.
          </div>

          {!importPlan && !importResult && <button type="button" disabled={busy || !backup} onClick={() => void createImportPlan()} className="rounded-full border border-champagne/40 px-5 py-3 text-sm font-bold text-champagne disabled:opacity-50">{busy ? "در حال ساخت طرح…" : "ساخت طرح واردسازی امن"}</button>}

          {importPlan && importPlan.alreadyImported && <div role="status" className="rounded-xl border border-sky-300/20 bg-sky-300/5 p-4 text-sm leading-7 text-sky-100">این پشتیبان قبلاً با همین SHA-256 پردازش شده است؛ هیچ ردیفی دوباره درج نمی‌شود. نتیجهٔ ثبت‌شده: {formatNumber(importPlan.existingResult?.imported ?? 0)} واردشده، {formatNumber(importPlan.existingResult?.conflicting ?? 0)} متعارض، {formatNumber(importPlan.existingResult?.unsupported ?? 0)} پشتیبانی‌نشده.</div>}

          {importPlan && !importPlan.alreadyImported && (!importResult || importPlan.phase1AlreadyCommitted) && <div className="space-y-4 rounded-xl border border-champagne/30 bg-champagne/5 p-4">
            <h4 className="font-bold text-ivory">طرح واردسازی — بازبینی و تأیید نهایی</h4>
            <p className="text-xs leading-6 text-mist">این طرح کوتاه‌عمر و به همین مدیر و SHA-256 فایل متصل است. هر ردیف فقط در صورت نگاشت کامل، روابط معتبر و نبود تعارض درج می‌شود. فایل‌های نسبیِ موجود در public فقط برای Lookbook/CMS/Hero با کنترل مسیر، MIME باینری و سقف حجم خوانده می‌شوند؛ هیچ URL خارجی دریافت نمی‌شود. رسانهٔ public با سیاست public/ever-public ثبت می‌شود؛ تاریخچه فقط رسانهٔ private با شناسه و سیاست صریح می‌پذیرد. رمز legacy وارد نمی‌شود و رابطهٔ رزرو مهمان حدس زده نمی‌شود. Commit تراکنشی و insert-only است.</p>
            <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
              {[["قابل درج", importPlan.totals.importable], ["ردشده", importPlan.totals.skipped], ["متعارض", importPlan.totals.conflicting], ["پشتیبانی‌نشده", importPlan.totals.unsupported]].map(([label, value]) => <div key={String(label)} className="rounded-lg bg-ink-3 p-3 text-center"><p className="text-xs text-mist">{label}</p><p className="mt-1 text-lg font-bold text-ivory">{formatNumber(value)}</p></div>)}
            </div>
            <div className="overflow-x-auto rounded-lg border border-white/10"><table className="w-full text-right text-xs"><thead className="bg-white/5 text-mist"><tr><th className="p-2">مجموعه</th><th className="p-2">قابل درج</th><th className="p-2">ردشده</th><th className="p-2">متعارض</th><th className="p-2">پشتیبانی‌نشده</th></tr></thead><tbody>{Object.entries(importPlan.byEntity).map(([key, counts]) => <tr key={key} className="border-t border-white/5 text-ivory"><td className="p-2">{ENTITY_LABELS[key] || key}</td><td className="p-2">{formatNumber(counts.importable)}</td><td className="p-2">{formatNumber(counts.skipped)}</td><td className="p-2">{formatNumber(counts.conflicting)}</td><td className="p-2">{formatNumber(counts.unsupported)}</td></tr>)}</tbody></table></div>
            {importPlan.review.unsupportedReason && <p className="rounded-lg bg-ink-3 p-3 text-xs leading-6 text-amber-100">{importPlan.review.unsupportedReason}</p>}
            {importPlan.review.settings && <div className="rounded-lg border border-white/10 p-3"><h5 className="mb-2 text-sm font-bold text-ivory">جزئیات مستقل تنظیمات (بدون نمایش مقدار)</h5><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{Object.entries(importPlan.review.settings).map(([key, value]) => <div key={key} className="rounded bg-ink-3 p-2 text-xs text-mist"><strong className="text-ivory">{key}</strong><p>منبع {formatNumber(value.source)} · درج {formatNumber(value.importable)} · تعارض {formatNumber(value.conflicting)} · پشتیبانی‌نشده {formatNumber(value.unsupported)} · رد {formatNumber(value.skipped)}</p>{value.reasonCodes.length > 0 && <p dir="ltr" className="mt-1 break-words text-amber-200">{[...new Set(value.reasonCodes)].join(", ")}</p>}</div>)}</div></div>}
            {importPlan.review.records && importPlan.review.records.length > 0 && <div className="space-y-2"><h5 className="text-sm font-bold text-ivory">بررسی بی‌نام رکوردها</h5><p className="text-xs text-mist">فقط شمارهٔ ردیف، وضعیت، علت فنی و نام فیلدها نمایش داده می‌شود؛ هیچ شناسه، نام، شماره، ایمیل، رمز یا URL در گزارش نیست.</p><div className="max-h-72 overflow-auto rounded-lg border border-white/10"><table className="w-full text-right text-[11px]"><thead className="sticky top-0 bg-ink-3 text-mist"><tr><th className="p-2">ارجاع بی‌نام</th><th className="p-2">مجموعه</th><th className="p-2">وضعیت</th><th className="p-2">علت فنی</th><th className="p-2">فیلدها</th></tr></thead><tbody>{importPlan.review.records.map((item) => <tr key={item.sourceRef} className="border-t border-white/5 text-ivory"><td dir="ltr" className="p-2">{item.sourceRef}</td><td className="p-2">{ENTITY_LABELS[item.entity] || item.entity}</td><td className="p-2">{item.status}</td><td dir="ltr" className="p-2">{item.reasonCode}</td><td dir="ltr" className="p-2">{item.fields.join(", ") || "—"}</td></tr>)}</tbody></table></div>{Boolean(importPlan.review.recordReviewOmitted) && <p className="text-xs text-amber-200">ردیف‌های خارج از سقف نمایش: {formatNumber(importPlan.review.recordReviewOmitted)}</p>}</div>}
            {!importResult && !importPlan.phase1AlreadyCommitted && <>
              <label className="block text-sm text-ivory">برای تأیید، این عبارت را دقیقاً وارد کنید: <code dir="ltr" className="mx-1 rounded bg-ink px-2 py-1">IMPORT {importPlan.backupSha256.slice(0, 12)}</code><input value={confirmation} onChange={(event) => setConfirmation(event.target.value)} dir="ltr" autoComplete="off" className="mt-2 w-full rounded-lg border border-white/10 bg-ink-3 p-3 font-mono text-sm text-ivory" /></label>
              <button type="button" disabled={busy || !confirmation.trim()} onClick={() => void commitImport()} className="rounded-full bg-champagne px-5 py-3 text-sm font-bold text-ink disabled:opacity-50">{busy ? "در حال ثبت تراکنش…" : "تأیید نهایی و واردسازی"}</button>
            </>}
            <p className="text-[11px] text-mist">انقضای طرح: {new Date(importPlan.expiresAt).toLocaleString("fa-IR")}. پس از انقضا، Preview و طرح باید دوباره اجرا شوند.</p>
          </div>}

          {importPlan?.phase1AlreadyCommitted && importResult?.verification?.status === "not-applicable" && <p className="rounded-lg bg-ink-3 p-3 text-xs leading-6 text-mist">دفتر Phase 1 از قبل برای همین digest ثبت شده است. این مسیر فقط Plan را دوباره محاسبه می‌کند و در صورت واجدشرایط‌بودن، disposition مستقل no-op را ثبت می‌کند؛ Phase 1 دوباره Commit نمی‌شود.</p>}
          {importPlan && importResult?.verification?.status === "not-applicable" && importResult.imported === 0 && !importPlan.noOpEligible && <p role="alert" className="rounded-xl border border-amber-300/30 bg-amber-300/5 p-4 text-sm leading-6 text-amber-100">این Plan برای تأیید no-op واجدشرایط نیست: باید صفر قابل‌درج، صفر skipped و پوشش کامل diagnostics داشته باشد. هیچ وضعیت موفقی ثبت نشد.</p>}
          {importPlan && importResult?.verification?.status === "not-applicable" && importResult.imported === 0 && importPlan.noOpEligible && !importResult.phase1NoopAttestation && <div className="space-y-3 rounded-xl border border-amber-300/30 bg-amber-300/5 p-4">
            <h4 className="font-bold text-ivory">ثبت مستقلِ «بدون درج» برای Phase 2</h4>
            <p className="text-xs leading-6 text-mist">این ثبت، وضعیت verification را تغییر نمی‌دهد: وضعیت Phase 1 همچنان not-applicable است. فقط پس از بررسی طرح صفر-درج، مدیر می‌تواند تعارض‌ها و موارد پشتیبانی‌نشده را صریحاً بپذیرد. هر مورد skipped، نقص در پوشش گزارش یا هر ردیف قابل درج، این مسیر را مسدود می‌کند.</p>
            <label className="flex items-start gap-2 text-sm text-ivory"><input type="checkbox" checked={acceptConflicts} onChange={(event) => setAcceptConflicts(event.target.checked)} disabled={busy} /><span>تعارض‌های شمارش‌شده را می‌پذیرم؛ دادهٔ موجود بازنویسی نمی‌شود.</span></label>
            <label className="flex items-start gap-2 text-sm text-ivory"><input type="checkbox" checked={acceptUnsupported} onChange={(event) => setAcceptUnsupported(event.target.checked)} disabled={busy} /><span>موارد پشتیبانی‌نشده را می‌پذیرم؛ دادهٔ خام یا رسانهٔ بررسی‌نشده وارد نمی‌شود.</span></label>
            <label className="block text-sm text-ivory">عبارت را دقیقاً وارد کنید: <code dir="ltr" className="mx-1 rounded bg-ink px-2 py-1">ATTEST NO-OP {importPlan.backupSha256.slice(0, 12)}</code><input value={attestationConfirmation} onChange={(event) => setAttestationConfirmation(event.target.value)} dir="ltr" autoComplete="off" className="mt-2 w-full rounded-lg border border-white/10 bg-ink-3 p-3 font-mono text-sm text-ivory" /></label>
            <button type="button" disabled={busy || !acceptConflicts || !acceptUnsupported || attestationConfirmation.trim() !== `ATTEST NO-OP ${importPlan.backupSha256.slice(0, 12)}`} onClick={() => void attestNoop()} className="rounded-full border border-amber-200/50 px-5 py-3 text-sm font-bold text-amber-100 disabled:opacity-50">{busy ? "در حال ثبت دفتر ممیزی…" : "ثبت تأیید صریح no-op"}</button>
          </div>}
          {importResult?.phase1NoopAttestation && <p role="status" className="rounded-xl border border-emerald-300/30 bg-emerald-300/5 p-4 text-sm text-emerald-100">تأیید مستقل no-op ثبت شد؛ verification همچنان <strong>not-applicable</strong> است. اعتبار تا {new Date(importResult.phase1NoopAttestation.expiresAt).toLocaleString("fa-IR")}.</p>}

          {importResult && <div role="status" aria-live="polite" className={cn("rounded-xl border p-4 text-sm leading-7", importResult.verification?.status === "verified" ? "border-emerald-300/30 bg-emerald-300/5 text-emerald-100" : "border-amber-300/30 bg-amber-300/5 text-amber-100")}><p className="font-bold">{importResult.verification?.status === "verified" ? "Commit و راستی‌آزمایی پس از ثبت موفق شدند." : importResult.verification?.status === "not-applicable" ? "ردیف قابل‌درجی نبود؛ مهاجرت کامل محسوب نمی‌شود." : "Commit انجام شده، اما راستی‌آزمایی پس از ثبت کامل نشده است؛ مهاجرت را کامل تلقی نکنید."}</p><p>واردشده: {formatNumber(importResult.imported)} · ردشده: {formatNumber(importResult.skipped)} · متعارض: {formatNumber(importResult.conflicting)} · پشتیبانی‌نشده: {formatNumber(importResult.unsupported)}</p><p>بررسی هدف‌های ثبت‌شده: {formatNumber(importResult.verification?.checksPassed)} از {formatNumber(importResult.verification?.checksTotal)}.</p>{Boolean(importResult.verification?.failedCheckGroups.length) && <p className="text-xs">گروه‌های نیازمند بررسی: {importResult.verification?.failedCheckGroups.join("، ")}</p>}<p className="text-xs">«تأییدشده» یعنی تمام گروه‌های لازم برای داده‌های واردشده از پایگاه داده دوباره خوانده و تطبیق داده شده‌اند؛ از جمله پروفایل و اعتبارنامهٔ scrypt مشتری، metadata/visibility رسانه و tupleهای استفاده، رابطه‌های مشتری/رزرو/سابقه و ارجاع‌های Lookbook/CMS/Hero و اجزای تنظیماتِ واقعاً درج‌شده. مقادیر حفظ‌شده به‌عنوان درج جدید شمرده نمی‌شوند. گروه‌های ناموفق فقط با نام فنی امن نمایش داده می‌شوند.</p><p className="text-xs">این وضعیت فقط برای همین فایل با SHA-256 ثبت‌شده معتبر است؛ LocalStorage پاک یا تغییر داده نمی‌شود.</p></div>}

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
            {report.settingsImportabilityAssessment && <div className="rounded-lg bg-ink-3 p-3"><p>تنظیمات: {formatNumber(report.settingsImportabilityAssessment.comparisonConflictFieldCount)} فیلدِ مقایسه‌ای متفاوت است؛ این عدد با تعداد اقلام قابل‌درج مستقل یکی نیست.</p><p>اقلام مستقلِ قابل‌درجِ برآوردشده: {formatNumber(report.settingsImportabilityAssessment.independentlyImportableCount)}؛ اجزا: {Object.entries(report.settingsImportabilityAssessment.components).map(([name, count]) => `${name} ${formatNumber(count)}`).join(" · ")}.</p><p>مقادیر موجود حفظ می‌شوند؛ overwrite پیشنهاد نمی‌شود.</p></div>}
            {fieldNamesFrom(report.entities.settings?.fieldConflicts).length > 0 && <p>تنظیمات سایت: {fieldNamesFrom(report.entities.settings?.fieldConflicts).join("، ")}</p>}
            {fieldNamesFrom(report.entities.cmsContent?.hero).length > 0 && <p>Hero: {fieldNamesFrom(report.entities.cmsContent?.hero).join("، ")}</p>}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-white/10 p-4 text-sm leading-7 text-mist">
              <h4 className="font-bold text-ivory">مشتریان و اعتبارنامه‌ها</h4>
              <p>تعارض‌های هویتی نیازمند بازبینی: {formatNumber(report.customerIdentityConflicts.count)}؛ merge خودکار: خیر.</p>
              <p>رکورد دارای رمز قدیمیِ غیرخالی: {formatNumber(report.passwordMigration.eligibleCredentialRecordCount)}؛ مقدار رمز در پاسخ: خیر.</p>
              <p>{report.passwordMigration.importPolicy}</p>
              <p>تلفن/ایمیل برای تطبیق صرفاً جهت کشف تعارض بررسی شده‌اند؛ مقادیرشان در گزارش نیست.</p>
              {Boolean(report.customerRoleDiagnostics?.length) && <div><p>نقش‌های غیرقابل‌نگاشت (ارجاع بی‌نام):</p>{report.customerRoleDiagnostics?.map((item) => <p key={item.sourceRef} dir="ltr">{item.sourceRef} · {item.reasonCode} · safeMapping: {item.safeMapping}</p>)}<p>فقط مقدار دقیق «customer» یا نبود نقش در مجموعهٔ مشتریان پذیرفته می‌شود؛ «admin» به مشتری تنزل داده نمی‌شود.</p></div>}
            </div>
            <div className="rounded-xl border border-white/10 p-4 text-sm leading-7 text-mist">
              <h4 className="font-bold text-ivory">مسیر رسانه و فایل</h4>
              <p>مسیر نسبی: {formatNumber(report.mediaPathAnalysis.applicationRelative)}؛ فایل محلی پیدا‌شده: {formatNumber(report.mediaPathAnalysis.foundStatic)}؛ گم‌شده/حل‌نشده: {formatNumber(report.mediaPathAnalysis.missingStatic)}.</p>
              <p>URL خارجی (بدون درخواست شبکه): {formatNumber(report.mediaPathAnalysis.external)}؛ data URL: {formatNumber(report.mediaPathAnalysis.dataUrl)}؛ مسیر ناامن: {formatNumber(report.mediaPathAnalysis.unsafe)}.</p>
              <p>بررسی URL به معنی وجود بایت فایل در PostgreSQL نیست؛ هیچ فایل آپلود یا visibilityای تغییر داده نشده.</p>
              {Boolean(report.mediaPathAnalysis.videoAssetDiagnostics?.length) && <div><p>تشخیص امن ارجاع ویدیو (بدون URL، نام فایل یا ID):</p>{report.mediaPathAnalysis.videoAssetDiagnostics?.map((item) => <p key={`${item.sourceRef}-${item.field}`} dir="ltr">{item.collection} / {item.sourceRef} / {item.field}: {item.reasonCode}</p>)}</div>}
              {Boolean(report.mediaPathAnalysis.mediaPolicyDiagnostics?.length) && <div><p>visibility صریح رسانه موجود نیست؛ رابطه به‌تنهایی برای اثبات ever-public یا never-public کافی نیست، پس policy حدس زده یا تغییر داده نمی‌شود.</p>{report.mediaPathAnalysis.mediaPolicyDiagnostics?.map((item) => <p key={item.sourceRef} dir="ltr">{item.sourceRef}: {item.reasonCode}{item.relationEvidence.length ? ` (${item.relationEvidence.join("+")})` : ""}</p>)}</div>}
            </div>
          </div>

          <div className="rounded-xl border border-white/10 p-4 text-sm leading-7 text-mist">
            <h4 className="font-bold text-ivory">مراجع و فیلدهای نیازمند بررسی</h4>
            <p>کلیدهای پشتیبانی‌شدهٔ غایب از فایل: {formatNumber(report.auxiliarySourceCounts.missingSupportedKeys)}؛ در منبع خالی هیچ حذف یا جایگزینی پیشنهاد نمی‌شود.</p>
            <p>مراجع نامعتبر/وابستگی‌های حل‌نشده: {formatNumber(report.references?.invalidReferenceCount ?? 0)}؛ کلیدهای LocalStorage حل‌نشده در فایل: {formatNumber(report.unknownLocalStorageKeyCount)}.</p>
            <p>فیلدهای ناشناخته: {formatNumber(Object.values(report.unknownFields).reduce((sum, fields) => sum + fields.length, 0))}؛ رکورد/مجموعه‌های هنوز غیرقابل‌نگاشت امن: {formatNumber(report.recordsCannotYetBeSafelyMapped.length)}.</p>
            {Object.entries(report.unknownFields).length > 0 && <ul className="mt-2 list-inside list-disc">{Object.entries(report.unknownFields).map(([entity, fields]) => <li key={entity}>{ENTITY_LABELS[entity] ?? entity}: {fields.join("، ")}</li>)}</ul>}
            {report.recordsCannotYetBeSafelyMapped.length > 0 && <p className="mt-2">نیازمند بررسی: {report.recordsCannotYetBeSafelyMapped.map((key) => REVIEW_LABELS[key] ?? ENTITY_LABELS[key] ?? "نگاشت نامشخص").join("، ")}.</p>}
            {Boolean(report.mappingDiagnostics?.length) && <div className="mt-2"><p>نگاشتِ حل‌نشده (مجموعه و ارجاع بی‌نام، بدون شناسه یا مقدار رکورد):</p>{report.mappingDiagnostics?.map((item) => <p key={`${item.collection}-${item.sourceRef}`} dir="ltr">{ENTITY_LABELS[item.collection] ?? item.collection} · {item.sourceRef} · {item.reasonCode}</p>)}</div>}
          </div>

          <p className="text-xs leading-6 text-mist">Preview به‌تنهایی هیچ تغییری نمی‌دهد. plan برای دسته‌بندی، خدمت قدیمی مستقل، مشتری بدون اعتبارنامه، متخصص و زمان‌بندی، رزرو، سابقه، Lookbook، رسانهٔ دارای بایت، CMS، تنظیمات، اعلان و audit نگاشت جدا دارد؛ هر ردیف فاقد رابطه یا فایل قابل‌تأیید در شمارندهٔ رد/تعارض/پشتیبانی‌نشده می‌ماند.</p>
        </div>
      )}
    </section>
  );
}
