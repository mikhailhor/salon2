import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type {
  AuditLog,
  BeautyHistory,
  Booking,
  Customer,
  LookbookItem,
  MediaItem,
  NotificationItem,
  ServiceCategory,
  SiteSection,
  SiteSettings,
  Specialist,
} from "@/types";
import { uid } from "@/lib/storage";
import { fetchBookingCatalog } from "@/lib/bookingApi";
import { adminAuthRequest } from "@/lib/adminAuthApi";
import { useAuth } from "@/context/AuthContext";
import { fromApiBooking, fromApiCategory, fromApiSpecialist } from "@/lib/adminManagementApi";
import { itemBelongsToCategory } from "@/lib/categories";
import { TIME_SLOTS } from "@/lib/format";
import { isBookingSlotAvailable } from "@/lib/bookingRules";

interface DataContextValue {
  categories: ServiceCategory[];
  specialists: Specialist[];
  lookbook: LookbookItem[];
  bookings: Booking[];
  customers: Customer[];
  history: BeautyHistory[];
  media: MediaItem[];
  sections: SiteSection[];
  settings: SiteSettings;
  notifications: NotificationItem[];
  auditLogs: AuditLog[];

  // category ops
  addCategory: (c: Partial<ServiceCategory>) => void;
  updateCategory: (id: string, patch: Partial<ServiceCategory>) => void;
  deleteCategory: (id: string) => { ok: boolean; message?: string };
  moveCategoryOrder: (id: string, direction: "up" | "down") => void;

  // specialist
  addSpecialist: (s: Partial<Specialist>) => void;
  updateSpecialist: (id: string, patch: Partial<Specialist>) => void;
  deleteSpecialist: (id: string) => void;

  // lookbook
  addLookbook: (l: Partial<LookbookItem>) => Promise<boolean>;
  updateLookbook: (id: string, patch: Partial<LookbookItem>) => Promise<boolean>;
  deleteLookbook: (id: string) => Promise<boolean>;

  // bookings
  createBooking: (b: Omit<Booking, "id" | "createdAt" | "updatedAt">) => { ok: boolean; booking?: Booking; message?: string };
  updateBookingStatus: (id: string, status: Booking["status"]) => void;
  updateBooking: (id: string, patch: Partial<Booking>) => void;
  deleteBooking: (id: string) => void;
  getAvailableSlots: (date: string, specialistId: string) => string[];
  getBookingsByCustomer: (customerId: string) => Booking[];

  // customers/history
  addCustomer: (c: Customer) => void;
  addCustomerNote: (customerId: string, note: string) => Promise<boolean>;
  updateCustomer: (id: string, patch: Partial<Customer>) => Promise<boolean>;
  addHistory: (h: Omit<BeautyHistory, "id">) => Promise<boolean>;

  // media
  addMedia: (m: Omit<MediaItem, "id" | "uploadedAt">) => Promise<boolean>;
  updateMedia: (id: string, patch: Partial<MediaItem>) => Promise<boolean>;
  deleteMedia: (id: string) => Promise<boolean>;

  // cms
  updateSection: (id: string, patch: Partial<SiteSection>) => Promise<boolean>;
  addSection: (s: Partial<SiteSection>) => Promise<boolean>;
  deleteSection: (id: string) => Promise<boolean>;
  updateSettings: (patch: Partial<SiteSettings>) => Promise<boolean>;
  reorderSections: (orderedIds: string[]) => Promise<boolean>;

  // helpers
  getCategoryTree: () => ServiceCategory[];
  getCategoryById: (id: string) => ServiceCategory | undefined;
  getBookableById: (id: string) => ServiceCategory | undefined;

  dataLoading: boolean;
  dataError: string | null;
  refresh: () => void;
}

const DataContext = createContext<DataContextValue | null>(null);

export function DataProvider({ children }: { children: React.ReactNode }) {
  const { user: authUser, isAdmin, authLoading } = useAuth();
  const [categories, setCategories] = useState<ServiceCategory[]>([]);
  const [specialists, setSpecialists] = useState<Specialist[]>([]);
  const [lookbook, setLookbook] = useState<LookbookItem[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const bookingsRef = useRef(bookings);
  bookingsRef.current = bookings;
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [history, setHistory] = useState<BeautyHistory[]>([]);
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [sections, setSections] = useState<SiteSection[]>([]);
  const [settings, setSettings] = useState<SiteSettings>({
    brandName: "", brandShort: "", tagline: "", statement: "", city: "", location: "", locationShort: "",
    phones: [], whatsapp: "", whatsappDisplay: "", mapsQuery: "", socialLinks: [], currency: "TOMAN",
    depositGlobalEnabled: false, depositGlobalType: "percent", depositGlobalValue: 0, workingHoursNote: "", holidays: [],
  });
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [dataError, setDataError] = useState<string | null>(null);
  const [reloadVersion, setReloadVersion] = useState(0);
  const refresh = useCallback(() => setReloadVersion((version) => version + 1), []);

  useEffect(() => {
    let active = true;
    if (authLoading) { setDataLoading(true); return () => { active = false; }; }
    const emptySettings = (): SiteSettings => ({ brandName: "", brandShort: "", tagline: "", statement: "", city: "", location: "", locationShort: "", phones: [], whatsapp: "", whatsappDisplay: "", mapsQuery: "", socialLinks: [], currency: "TOMAN", depositGlobalEnabled: false, depositGlobalType: "percent", depositGlobalValue: 0, workingHoursNote: "", holidays: [] });
    const json = async (path: string) => {
      const response = await fetch(path, { credentials: "include", cache: "no-store" });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error((body as any)?.error?.message || `API request failed: ${response.status}`);
      return body;
    };
    const allPages = async (path: string, admin: boolean) => {
      const output: any[] = []; let page = 1; let total = Infinity;
      while (output.length < total) {
        if (page > 10000) throw new Error("API pagination limit exceeded");
        const url = `${path}${path.includes("?") ? "&" : "?"}page=${page}&pageSize=100`;
        const result = admin ? await adminAuthRequest<any>(url) : (await json(url))?.data;
        const data = Array.isArray(result) ? result : result?.data;
        if (!Array.isArray(data)) throw new Error("API returned an invalid page");
        output.push(...data);
        total = Number.isInteger(result?.total) ? result.total : data.length;
        if (!data.length && output.length < total) throw new Error("API pagination ended early");
        page++;
        if (output.length >= total) break;
      }
      return output;
    };
    setDataLoading(true); setDataError(null);
    setCategories([]); setSpecialists([]); setLookbook([]); setBookings([]); setCustomers(authUser?.role === "customer" ? [authUser] : []);
    setHistory([]); setMedia([]); setSections([]); settingsDraftRef.current = emptySettings(); setSettings(emptySettings()); setNotifications([]); setAuditLogs([]);
    const lookbookPath = isAdmin ? "/api/admin/lookbook" : "/api/lookbook";
    const sectionsPath = isAdmin ? "/api/admin/cms/sections" : "/api/cms/sections";
    const baseRequests = Promise.all([fetchBookingCatalog(), allPages(lookbookPath, isAdmin), allPages(sectionsPath, isAdmin), json(isAdmin ? "/api/admin/site-configuration" : "/api/site-configuration")]);
    const privateRequest = !authUser ? Promise.resolve({ bookings: [], customers: [], history: [], notifications: [], audit: [], media: [] })
      : isAdmin ? Promise.all([
        allPages("/api/admin/bookings", true), allPages("/api/admin/customers", true), allPages("/api/admin/notifications", true),
        allPages("/api/admin/activity", true), allPages("/api/admin/media", true),
      ]).then(([bookings, customers, notifications, audit, media]) => ({ bookings, customers, notifications, audit, media, history: [] }))
      : Promise.all([allPages("/api/customer/bookings", false), allPages("/api/customer/history", false), allPages("/api/customer/notifications", false)])
        .then(([bookings, history, notifications]) => ({ bookings, customers: [authUser], history, notifications, audit: [], media: [] }));
    void Promise.all([baseRequests, privateRequest]).then(([[catalog, lookbookRows, sectionRows, siteResponse], privateRows]) => {
      if (!active) return;
      const site = siteResponse?.data;
      setCategories(catalog.categories); setSpecialists(catalog.specialists);
      setLookbook(lookbookRows.map((row: any) => ({
        id: row.id, titleFa: row.titleFa, titleEn: row.titleEn ?? undefined, description: row.description ?? "",
        categoryId: row.categoryId, subCategoryId: row.subCategoryId ?? null, mediaType: row.mediaType,
        image: row.image ?? undefined, imageMediaId: row.imageMediaId ?? null, beforeImage: row.beforeImage ?? undefined, beforeMediaId: row.beforeMediaId ?? null, afterImage: row.afterImage ?? undefined, afterMediaId: row.afterMediaId ?? null,
        videoUrl: row.videoUrl ?? undefined, videoMediaId: row.videoMediaId ?? null, videoThumbnail: row.videoThumbnail ?? undefined, thumbnailMediaId: row.thumbnailMediaId ?? null, featured: row.featured,
        isActive: row.isActive, order: row.sortOrder ?? row.order ?? 0, createdAt: typeof row.createdAt === "string" ? row.createdAt : new Date(row.createdAt).toISOString(),
      })));
      setSections(sectionRows.map((row: any) => ({
        id: row.id, key: row.key, titleFa: row.titleFa, titleEn: row.titleEn ?? undefined, subtitle: row.subtitle ?? undefined,
        description: row.description ?? undefined, image: row.image ?? undefined, imageMediaId: row.imageMediaId ?? null, video: row.video ?? undefined, videoMediaId: row.videoMediaId ?? null,
        buttonText: row.buttonText ?? undefined, buttonLink: row.buttonLink ?? undefined, order: row.sortOrder ?? row.order ?? 0,
        isActive: row.isActive, mode: row.mode, bgColor: row.bgColor ?? undefined,
      })));
      const siteSettings = site?.settings;
      const loadedSettings = siteSettings ? { ...siteSettings, depositGlobalEnabled: catalog.settings.enabled, depositGlobalType: catalog.settings.type, depositGlobalValue: catalog.settings.value } : emptySettings();
      settingsDraftRef.current = loadedSettings; setSettings(loadedSettings);
      setBookings(privateRows.bookings.map((row: any) => fromApiBooking(row)));
      setCustomers(privateRows.customers.map((row: any) => ({ id: row.id, fullName: row.fullName, name: row.name, familyName: row.familyName, phone: row.phone, email: row.email ?? undefined, avatar: row.avatarUrl ?? undefined, createdAt: row.createdAt, notes: row.notes ?? undefined, role: "customer" as const })));
      setHistory(privateRows.history.map((row: any) => ({ id: row.id, customerId: row.customerId, bookingId: row.bookingId ?? undefined, categoryId: row.categoryId, date: typeof row.date === "string" ? row.date.slice(0, 10) : new Date(row.date).toISOString().slice(0, 10), jalaliDate: row.jalaliDate, specialistId: row.specialistId ?? "", specialistName: row.specialistName, serviceName: row.serviceName, beforeImage: row.beforeImage ?? row.beforeImageUrl ?? undefined, beforeMediaId: row.beforeMediaId ?? null, afterImage: row.afterImage ?? row.afterImageUrl ?? undefined, afterMediaId: row.afterMediaId ?? null, description: row.description ?? undefined, pricePaid: row.pricePaidToman ?? row.pricePaid ?? 0, status: row.status })));
      setNotifications(privateRows.notifications.map((row: any) => ({ id: row.id, customerId: row.customerId, title: row.title, message: row.message, read: row.read, createdAt: typeof row.createdAt === "string" ? row.createdAt : new Date(row.createdAt).toISOString(), type: row.type ?? "system" })));
      setAuditLogs(privateRows.audit.map((row: any) => ({ id: row.id, action: row.action, entity: row.entity, entityId: row.entityId, detail: row.detail ?? undefined, timestamp: typeof row.createdAt === "string" ? row.createdAt : new Date(row.createdAt).toISOString() })));
      setMedia(privateRows.media.map((row: any) => ({ id: row.id, url: row.url, filename: row.filename ?? row.originalName, altText: row.altText, mimeType: row.mimeType, sizeLabel: row.sizeBytes ? `${row.sizeBytes} B` : undefined, isPublic: row.isPublic, uploadedAt: row.uploadedAt, usedIn: row.usedIn ?? [] })));
      setDataError(null);
    }).catch(() => {
      if (active) setDataError("دریافت داده‌های پایدار از PostgreSQL ممکن نشد. نسخهٔ محلی یا seed جایگزین استفاده نشده است.");
    }).finally(() => { if (active) setDataLoading(false); });
    return () => { active = false; };
  }, [reloadVersion, authLoading, isAdmin, authUser?.id, authUser?.role]);

  const logAudit = useCallback((action: string, entity: string, entityId: string, detail?: string) => {
    const entry: AuditLog = { id: uid("audit"), action, entity, entityId, detail, timestamp: new Date().toISOString() };
    setAuditLogs((prev) => [entry, ...prev].slice(0, 200));
  }, []);

  const addCategory = useCallback((c: Partial<ServiceCategory>) => {
    const cat: ServiceCategory = {
      id: c.id || uid("cat"),
      slug: c.slug || `cat-${Date.now()}`,
      nameFa: c.nameFa || "دسته جدید",
      nameEn: c.nameEn || "New Category",
      descriptionFa: c.descriptionFa || "",
      descriptionEn: c.descriptionEn || "",
      image: c.image || (c.parentId ? undefined : "/images/services/color.jpg"),
      parentId: c.parentId ?? null,
      order: c.order ?? categories.length + 1,
      isActive: c.isActive ?? true,
      price: c.price ?? 0,
      priceMax: c.priceMax ?? null,
      durationMinutes: c.durationMinutes ?? 60,
      depositEnabled: c.depositEnabled ?? false,
      depositType: c.depositType ?? "percent",
      depositValue: c.depositValue ?? 0,
    };
    setCategories((prev) => [...prev, cat]);
    logAudit("create", "category", cat.id, cat.nameFa);
  }, [categories.length, logAudit]);

  const updateCategory = useCallback((id: string, patch: Partial<ServiceCategory>) => {
    setCategories((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
    logAudit("update", "category", id);
  }, [logAudit]);

  const deleteCategory = useCallback((id: string) => {
    const hasChildren = categories.some((c) => c.parentId === id);
    const hasLookbook = lookbook.some((l) => l.categoryId === id || l.subCategoryId === id);
    const hasBookings = bookings.some((b) => b.categoryId === id || b.subCategoryId === id);
    const hasHistory = history.some((item) => item.categoryId === id);
    const assignedToSpecialist = specialists.some((specialist) => specialist.categoryIds.includes(id));
    if (hasChildren || hasLookbook || hasBookings || hasHistory || assignedToSpecialist) {
      return { ok: false, message: "این دسته دارای اطلاعات وابسته است. ابتدا وابستگی‌ها را منتقل یا حذف کنید." };
    }
    setCategories((prev) => prev.filter((c) => c.id !== id));
    logAudit("delete", "category", id);
    return { ok: true };
  }, [categories, lookbook, bookings, history, specialists, logAudit]);

  const moveCategoryOrder = useCallback((id: string, direction: "up" | "down") => {
    setCategories((prev) => {
      const sorted = [...prev].sort((a, b) => a.order - b.order);
      const idx = sorted.findIndex((c) => c.id === id);
      if (idx === -1) return prev;
      const swapIdx = direction === "up" ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= sorted.length) return prev;
      const a = sorted[idx], b = sorted[swapIdx];
      const newA = { ...a, order: b.order };
      const newB = { ...b, order: a.order };
      return prev.map((c) => {
        if (c.id === a.id) return newA;
        if (c.id === b.id) return newB;
        return c;
      });
    });
  }, []);

  const addSpecialist = useCallback((s: Partial<Specialist>) => {
    const sp: Specialist = {
      id: s.id || uid("sp"),
      name: s.name || "متخصص جدید",
      role: s.role || "متخصص",
      bio: s.bio || "",
      image: s.image || "/images/about/brand-model.jpg",
      categoryIds: s.categoryIds || [],
      isActive: s.isActive ?? true,
      workingHours: s.workingHours || [
        { dayOfWeek: 0, isWorking: true, start: "09:00", end: "19:00" },
        { dayOfWeek: 1, isWorking: true, start: "09:00", end: "19:00" },
        { dayOfWeek: 2, isWorking: true, start: "09:00", end: "19:00" },
        { dayOfWeek: 3, isWorking: true, start: "09:00", end: "19:00" },
        { dayOfWeek: 4, isWorking: true, start: "09:00", end: "19:00" },
        { dayOfWeek: 5, isWorking: true, start: "09:00", end: "14:00" },
        { dayOfWeek: 6, isWorking: false, start: "09:00", end: "14:00" },
      ],
      capacityPerSlot: s.capacityPerSlot ?? 1,
    };
    setSpecialists((prev) => [...prev, sp]);
    logAudit("create", "specialist", sp.id);
  }, [logAudit]);

  const updateSpecialist = useCallback((id: string, patch: Partial<Specialist>) => {
    setSpecialists((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
    logAudit("update", "specialist", id);
  }, [logAudit]);

  const deleteSpecialist = useCallback((id: string) => {
    setSpecialists((prev) => prev.filter((s) => s.id !== id));
    logAudit("delete", "specialist", id);
  }, [logAudit]);

  const toLookbook = (row: any): LookbookItem => ({
    id: row.id, titleFa: row.titleFa, titleEn: row.titleEn ?? undefined, description: row.description ?? "",
    categoryId: row.categoryId, subCategoryId: row.subCategoryId ?? null, mediaType: row.mediaType,
    image: row.image ?? row.imageUrl ?? (row.imageMediaId ? `/api/media/${encodeURIComponent(row.imageMediaId)}` : undefined), imageMediaId: row.imageMediaId ?? null, beforeImage: row.beforeImage ?? row.beforeImageUrl ?? (row.beforeMediaId ? `/api/media/${encodeURIComponent(row.beforeMediaId)}` : undefined),
    beforeMediaId: row.beforeMediaId ?? null, afterImage: row.afterImage ?? row.afterImageUrl ?? (row.afterMediaId ? `/api/media/${encodeURIComponent(row.afterMediaId)}` : undefined), afterMediaId: row.afterMediaId ?? null, videoUrl: row.videoUrl ?? (row.videoMediaId ? `/api/media/${encodeURIComponent(row.videoMediaId)}` : undefined),
    videoThumbnail: row.videoThumbnail ?? row.videoThumbnailUrl ?? (row.thumbnailMediaId ? `/api/media/${encodeURIComponent(row.thumbnailMediaId)}` : undefined), thumbnailMediaId: row.thumbnailMediaId ?? null, videoMediaId: row.videoMediaId ?? null, featured: row.featured ?? false,
    isActive: row.isActive ?? true, order: row.sortOrder ?? row.order ?? 0,
    createdAt: typeof row.createdAt === "string" ? row.createdAt : new Date(row.createdAt).toISOString(),
  });
  const lookbookApiPayload = (input: Partial<LookbookItem>) => ({
    ...(input.titleFa !== undefined ? { titleFa: input.titleFa } : {}), ...(input.titleEn !== undefined ? { titleEn: input.titleEn } : {}),
    ...(input.description !== undefined ? { description: input.description } : {}), ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
    ...(input.subCategoryId !== undefined ? { subCategoryId: input.subCategoryId } : {}), ...(input.mediaType !== undefined ? { mediaType: input.mediaType } : {}),
    ...(input.image !== undefined ? { imageUrl: input.image } : {}), ...(input.imageMediaId !== undefined ? { imageMediaId: input.imageMediaId } : {}), ...(input.beforeImage !== undefined ? { beforeImageUrl: input.beforeImage } : {}),
    ...(input.beforeMediaId !== undefined ? { beforeMediaId: input.beforeMediaId } : {}), ...(input.afterImage !== undefined ? { afterImageUrl: input.afterImage } : {}), ...(input.afterMediaId !== undefined ? { afterMediaId: input.afterMediaId } : {}), ...(input.videoUrl !== undefined ? { videoUrl: input.videoUrl } : {}),
    ...(input.videoThumbnail !== undefined ? { videoThumbnailUrl: input.videoThumbnail } : {}), ...(input.thumbnailMediaId !== undefined ? { thumbnailMediaId: input.thumbnailMediaId } : {}), ...(input.videoMediaId !== undefined ? { videoMediaId: input.videoMediaId } : {}),
    ...(input.featured !== undefined ? { featured: input.featured } : {}), ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    ...(input.order !== undefined ? { sortOrder: input.order } : {}),
  });
  const persistLookbookUploads = async (input: Partial<LookbookItem>) => {
    const uploaded = { ...input };
    const fields: Array<[keyof LookbookItem, keyof LookbookItem]> = [["image", "imageMediaId"], ["beforeImage", "beforeMediaId"], ["afterImage", "afterMediaId"], ["videoThumbnail", "thumbnailMediaId"], ["videoUrl", "videoMediaId"]];
    for (const [urlKey, idKey] of fields) {
      const value = uploaded[urlKey];
      if (typeof value !== "string" || !value.startsWith("data:")) continue;
      const match = /^data:([^;,]+);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
      if (!match || value.length > 36_000_000) throw new Error("تصویر یا ویدیو نامعتبر یا بزرگ‌تر از حد مجاز است.");
      const mimeType = match[1].toLowerCase();
      const extension = ({ "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/avif": "avif", "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov" } as Record<string, string>)[mimeType];
      if (!extension) throw new Error("نوع فایل انتخاب‌شده پشتیبانی نمی‌شود.");
      const mediaRow = await adminAuthRequest<any>("/api/admin/media", { method: "POST", body: JSON.stringify({ filename: `lookbook-${String(urlKey)}.${extension}`, mimeType, contentBase64: match[2], altText: String(uploaded.titleFa || ""), isPublic: true }) });
      (uploaded as any)[urlKey] = mediaRow.url || `/api/media/${mediaRow.id}`;
      (uploaded as any)[idKey] = mediaRow.id;
    }
    return uploaded;
  };
  const addLookbook = useCallback(async (l: Partial<LookbookItem>) => {
    if (!l.categoryId || !l.titleFa || !l.mediaType) { setDataError("برای ثبت Lookbook، دسته‌بندی دقیق و فیلدهای الزامی را انتخاب کنید."); return false; }
    try {
      const normalized = await persistLookbookUploads(l);
      const row = await adminAuthRequest<any>("/api/admin/lookbook", { method: "POST", body: JSON.stringify(lookbookApiPayload(normalized)) });
      setLookbook((prev) => [toLookbook(row), ...prev]); setDataError(null); return true;
    } catch { setDataError("ذخیرهٔ Lookbook در PostgreSQL ناموفق بود؛ تغییری در رابط تأیید نشد."); return false; }
  }, []);
  const updateLookbook = useCallback(async (id: string, patch: Partial<LookbookItem>) => {
    try {
      const normalized = await persistLookbookUploads(patch);
      const row = await adminAuthRequest<any>(`/api/admin/lookbook/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(lookbookApiPayload(normalized)) });
      setLookbook((prev) => prev.map((item) => item.id === id ? toLookbook(row) : item)); setDataError(null); return true;
    } catch { setDataError("به‌روزرسانی Lookbook در PostgreSQL ناموفق بود."); return false; }
  }, []);
  const deleteLookbook = useCallback(async (id: string) => {
    try {
      await adminAuthRequest(`/api/admin/lookbook/${encodeURIComponent(id)}`, { method: "DELETE" });
      setLookbook((prev) => prev.filter((item) => item.id !== id)); setDataError(null); return true;
    } catch { setDataError("حذف Lookbook در PostgreSQL ناموفق بود."); return false; }
  }, []);

  const getAvailableSlots = useCallback((date: string, specialistId: string) => {
    if (!specialistId) return [];
    const specialist = specialists.find((item) => item.id === specialistId);
    return TIME_SLOTS.filter((timeSlot) => isBookingSlotAvailable({
      date,
      timeSlot,
      specialist,
      holidays: settings.holidays || [],
      bookings,
      categories,
      timeSlots: TIME_SLOTS,
    }));
  }, [bookings, specialists, settings.holidays, categories]);

  const createBooking = useCallback((_booking: Omit<Booking, "id" | "createdAt" | "updatedAt">) => ({
    ok: false, message: "ثبت رزرو باید از مسیر booking API انجام شود؛ مسیر حافظهٔ محلی غیرفعال است.",
  }), []);

  const updateBookingStatus = useCallback(async (id: string, status: Booking["status"]) => {
    const current = bookings.find((booking) => booking.id === id);
    if (!current) { setDataError("رزرو از PostgreSQL پیدا نشد."); return false; }
    try {
      const row = await adminAuthRequest<any>(`/api/admin/bookings/${encodeURIComponent(id)}/status`, { method: "PATCH", body: JSON.stringify({ status, expectedStatus: current.status }) });
      const updated = fromApiBooking(row); setBookings((prev) => prev.map((booking) => booking.id === id ? updated : booking)); setDataError(null); return true;
    } catch { setDataError("تغییر وضعیت رزرو در PostgreSQL ناموفق بود."); return false; }
  }, [bookings]);

  const updateBooking = useCallback(async (_id: string, _patch: Partial<Booking>) => {
    setDataError("رزروها فقط از مسیر تغییر وضعیت مجازِ API قابل‌ویرایش‌اند؛ مبلغ و پرداخت قابل‌ویرایش نیستند."); return false;
  }, []);

  const deleteBooking = useCallback(async (_id: string) => {
    setDataError("رزرو از سامانه حذف نمی‌شود."); return false;
  }, []);

  const addCustomer = useCallback(async (_customer: Customer) => {
    setDataError("ساخت حساب مشتری فقط از مسیر ثبت‌نام احراز‌شدهٔ API انجام می‌شود."); return false;
  }, []);

  const addCustomerNote = useCallback(async (customerId: string, note: string) => {
    try {
      const row = await adminAuthRequest<any>(`/api/admin/customers/${encodeURIComponent(customerId)}`, { method: "PATCH", body: JSON.stringify({ notes: note }) });
      setCustomers((prev) => prev.map((customer) => customer.id === customerId ? { ...customer, notes: row.notes ?? undefined } : customer)); setDataError(null); return true;
    } catch { setDataError("ذخیرهٔ یادداشت مشتری در PostgreSQL ناموفق بود."); return false; }
  }, []);

  const updateCustomer = useCallback(async (id: string, patch: Partial<Customer>) => {
    try {
      const payload = { ...(patch.fullName !== undefined ? { fullName: patch.fullName } : {}), ...(patch.phone !== undefined ? { phone: patch.phone } : {}), ...(patch.email !== undefined ? { email: patch.email ?? null } : {}), ...(patch.avatar !== undefined ? { avatarUrl: patch.avatar ?? null } : {}), ...(patch.notes !== undefined ? { notes: patch.notes ?? null } : {}) };
      const row = await adminAuthRequest<any>(`/api/admin/customers/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(payload) });
      setCustomers((prev) => prev.map((customer) => customer.id === id ? { ...customer, fullName: row.fullName, name: row.name, familyName: row.familyName, phone: row.phone, email: row.email ?? undefined, avatar: row.avatarUrl ?? undefined, notes: row.notes ?? undefined } : customer)); setDataError(null); return true;
    } catch { setDataError("به‌روزرسانی مشتری در PostgreSQL ناموفق بود."); return false; }
  }, []);

  const addHistory = useCallback(async (h: Omit<BeautyHistory, "id">) => {
    try {
      const mediaIds: Record<string, string> = {};
      for (const [field, value] of [["beforeMediaId", h.beforeImage], ["afterMediaId", h.afterImage]] as const) {
        if (!value?.startsWith("data:")) continue;
        const match = /^data:([^;,]+);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
        if (!match || !match[1].toLowerCase().startsWith("image/") || value.length > 36_000_000) throw new Error("تصویر سابقه نامعتبر یا بزرگ‌تر از حد مجاز است.");
        const mimeType = match[1].toLowerCase();
        const extension = ({ "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/avif": "avif" } as Record<string, string>)[mimeType];
        if (!extension) throw new Error("نوع تصویر سابقه پشتیبانی نمی‌شود.");
        const uploaded = await adminAuthRequest<any>("/api/admin/media", { method: "POST", body: JSON.stringify({ filename: `history-${field}.${extension}`, mimeType, contentBase64: match[2], altText: h.serviceName, isPublic: false }) });
        mediaIds[field] = uploaded.id;
      }
      const row = await adminAuthRequest<any>(`/api/admin/customers/${encodeURIComponent(h.customerId)}/history`, { method: "POST", body: JSON.stringify({ ...(h.bookingId ? { bookingId: h.bookingId } : {}), categoryId: h.categoryId, ...(h.specialistId ? { specialistId: h.specialistId } : {}), date: h.date, jalaliDate: h.jalaliDate, specialistName: h.specialistName, serviceName: h.serviceName, ...(h.description ? { description: h.description } : {}), pricePaidToman: h.pricePaid, status: h.status, ...(h.beforeImage && !mediaIds.beforeMediaId ? { beforeImageUrl: h.beforeImage } : {}), ...(h.afterImage && !mediaIds.afterMediaId ? { afterImageUrl: h.afterImage } : {}), ...mediaIds }) });
      const item: BeautyHistory = { id: row.id, customerId: row.customerId, bookingId: row.bookingId ?? undefined, categoryId: row.categoryId, date: typeof row.date === "string" ? row.date.slice(0, 10) : new Date(row.date).toISOString().slice(0, 10), jalaliDate: row.jalaliDate, specialistId: row.specialistId ?? "", specialistName: row.specialistName, serviceName: row.serviceName, beforeImage: row.beforeMediaId ? `/api/admin/media/${encodeURIComponent(row.beforeMediaId)}/content` : row.beforeImageUrl ?? undefined, beforeMediaId: row.beforeMediaId ?? null, afterImage: row.afterMediaId ? `/api/admin/media/${encodeURIComponent(row.afterMediaId)}/content` : row.afterImageUrl ?? undefined, afterMediaId: row.afterMediaId ?? null, description: row.description ?? undefined, pricePaid: row.pricePaidToman, status: row.status };
      setHistory((prev) => [item, ...prev]); setDataError(null); return true;
    } catch { setDataError("ثبت سابقه در PostgreSQL ناموفق بود؛ وضعیت UI تغییر نکرد."); return false; }
  }, []);

  const addMedia = useCallback(async (m: Omit<MediaItem, "id" | "uploadedAt">) => {
    const match = /^data:([^;,]+);base64,([A-Za-z0-9+/]+={0,2})$/.exec(m.url);
    if (!match || match[1].toLowerCase() !== m.mimeType.toLowerCase()) { setDataError("فقط فایل واقعی انتخاب‌شده با MIME سازگار قابل بارگذاری است؛ URL به‌تنهایی رسانه نیست."); return false; }
    try {
      const row = await adminAuthRequest<any>("/api/admin/media", { method: "POST", body: JSON.stringify({ filename: m.filename, mimeType: m.mimeType, contentBase64: match[2], altText: m.altText, isPublic: m.isPublic ?? false }) });
      setMedia((prev) => [{ id: row.id, url: row.url, filename: row.filename, altText: row.altText, mimeType: row.mimeType, sizeLabel: `${row.sizeBytes} B`, isPublic: row.isPublic, uploadedAt: row.uploadedAt, usedIn: row.usedIn ?? [] }, ...prev]); setDataError(null); return true;
    } catch { setDataError("آپلود فایل رسانه در PostgreSQL انجام نشد."); return false; }
  }, []);

  const updateMedia = useCallback(async (id: string, patch: Partial<MediaItem>) => {
    if (Object.keys(patch).some((key) => !["altText", "isPublic"].includes(key))) { setDataError("این فیلد رسانه از API پشتیبانی نمی‌شود."); return false; }
    try { const row = await adminAuthRequest<any>(`/api/admin/media/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ ...(patch.altText !== undefined ? { altText: patch.altText } : {}), ...(patch.isPublic !== undefined ? { isPublic: patch.isPublic } : {}) }) }); setMedia((prev) => prev.map((media) => media.id === id ? { ...media, altText: row.altText, isPublic: row.isPublic, url: row.url } : media)); setDataError(null); return true; }
    catch { setDataError("به‌روزرسانی رسانه در PostgreSQL ناموفق بود."); return false; }
  }, []);

  const deleteMedia = useCallback(async (id: string) => {
    try { await adminAuthRequest(`/api/admin/media/${encodeURIComponent(id)}`, { method: "DELETE" }); setMedia((prev) => prev.filter((media) => media.id !== id)); setDataError(null); return true; }
    catch { setDataError("حذف رسانه ممکن نشد؛ ممکن است فایل در محتوای دیگر استفاده شود."); return false; }
  }, []);

  const mapSection = (row: any): SiteSection => ({ id: row.id, key: row.key, titleFa: row.titleFa, titleEn: row.titleEn ?? undefined, subtitle: row.subtitle ?? undefined, description: row.description ?? undefined, image: row.image ?? row.imageUrl ?? (row.imageMediaId ? `/api/media/${encodeURIComponent(row.imageMediaId)}` : undefined), imageMediaId: row.imageMediaId ?? null, video: row.video ?? row.videoUrl ?? (row.videoMediaId ? `/api/media/${encodeURIComponent(row.videoMediaId)}` : undefined), videoMediaId: row.videoMediaId ?? null, buttonText: row.buttonText ?? undefined, buttonLink: row.buttonLink ?? undefined, order: row.sortOrder ?? row.order ?? 0, isActive: row.isActive, mode: row.mode ?? "both", bgColor: row.bgColor ?? undefined });
  const sectionPayload = (value: Partial<SiteSection>) => ({ ...(value.key !== undefined ? { key: value.key } : {}), ...(value.titleFa !== undefined ? { titleFa: value.titleFa } : {}), ...(value.titleEn !== undefined ? { titleEn: value.titleEn } : {}), ...(value.subtitle !== undefined ? { subtitle: value.subtitle } : {}), ...(value.description !== undefined ? { description: value.description } : {}), ...(value.image !== undefined ? { imageUrl: value.image } : {}), ...(value.imageMediaId !== undefined ? { imageMediaId: value.imageMediaId } : value.image !== undefined ? { imageMediaId: null } : {}), ...(value.video !== undefined ? { videoUrl: value.video } : {}), ...(value.videoMediaId !== undefined ? { videoMediaId: value.videoMediaId } : value.video !== undefined ? { videoMediaId: null } : {}), ...(value.buttonText !== undefined ? { buttonText: value.buttonText } : {}), ...(value.buttonLink !== undefined ? { buttonLink: value.buttonLink } : {}), ...(value.order !== undefined ? { sortOrder: value.order } : {}), ...(value.isActive !== undefined ? { isActive: value.isActive } : {}), ...(value.mode !== undefined ? { mode: value.mode } : {}), ...(value.bgColor !== undefined ? { bgColor: value.bgColor } : {}) });
  const updateSection = useCallback(async (id: string, patch: Partial<SiteSection>) => {
    try { const row = await adminAuthRequest<any>(`/api/admin/cms/sections/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(sectionPayload(patch)) }); setSections((prev) => prev.map((section) => section.id === id ? mapSection(row) : section)); setDataError(null); return true; }
    catch { setDataError("ذخیرهٔ بخش CMS در PostgreSQL ناموفق بود."); return false; }
  }, []);
  const addSection = useCallback(async (input: Partial<SiteSection>) => {
    if (!input.key || !input.titleFa) { setDataError("کلید و عنوان فارسی بخش CMS الزامی است."); return false; }
    try { const row = await adminAuthRequest<any>("/api/admin/cms/sections", { method: "POST", body: JSON.stringify(sectionPayload(input)) }); setSections((prev) => [...prev, mapSection(row)].sort((a, b) => a.order - b.order)); setDataError(null); return true; }
    catch { setDataError("ایجاد بخش CMS در PostgreSQL ناموفق بود."); return false; }
  }, []);
  const deleteSection = useCallback(async (id: string) => {
    try { await adminAuthRequest(`/api/admin/cms/sections/${encodeURIComponent(id)}`, { method: "DELETE" }); setSections((prev) => prev.filter((section) => section.id !== id)); setDataError(null); return true; }
    catch { setDataError("حذف بخش CMS در PostgreSQL ناموفق بود."); return false; }
  }, []);
  const settingsDraftRef = useRef(settings);
  const settingsQueue = useRef<Promise<unknown>>(Promise.resolve());
  const updateSettings = useCallback((patch: Partial<SiteSettings>) => {
    const next = { ...settingsDraftRef.current, ...patch };
    settingsDraftRef.current = next;
    const save = async () => {
      try {
        const saved = await adminAuthRequest<any>("/api/admin/site-configuration", { method: "PUT", body: JSON.stringify({ brandName: next.brandName, brandShort: next.brandShort, tagline: next.tagline, statement: next.statement, city: next.city, location: next.location, locationShort: next.locationShort, whatsapp: next.whatsapp, whatsappDisplay: next.whatsappDisplay, mapsQuery: next.mapsQuery, currency: next.currency, workingHoursNote: next.workingHoursNote ?? "", seoTitle: next.seoTitle ?? "", seoDescription: next.seoDescription ?? "", phones: next.phones, socialLinks: next.socialLinks, depositGlobalEnabled: next.depositGlobalEnabled, depositGlobalType: next.depositGlobalType, depositGlobalValue: next.depositGlobalValue, holidays: next.holidays }) });
        if (saved?.settings) { settingsDraftRef.current = saved.settings; setSettings(saved.settings); }
        else { settingsDraftRef.current = next; setSettings(next); }
        setDataError(null); return true;
      } catch { setDataError("ذخیرهٔ تنظیمات سایت در PostgreSQL ناموفق بود."); return false; }
    };
    const queued = settingsQueue.current.then(save, save);
    settingsQueue.current = queued;
    return queued as Promise<boolean>;
  }, []);
  const reorderSections = useCallback(async (orderedIds: string[]) => {
    try {
      await adminAuthRequest("/api/admin/cms/sections/order", { method: "PUT", body: JSON.stringify({ orderedIds }) });
      const result = await adminAuthRequest<any>("/api/admin/cms/sections?page=1&pageSize=100");
      setSections((result.data ?? []).map(mapSection)); setDataError(null); return true;
    } catch { setDataError("مرتب‌سازی CMS در PostgreSQL ناموفق بود."); return false; }
  }, []);

  const getCategoryTree = useCallback(() => categories.slice().sort((a, b) => a.order - b.order), [categories]);
  const getCategoryById = useCallback((id: string) => categories.find((c) => c.id === id), [categories]);
  const getBookableById = getCategoryById;
  const getBookingsByCustomer = useCallback((customerId: string) => bookings.filter((b) => b.customerId === customerId).sort((a,b)=> b.createdAt.localeCompare(a.createdAt)), [bookings]);

  const value = useMemo<DataContextValue>(() => ({
    categories, specialists, lookbook, bookings, customers, history, media, sections, settings, notifications, auditLogs,
    addCategory, updateCategory, deleteCategory, moveCategoryOrder,
    addSpecialist, updateSpecialist, deleteSpecialist,
    addLookbook, updateLookbook, deleteLookbook,
    createBooking, updateBookingStatus, updateBooking, deleteBooking, getAvailableSlots,
    addCustomer, addCustomerNote, updateCustomer, addHistory,
    addMedia, updateMedia, deleteMedia,
    updateSection, addSection, deleteSection, updateSettings, reorderSections,
    getCategoryTree, getCategoryById, getBookableById, getBookingsByCustomer,
    dataLoading, dataError, refresh,
  }), [
    categories, specialists, lookbook, bookings, customers, history, media, sections, settings, notifications, auditLogs,
    addCategory, updateCategory, deleteCategory, moveCategoryOrder,
    addSpecialist, updateSpecialist, deleteSpecialist,
    addLookbook, updateLookbook, deleteLookbook,
    createBooking, updateBookingStatus, updateBooking, deleteBooking, getAvailableSlots,
    addCustomer, addCustomerNote, updateCustomer, addHistory,
    addMedia, updateMedia, deleteMedia,
    updateSection, addSection, deleteSection, updateSettings, reorderSections,
    getCategoryTree, getCategoryById, getBookableById, getBookingsByCustomer, dataLoading, dataError, refresh
  ]);

  return <DataContext.Provider value={value}>
    {dataError && <div role="alert" className="fixed inset-x-0 top-0 z-[1000] border-b border-red-300/30 bg-red-950/95 px-4 py-3 text-center text-sm text-red-100">{dataError}</div>}
    {dataLoading && !dataError && <div role="status" className="fixed inset-x-0 top-0 z-[999] bg-ink/90 px-4 py-2 text-center text-xs text-mist">در حال دریافت داده‌های اصلی از PostgreSQL…</div>}
    {children}
  </DataContext.Provider>;
}

export function useData() {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error("useData must be inside DataProvider");
  return ctx;
}
