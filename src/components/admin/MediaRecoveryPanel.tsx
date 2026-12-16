import { useEffect, useState } from "react";
import { adminAuthRequest } from "@/lib/adminAuthApi";

type RecoveryPlan = {
  sourceBackupSha256: string;
  confirmationPhrase: string;
  expiresAt: string | null;
  planToken: string | null;
  eligibleLookbookVideoCount: number;
  outcomeCounts?: Record<string, number>;
  manualReviews?: Array<{ sourceRef: string; reasonCode: string }>;
  quarantineRecordCount: number;
  totalPlanBytes: number;
  aggregateLimitBytes: number;
  aggregateWithinLimit: boolean;
  canCommit: boolean;
  noRecoveryItems?: boolean;
  blockedReason: string | null;
  alreadyCommitted?: boolean;
  recoveryStatus?: string;
  recoveryResult?: { recoveryOutcome?: string; manualReviewCount?: number; verification?: { status: string; checksPassed: number; checksTotal: number; failedCheckGroups: string[] } } | null;
  noRawUrlsReturned: boolean;
  items: Array<{ sourceRef: string; kind: string; action?: string; status: string; filename?: string; mimeType?: string | null; bytesAvailable: boolean; sourceBytesAvailable?: boolean; byteSize: number | null; sha256: string | null; usedInCount?: number; reasonCode?: string | null; visibilityStatus?: string }>;
};
type QuarantineList = { data: Array<{ id: string; sourceRef: string; filename: string; mimeType: string | null; byteSize: number | null; sha256: string | null; visibilityStatus: string; bytesStatus: string; bytesSaved: boolean }>; total: number };
const mib = (bytes: number | null) => bytes == null ? "نامشخص" : `${(bytes / 1024 / 1024).toFixed(2)} MiB (${bytes.toLocaleString("en-US")} بایت)`;
const digestShort = (value: string | null) => value ? `${value.slice(0, 16)}…` : "ندارد";

export default function MediaRecoveryPanel() {
  const [backup, setBackup] = useState<Record<string, unknown> | null>(null);
  const [backupName, setBackupName] = useState("");
  const [plan, setPlan] = useState<RecoveryPlan | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [acknowledgeManualReview, setAcknowledgeManualReview] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [quarantine, setQuarantine] = useState<QuarantineList | null>(null);

  const loadQuarantine = async () => {
    try { setQuarantine(await adminAuthRequest<QuarantineList>("/api/admin/quarantined-media?page=1&pageSize=100")); }
    catch { setQuarantine(null); }
  };
  useEffect(() => { void loadQuarantine(); }, []);

  const selectBackup = async (file?: File) => {
    setPlan(null); setConfirmation(""); setAcknowledgeManualReview(false); setMessage(""); setBackup(null);
    if (!file) return;
    if (file.size > 55 * 1024 * 1024) { setMessage("فایل پشتیبان از حد بررسی این مرحله بزرگ‌تر است."); return; }
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
      setBackup(parsed as Record<string, unknown>); setBackupName(file.name); setMessage("فایل فقط در مرورگر خوانده شد؛ هنوز هیچ داده‌ای تغییر نکرده است.");
    } catch { setMessage("فایل JSON پشتیبان معتبر نیست."); }
  };

  const createPlan = async () => {
    if (!backup) return;
    setBusy(true); setMessage(""); setPlan(null); setAcknowledgeManualReview(false);
    try {
      const result = await adminAuthRequest<RecoveryPlan>("/api/admin/media-recovery/plan", { method: "POST", body: JSON.stringify({ backup }) });
      setPlan(result);
      setMessage(result.alreadyCommitted
        ? result.recoveryResult?.recoveryOutcome === "partial-manual-review" ? `این بازیابی جزئی و تأیید شده است؛ ${result.recoveryResult.manualReviewCount ?? 0} مورد بررسی دستی دست‌نخورده ماند.` : result.recoveryStatus === "verified" ? "این بازیابی قبلاً ثبت و تأیید شده است؛ هیچ رکورد یا فایلی دوباره ساخته نمی‌شود." : "داده‌های بازیابی قبلاً ثبت شده‌اند و تأیید نهایی pending است؛ می‌توانید فقط بررسی بایت‌ها و مراجع را دوباره اجرا کنید."
        : result.canCommit ? "برنامه آماده است؛ هنوز هیچ نوشتنی انجام نشده است." : result.noRecoveryItems ? "برای این نسخه پشتیبان مورد واجد شرایط Phase 2 وجود ندارد؛ چیزی ثبت نمی‌شود و این وضعیت به‌معنای تکمیل مهاجرت نیست." : result.blockedReason === "aggregate-128-mib-budget-exceeded" ? "برنامهٔ بررسی ساخته شد، اما مجموع بایت‌های قابل ذخیره از سقف مجاز فراتر می‌رود." : "این برنامه قابل ثبت نیست؛ وضعیت و علت مسدودشدن را بررسی کنید.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "ساخت برنامه انجام نشد."); }
    finally { setBusy(false); }
  };

  const commit = async () => {
    if (!backup || !plan?.planToken || !plan.canCommit) return;
    setBusy(true); setMessage("");
    try {
      const result = await adminAuthRequest<{ verification: { status: string; checksPassed: number; checksTotal: number; failedCheckGroups: string[] }; bytesStored: number; manualReviewCount?: number; recoveryOutcome?: string; alreadyCommitted?: boolean }>("/api/admin/media-recovery/commit", {
        method: "POST", body: JSON.stringify({ backup, planToken: plan.planToken, confirmation, acknowledgeManualReview }),
      });
      setMessage(`${result.recoveryOutcome === "partial-manual-review" ? "ثبت جزئی انجام شد؛ موارد نیازمند بررسی دستی دست‌نخورده ماندند." : result.alreadyCommitted ? "رکوردهای بازیابی از قبل ثبت بودند؛ فقط بررسی مجدد انجام شد." : "مرحلهٔ بازیابی ثبت شد."} موارد کنارگذاشته‌شده: ${result.manualReviewCount ?? 0}. بررسی: ${result.verification.checksPassed}/${result.verification.checksTotal}، وضعیت ${result.verification.status}، بایت ذخیره‌شده ${result.bytesStored.toLocaleString("en-US")}.${result.verification.failedCheckGroups.length ? ` گروه‌های ناموفق: ${result.verification.failedCheckGroups.join(", ")}` : ""}`);
      setPlan(null); setConfirmation(""); await loadQuarantine();
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "ثبت بازیابی انجام نشد.";
      if (errorMessage.startsWith("A new item requires manual review after planning.")) {
        setPlan(null); setConfirmation(""); setAcknowledgeManualReview(false);
        setMessage("پس از Plan تعارض تازه‌ای پیدا شد. همهٔ تغییرات این Commit rollback و objectهای موقت پاک شدند؛ لطفاً Plan تازه بسازید، مورد جدید را بازبینی کنید و سپس صریحاً تأیید کنید.");
      } else setMessage(errorMessage);
    }
    finally { setBusy(false); }
  };

  return <section className="rounded-xl border border-champagne/20 bg-ink-2 p-4" dir="rtl">
    <h3 className="text-base font-bold text-ivory">حفظ رسانهٔ مهاجرت — Phase 2</h3>
    <p className="mt-1 text-xs leading-6 text-mist">این مسیر مستقل از Import قبلی است. ابتدا برنامهٔ فقط‌خواندنی می‌سازد؛ هیچ URL خارجی دریافت نمی‌شود و عبارت‌های خام یا شناسه‌های مشتری در گزارش برنامه نمایش داده نمی‌شوند.</p>
    <div className="mt-3 flex flex-wrap items-center gap-3">
      <label className="rounded border border-white/10 px-3 py-2 text-xs text-ivory">انتخاب نسخه پشتیبان<input className="mr-2 max-w-52 text-xs" type="file" accept="application/json,.json" onChange={(event) => void selectBackup(event.target.files?.[0])} /></label>
      {backup && <span className="text-xs text-mist">{backupName} · فقط خواندنی تا زمان تأیید</span>}
      <button disabled={!backup || busy} onClick={() => void createPlan()} className="rounded-full bg-champagne px-4 py-2 text-xs font-bold text-ink disabled:opacity-50">{busy ? "در حال بررسی…" : "ساخت برنامهٔ بررسی"}</button>
    </div>
    {message && <p className="mt-3 rounded bg-white/5 p-3 text-xs leading-6 text-champagne">{message}</p>}
    {plan && <div className="mt-4 space-y-3 rounded-lg border border-white/10 p-3">
      <div className="grid gap-2 text-xs text-mist sm:grid-cols-2">
        <p>Digest پشتیبان: <code dir="ltr">{digestShort(plan.sourceBackupSha256)}</code></p>
        <p>ویدیوهای لُک‌بوک: {plan.eligibleLookbookVideoCount} · موارد قرنطینه: {plan.quarantineRecordCount}</p>
        <p className="sm:col-span-2">نتیجه‌ها: ساخت تازه {plan.outcomeCounts?.["create-new"] ?? 0} · اتصال امن {plan.outcomeCounts?.["safe-attach-existing"] ?? 0} · از قبل متصل {plan.outcomeCounts?.["already-attached"] ?? 0} · بررسی دستی {plan.outcomeCounts?.["manual-review"] ?? 0}</p>
        <p>مجموع برنامه: {mib(plan.totalPlanBytes)} / حد ثابت {mib(plan.aggregateLimitBytes)}</p>
        <p>انقضای token: {plan.expiresAt ? new Date(plan.expiresAt).toLocaleString("fa-IR") : "—"}</p>
      </div>
      {plan.blockedReason && <p className="rounded bg-amber-950/40 p-2 text-xs text-amber-200">محدودیت: {plan.blockedReason}</p>}
      <div className="overflow-x-auto"><table className="w-full text-right text-xs"><thead><tr className="text-mist"><th className="p-2">مورد بی‌نام</th><th className="p-2">نوع / وضعیت</th><th className="p-2">نام امن / MIME</th><th className="p-2">اندازهٔ منبع</th><th className="p-2">SHA-256</th></tr></thead><tbody>{plan.items.map((item) => <tr key={`${item.kind}-${item.sourceRef}`} className="border-t border-white/5 text-ivory"><td className="p-2">{item.sourceRef}</td><td className="p-2">{item.kind === "lookbook-video" ? "ویدیوی لُک‌بوک" : "نیازمند بررسی دسترسی"} · {item.action ?? item.status}{item.reasonCode ? ` · ${item.reasonCode}` : ""}</td><td className="p-2" dir="ltr">{item.filename ?? "—"}{item.mimeType ? ` · ${item.mimeType}` : ""}</td><td className="p-2">{item.bytesAvailable ? `ذخیره و تأیید: ${mib(item.byteSize)}` : item.sourceBytesAvailable ? `بایت منبع موجود؛ ذخیره نشده: ${mib(item.byteSize)}` : "بایت در دسترس نیست"}</td><td className="p-2" dir="ltr">{digestShort(item.sha256)}</td></tr>)}</tbody></table></div>
      {!!plan.outcomeCounts?.["manual-review"] && <label className="flex items-start gap-2 rounded border border-amber-300/30 bg-amber-950/30 p-3 text-xs leading-5 text-amber-100"><input type="checkbox" checked={acknowledgeManualReview} onChange={(event) => setAcknowledgeManualReview(event.target.checked)} className="mt-1" /><span>تأیید می‌کنم {plan.outcomeCounts["manual-review"]} مورد نیازمند بررسی دستی از این ثبت کنار گذاشته می‌شوند و بدون تغییر می‌مانند؛ نتیجهٔ بازیابی کامل همهٔ ویدیوها نخواهد بود.</span></label>}
      {plan.canCommit && <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
        <label className="text-xs text-mist">برای تأیید دقیقاً وارد کنید: <code dir="ltr" className="text-champagne">{plan.confirmationPhrase}</code><input value={confirmation} onChange={(event) => setConfirmation(event.target.value)} className="mt-1 w-full rounded bg-ink-3 p-2 text-sm text-ivory" /></label>
        <button disabled={busy || confirmation !== plan.confirmationPhrase || Boolean(plan.outcomeCounts?.["manual-review"] && !acknowledgeManualReview)} onClick={() => void commit()} className="self-end rounded-full border border-champagne px-4 py-2 text-xs font-bold text-champagne disabled:opacity-50">{busy ? "در حال ثبت…" : "تأیید و ثبت Phase 2"}</button>
      </div>}
    </div>}
    <div className="mt-5 border-t border-white/10 pt-4">
      <h4 className="text-sm font-bold text-ivory">رسانه‌های «نیازمند بررسی دسترسی»</h4>
      <p className="mt-1 text-xs text-mist">موارد این فهرست عمومی نیستند و هیچ پیوند مصرف عمومی ندارند. بازیابی بایت فقط برای مدیر واردشده فعال است.</p>
      {quarantine?.data.length ? <div className="mt-2 grid gap-2 md:grid-cols-2">{quarantine.data.map((item) => <article key={item.id} className="rounded-lg border border-white/10 p-3 text-xs text-mist"><p className="font-bold text-ivory">{item.sourceRef} · {item.filename}</p><p className="mt-1">وضعیت دسترسی: نامشخص · ذخیرهٔ بایت: {item.bytesSaved ? "کامل و تأییدشده" : item.bytesStatus === "overLimit" ? "موجود اما بالاتر از سقف؛ ذخیره نشده" : "بایت در دسترس نیست"}</p><p dir="ltr" className="mt-1">{item.mimeType ?? "MIME تأییدنشده"} · {mib(item.byteSize)} · SHA {digestShort(item.sha256)}</p>{item.bytesSaved && <a className="mt-2 inline-block text-champagne underline" href={`/api/admin/quarantined-media/${encodeURIComponent(item.id)}/content`} download={item.filename}>دریافت بایت اصلی (مدیر)</a>}</article>)}</div> : <p className="mt-2 text-xs text-mist">{quarantine ? "مورد قرنطینه‌ای ثبت نشده است." : "فهرست مدیر در دسترس نیست."}</p>}
    </div>
  </section>;
}
