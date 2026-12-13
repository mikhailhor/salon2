import { useState } from "react";
import { JalaliCalendar } from "@/components/ui/JalaliCalendar";
import { isoToJalaliString } from "@/lib/jalali";
import { cn } from "@/utils/cn";

interface Props {
  value: string | null;
  onChange: (isoDate: string) => void;
  placeholder?: string;
  className?: string;
  disabledDates?: Set<string>;
  holidays?: Set<string>;
  allowPast?: boolean;
  allowFridays?: boolean;
  clearable?: boolean;
}

/** Shared compact Jalali date selector. Its value and callback remain ISO dates for APIs. */
export function JalaliDatePicker({
  value,
  onChange,
  placeholder = "انتخاب تاریخ",
  className,
  disabledDates,
  holidays,
  allowPast = false,
  allowFridays = false,
  clearable = false,
}: Props) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative inline-flex max-w-full">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className={cn("inline-flex max-w-full items-center gap-2 text-right", className)}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.7">
          <rect x="3.5" y="5" width="17" height="16" rx="2" />
          <path d="M7.5 3v4M16.5 3v4M4 9h16" />
        </svg>
        <span className="truncate">{value ? isoToJalaliString(value) : placeholder}</span>
      </button>
      {clearable && value && (
        <button type="button" aria-label="پاک کردن تاریخ" onClick={() => onChange("")} className="mr-1 rounded-full px-1 text-mist hover:text-ivory">×</button>
      )}
      {open && (
        <div role="dialog" aria-label="انتخاب تاریخ شمسی" className="absolute right-0 top-full z-40 mt-2 w-[min(23rem,calc(100vw-2rem))] shadow-2xl">
          <JalaliCalendar
            value={value}
            onChange={(isoDate) => { onChange(isoDate); setOpen(false); }}
            disabledDates={disabledDates}
            holidays={holidays}
            allowPast={allowPast}
            allowFridays={allowFridays}
          />
        </div>
      )}
    </div>
  );
}
