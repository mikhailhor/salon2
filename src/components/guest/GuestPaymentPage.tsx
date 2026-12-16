import { useEffect, useState } from "react";
import { GUEST_DEPOSIT_ELIGIBLE_BOOKING_STATUSES, guestCanUploadReceipt } from "@/lib/guestPaymentRules";

const MAX_RECEIPT_BYTES = 8 * 1024 * 1024;
const RECEIPT_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const PAYMENT_UNAVAILABLE_MESSAGES: Record<string, string> = {
  cancelled: "این رزرو لغو شده است؛ ارسال رسید یا پرداخت بیعانه برای آن امکان‌پذیر نیست.",
  rejected: "این رزرو رد شده است؛ پرداخت بیعانه برای آن امکان‌پذیر نیست.",
  completed: "این رزرو تکمیل شده است؛ پرداخت بیعانه دیگر امکان‌پذیر نیست.",
  no_show: "این رزرو به‌عنوان عدم مراجعه ثبت شده است؛ پرداخت بیعانه امکان‌پذیر نیست.",
};
type GuestPaymentData = {
  card: { accountName: string; bankName: string; cardNumber: string } | null;
  booking: { id: string; jalaliDate: string; timeSlot: string; status: string; paymentStatus: string; depositAmountToman: number };
  attempts: Array<{ id: string; status: string; submittedAt: string; reviewReason?: string | null; receiptMimeType: string; receiptByteSize: number }>;
  expiresAt: string;
};

function toman(value: number) { return `${new Intl.NumberFormat("fa-IR").format(value)} تومان`; }
function bookingStatusLabel(status: string) { return ({ pending: "در انتظار تأیید", awaiting_payment: "در انتظار بیعانه", confirmed: "تأییدشده", completed: "تکمیل‌شده", cancelled: "لغوشده", rejected: "ردشده", no_show: "عدم مراجعه" } as Record<string, string>)[status] || "نامشخص"; }
function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return btoa(binary);
}

export default function GuestPaymentPage({ token, onClose }: { token: string | null; onClose: () => void }) {
  const [data, setData] = useState<GuestPaymentData | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [receiptUrl, setReceiptUrl] = useState("");

  const authHeaders = (): Record<string, string> => token ? { Authorization: `Bearer ${token}` } : {};
  const load = async () => {
    if (!token) { setError("لینک پرداخت معتبر نیست یا منقضی شده است."); return; }
    try {
      const response = await fetch("/api/guest/payment", { headers: authHeaders(), cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" });
      const result = await response.json();
      if (!response.ok) throw new Error(result?.error?.message || "دریافت اطلاعات پرداخت انجام نشد.");
      setData(result.data);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "لینک پرداخت معتبر نیست یا منقضی شده است.");
    }
  };
  useEffect(() => { void load(); }, [token]);
  useEffect(() => () => { if (receiptUrl) URL.revokeObjectURL(receiptUrl); }, [receiptUrl]);

  const submit = async (file?: File) => {
    if (!token || !file || busy) return;
    if (!RECEIPT_TYPES.has(file.type) || file.size > MAX_RECEIPT_BYTES) {
      setError("فقط تصویر JPEG، PNG یا WebP تا حداکثر ۸ مگابایت پذیرفته می‌شود."); return;
    }
    setBusy(true); setError("");
    try {
      const contentBase64 = bytesToBase64(new Uint8Array(await file.arrayBuffer()));
      const response = await fetch("/api/guest/payment-submissions", {
        method: "POST", headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ mimeType: file.type, contentBase64 }), cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer",
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result?.error?.message || "ثبت رسید انجام نشد.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "ثبت رسید انجام نشد.");
    } finally { setBusy(false); }
  };

  const showReceipt = async (id: string) => {
    if (!token) return;
    setError("");
    try {
      const response = await fetch(`/api/guest/payment-submissions/${encodeURIComponent(id)}/receipt`, { headers: authHeaders(), cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" });
      if (!response.ok) throw new Error("مشاهده رسید ممکن نیست؛ دسترسی معتبر را بررسی کنید.");
      const nextUrl = URL.createObjectURL(await response.blob());
      setReceiptUrl((previous) => { if (previous) URL.revokeObjectURL(previous); return nextUrl; });
    } catch (reason) { setError(reason instanceof Error ? reason.message : "دریافت رسید انجام نشد."); }
  };
  const uploadUnavailableMessage = data
    ? !GUEST_DEPOSIT_ELIGIBLE_BOOKING_STATUSES.includes(data.booking.status as (typeof GUEST_DEPOSIT_ELIGIBLE_BOOKING_STATUSES)[number])
      ? PAYMENT_UNAVAILABLE_MESSAGES[data.booking.status] || "وضعیت این رزرو برای پرداخت بیعانه مجاز نیست."
      : data.booking.paymentStatus !== "unpaid"
        ? "وضعیت پرداخت این رزرو تغییر کرده است؛ ارسال رسید جدید امکان‌پذیر نیست."
        : data.attempts.some((attempt) => attempt.status === "pending")
          ? "رسید شما در انتظار بررسی مدیر است؛ تا پایان بررسی رسید دیگری ارسال نکنید."
          : !data.card
            ? "روش پرداخت کارت‌به‌کارت فعال نیست؛ در حال حاضر نمی‌توان رسید فرستاد."
            : "" : "";

  return <main dir="rtl" className="min-h-screen bg-ink px-4 py-10 text-ivory sm:px-8">
    <div className="mx-auto max-w-2xl rounded-2xl border border-white/10 bg-ink-2 p-5 shadow-2xl sm:p-8">
      <button type="button" onClick={onClose} className="mb-6 rounded-full border border-white/15 px-4 py-2 text-sm text-mist">بازگشت به سایت</button>
      <h1 className="font-serif text-2xl font-bold text-champagne">پرداخت بیعانه رزرو مهمان</h1>
      {error && <p role="alert" className="mt-5 rounded-xl border border-red-300/30 bg-red-300/10 p-3 text-sm leading-6 text-red-100">{error}</p>}
      {data && <>
        <section className="mt-6 rounded-xl border border-white/10 bg-ink p-4">
          <h2 className="font-bold">اطلاعات رزرو</h2>
          <p className="mt-2 text-sm leading-7 text-ivory-2">تاریخ {data.booking.jalaliDate} · ساعت {data.booking.timeSlot}</p>
          <p className="text-sm">بیعانه محاسبه‌شده: <strong className="text-champagne">{toman(data.booking.depositAmountToman)}</strong></p>
          <p className="mt-1 text-xs text-mist">وضعیت رزرو: {bookingStatusLabel(data.booking.status)} · وضعیت پرداخت: {data.booking.paymentStatus === "unpaid" ? "پرداخت‌نشده" : "پرداخت‌شده"} · اعتبار لینک تا {new Date(data.expiresAt).toLocaleDateString("fa-IR")}</p>
        </section>
        <section className="mt-4 rounded-xl border border-champagne/20 bg-champagne/5 p-4">
          <h2 className="font-bold">کارت مقصد</h2>
          {data.card ? <div className="mt-2 space-y-1 text-sm"><p>{data.card.accountName} · {data.card.bankName}</p><p dir="ltr" className="text-lg tracking-widest text-champagne">{data.card.cardNumber.replace(/(.{4})/g, "$1 ").trim()}</p></div> : <p className="mt-2 text-sm text-mist">روش پرداخت کارت‌به‌کارت در حال حاضر فعال نیست.</p>}
        </section>
        {guestCanUploadReceipt({ bookingStatus: data.booking.status, paymentStatus: data.booking.paymentStatus, cardAvailable: Boolean(data.card), hasPendingReceipt: data.attempts.some((attempt) => attempt.status === "pending") }) && <label className="mt-5 flex cursor-pointer flex-col items-center rounded-xl border border-dashed border-white/20 p-5 text-center hover:border-champagne/50">
          <span className="font-bold">ارسال تصویر رسید</span><span className="mt-1 text-xs text-mist">JPEG، PNG یا WebP · حداکثر ۸ مگابایت</span>
          <input className="mt-4 block max-w-full text-sm" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(event) => { void submit(event.target.files?.[0]); event.currentTarget.value = ""; }} />
          {busy && <span className="mt-2 text-sm text-champagne">در حال ثبت امن رسید…</span>}
        </label>}
        {uploadUnavailableMessage && <p role="status" className="mt-4 rounded-lg bg-amber-300/10 p-3 text-sm leading-6 text-amber-100">{uploadUnavailableMessage}</p>}
        <section className="mt-6">
          <h2 className="font-bold">سوابق رسید</h2>
          {data.attempts.length === 0 ? <p className="mt-2 text-sm text-mist">هنوز رسیدی ارسال نشده است.</p> : <div className="mt-2 space-y-2">{data.attempts.map((attempt) => <article key={attempt.id} className="rounded-lg bg-ink p-3 text-sm">
            <div className="flex flex-wrap justify-between gap-2"><span>{new Date(attempt.submittedAt).toLocaleString("fa-IR")}</span><strong className="text-champagne">{attempt.status === "pending" ? "در انتظار بررسی" : attempt.status === "approved" ? "تأییدشده" : "ردشده"}</strong></div>
            {attempt.reviewReason && <p className="mt-1 text-xs text-mist">{attempt.reviewReason}</p>}
            <button type="button" className="mt-2 text-xs text-champagne underline" onClick={() => void showReceipt(attempt.id)}>مشاهده رسید خصوصی</button>
          </article>)}</div>}
        </section>
        {receiptUrl && <div className="mt-5 rounded-xl border border-white/10 bg-ink p-3"><div className="flex justify-between"><strong>رسید خصوصی</strong><button type="button" onClick={() => setReceiptUrl((previous) => { if (previous) URL.revokeObjectURL(previous); return ""; })}>بستن</button></div><img src={receiptUrl} alt="رسید پرداخت خصوصی" className="mx-auto mt-3 max-h-[60vh] max-w-full rounded-lg object-contain" /></div>}
      </>}
    </div>
  </main>;
}
