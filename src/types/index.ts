export type Currency = "TOMAN";

/**
 * دسته‌بندی — واحد اصلی سایت. هر دسته (یا زیردسته‌ی آن) خودش قابل رزرو است:
 * «خدمت» مقوله‌ی جداگانه‌ای نیست؛ اگر دسته زیردسته داشته باشد، زیردسته‌ها
 * قابل رزرو هستند و در غیر این صورت خود دسته.
 */
export interface ServiceCategory {
  id: string;
  slug: string;
  nameFa: string;
  nameEn: string;
  descriptionFa: string;
  descriptionEn: string;
  /** کاور — فقط برای دسته‌های اصلی؛ زیردسته‌ها کاور ندارند */
  image?: string;
  icon?: string;
  parentId: string | null;
  order: number;
  isActive: boolean;
  color?: string;
  // ---- اطلاعات رزرو (روی واحدهای قابل رزرو: دسته‌ی بدون زیردسته یا زیردسته) ----
  /** قیمت پایه به تومان */
  price?: number;
  /** حداکثر قیمت (بازه‌ای) */
  priceMax?: number | null;
  /** مدت به دقیقه */
  durationMinutes?: number;
  depositEnabled?: boolean;
  depositType?: "fixed" | "percent";
  depositValue?: number;
}

export type BookingStatus =
  | "pending"
  | "awaiting_payment"
  | "confirmed"
  | "completed"
  | "cancelled"
  | "rejected"
  | "no_show";

export interface Booking {
  id: string;
  customerId: string; // legacy relation; not the customer account owner
  customerProfileId?: string; // independently linked account owner
  categoryId: string;
  subCategoryId?: string | null;
  specialistId: string;
  serviceId?: string;
  durationMinutes?: number;
  date: string; // ISO gregorian YYYY-MM-DD
  jalaliDate: string; // YYYY/MM/DD
  timeSlot: string; // "09:00"
  status: BookingStatus;
  totalPrice: number;
  depositAmount: number;
  remainingAmount: number;
  paymentStatus: "unpaid" | "deposit_paid" | "paid" | "refunded";
  notes?: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Specialist {
  id: string;
  name: string;
  nameEn?: string;
  role: string;
  bio: string;
  image: string;
  categoryIds: string[];
  phone?: string;
  isActive: boolean;
  workingHours: WorkingHour[];
  capacityPerSlot: number;
  daysOff?: string[]; // ISO dates
}

export interface WorkingHour {
  dayOfWeek: number; // 0 = شنبه (Saturday) in Persian week, 6 = Friday
  // We use 0-6 where 0=Sat, 1=Sun, 2=Mon, 3=Tue, 4=Wed, 5=Thu, 6=Fri
  isWorking: boolean;
  start: string;
  end: string;
  breaks?: { start: string; end: string }[];
}

export interface Customer {
  id: string;
  name: string;
  familyName?: string;
  fullName: string;
  phone: string;
  email?: string;
  password?: string; // plain for demo - in real app hashed
  avatar?: string;
  createdAt: string;
  notes?: string;
  role: "customer" | "admin";
}

export interface BeautyHistory {
  id: string;
  customerId: string;
  bookingId?: string;
  categoryId: string;
  date: string; // ISO
  jalaliDate: string;
  specialistId: string;
  specialistName: string;
  serviceName: string;
  beforeImage?: string;
  beforeMediaId?: string | null;
  afterImage?: string;
  afterMediaId?: string | null;
  description?: string;
  pricePaid: number;
  status: "completed" | "in_progress";
}

export type LookbookMediaType = "single" | "beforeAfter" | "video";

export interface LookbookItem {
  id: string;
  titleFa: string;
  titleEn?: string;
  description?: string;
  categoryId: string;
  subCategoryId?: string | null;
  mediaType: LookbookMediaType;
  // single
  image?: string;
  imageMediaId?: string | null;
  // beforeAfter
  beforeImage?: string;
  beforeMediaId?: string | null;
  afterImage?: string;
  afterMediaId?: string | null;
  // video
  videoUrl?: string;
  videoMediaId?: string | null;
  videoThumbnail?: string;
  thumbnailMediaId?: string | null;
  // legacy compat - keep optional for migration
  featured: boolean;
  isActive: boolean;
  order: number;
  createdAt: string;
}

export interface MediaItem {
  id: string;
  url: string;
  filename: string;
  altText: string;
  mimeType: string;
  sizeLabel?: string;
  isPublic?: boolean;
  uploadedAt: string;
  usedIn: string[];
}

export interface SiteSection {
  id: string;
  key: string;
  titleFa: string;
  titleEn?: string;
  subtitle?: string;
  description?: string;
  image?: string;
  imageMediaId?: string | null;
  video?: string;
  videoMediaId?: string | null;
  buttonText?: string;
  buttonLink?: string;
  order: number;
  isActive: boolean;
  mode: "both" | "cinematic" | "standard";
  bgColor?: string;
}

export interface SiteSettings {
  brandName: string;
  brandShort: string;
  tagline: string;
  statement: string;
  city: string;
  location: string;
  locationShort: string;
  phones: { label: string; value: string; tel: string; wa?: string }[];
  whatsapp: string;
  whatsappDisplay: string;
  mapsQuery: string;
  socialLinks: { platform: string; url: string; icon: string }[];
  currency: Currency;
  depositGlobalEnabled: boolean;
  depositGlobalType: "fixed" | "percent";
  depositGlobalValue: number;
  workingHoursNote?: string;
  holidays: string[]; // ISO dates
  seoTitle?: string;
  seoDescription?: string;
}

export interface CmsContent {
  sections: SiteSection[];
  settings: SiteSettings;
  hero: {
    titleFa: string;
    titleEn?: string;
    subtitle: string;
    description: string;
    image: string;
    video: string;
    ctaPrimary: string;
    ctaSecondary: string;
  };
}

export interface NotificationItem {
  id: string;
  customerId: string;
  title: string;
  message: string;
  read: boolean;
  createdAt: string;
  type: "booking" | "system" | "promotion";
}

export interface AuditLog {
  id: string;
  action: string;
  entity: string;
  entityId: string;
  userId?: string;
  detail?: string;
  timestamp: string;
}
