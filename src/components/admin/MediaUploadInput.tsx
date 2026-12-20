import { useState } from "react";
import { useData } from "@/context/DataContext";

type Props = { value?: string; placeholder: string; kind: "image" | "video"; mediaId?: string | null; onChange: (value: string, mediaId: string | null) => void };

export default function MediaUploadInput({ value = "", placeholder, kind, mediaId, onChange }: Props) {
  const { addMedia } = useData();
  const [uploading, setUploading] = useState(false);
  const accept = kind === "video" ? "video/mp4,video/webm,video/quicktime" : "image/jpeg,image/png,image/webp,image/avif,image/heic";
  const upload = (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith(`${kind}/`) || !accept.split(",").includes(file.type)) { alert(kind === "video" ? "فرمت‌های مجاز ویدیو: MP4، WebM یا MOV" : "فرمت‌های مجاز تصویر: JPG، PNG، WebP، AVIF یا HEIC"); return; }
    setUploading(true);
    const reader = new FileReader();
    reader.onerror = () => { setUploading(false); alert("خواندن فایل ناموفق بود."); };
    reader.onload = async () => {
      try {
        const result = await addMedia({ url: String(reader.result), filename: file.name, altText: file.name, mimeType: file.type.toLowerCase(), isPublic: true, usedIn: [] });
        if (result) onChange(result.url, result.id);
      } finally { setUploading(false); }
    };
    reader.readAsDataURL(file);
  };
  return <div className="flex min-w-0 items-center gap-2">
    <input value={value} onChange={(event) => onChange(event.target.value, null)} placeholder={placeholder} className="min-w-0 flex-1 rounded bg-ink-3 p-2 text-sm text-ivory" />
    <label className="shrink-0 cursor-pointer rounded border border-white/10 px-3 py-2 text-xs text-champagne">{uploading ? "در حال بارگذاری…" : "بارگذاری"}<input type="file" accept={accept} disabled={uploading} onChange={(event) => { upload(event.target.files?.[0]); event.currentTarget.value = ""; }} className="sr-only" /></label>
    {kind === "image" && value && <img src={value} alt="پیش‌نمایش" className="h-10 w-10 rounded object-cover" />}
    {kind === "video" && value && <span className="text-[10px] text-mist">{mediaId ? "ویدیو آپلود شد" : "ویدیو انتخاب شد"}</span>}
  </div>;
}
