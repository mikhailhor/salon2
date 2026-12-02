import type { Booking, LookbookItem, Service, ServiceCategory, Specialist, SiteSection, SiteSettings } from "@/types";
import { IMAGES, MEDIA } from "@/data/salon";

export function seedCategories(): ServiceCategory[] {
  // ترتیب رسمی دسته‌های اصلی سایت (۸ دسته):
  // ۱- لاین تخصصی پیگمنتیشن ابرو  ۲- رنگ مو  ۳- کوتاهی اختصاصی  ۴- لاین شنیون و استایل
  // ۵- بافت مو  ۶- ناخن  ۷- بن مژه و خط چشم دائم  ۸- شیدینگ و رژ لب دائم
  const cats: Omit<ServiceCategory, "order">[] = [
    {
      id: "cat_brow_pigmentation",
      slug: "brow-pigmentation",
      nameFa: "لاین تخصصی پیگمنتیشن ابرو",
      nameEn: "Brow Pigmentation",
      descriptionFa: "کامل‌ترین لاین پیگمنتیشن ابرو با تکنیک‌های روز دنیا",
      descriptionEn: "Advanced brow pigmentation atelier",
      image: IMAGES.pigCover,
      parentId: null,
      isActive: true,
    },
    {
      id: "cat_hair_color",
      slug: "hair-color",
      nameFa: "رنگ مو",
      nameEn: "Hair Color",
      descriptionFa: "بالیاژ، آمبره، هایلایت و ترمیم تخصصی رنگ با متد روز دنیا",
      descriptionEn: "Balayage, ombre and color correction",
      image: IMAGES.colorCover,
      parentId: null,
      isActive: true,
    },
    {
      id: "cat_hair_cut",
      slug: "hair-cut",
      nameFa: "کوتاهی اختصاصی",
      nameEn: "Hair Cut",
      descriptionFa: "طراحی کوتاهی بر اساس فرم چهره و استایل شخصی شما",
      descriptionEn: "Bespoke cuts tailored to face shape",
      image: IMAGES.kutCover,
      parentId: null,
      isActive: true,
    },
    {
      id: "cat_hair_styling",
      slug: "hair-styling",
      nameFa: "لاین شنیون و استایل",
      nameEn: "Blowout & Styling Line",
      descriptionFa: "شنیون عروس، استایل ادیتوریال و براشینگ حرفه‌ای",
      descriptionEn: "Bridal updos and editorial styling",
      image: IMAGES.styleCover,
      parentId: null,
      isActive: true,
    },
    {
      id: "cat_braids",
      slug: "studio-braids",
      nameFa: "بافت مو",
      nameEn: "Studio Braids",
      descriptionFa: "بافت‌های آفریقایی، هلندی و فانتزی با ماندگاری بالا",
      descriptionEn: "Protective and fashion braids",
      image: IMAGES.baftCover,
      parentId: null,
      isActive: true,
    },
    {
      id: "cat_nail",
      slug: "nail",
      nameFa: "ناخن",
      nameEn: "Nail",
      descriptionFa: "مانیکور، کاشت ژل، طراحی و ترمیم ناخن",
      descriptionEn: "Manicure, gel extensions, art",
      image: IMAGES.nailCover,
      parentId: null,
      isActive: true,
    },
    {
      id: "cat_lash_line",
      slug: "lash-line",
      nameFa: "بن مژه و خط چشم دائم",
      nameEn: "Lash Line & Eyeliner",
      descriptionFa: "بن مژه ظریف و خط چشم دائم با ماندگاری بالا",
      descriptionEn: "Lash line enhancement and permanent eyeliner",
      image: IMAGES.bonCover,
      parentId: null,
      isActive: true,
    },
    {
      id: "cat_lip_blush",
      slug: "lip-blush",
      nameFa: "شیدینگ و رژ لب دائم",
      nameEn: "Lip Blush",
      descriptionFa: "شیدینگ لب، کانتور و رژ لب دائم با پیگمنت ارگانیک",
      descriptionEn: "Lip blush and contour",
      image: IMAGES.lipCover,
      parentId: null,
      isActive: true,
    },
  ];

  // زیردسته‌ها — لاین مژه (لیفت و اکستنشن) هم اکنون زیر لاین تخصصی پیگمنتیشن ابرو قرار دارد
  const subCats: Omit<ServiceCategory, "order">[] = [
    { id: "sub_phi_brows", slug: "phibrows", nameFa: "فیبروز ابرو", nameEn: "PhiBrows", descriptionFa: "فیبروز با متد آکادمی فی", descriptionEn: "PhiBrows technique", image: IMAGES.pigHero, parentId: "cat_brow_pigmentation", isActive: true },
    { id: "sub_microblading", slug: "microblading", nameFa: "میکروبلیدینگ", nameEn: "Microblading", descriptionFa: "میکروبلیدینگ دستی با ظرافت تار به تار", descriptionEn: "Handmade microblading", image: IMAGES.pigResultA, parentId: "cat_brow_pigmentation", isActive: true },
    { id: "sub_machine_brows", slug: "machine-brows", nameFa: "میکرو ابرو با دستگاه", nameEn: "Machine Brows", descriptionFa: "اجرای دقیق با دستگاه دیجیتال", descriptionEn: "Digital machine brows", image: IMAGES.pigResultB, parentId: "cat_brow_pigmentation", isActive: true },
    { id: "sub_brow_shading", slug: "brow-shading", nameFa: "شیدینگ ابرو", nameEn: "Brow Shading", descriptionFa: "سایه پودری نرم و طبیعی", descriptionEn: "Powder shading", image: IMAGES.pigBeforeAfterDetail, parentId: "cat_brow_pigmentation", isActive: true },
    { id: "sub_nano_brows", slug: "nano-brows", nameFa: "نانو بروز", nameEn: "Nano Brows", descriptionFa: "تارهای نانویی فوق ظریف با ماندگاری بالا", descriptionEn: "Ultra-fine nano strokes", image: IMAGES.pigNaturalC, parentId: "cat_brow_pigmentation", isActive: true },
    { id: "sub_combination", slug: "combination-brows", nameFa: "تکنیک ترکیبی ابرو", nameEn: "Combination Brows", descriptionFa: "ترکیب میکروبلیدینگ و شیدینگ", descriptionEn: "Microblading + shading combo", image: IMAGES.pigCompareFull, parentId: "cat_brow_pigmentation", isActive: true },
    { id: "cat_lash_lift", slug: "lash-lift", nameFa: "لیفت مژه", nameEn: "Lash Lift", descriptionFa: "لیفت، لمینت و کراتینه مژه برای فر طبیعی و جذاب", descriptionEn: "Lash lift and lamination", image: IMAGES.lashLiftCover, parentId: "cat_brow_pigmentation", isActive: true },
    { id: "cat_lash_ext", slug: "lash-extension", nameFa: "اکستنشن مژه", nameEn: "Lash Extension", descriptionFa: "اکستنشن کلاسیک، والیوم و مگاوالیوم", descriptionEn: "Classic, volume and mega volume extensions", image: IMAGES.lashExtCover, parentId: "cat_brow_pigmentation", isActive: true },
  ];

  const all = [...cats, ...subCats].map((c, idx) => ({ ...c, order: idx + 1 }));
  return all;
}

export function seedServices(): Service[] {
  const services: Service[] = [
    // Hair Color
    { id: "svc_bal", slug: "balayage", nameFa: "بالیاژ فرانسوی", nameEn: "French Balayage", categoryId: "cat_hair_color", description: "نورپردازی دست‌ساز با تون سرد یا گرم بر اساس رنگ پوست", longDescription: "بالیاژ امضای لیندا با تکنیک air-touch و فویل‌لس برای رشد طبیعی.", image: IMAGES.colorCaramelBalayage, gallery: COLOR_GALLERY, durationMinutes: 180, price: 4500000, priceType: "range", priceMax: 6500000, depositEnabled: true, depositType: "percent", depositValue: 20, bookingEnabled: true, order: 1, isActive: true, featured: true },
    { id: "svc_color_full", slug: "full-color", nameFa: "رنگ کامل", nameEn: "Full Color", categoryId: "cat_hair_color", description: "پوشش یکدست با کالر تاچ و گلاس پایانی", image: IMAGES.colorCover, gallery: COLOR_GALLERY, durationMinutes: 120, price: 2800000, priceType: "fixed", depositEnabled: false, depositType: "percent", depositValue: 15, bookingEnabled: true, order: 2, isActive: true },
    { id: "svc_omb", slug: "ombre", nameFa: "آمبره و سامبره", nameEn: "Ombre", categoryId: "cat_hair_color", description: "گرادیانت نرم از تیره به روشن", image: IMAGES.colorSilverBalayage, gallery: COLOR_GALLERY, durationMinutes: 210, price: 5200000, priceType: "fixed", depositEnabled: true, depositType: "percent", depositValue: 20, bookingEnabled: true, order: 3, isActive: true },
    { id: "svc_highlight", slug: "highlight", nameFa: "هایلایت و لولایت", nameEn: "Highlights", categoryId: "cat_hair_color", description: "هایلایت ریز برای حجم و عمق", image: IMAGES.colorHighlightFront, gallery: COLOR_GALLERY, durationMinutes: 150, price: 3800000, priceType: "fixed", depositEnabled: true, depositType: "percent", depositValue: 20, bookingEnabled: true, order: 4, isActive: true },

    // Hair Cut
    { id: "svc_cut_w", slug: "cut-women", nameFa: "کوتاهی بانوان", nameEn: "Women's Cut", categoryId: "cat_hair_cut", description: "مشاوره، کوتاهی و فینیش ابریشمی", image: IMAGES.kutCover, gallery: KUT_GALLERY, durationMinutes: 60, price: 1200000, priceType: "fixed", depositEnabled: false, depositType: "fixed", depositValue: 200000, bookingEnabled: true, order: 5, isActive: true, featured: true },
    { id: "svc_cut_m", slug: "cut-men", nameFa: "کوتاهی آقایان (در بخش VIP)", nameEn: "Gentleman Cut", categoryId: "cat_hair_cut", description: "فید، کات کلاسیک و استایل", image: IMAGES.hair, gallery: [IMAGES.hair], durationMinutes: 45, price: 800000, priceType: "fixed", depositEnabled: false, depositType: "fixed", depositValue: 0, bookingEnabled: true, order: 6, isActive: true },
    { id: "svc_bangs", slug: "bangs", nameFa: "چتری و فریم", nameEn: "Fringe Design", categoryId: "cat_hair_cut", description: "طراحی چتری متناسب با فرم صورت", image: IMAGES.kutBobFront, gallery: KUT_GALLERY, durationMinutes: 30, price: 500000, priceType: "fixed", depositEnabled: false, depositType: "fixed", depositValue: 0, bookingEnabled: true, order: 7, isActive: true },

    // Hair Styling
    { id: "svc_bridal_hair", slug: "bridal-hair", nameFa: "شنیون عروس", nameEn: "Bridal Updo", categoryId: "cat_hair_styling", description: "شنیون تخصصی با پرو و اکسسوری", image: IMAGES.styleCover, gallery: [IMAGES.styleBridal, IMAGES.styleHalfUp, IMAGES.stylePony, IMAGES.styleBraid, IMAGES.styleFlower, IMAGES.styleKnot], durationMinutes: 120, price: 6000000, priceType: "range", priceMax: 8500000, depositEnabled: true, depositType: "percent", depositValue: 30, bookingEnabled: true, order: 8, isActive: true, featured: true },
    { id: "svc_styling", slug: "styling", nameFa: "براشینگ و استایل", nameEn: "Blowout & Style", categoryId: "cat_hair_styling", description: "موج، volumen و فرم ادیتوریال", image: IMAGES.styleCover, gallery: [IMAGES.styleBridal, IMAGES.styleHalfUp, IMAGES.stylePony, IMAGES.styleBraid, IMAGES.styleFlower, IMAGES.styleKnot], durationMinutes: 45, price: 900000, priceType: "fixed", depositEnabled: false, depositType: "fixed", depositValue: 0, bookingEnabled: true, order: 9, isActive: true },
    { id: "svc_keratin", slug: "keratin", nameFa: "کراتین و احیا", nameEn: "Keratin Treatment", categoryId: "cat_hair_styling", description: "احیا و صافی با مواد اورجینال", image: IMAGES.styleCover, gallery: [IMAGES.styleBridal, IMAGES.styleHalfUp, IMAGES.stylePony, IMAGES.styleBraid, IMAGES.styleFlower, IMAGES.styleKnot], durationMinutes: 180, price: 5000000, priceType: "range", priceMax: 8000000, depositEnabled: true, depositType: "percent", depositValue: 20, bookingEnabled: true, order: 10, isActive: true },

    // Braids
    { id: "svc_box_braids", slug: "box-braids", nameFa: "بافت باکس", nameEn: "Box Braids", categoryId: "cat_braids", description: "بافت آفریقایی با موی اضافه", image: IMAGES.baftCover, gallery: BAFT_GALLERY, durationMinutes: 240, price: 3500000, priceType: "fixed", depositEnabled: true, depositType: "percent", depositValue: 25, bookingEnabled: true, order: 11, isActive: true },
    { id: "svc_cornrows", slug: "cornrows", nameFa: "بافت کف سر", nameEn: "Cornrows", categoryId: "cat_braids", description: "کورنرو با طراحی هندسی", image: IMAGES.baftBunFront, gallery: BAFT_GALLERY, durationMinutes: 90, price: 1800000, priceType: "fixed", depositEnabled: false, depositType: "fixed", depositValue: 0, bookingEnabled: true, order: 12, isActive: true },

    // Nail
    { id: "svc_gel_ext", slug: "gel-extension", nameFa: "کاشت ژل", nameEn: "Gel Extension", categoryId: "cat_nail", description: "کاشت ژل با فرم دلخواه", image: IMAGES.nailCover, gallery: NAIL_GALLERY, durationMinutes: 90, price: 1500000, priceType: "fixed", depositEnabled: false, depositType: "fixed", depositValue: 0, bookingEnabled: true, order: 13, isActive: true, featured: true },
    { id: "svc_manicure", slug: "manicure", nameFa: "مانیکور روسی", nameEn: "Russian Manicure", categoryId: "cat_nail", description: "مانیکور دقیق با ابزار روسی", image: IMAGES.nailLavender, gallery: NAIL_GALLERY, durationMinutes: 60, price: 800000, priceType: "fixed", depositEnabled: false, depositType: "fixed", depositValue: 0, bookingEnabled: true, order: 14, isActive: true },
    { id: "svc_nail_art", slug: "nail-art", nameFa: "طراحی ناخن", nameEn: "Nail Art", categoryId: "cat_nail", description: "دیزاین مینیمال تا فانتزی", image: IMAGES.nailOliveStrawberry, gallery: NAIL_GALLERY, durationMinutes: 45, price: 600000, priceType: "fixed", depositEnabled: false, depositType: "fixed", depositValue: 0, bookingEnabled: true, order: 15, isActive: true },

    // Lash Line
    { id: "svc_ben_moje", slug: "lash-line-enhancement", nameFa: "بن مژه", nameEn: "Lash Line Enhancement", categoryId: "cat_lash_line", description: "تقویت خط مژه با پیگمنت طبیعی", image: IMAGES.bonCover, gallery: BON_GALLERY, durationMinutes: 90, price: 3500000, priceType: "fixed", depositEnabled: true, depositType: "percent", depositValue: 30, bookingEnabled: true, order: 16, isActive: true },
    { id: "svc_eyeliner", slug: "permanent-eyeliner", nameFa: "خط چشم دائم", nameEn: "Permanent Eyeliner", categoryId: "cat_lash_line", description: "خط چشم کلاسیک و دنباله‌دار", image: IMAGES.bonEyelinerCinematic, gallery: BON_GALLERY, durationMinutes: 120, price: 4500000, priceType: "fixed", depositEnabled: true, depositType: "percent", depositValue: 30, bookingEnabled: true, order: 17, isActive: true },

    // Lip Blush
    { id: "svc_lip_blush", slug: "lip-blush-service", nameFa: "شیدینگ لب", nameEn: "Lip Blush", categoryId: "cat_lip_blush", description: "رژ لب دائم با طیف نود تا رزی", image: IMAGES.lipCover, gallery: LIP_GALLERY, durationMinutes: 120, price: 5000000, priceType: "fixed", depositEnabled: true, depositType: "percent", depositValue: 30, bookingEnabled: true, order: 18, isActive: true },
    { id: "svc_lip_contour", slug: "lip-contour", nameFa: "کانتور لب", nameEn: "Lip Contour", categoryId: "cat_lip_blush", description: "مرز لب دقیق و حجم‌دهی", image: IMAGES.lipBeforeAfterRosy, gallery: LIP_GALLERY, durationMinutes: 90, price: 4000000, priceType: "fixed", depositEnabled: true, depositType: "percent", depositValue: 25, bookingEnabled: true, order: 19, isActive: true },

    // Brow Pigmentation - 6 techniques
    { id: "svc_phi_brows", slug: "phi-brows-service", nameFa: "فیبروز ابرو", nameEn: "PhiBrows", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_phi_brows", description: "تار مویی فیبروز با سوزن نانو", image: IMAGES.pigHero, gallery: PIG_GALLERY, durationMinutes: 120, price: 5500000, priceType: "fixed", depositEnabled: true, depositType: "percent", depositValue: 30, bookingEnabled: true, order: 20, isActive: true, featured: true },
    { id: "svc_microblade", slug: "microblading-service", nameFa: "میکروبلیدینگ", nameEn: "Microblading", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_microblading", description: "میکروبلیدینگ کلاسیک", image: IMAGES.pigResultA, gallery: PIG_GALLERY, durationMinutes: 120, price: 4800000, priceType: "fixed", depositEnabled: true, depositType: "percent", depositValue: 30, bookingEnabled: true, order: 21, isActive: true },
    { id: "svc_machine", slug: "machine-brows-service", nameFa: "میکرو ابرو با دستگاه", nameEn: "Machine Brows", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_machine_brows", description: "پودر بروز با دستگاه", image: IMAGES.pigResultB, gallery: PIG_GALLERY, durationMinutes: 90, price: 4200000, priceType: "fixed", depositEnabled: true, depositType: "percent", depositValue: 25, bookingEnabled: true, order: 22, isActive: true },
    { id: "svc_shading", slug: "brow-shading-service", nameFa: "شیدینگ ابرو", nameEn: "Brow Shading", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_brow_shading", description: "سایه ابرو مخملی", image: IMAGES.pigBeforeAfterDetail, gallery: PIG_GALLERY, durationMinutes: 90, price: 4000000, priceType: "fixed", depositEnabled: true, depositType: "percent", depositValue: 25, bookingEnabled: true, order: 23, isActive: true },
    { id: "svc_nano", slug: "nano-brows-service", nameFa: "نانو بروز", nameEn: "Nano Brows", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_nano_brows", description: "نانو استروک فوق ظریف", image: IMAGES.pigNaturalC, gallery: PIG_GALLERY, durationMinutes: 150, price: 6000000, priceType: "fixed", depositEnabled: true, depositType: "percent", depositValue: 30, bookingEnabled: true, order: 24, isActive: true, featured: true },
    { id: "svc_combo", slug: "combo-brows-service", nameFa: "تکنیک ترکیبی ابرو", nameEn: "Combination Brows", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_combination", description: "ترکیب تار و سایه برای عمق طبیعی", image: IMAGES.pigCompareFull, gallery: PIG_GALLERY, durationMinutes: 150, price: 5800000, priceType: "fixed", depositEnabled: true, depositType: "percent", depositValue: 30, bookingEnabled: true, order: 25, isActive: true, featured: true },

    // Lash Lift
    // لیفت/لمینت مژه و اکستنشن مژه — زیردسته‌های «لاین تخصصی پیگمنتیشن ابرو»
    { id: "svc_lash_lift", slug: "lash-lift-service", nameFa: "لیفت مژه", nameEn: "Lash Lift", categoryId: "cat_brow_pigmentation", subCategoryId: "cat_lash_lift", description: "فر مژه با کراتین", image: IMAGES.lashLiftCover, gallery: [IMAGES.lashLiftResult, MEDIA.lashLiftProcess], durationMinutes: 60, price: 1500000, priceType: "fixed", depositEnabled: false, depositType: "fixed", depositValue: 0, bookingEnabled: true, order: 26, isActive: true },
    { id: "svc_lash_laminate", slug: "lash-lamination", nameFa: "لمینت مژه", nameEn: "Lash Lamination", categoryId: "cat_brow_pigmentation", subCategoryId: "cat_lash_lift", description: "لمینت و رنگ مژه", image: IMAGES.makeup, gallery: [IMAGES.makeup], durationMinutes: 75, price: 1800000, priceType: "fixed", depositEnabled: false, depositType: "fixed", depositValue: 0, bookingEnabled: true, order: 27, isActive: true },

    // Lash Extension
    { id: "svc_classic_ext", slug: "classic-extension", nameFa: "اکستنشن کلاسیک", nameEn: "Classic Extension", categoryId: "cat_brow_pigmentation", subCategoryId: "cat_lash_ext", description: "تار به تار طبیعی", image: IMAGES.lashExtCover, gallery: [IMAGES.lashExtResult, MEDIA.lashExtProcess1, MEDIA.lashExtProcess2], durationMinutes: 90, price: 2000000, priceType: "fixed", depositEnabled: true, depositType: "percent", depositValue: 20, bookingEnabled: true, order: 28, isActive: true },
    { id: "svc_volume_ext", slug: "volume-extension", nameFa: "اکستنشن والیوم", nameEn: "Volume Extension", categoryId: "cat_brow_pigmentation", subCategoryId: "cat_lash_ext", description: "فن 3D تا 6D", image: IMAGES.lashExtCover, gallery: [IMAGES.lashExtResult, MEDIA.lashExtProcess1, MEDIA.lashExtProcess2], durationMinutes: 120, price: 2800000, priceType: "fixed", depositEnabled: true, depositType: "percent", depositValue: 20, bookingEnabled: true, order: 29, isActive: true },
    { id: "svc_mega_ext", slug: "mega-volume", nameFa: "مگاوالیوم", nameEn: "Mega Volume", categoryId: "cat_brow_pigmentation", subCategoryId: "cat_lash_ext", description: "پر و مخملی", image: IMAGES.lashExtCover, gallery: [IMAGES.lashExtResult, MEDIA.lashExtProcess1, MEDIA.lashExtProcess2], durationMinutes: 150, price: 3500000, priceType: "fixed", depositEnabled: true, depositType: "percent", depositValue: 25, bookingEnabled: true, order: 30, isActive: true },
  ];
  return services;
}

export function seedSpecialists(): Specialist[] {
  const makeHours = (offDays: number[] = []): any => {
    // Persian week: Sat(0)-Fri(6) mapped to JS: need mapping
    // Specialist works Sat-Wed 09-18, Thu 09-14, Fri off
    return [0, 1, 2, 3, 4, 5, 6].map((d) => {
      if (offDays.includes(d)) return { dayOfWeek: d, isWorking: false, start: "09:00", end: "18:00" };
      if (d === 6) return { dayOfWeek: d, isWorking: false, start: "09:00", end: "18:00" }; // Friday off
      if (d === 5) return { dayOfWeek: d, isWorking: true, start: "09:00", end: "14:00" }; // Thursday half
      return { dayOfWeek: d, isWorking: true, start: "09:00", end: "19:00" };
    });
  };

  return [
    { id: "sp_1", name: "لیندا جعفرپناه", role: "موسس و مدیر هنری", bio: "بنیان‌گذار لیندا، متخصص پیگمنتیشن و رنگ با ۱۵ سال تجربه بین‌المللی.", image: IMAGES.brandModel, categoryIds: ["cat_brow_pigmentation", "cat_hair_color", "cat_lash_line", "cat_lip_blush"], isActive: true, workingHours: makeHours(), capacityPerSlot: 1 },
    { id: "sp_2", name: "سارا رحیمی", role: "آتلیه رنگ", bio: "بالیاژ و لایت تخصصی، مدرس بین‌المللی رنگ.", image: IMAGES.color, categoryIds: ["cat_hair_color", "cat_hair_styling"], isActive: true, workingHours: makeHours([0]), capacityPerSlot: 1 },
    { id: "sp_3", name: "نگار عباسی", role: "استایلیست مو", bio: "کوتاهی و شنیون عروس، برنده جشنواره استایل ۱۴۰۲.", image: IMAGES.hair, categoryIds: ["cat_hair_cut", "cat_hair_styling", "cat_braids"], isActive: true, workingHours: makeHours(), capacityPerSlot: 1 },
    { id: "sp_4", name: "آوا کریمی", role: "ناخن و مژه", bio: "ناخن‌کار حرفه‌ای و مژه‌کار والیوم.", image: IMAGES.nails, categoryIds: ["cat_nail", "cat_brow_pigmentation", "cat_lash_lift", "cat_lash_ext"], isActive: true, workingHours: makeHours(), capacityPerSlot: 2 },
  ];
}

export function seedLookbook(): LookbookItem[] {
  return [
    { id: "lb_1", titleFa: "رنگ کامل — نمای سینمایی", description: "پوشش یکدست قهوه‌ای گرم با گلاس", categoryId: "cat_hair_color", serviceName: "رنگ کامل", serviceId: "svc_color_full", mediaType: "single", image: IMAGES.colorCover, featured: true, isActive: true, order: 1, createdAt: new Date().toISOString() },
    { id: "lb_2", titleFa: "کوتاهی لیر", description: "کوتاهی لایه‌ای هایلایت — نمای سینمایی", categoryId: "cat_hair_cut", serviceName: "کوتاهی بانوان", serviceId: "svc_cut_w", mediaType: "single", image: IMAGES.kutCover, featured: false, isActive: true, order: 2, createdAt: new Date().toISOString() },
    { id: "lb_3", titleFa: "شنیون عروس", description: "شنیون کلاسیک با تاج مروارید", categoryId: "cat_hair_styling", serviceName: "شنیون عروس", serviceId: "svc_bridal_hair", mediaType: "single", image: IMAGES.styleBridal, featured: true, isActive: true, order: 3, createdAt: new Date().toISOString() },
    { id: "lb_style_halfup", titleFa: "نیم‌آپ ادیتوریال", description: "نیم‌آپ با موج‌های آزاد و حجم طبیعی روی موی بالیاژ", categoryId: "cat_hair_styling", serviceName: "براشینگ و استایل", serviceId: "svc_styling", mediaType: "single", image: IMAGES.styleHalfUp, featured: false, isActive: true, order: 16, createdAt: new Date().toISOString() },
    { id: "lb_style_pony", titleFa: "پونی‌تل بلند با حجم", description: "پونی‌تل بلند و پف‌دار با فرم‌دهی ادیتوریال", categoryId: "cat_hair_styling", serviceName: "براشینگ و استایل", serviceId: "svc_styling", mediaType: "single", image: IMAGES.stylePony, featured: false, isActive: true, order: 17, createdAt: new Date().toISOString() },
    { id: "lb_style_braid", titleFa: "بافت روی سر با موج", description: "بافت دوگانه روی سر که به موج‌های کاراملی ادامه می‌یابد", categoryId: "cat_hair_styling", serviceName: "براشینگ و استایل", serviceId: "svc_styling", mediaType: "single", image: IMAGES.styleBraid, featured: false, isActive: true, order: 18, createdAt: new Date().toISOString() },
    { id: "lb_style_flower", titleFa: "استایل بافت‌دار با گل", description: "بافت جانبی گل‌دار؛ مناسب عروس و مناسبت‌ها", categoryId: "cat_hair_styling", serviceName: "شنیون عروس", serviceId: "svc_bridal_hair", mediaType: "single", image: IMAGES.styleFlower, featured: false, isActive: true, order: 19, createdAt: new Date().toISOString() },
    { id: "lb_style_knot", titleFa: "شانپیل امضایی", description: "گره بافته‌شده برای استایل‌های شبانه و ادیتوریال", categoryId: "cat_hair_styling", serviceName: "براشینگ و استایل", serviceId: "svc_styling", mediaType: "single", image: IMAGES.styleKnot, featured: false, isActive: true, order: 20, createdAt: new Date().toISOString() },
    { id: "lb_4", titleFa: "فیبروز طبیعی", description: "فیبروز ابرو با تار نانو", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_phi_brows", serviceName: "فیبروز ابرو", serviceId: "svc_phi_brows", mediaType: "beforeAfter", beforeImage: IMAGES.pigSessionBefore, afterImage: IMAGES.pigSessionAfter, featured: true, isActive: true, order: 4, createdAt: new Date().toISOString() },
    { id: "lb_5", titleFa: "ترکیب ابرو", description: "کامبینیشن بروز با شیدینگ", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_combination", serviceName: "تکنیک ترکیبی", serviceId: "svc_combo", mediaType: "beforeAfter", beforeImage: IMAGES.pigNaturalA, afterImage: IMAGES.pigResultA, featured: false, isActive: true, order: 5, createdAt: new Date().toISOString() },
    { id: "lb_6", titleFa: "مانیکور شامپاین", description: "کاشت ژل با طراحی مینیمال", categoryId: "cat_nail", serviceName: "کاشت ژل", serviceId: "svc_gel_ext", mediaType: "single", image: IMAGES.nailCover, featured: false, isActive: true, order: 6, createdAt: new Date().toISOString() },
    { id: "lb_7", titleFa: "جلسه بن مژه", description: "ویدیویی از لحظه‌های جلسه بن مژه", categoryId: "cat_lash_line", serviceName: "بن مژه", serviceId: "svc_ben_moje", mediaType: "video", videoUrl: MEDIA.bonProcess, featured: true, isActive: true, order: 7, createdAt: new Date().toISOString() },
    { id: "lb_8", titleFa: "رژ لب دائم", description: "شیدینگ لب نود", categoryId: "cat_lip_blush", serviceName: "شیدینگ لب", serviceId: "svc_lip_blush", mediaType: "single", image: IMAGES.lipCover, featured: false, isActive: true, order: 8, createdAt: new Date().toISOString() },
    { id: "lb_9", titleFa: "لیفت مژه", description: "لیفت و لمینت مژه — قبل، حین و بعد", categoryId: "cat_brow_pigmentation", subCategoryId: "cat_lash_lift", serviceName: "لیفت مژه", serviceId: "svc_lash_lift", mediaType: "single", image: IMAGES.lashLiftResult, featured: false, isActive: true, order: 9, createdAt: new Date().toISOString() },
    { id: "lb_10", titleFa: "اکستنشن والیوم", description: "نتیجه قبل و بعد اکستنشن والیوم", categoryId: "cat_brow_pigmentation", subCategoryId: "cat_lash_ext", serviceName: "اکستنشن والیوم", serviceId: "svc_volume_ext", mediaType: "single", image: IMAGES.lashExtResult, featured: true, isActive: true, order: 10, createdAt: new Date().toISOString() },
    { id: "lb_11", titleFa: "رنگ مو ویدیو", description: "پروسه بالیاژ از نزدیک — ویدیو", categoryId: "cat_hair_color", serviceName: "بالیاژ", serviceId: "svc_bal", mediaType: "video", videoUrl: MEDIA.colorSilverStreaks, featured: false, isActive: true, order: 11, createdAt: new Date().toISOString() },
    { id: "lb_12", titleFa: "بافت هلندی", description: "بافت کف سر هلندی — نمای سینمایی", categoryId: "cat_braids", serviceName: "بافت کف سر", serviceId: "svc_cornrows", mediaType: "single", image: IMAGES.baftCover, featured: false, isActive: true, order: 12, createdAt: new Date().toISOString() },
    { id: "lb_13", titleFa: "پروسه لیفت مژه", description: "ویدیوی کوتاه از مراحل لیفت و لمینت مژه", categoryId: "cat_brow_pigmentation", subCategoryId: "cat_lash_lift", serviceName: "لیفت مژه", serviceId: "svc_lash_lift", mediaType: "video", videoUrl: MEDIA.lashLiftProcess, featured: false, isActive: true, order: 13, createdAt: new Date().toISOString() },
    { id: "lb_14", titleFa: "پروسه اکستنشن مژه ۱", description: "ویدیوی کوتاه از مراحل اکستنشن مژه", categoryId: "cat_brow_pigmentation", subCategoryId: "cat_lash_ext", serviceName: "اکستنشن والیوم", serviceId: "svc_volume_ext", mediaType: "video", videoUrl: MEDIA.lashExtProcess1, featured: false, isActive: true, order: 14, createdAt: new Date().toISOString() },
    { id: "lb_15", titleFa: "پروسه اکستنشن مژه ۲", description: "ویدیوی کوتاه از مراحل اکستنشن مژه", categoryId: "cat_brow_pigmentation", subCategoryId: "cat_lash_ext", serviceName: "اکستنشن والیوم", serviceId: "svc_volume_ext", mediaType: "video", videoUrl: MEDIA.lashExtProcess2, featured: false, isActive: true, order: 15, createdAt: new Date().toISOString() },
    { id: "lb_pig_phi", titleFa: "فیبروز ابرو امضایی", description: "تارهای فیبروزی ظریف و پر از فرم با متد فی", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_phi_brows", serviceName: "فیبروز ابرو", serviceId: "svc_phi_brows", mediaType: "single", image: IMAGES.pigHero, featured: false, isActive: true, order: 21, createdAt: new Date().toISOString() },
    { id: "lb_pig_nano", titleFa: "تارهای طبیعی", description: "نانو بروز؛ تارهایی که با ابروی واقعی اشتباه گرفته می‌شوند", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_nano_brows", serviceName: "نانو بروز", serviceId: "svc_nano", mediaType: "single", image: IMAGES.pigNaturalB, featured: false, isActive: true, order: 22, createdAt: new Date().toISOString() },
    { id: "lb_pig_machine", titleFa: "فرم دقیق و پر", description: "پودر بروز با دستگاه؛ خطوط قاطع و حجم یکنواخت", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_machine_brows", serviceName: "میکرو ابرو با دستگاه", serviceId: "svc_machine", mediaType: "single", image: IMAGES.pigResultB, featured: false, isActive: true, order: 23, createdAt: new Date().toISOString() },
    { id: "lb_pig_ba1", titleFa: "قبل و بعد — ۱", description: "مقایسه قبل و بعد؛ فرم تازه‌شده ابرو", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_microblading", serviceName: "میکروبلیدینگ", serviceId: "svc_microblade", mediaType: "single", image: IMAGES.pigBeforeAfter1, featured: false, isActive: true, order: 24, createdAt: new Date().toISOString() },
    { id: "lb_pig_ba2", titleFa: "قبل و بعد — ۲", description: "مقایسه پیش و پس از سایه‌گذاری", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_brow_shading", serviceName: "شیدینگ ابرو", serviceId: "svc_shading", mediaType: "single", image: IMAGES.pigBeforeAfter2, featured: false, isActive: true, order: 25, createdAt: new Date().toISOString() },
    { id: "lb_pig_ba3", titleFa: "قبل و بعد — ۳", description: "مقایسه زاویه‌ای پیش و پس از اجرا", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_microblading", serviceName: "میکروبلیدینگ", serviceId: "svc_microblade", mediaType: "single", image: IMAGES.pigBeforeAfter3, featured: false, isActive: true, order: 26, createdAt: new Date().toISOString() },
    { id: "lb_pig_compare", titleFa: "مقایسه کامل چهره", description: "چهره کامل پیش و پس از پیگمنتیشن", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_combination", serviceName: "تکنیک ترکیبی", serviceId: "svc_combo", mediaType: "single", image: IMAGES.pigCompareFull, featured: false, isActive: true, order: 27, createdAt: new Date().toISOString() },
    { id: "lb_pig_detail", titleFa: "نزدیک‌نگری", description: "جزئیات نتیجه در نمای نزدیک", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_brow_shading", serviceName: "شیدینگ ابرو", serviceId: "svc_shading", mediaType: "single", image: IMAGES.pigBeforeAfterDetail, featured: false, isActive: true, order: 28, createdAt: new Date().toISOString() },
    { id: "lb_pig_ba4", titleFa: "قبل و بعد با چشمان بسته", description: "نتیجه نهایی با فرم ابریشمی", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_microblading", serviceName: "میکروبلیدینگ", serviceId: "svc_microblade", mediaType: "single", image: IMAGES.pigBeforeAfter4, featured: false, isActive: true, order: 29, createdAt: new Date().toISOString() },
    { id: "lb_pig_ba5", titleFa: "خط و فرم دقیق", description: "قبل و بعد؛ خط تمیز و فرم دقیق ابرو", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_microblading", serviceName: "میکروبلیدینگ", serviceId: "svc_microblade", mediaType: "single", image: IMAGES.pigBeforeAfter5, featured: false, isActive: true, order: 30, createdAt: new Date().toISOString() },
    { id: "lb_pig_design", titleFa: "طراحی اولیه ابرو", description: "طراحی خط و فرم ابرو پیش از اجرا", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_microblading", serviceName: "میکروبلیدینگ", serviceId: "svc_microblade", mediaType: "single", image: IMAGES.pigDesignMarker, featured: false, isActive: true, order: 31, createdAt: new Date().toISOString() },
    { id: "lb_pig_chair", titleFa: "لحظه تحویل نتیجه", description: "نتیجه نهایی در سالن، لحظه تحویل", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_combination", serviceName: "تکنیک ترکیبی", serviceId: "svc_combo", mediaType: "single", image: IMAGES.pigSalonChair, featured: false, isActive: true, order: 32, createdAt: new Date().toISOString() },
    { id: "lb_pig_video_result", titleFa: "ویدیوی نتیجه", description: "نزدیک‌نگری به ابروی نهایی — ویدیو", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_brow_shading", serviceName: "شیدینگ ابرو", serviceId: "svc_shading", mediaType: "video", videoUrl: MEDIA.pigResult, featured: false, isActive: true, order: 33, createdAt: new Date().toISOString() },
    { id: "lb_pig_video_p1", titleFa: "ویدیوی فرآیند ۱", description: "برس‌کشی و فینیشینگ — ویدیو", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_microblading", serviceName: "میکروبلیدینگ", serviceId: "svc_microblade", mediaType: "video", videoUrl: MEDIA.pigProcess1, featured: false, isActive: true, order: 34, createdAt: new Date().toISOString() },
    { id: "lb_pig_video_p2", titleFa: "ویدیوی فرآیند ۲", description: "برس‌کشی تارهای ابرو — ویدیو", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_brow_shading", serviceName: "شیدینگ ابرو", serviceId: "svc_shading", mediaType: "video", videoUrl: MEDIA.pigProcess2, featured: false, isActive: true, order: 35, createdAt: new Date().toISOString() },
    { id: "lb_nail_redheart", titleFa: "فرانس قرمز", description: "فرانس قرمز با اکسنت قلب", categoryId: "cat_nail", serviceName: "طراحی ناخن", serviceId: "svc_nail_art", mediaType: "single", image: IMAGES.nailRedHeart, featured: false, isActive: true, order: 36, createdAt: new Date().toISOString() },
    { id: "lb_nail_redcherry", titleFa: "طرح گیلاس", description: "فرانس قرمز با مایو گیلاس", categoryId: "cat_nail", serviceName: "طراحی ناخن", serviceId: "svc_nail_art", mediaType: "single", image: IMAGES.nailRedCherry, featured: false, isActive: true, order: 37, createdAt: new Date().toISOString() },
    { id: "lb_nail_lavender", titleFa: "فرانس لاوندر", description: "فرانس لاوندری با طرح گل", categoryId: "cat_nail", serviceName: "طراحی ناخن", serviceId: "svc_nail_art", mediaType: "single", image: IMAGES.nailLavender, featured: false, isActive: true, order: 38, createdAt: new Date().toISOString() },
    { id: "lb_nail_olive", titleFa: "زیتونی و توت‌فرنگی", description: "فرانس زیتونی طلایی با طراحی توت‌فرنگی", categoryId: "cat_nail", serviceName: "طراحی ناخن", serviceId: "svc_nail_art", mediaType: "single", image: IMAGES.nailOliveStrawberry, featured: false, isActive: true, order: 39, createdAt: new Date().toISOString() },
    { id: "lb_nail_navy", titleFa: "سرمه‌ای و خط سفید", description: "سرمه‌ای با خط سفید و اکسنت گل", categoryId: "cat_nail", serviceName: "طراحی ناخن", serviceId: "svc_nail_art", mediaType: "single", image: IMAGES.nailNavyLine, featured: false, isActive: true, order: 40, createdAt: new Date().toISOString() },
    { id: "lb_nail_wine", titleFa: "سرخ قهوه‌ای و لئوپارد", description: "فرانس سرخ‌تیره با لئوپارد و اکسنت سفید", categoryId: "cat_nail", serviceName: "طراحی ناخن", serviceId: "svc_nail_art", mediaType: "single", image: IMAGES.nailWineLeopard, featured: false, isActive: true, order: 41, createdAt: new Date().toISOString() },
    { id: "lb_lip_hero", titleFa: "لب‌های سینمایی", description: "رژ لب دائم با تون صورتی-پتال؛ نمای کامل چهره", categoryId: "cat_lip_blush", serviceName: "شیدینگ لب", serviceId: "svc_lip_blush", mediaType: "single", image: IMAGES.lipHeroFace, featured: false, isActive: true, order: 42, createdAt: new Date().toISOString() },
    { id: "lb_lip_session", titleFa: "در حال جلسه", description: "جلسه رژ لب دائم — نقش زنده در اتاق", categoryId: "cat_lip_blush", serviceName: "شیدینگ لب", serviceId: "svc_lip_blush", mediaType: "single", image: IMAGES.lipSession, featured: false, isActive: true, order: 43, createdAt: new Date().toISOString() },
    { id: "lb_lip_ba_coral", titleFa: "قبل و بعد — مرجانی", description: "لب مرجانی طبیعی؛ قبل و بعد جلسه", categoryId: "cat_lip_blush", serviceName: "شیدینگ لب", serviceId: "svc_lip_blush", mediaType: "single", image: IMAGES.lipBeforeAfterCoral, featured: false, isActive: true, order: 44, createdAt: new Date().toISOString() },
    { id: "lb_lip_ba_rosey", titleFa: "قبل و بعد — رازی", description: "رژ لب رازی با مرز دقیق و حجم‌دهی", categoryId: "cat_lip_blush", serviceName: "کانتور لب", serviceId: "svc_lip_contour", mediaType: "single", image: IMAGES.lipBeforeAfterRosy, featured: false, isActive: true, order: 45, createdAt: new Date().toISOString() },
    { id: "lb_lip_raspberry", titleFa: "توت‌فرنگی مات", description: "رژ لب توت‌فرنگی مات", categoryId: "cat_lip_blush", serviceName: "شیدینگ لب", serviceId: "svc_lip_blush", mediaType: "single", image: IMAGES.lipMatteRaspberry, featured: false, isActive: true, order: 46, createdAt: new Date().toISOString() },
    { id: "lb_lip_deepred", titleFa: "سرخ تیره", description: "رژ لب سرخ تیره مات — نمای نزدیک", categoryId: "cat_lip_blush", serviceName: "شیدینگ لب", serviceId: "svc_lip_blush", mediaType: "single", image: IMAGES.lipDeepRed, featured: false, isActive: true, order: 47, createdAt: new Date().toISOString() },
    { id: "lb_lip_ba_red", titleFa: "قبل و بعد — سرخ", description: "رژ لب سرخ؛ نتیجه قبل و بعد", categoryId: "cat_lip_blush", serviceName: "شیدینگ لب", serviceId: "svc_lip_blush", mediaType: "single", image: IMAGES.lipBeforeAfterRed, featured: false, isActive: true, order: 48, createdAt: new Date().toISOString() },
    { id: "lb_lip_ba_matte", titleFa: "قبل و بعد — مات", description: "شیدینگ لب مات؛ نتیجه قبل و بعد", categoryId: "cat_lip_blush", serviceName: "شیدینگ لب", serviceId: "svc_lip_blush", mediaType: "single", image: IMAGES.lipBeforeAfterMatte, featured: false, isActive: true, order: 49, createdAt: new Date().toISOString() },
    { id: "lb_lip_pinkmatte", titleFa: "صورتی مات", description: "رژ لب صورتی طبیعی مات", categoryId: "cat_lip_blush", serviceName: "شیدینگ لب", serviceId: "svc_lip_blush", mediaType: "single", image: IMAGES.lipPinkMatte, featured: false, isActive: true, order: 50, createdAt: new Date().toISOString() },
    { id: "lb_lip_natural", titleFa: "صورتی طبیعی", description: "رژ لب صورتی طبیعی — نتیجه نهایی", categoryId: "cat_lip_blush", serviceName: "شیدینگ لب", serviceId: "svc_lip_blush", mediaType: "single", image: IMAGES.lipNaturalPink, featured: false, isActive: true, order: 51, createdAt: new Date().toISOString() },
    { id: "lb_lip_soft", titleFa: "صورتی ملایم", description: "رژ لب صورتی ملایم و طبیعی", categoryId: "cat_lip_blush", serviceName: "شیدینگ لب", serviceId: "svc_lip_blush", mediaType: "single", image: IMAGES.lipSoftPink, featured: false, isActive: true, order: 52, createdAt: new Date().toISOString() },
    { id: "lb_lip_pale", titleFa: "نود طبیعی", description: "رژ لب نود — تون طبیعی", categoryId: "cat_lip_blush", serviceName: "شیدینگ لب", serviceId: "svc_lip_blush", mediaType: "single", image: IMAGES.lipPaleNatural, featured: false, isActive: true, order: 53, createdAt: new Date().toISOString() },
    { id: "lb_lip_redresult", titleFa: "سرخ", description: "رژ لب سرخ — عکس جلسه", categoryId: "cat_lip_blush", serviceName: "شیدینگ لب", serviceId: "svc_lip_blush", mediaType: "single", image: IMAGES.lipRedResult, featured: false, isActive: true, order: 54, createdAt: new Date().toISOString() },
    { id: "lb_lip_swatch", titleFa: "سرخ با سواچ", description: "تون سرخ نهایی با نمونه رنگ", categoryId: "cat_lip_blush", serviceName: "کانتور لب", serviceId: "svc_lip_contour", mediaType: "single", image: IMAGES.lipSwatchRed, featured: false, isActive: true, order: 55, createdAt: new Date().toISOString() },
    { id: "lb_lip_before", titleFa: "قبل از جلسه", description: "لب طبیعی قبل از شروع جلسه", categoryId: "cat_lip_blush", serviceName: "شیدینگ لب", serviceId: "svc_lip_blush", mediaType: "single", image: IMAGES.lipBeforeNatural, featured: false, isActive: true, order: 56, createdAt: new Date().toISOString() },
    { id: "lb_bon_cover", titleFa: "بن مژه و خط چشم دائم", description: "نمای سینمایی از بن مژه و خط چشم دائم", categoryId: "cat_lash_line", serviceName: "بن مژه", serviceId: "svc_ben_moje", mediaType: "single", image: IMAGES.bonCover, featured: true, isActive: true, order: 57, createdAt: new Date().toISOString() },
    { id: "lb_bon_ba", titleFa: "قبل و بعد — بن مژه", description: "نتیجه قبل و بعد بن مژه", categoryId: "cat_lash_line", serviceName: "بن مژه", serviceId: "svc_ben_moje", mediaType: "single", image: IMAGES.bonBeforeAfter, featured: false, isActive: true, order: 58, createdAt: new Date().toISOString() },
    { id: "lb_bon_cinematic", titleFa: "خط چشم سینمایی", description: "خط چشم دائم با دنباله — نمای سینمایی", categoryId: "cat_lash_line", serviceName: "خط چشم دائم", serviceId: "svc_eyeliner", mediaType: "single", image: IMAGES.bonEyelinerCinematic, featured: false, isActive: true, order: 59, createdAt: new Date().toISOString() },
    { id: "lb_bon_natural", titleFa: "خط طبیعی مژه", description: "تقویت خط مژه با تون طبیعی", categoryId: "cat_lash_line", serviceName: "بن مژه", serviceId: "svc_ben_moje", mediaType: "single", image: IMAGES.bonEyesNatural, featured: false, isActive: true, order: 60, createdAt: new Date().toISOString() },
    { id: "lb_bon_process", titleFa: "جلسه بن مژه — ویدیو", description: "ویدیویی از لحظه‌های جلسه بن مژه", categoryId: "cat_lash_line", serviceName: "بن مژه", serviceId: "svc_ben_moje", mediaType: "video", videoUrl: MEDIA.bonProcess, featured: false, isActive: true, order: 61, createdAt: new Date().toISOString() },
    { id: "lb_bon_v1", titleFa: "نتیجه — بن مژه ۱", description: "ویدیوی نتیجه بن مژه", categoryId: "cat_lash_line", serviceName: "بن مژه", serviceId: "svc_ben_moje", mediaType: "video", videoUrl: MEDIA.bonResult1, featured: false, isActive: true, order: 62, createdAt: new Date().toISOString() },
    { id: "lb_bon_v2", titleFa: "نتیجه — خط چشم ۲", description: "ویدیوی نتیجه خط چشم دائم", categoryId: "cat_lash_line", serviceName: "خط چشم دائم", serviceId: "svc_eyeliner", mediaType: "video", videoUrl: MEDIA.bonResult2, featured: false, isActive: true, order: 63, createdAt: new Date().toISOString() },
    { id: "lb_bon_v3", titleFa: "نتیجه — خط چشم ۳", description: "ویدیوی نتیجه خط چشم دائم", categoryId: "cat_lash_line", serviceName: "خط چشم دائم", serviceId: "svc_eyeliner", mediaType: "video", videoUrl: MEDIA.bonResult3, featured: false, isActive: true, order: 64, createdAt: new Date().toISOString() },
    { id: "lb_bon_v4", titleFa: "نتیجه — بن مژه ۴", description: "ویدیوی نتیجه بن مژه", categoryId: "cat_lash_line", serviceName: "بن مژه", serviceId: "svc_ben_moje", mediaType: "video", videoUrl: MEDIA.bonResult4, featured: false, isActive: true, order: 65, createdAt: new Date().toISOString() },
    { id: "lb_baft_pink", titleFa: "بافت فانتزی صورتی", description: "بافت صورتی-قهوه‌ای با قلمه؛ استایل فانتزی", categoryId: "cat_braids", serviceName: "بافت باکس", serviceId: "svc_box_braids", mediaType: "single", image: IMAGES.baftFantasyPink, featured: false, isActive: true, order: 66, createdAt: new Date().toISOString() },
    { id: "lb_baft_updo", titleFa: "شانپیل بافت", description: "بافت کف سر به‌صورت گره بالای سر؛ مناسب مناسبت‌ها", categoryId: "cat_braids", serviceName: "بافت کف سر", serviceId: "svc_cornrows", mediaType: "single", image: IMAGES.baftUpdoKnot, featured: false, isActive: true, order: 67, createdAt: new Date().toISOString() },
    { id: "lb_baft_bun", titleFa: "گره بافت کف سر", description: "بافت مشکی با طرح هندسی — نمای روبه‌رو", categoryId: "cat_braids", serviceName: "بافت کف سر", serviceId: "svc_cornrows", mediaType: "single", image: IMAGES.baftBunFront, featured: false, isActive: true, order: 68, createdAt: new Date().toISOString() },
    { id: "lb_baft_rows", titleFa: "بافت دوقلو", description: "دو بافت بلند با کورنروی هندسی", categoryId: "cat_braids", serviceName: "بافت کف سر", serviceId: "svc_cornrows", mediaType: "single", image: IMAGES.baftRowsSide, featured: false, isActive: true, order: 69, createdAt: new Date().toISOString() },
    { id: "lb_kut_waves", titleFa: "استایل موج بلند", description: "موج‌های بلند مرکزی؛ استایل فانتزی", categoryId: "cat_hair_cut", serviceName: "کوتاهی بانوان", serviceId: "svc_cut_w", mediaType: "single", image: IMAGES.kutWavesSession, featured: false, isActive: true, order: 70, createdAt: new Date().toISOString() },
    { id: "lb_kut_hijab", titleFa: "نتیجه مشتری — حجاب", description: "کوتاهی طولی کاراملی با حجاب", categoryId: "cat_hair_cut", serviceName: "کوتاهی بانوان", serviceId: "svc_cut_w", mediaType: "single", image: IMAGES.kutHijabResult, featured: false, isActive: true, order: 71, createdAt: new Date().toISOString() },
    { id: "lb_kut_bob", titleFa: "بوب هایلایت", description: "بوب مرکزی با هایلایت نرم؛ فریم صورت", categoryId: "cat_hair_cut", serviceName: "چتری و فریم", serviceId: "svc_bangs", mediaType: "single", image: IMAGES.kutBobFront, featured: false, isActive: true, order: 72, createdAt: new Date().toISOString() },
    { id: "lb_kut_longf", titleFa: "استایل بلند مرکزی", description: "نتیجه موج‌های لایه‌ای بلند — نمای روبه‌رو", categoryId: "cat_hair_cut", serviceName: "کوتاهی بانوان", serviceId: "svc_cut_w", mediaType: "single", image: IMAGES.kutLongFront, featured: false, isActive: true, order: 73, createdAt: new Date().toISOString() },
    { id: "lb_kut_longb", titleFa: "موج بلند — نمای پشت", description: "نمای پشتی رنگ کاراملی بلند", categoryId: "cat_hair_cut", serviceName: "کوتاهی بانوان", serviceId: "svc_cut_w", mediaType: "single", image: IMAGES.kutLongBack, featured: false, isActive: true, order: 74, createdAt: new Date().toISOString() },
    { id: "lb_color_ashblonde", titleFa: "اش بلوند — نمای پشت", description: "بلوند آش یکدست با فرم لایه‌لایه از نمای پشت", categoryId: "cat_hair_color", serviceName: "بالیاژ فرانسوی", serviceId: "svc_bal", mediaType: "single", image: IMAGES.colorAshBlonde, featured: false, isActive: true, order: 75, createdAt: new Date().toISOString() },
    { id: "lb_color_caramel", titleFa: "بالیاژ کاراملی", description: "بالیاژ گرم با رشد طبیعی — نمای پشت", categoryId: "cat_hair_color", serviceName: "بالیاژ فرانسوی", serviceId: "svc_bal", mediaType: "single", image: IMAGES.colorCaramelBalayage, featured: false, isActive: true, order: 76, createdAt: new Date().toISOString() },
    { id: "lb_color_blond", titleFa: "بلوند کامل — نمای پشت", description: "پوشش یکدست بلوند طلایی با فرم بلند", categoryId: "cat_hair_color", serviceName: "رنگ کامل", serviceId: "svc_color_full", mediaType: "single", image: IMAGES.colorBlondeLengths, featured: false, isActive: true, order: 77, createdAt: new Date().toISOString() },
    { id: "lb_color_hl", titleFa: "هایلایت فریم صورت", description: "هایلایت‌های ظریف دور فریم صورت؛ نور و عمق", categoryId: "cat_hair_color", serviceName: "هایلایت و لولایت", serviceId: "svc_highlight", mediaType: "single", image: IMAGES.colorHighlightFront, featured: false, isActive: true, order: 78, createdAt: new Date().toISOString() },
    { id: "lb_color_ashbob", titleFa: "فرم اش کوتاه — نمای پشت", description: "فرم کوتاه یکدست آش با سطح صاف", categoryId: "cat_hair_color", serviceName: "بالیاژ فرانسوی", serviceId: "svc_bal", mediaType: "single", image: IMAGES.colorAshBob, featured: false, isActive: true, order: 79, createdAt: new Date().toISOString() },
    { id: "lb_color_silver", titleFa: "بالیاژ سیلور", description: "گرادیانت سرد سیلور از ریشه تا نوک", categoryId: "cat_hair_color", serviceName: "آمبره و سامبره", serviceId: "svc_omb", mediaType: "single", image: IMAGES.colorSilverBalayage, featured: false, isActive: true, order: 80, createdAt: new Date().toISOString() },
    { id: "lb_color_salon", titleFa: "بلوند سالنی", description: "نتیجه بلوند طبیعی؛ لحظه تحویل در سالن", categoryId: "cat_hair_color", serviceName: "رنگ کامل", serviceId: "svc_color_full", mediaType: "single", image: IMAGES.colorBlondeSalon, featured: false, isActive: true, order: 81, createdAt: new Date().toISOString() },
    { id: "lb_color_v_bob", titleFa: "ویدیوی بلوند فریم", description: "بلوند فریم با فرم صاف — ویدیوی نتیجه", categoryId: "cat_hair_color", serviceName: "بالیاژ فرانسوی", serviceId: "svc_bal", mediaType: "video", videoUrl: MEDIA.colorBobBlonde, featured: false, isActive: true, order: 82, createdAt: new Date().toISOString() },
    { id: "lb_color_v_ash", titleFa: "ویدیوی بلوند آش", description: "بلوند آش بلند با حرکت سبک — ویدیو", categoryId: "cat_hair_color", serviceName: "رنگ کامل", serviceId: "svc_color_full", mediaType: "video", videoUrl: MEDIA.colorAshLengths, featured: false, isActive: true, order: 83, createdAt: new Date().toISOString() },
    { id: "lb_color_v_profile", titleFa: "ویدیوی هایلایت سیلور", description: "هایلایت‌های سیلور از نمای جانبی — ویدیوی کوتاه", categoryId: "cat_hair_color", serviceName: "هایلایت و لولایت", serviceId: "svc_highlight", mediaType: "video", videoUrl: MEDIA.colorSilverProfile, featured: false, isActive: true, order: 84, createdAt: new Date().toISOString() },
    { id: "lb_color_v_wavy", titleFa: "ویدیوی موج سیلور", description: "موج‌های سیلور-بلوند از نمای پشت — ویدیو", categoryId: "cat_hair_color", serviceName: "بالیاژ فرانسوی", serviceId: "svc_bal", mediaType: "video", videoUrl: MEDIA.colorWavySilver, featured: false, isActive: true, order: 85, createdAt: new Date().toISOString() },
  ];
}

// ---- یک‌باره‌سازی (migration) دارایی‌های لیفت مژه ----
// رکوردهای سیدهای قدیمی در localStorage قبلاً ذخیره شده‌اند؛ با این توابع
// کاور جدید بدون نیاز به رست دستی روی آن‌ها اعمال می‌شود (idempotent).

export function migrateLiftCategories(categories: ServiceCategory[]): ServiceCategory[] {
  return categories.map((c) => (c.id === "cat_lash_lift" ? { ...c, image: IMAGES.lashLiftCover } : c));
}

export function migrateLiftServices(services: Service[]): Service[] {
  return services.map((s) =>
    s.id === "svc_lash_lift"
      ? { ...s, image: IMAGES.lashLiftCover, gallery: [IMAGES.lashLiftResult, MEDIA.lashLiftProcess] }
      : s
  );
}

export function migrateLiftLookbook(lookbook: LookbookItem[]): LookbookItem[] {
  let items = lookbook.map((l) =>
    l.id === "lb_9"
      ? { ...l, mediaType: "single" as const, image: IMAGES.lashLiftResult, beforeImage: undefined, afterImage: undefined, videoUrl: undefined, videoThumbnail: undefined }
      : l
  );
  if (!items.some((l) => l.id === "lb_13")) {
    const maxOrder = items.reduce((m, l) => Math.max(m, l.order || 0), 0);
    items = [
      ...items,
      { id: "lb_13", titleFa: "پروسه لیفت مژه", description: "ویدیوی کوتاه از مراحل لیفت و لمینت مژه", categoryId: "cat_brow_pigmentation", subCategoryId: "cat_lash_lift", serviceName: "لیفت مژه", serviceId: "svc_lash_lift", mediaType: "video", videoUrl: MEDIA.lashLiftProcess, featured: false, isActive: true, order: maxOrder + 1, createdAt: new Date().toISOString() },
    ];
  }
  // ویدیوی پروسه لیفت مژه بدون کاور تصویری: اگر thumbnail قدیمی ذخیره شده باشد پاک می‌شود (idempotent)
  items = items.map((l) =>
    l.id === "lb_13" && l.mediaType === "video" && l.videoUrl === MEDIA.lashLiftProcess
      ? { ...l, videoThumbnail: undefined }
      : l
  );
  return items;
}

// ---- دارایی‌های جدید اکستنشن مژه (کاور + گالری + ویدیو) ----

export function migrateExtCategories(categories: ServiceCategory[]): ServiceCategory[] {
  return categories.map((c) => (c.id === "cat_lash_ext" ? { ...c, image: IMAGES.lashExtCover } : c));
}

const EXT_SERVICE_IDS = ["svc_classic_ext", "svc_volume_ext", "svc_mega_ext"];

export function migrateExtServices(services: Service[]): Service[] {
  return services.map((s) =>
    EXT_SERVICE_IDS.includes(s.id)
      ? { ...s, image: IMAGES.lashExtCover, gallery: [IMAGES.lashExtResult, MEDIA.lashExtProcess1, MEDIA.lashExtProcess2] }
      : s
  );
}

export function migrateExtLookbook(lookbook: LookbookItem[]): LookbookItem[] {
  let items = lookbook.map((l) =>
    l.id === "lb_10"
      ? { ...l, mediaType: "single" as const, image: IMAGES.lashExtResult, beforeImage: undefined, afterImage: undefined, videoUrl: undefined, videoThumbnail: undefined }
      : l
  );
  const want1 = { id: "lb_14", titleFa: "پروسه اکستنشن مژه ۱", description: "ویدیوی کوتاه از مراحل اکستنشن مژه", categoryId: "cat_brow_pigmentation", subCategoryId: "cat_lash_ext", serviceName: "اکستنشن والیوم", serviceId: "svc_volume_ext", mediaType: "video" as const, videoUrl: MEDIA.lashExtProcess1, featured: false, isActive: true };
  const want2 = { id: "lb_15", titleFa: "پروسه اکستنشن مژه ۲", description: "ویدیوی کوتاه از مراحل اکستنشن مژه", categoryId: "cat_brow_pigmentation", subCategoryId: "cat_lash_ext", serviceName: "اکستنشن والیوم", serviceId: "svc_volume_ext", mediaType: "video" as const, videoUrl: MEDIA.lashExtProcess2, featured: false, isActive: true };
  if (!items.some((l) => l.id === "lb_14") || !items.some((l) => l.id === "lb_15")) {
    let maxOrder = items.reduce((m, l) => Math.max(m, l.order || 0), 0);
    if (!items.some((l) => l.id === "lb_14")) items = [...items, { ...want1, order: (maxOrder += 1), createdAt: new Date().toISOString() }];
    if (!items.some((l) => l.id === "lb_15")) items = [...items, { ...want2, order: (maxOrder += 1), createdAt: new Date().toISOString() }];
  }
  return items;
}

export function seedSections(): SiteSection[] {
  return [
    { id: "sec_hero", key: "hero", titleFa: "زیبایی، از نو تعریف می‌شود.", subtitle: "آرامش زیبایی تهران", description: "مزونی خصوصی برای مو، رنگ، پوست و میکاپ؛ هر سیتینگ با آرامش و نگاه ادیتوریال.", image: IMAGES.hero, video: "/cinematic2.mp4", buttonText: "رزرو نوبت", buttonLink: "#booking", order: 1, isActive: true, mode: "both" },
    { id: "sec_about", key: "about", titleFa: "جایی که زیبایی به یک تجربه تبدیل می‌شود", subtitle: "مزون", description: "لیندا یک سالن معمولی نیست؛ تئاتری آرام از نور، بافت و مراقبت است.", image: IMAGES.brandModel, order: 2, isActive: true, mode: "both" },
    { id: "sec_atelier", key: "atelier", titleFa: "آتلیه خدمات", subtitle: "۱۰ تخصص، یک زبان مشترک", description: "هر سیتینگ طراحی می‌شود و به سمت کاتالوگ شتاب نمی‌کند.", order: 3, isActive: true, mode: "both" },
    { id: "sec_lookbook", key: "lookbook", titleFa: "لُک‌بوک", subtitle: "نمونه‌کارهای ما", description: "مقایسه قبل و بعد با اسلایدر تعاملی.", order: 4, isActive: true, mode: "both" },
    { id: "sec_journey", key: "journey", titleFa: "از رزرو تا زیبایی", subtitle: "مسیر", description: "۵ قدم تا تجربه لیندا", order: 5, isActive: true, mode: "both" },
  ];
}

export function seedSettings(): SiteSettings {
  return {
    brandName: "مرکز زیبایی لیندا جعفرپناه",
    brandShort: "لیندا",
    tagline: "زیبایی، از نو تعریف می‌شود.",
    statement: "جایی که زیبایی به یک تجربه تبدیل می‌شود",
    city: "تهران",
    location: "فلکه دوم صادقیه، بلوار آیت‌الله کاشانی، بعد از بلوار اباذر، نرسیده به مهران، روبروی بوستان یاران، جنب کاشی ایفا، ساختمان راز، پلاک ۶۱، بلوک A، طبقه ۴، واحد ۴۰۴",
    locationShort: "تهران، صادقیه، بلوار کاشانی، ساختمان راز، واحد ۴۰۴",
    phones: [
      { label: "تلفن ثابت", value: "021-44929913", tel: "+982144929913" },
      { label: "موبایل / مشاوره", value: "09129103243", tel: "+989129103243" },
      { label: "واتساپ", value: "09190151591", tel: "+989190151591", wa: "989190151591" },
    ],
    whatsapp: "989190151591",
    whatsappDisplay: "09190151591",
    mapsQuery: "مرکز زیبایی لیندا جعفرپناه ساختمان راز تهران صادقیه",
    socialLinks: [
      { platform: "instagram", url: "https://instagram.com/linda.beauty", icon: "instagram" },
      { platform: "whatsapp", url: "https://wa.me/989190151591", icon: "whatsapp" },
      { platform: "telegram", url: "https://t.me/linda", icon: "telegram" },
    ],
    currency: "TOMAN",
    depositGlobalEnabled: true,
    depositGlobalType: "percent",
    depositGlobalValue: 20,
    workingHoursNote: "شنبه تا چهارشنبه ۹ تا ۱۹، پنج‌شنبه ۹ تا ۱۴، جمعه تعطیل",
    holidays: [],
    seoTitle: "مرکز زیبایی لیندا جعفرپناه — زیبایی، از نو تعریف می‌شود",
    seoDescription: "آتلیه‌ای خصوصی برای مو، رنگ، میکاپ، عروس و مراقبت پوست در تهران، صادقیه.",
  };
}

// ---- جدید: دارایی‌های شنیون و استایل مو (کاور + گالری) ----

export function migrateHairCategories(categories: ServiceCategory[]): ServiceCategory[] {
  return categories.map((c) => (c.id === "cat_hair_styling" ? { ...c, image: IMAGES.styleCover } : c));
}

const HAIR_SERVICE_IDS = ["svc_bridal_hair", "svc_styling", "svc_keratin"];

const STYLE_GALLERY = [
  IMAGES.styleBridal,
  IMAGES.styleHalfUp,
  IMAGES.stylePony,
  IMAGES.styleBraid,
  IMAGES.styleFlower,
  IMAGES.styleKnot,
];

const PIG_GALLERY = [
  IMAGES.pigHero,
  IMAGES.pigResultA,
  IMAGES.pigResultB,
  IMAGES.pigNaturalA,
  IMAGES.pigNaturalB,
  IMAGES.pigNaturalC,
  IMAGES.pigBeforeAfter1,
  IMAGES.pigBeforeAfter2,
  IMAGES.pigBeforeAfter3,
  IMAGES.pigBeforeAfter4,
  IMAGES.pigBeforeAfter5,
  IMAGES.pigBeforeAfterDetail,
  IMAGES.pigCompareFull,
  IMAGES.pigSessionBefore,
  IMAGES.pigSessionAfter,
  IMAGES.pigDesignMarker,
  IMAGES.pigSalonChair,
  MEDIA.pigResult,
  MEDIA.pigProcess1,
  MEDIA.pigProcess2,
];

const NAIL_GALLERY = [
  IMAGES.nailRedHeart,
  IMAGES.nailRedCherry,
  IMAGES.nailLavender,
  IMAGES.nailOliveStrawberry,
  IMAGES.nailNavyLine,
  IMAGES.nailWineLeopard,
];

const LIP_GALLERY = [
  IMAGES.lipCover,
  IMAGES.lipHeroFace,
  IMAGES.lipSession,
  IMAGES.lipBeforeAfterCoral,
  IMAGES.lipBeforeAfterRosy,
  IMAGES.lipMatteRaspberry,
  IMAGES.lipDeepRed,
  IMAGES.lipBeforeAfterRed,
  IMAGES.lipBeforeAfterMatte,
  IMAGES.lipPinkMatte,
  IMAGES.lipNaturalPink,
  IMAGES.lipSoftPink,
  IMAGES.lipPaleNatural,
  IMAGES.lipRedResult,
  IMAGES.lipSwatchRed,
  IMAGES.lipBeforeNatural,
];

const BON_GALLERY = [
  IMAGES.bonCover,
  IMAGES.bonBeforeAfter,
  IMAGES.bonEyelinerCinematic,
  IMAGES.bonEyesNatural,
  MEDIA.bonProcess,
  MEDIA.bonResult1,
  MEDIA.bonResult2,
  MEDIA.bonResult3,
  MEDIA.bonResult4,
];

const BAFT_GALLERY = [
  IMAGES.baftCover,
  IMAGES.baftFantasyPink,
  IMAGES.baftUpdoKnot,
  IMAGES.baftBunFront,
  IMAGES.baftRowsSide,
];

const KUT_GALLERY = [
  IMAGES.kutCover,
  IMAGES.kutWavesSession,
  IMAGES.kutHijabResult,
  IMAGES.kutBobFront,
  IMAGES.kutLongFront,
  IMAGES.kutLongBack,
];

const COLOR_GALLERY = [
  IMAGES.colorCover,
  IMAGES.colorCaramelBalayage,
  IMAGES.colorAshBlonde,
  IMAGES.colorBlondeLengths,
  IMAGES.colorHighlightFront,
  IMAGES.colorAshBob,
  IMAGES.colorSilverBalayage,
  IMAGES.colorBlondeSalon,
  MEDIA.colorBobBlonde,
  MEDIA.colorAshLengths,
  MEDIA.colorSilverStreaks,
  MEDIA.colorSilverProfile,
  MEDIA.colorWavySilver,
];

export function migrateHairServices(services: Service[]): Service[] {
  return services.map((s) => HAIR_SERVICE_IDS.includes(s.id)
    ? { ...s, image: IMAGES.styleCover, gallery: STYLE_GALLERY }
    : s
  );
}

export function migrateHairLookbook(lookbook: LookbookItem[]): LookbookItem[] {
  // ۱) حذف آیتم‌های قبل/بعدی که قبلاً (به‌اشتباه) به این دسته افزوده شده بودند
  let items = lookbook.filter((l) => l.id !== "lb_17" && l.id !== "lb_18");
  // ۲) کارت منتخب «شنیون عروس» به تصویر واقعی این دسته (شنیون عروس با تاج مروارید) اشاره کند
  items = items.map((l) =>
    l.id === "lb_3" && l.mediaType === "single" ? { ...l, image: IMAGES.styleBridal } : l
  );
  // ۳) افزودن نمونه‌کارهای شنیون و استایل مو (اگر هنوز وجود نداشته باشند)
  const styleItems = [
    { id: "lb_style_halfup", titleFa: "نیم‌آپ ادیتوریال", description: "نیم‌آپ با موج‌های آزاد و حجم طبیعی روی موی بالیاژ", serviceName: "براشینگ و استایل", serviceId: "svc_styling", image: IMAGES.styleHalfUp },
    { id: "lb_style_pony", titleFa: "پونی‌تل بلند با حجم", description: "پونی‌تل بلند و پف‌دار با فرم‌دهی ادیتوریال", serviceName: "براشینگ و استایل", serviceId: "svc_styling", image: IMAGES.stylePony },
    { id: "lb_style_braid", titleFa: "بافت روی سر با موج", description: "بافت دوگانه روی سر که به موج‌های کاراملی ادامه می‌یابد", serviceName: "براشینگ و استایل", serviceId: "svc_styling", image: IMAGES.styleBraid },
    { id: "lb_style_flower", titleFa: "استایل بافت‌دار با گل", description: "بافت جانبی گل‌دار؛ مناسب عروس و مناسبت‌ها", serviceName: "شنیون عروس", serviceId: "svc_bridal_hair", image: IMAGES.styleFlower },
    { id: "lb_style_knot", titleFa: "شانپیل امضایی", description: "گره بافته‌شده برای استایل‌های شبانه و ادیتوریال", serviceName: "براشینگ و استایل", serviceId: "svc_styling", image: IMAGES.styleKnot },
  ];
  let maxOrder = items.reduce((m, l) => Math.max(m, l.order || 0), 0);
  for (const s of styleItems) {
    if (!items.some((l) => l.id === s.id)) {
      items = [
        ...items,
        {
          id: s.id,
          titleFa: s.titleFa,
          description: s.description,
          categoryId: "cat_hair_styling",
          serviceName: s.serviceName,
          serviceId: s.serviceId,
          mediaType: "single" as const,
          image: s.image,
          featured: false,
          isActive: true,
          order: ++maxOrder,
          createdAt: new Date().toISOString(),
        },
      ];
    }
  }
  return items;
}

// ---- یک‌باره‌سازی (migration) دارایی‌های پیگمنتیشن ابرو ----
// رکوردهای ذخیره‌شده در localStorage کاور قبلی (makeup/portrait) دارند؛
// با این توابع کاور و گالری واقعی بدون نیاز به رست دستی اعمال می‌شود (idempotent).

const PIG_CATEGORY_IMAGES: Record<string, string> = {
  cat_brow_pigmentation: IMAGES.pigCover,
  sub_phi_brows: IMAGES.pigHero,
  sub_microblading: IMAGES.pigResultA,
  sub_machine_brows: IMAGES.pigResultB,
  sub_brow_shading: IMAGES.pigBeforeAfterDetail,
  sub_nano_brows: IMAGES.pigNaturalC,
  sub_combination: IMAGES.pigCompareFull,
};

export function migratePigCategories(categories: ServiceCategory[]): ServiceCategory[] {
  return categories.map((c) => (PIG_CATEGORY_IMAGES[c.id] ? { ...c, image: PIG_CATEGORY_IMAGES[c.id] } : c));
}

const PIG_SERVICE_IMAGES: Record<string, string> = {
  svc_phi_brows: IMAGES.pigHero,
  svc_microblade: IMAGES.pigResultA,
  svc_machine: IMAGES.pigResultB,
  svc_shading: IMAGES.pigBeforeAfterDetail,
  svc_nano: IMAGES.pigNaturalC,
  svc_combo: IMAGES.pigCompareFull,
};

export function migratePigServices(services: Service[]): Service[] {
  return services.map((s) => (PIG_SERVICE_IMAGES[s.id]
    ? { ...s, image: PIG_SERVICE_IMAGES[s.id], gallery: PIG_GALLERY }
    : s
  ));
}

export function migratePigLookbook(lookbook: LookbookItem[]): LookbookItem[] {
  // ۱) کارت‌های قدیمی فیبروز/ترکیب ابرو به جفت‌های واقعی قبل/بعد
  let items = lookbook.map((l) =>
    l.id === "lb_4"
      ? { ...l, mediaType: "beforeAfter" as const, beforeImage: IMAGES.pigSessionBefore, afterImage: IMAGES.pigSessionAfter, image: undefined, videoUrl: undefined, videoThumbnail: undefined }
      : l.id === "lb_5"
        ? { ...l, mediaType: "beforeAfter" as const, beforeImage: IMAGES.pigNaturalA, afterImage: IMAGES.pigResultA, image: undefined, videoUrl: undefined, videoThumbnail: undefined }
        : l
  );
  // ۲) نمونه‌کارهای واقعی پیگمنتیشن ابرو (عکس‌ها + ویدیوها)، اگر هنوز وجود نداشته باشند
  const pigItems: Array<{
    id: string;
    titleFa: string;
    description: string;
    subCategoryId?: string;
    serviceName: string;
    serviceId: string;
    image?: string;
    videoUrl?: string;
  }> = [
    { id: "lb_pig_phi", titleFa: "فیبروز ابرو امضایی", description: "تارهای فیبروزی ظریف و پر از فرم با متد فی", subCategoryId: "sub_phi_brows", serviceName: "فیبروز ابرو", serviceId: "svc_phi_brows", image: IMAGES.pigHero },
    { id: "lb_pig_nano", titleFa: "تارهای طبیعی", description: "نانو بروز؛ تارهایی که با ابروی واقعی اشتباه گرفته می‌شوند", subCategoryId: "sub_nano_brows", serviceName: "نانو بروز", serviceId: "svc_nano", image: IMAGES.pigNaturalB },
    { id: "lb_pig_machine", titleFa: "فرم دقیق و پر", description: "پودر بروز با دستگاه؛ خطوط قاطع و حجم یکنواخت", subCategoryId: "sub_machine_brows", serviceName: "میکرو ابرو با دستگاه", serviceId: "svc_machine", image: IMAGES.pigResultB },
    { id: "lb_pig_ba1", titleFa: "قبل و بعد — ۱", description: "مقایسه قبل و بعد؛ فرم تازه‌شده ابرو", subCategoryId: "sub_microblading", serviceName: "میکروبلیدینگ", serviceId: "svc_microblade", image: IMAGES.pigBeforeAfter1 },
    { id: "lb_pig_ba2", titleFa: "قبل و بعد — ۲", description: "مقایسه پیش و پس از سایه‌گذاری", subCategoryId: "sub_brow_shading", serviceName: "شیدینگ ابرو", serviceId: "svc_shading", image: IMAGES.pigBeforeAfter2 },
    { id: "lb_pig_ba3", titleFa: "قبل و بعد — ۳", description: "مقایسه زاویه‌ای پیش و پس از اجرا", subCategoryId: "sub_microblading", serviceName: "میکروبلیدینگ", serviceId: "svc_microblade", image: IMAGES.pigBeforeAfter3 },
    { id: "lb_pig_compare", titleFa: "مقایسه کامل چهره", description: "چهره کامل پیش و پس از پیگمنتیشن", subCategoryId: "sub_combination", serviceName: "تکنیک ترکیبی", serviceId: "svc_combo", image: IMAGES.pigCompareFull },
    { id: "lb_pig_detail", titleFa: "نزدیک‌نگری", description: "جزئیات نتیجه در نمای نزدیک", subCategoryId: "sub_brow_shading", serviceName: "شیدینگ ابرو", serviceId: "svc_shading", image: IMAGES.pigBeforeAfterDetail },
    { id: "lb_pig_ba4", titleFa: "قبل و بعد با چشمان بسته", description: "نتیجه نهایی با فرم ابریشمی", subCategoryId: "sub_microblading", serviceName: "میکروبلیدینگ", serviceId: "svc_microblade", image: IMAGES.pigBeforeAfter4 },
    { id: "lb_pig_ba5", titleFa: "خط و فرم دقیق", description: "قبل و بعد؛ خط تمیز و فرم دقیق ابرو", subCategoryId: "sub_microblading", serviceName: "میکروبلیدینگ", serviceId: "svc_microblade", image: IMAGES.pigBeforeAfter5 },
    { id: "lb_pig_design", titleFa: "طراحی اولیه ابرو", description: "طراحی خط و فرم ابرو پیش از اجرا", subCategoryId: "sub_microblading", serviceName: "میکروبلیدینگ", serviceId: "svc_microblade", image: IMAGES.pigDesignMarker },
    { id: "lb_pig_chair", titleFa: "لحظه تحویل نتیجه", description: "نتیجه نهایی در سالن، لحظه تحویل", subCategoryId: "sub_combination", serviceName: "تکنیک ترکیبی", serviceId: "svc_combo", image: IMAGES.pigSalonChair },
    { id: "lb_pig_video_result", titleFa: "ویدیوی نتیجه", description: "نزدیک‌نگری به ابروی نهایی — ویدیو", subCategoryId: "sub_brow_shading", serviceName: "شیدینگ ابرو", serviceId: "svc_shading", videoUrl: MEDIA.pigResult },
    { id: "lb_pig_video_p1", titleFa: "ویدیوی فرآیند ۱", description: "برس‌کشی و فینیشینگ — ویدیو", subCategoryId: "sub_microblading", serviceName: "میکروبلیدینگ", serviceId: "svc_microblade", videoUrl: MEDIA.pigProcess1 },
    { id: "lb_pig_video_p2", titleFa: "ویدیوی فرآیند ۲", description: "برس‌کشی تارهای ابرو — ویدیو", subCategoryId: "sub_brow_shading", serviceName: "شیدینگ ابرو", serviceId: "svc_shading", videoUrl: MEDIA.pigProcess2 },
  ];
  let maxOrder = items.reduce((m, l) => Math.max(m, l.order || 0), 0);
  for (const p of pigItems) {
    if (!items.some((l) => l.id === p.id)) {
      items = [
        ...items,
        {
          id: p.id,
          titleFa: p.titleFa,
          description: p.description,
          categoryId: "cat_brow_pigmentation",
          subCategoryId: p.subCategoryId,
          serviceName: p.serviceName,
          serviceId: p.serviceId,
          mediaType: p.videoUrl ? ("video" as const) : ("single" as const),
          image: p.image,
          videoUrl: p.videoUrl,
          featured: false,
          isActive: true,
          order: ++maxOrder,
          createdAt: new Date().toISOString(),
        },
      ];
    }
  }
  return items;
}

// ---- یک‌باره‌سازی (migration) دارایی‌های ناخن ----
// رکوردهای ذخیره‌شده کاور/تصویر placeholder «nails» دارند؛ با این توابع
// کاور و گالری واقعی پوشه nail بدون نیاز به رست دستی اعمال می‌شود (idempotent).

export function migrateNailCategories(categories: ServiceCategory[]): ServiceCategory[] {
  return categories.map((c) => (c.id === "cat_nail" ? { ...c, image: IMAGES.nailCover } : c));
}

const NAIL_SERVICE_IMAGES: Record<string, string> = {
  svc_gel_ext: IMAGES.nailCover,
  svc_manicure: IMAGES.nailLavender,
  svc_nail_art: IMAGES.nailOliveStrawberry,
};

export function migrateNailServices(services: Service[]): Service[] {
  return services.map((s) => (NAIL_SERVICE_IMAGES[s.id]
    ? { ...s, image: NAIL_SERVICE_IMAGES[s.id], gallery: NAIL_GALLERY }
    : s
  ));
}

export function migrateNailLookbook(lookbook: LookbookItem[]): LookbookItem[] {
  // ۱) کارت «مانیکور شامپاین» که قبلاً placeholder داشت، به کاور واقعی (ژل شامپاین با فویل طلایی)
  let items = lookbook.map((l) =>
    l.id === "lb_6"
      ? { ...l, mediaType: "single" as const, image: IMAGES.nailCover, beforeImage: undefined, afterImage: undefined, videoUrl: undefined, videoThumbnail: undefined }
      : l
  );
  // ۲) نمونه‌کارهای واقعی ناخن، اگر هنوز وجود نداشته باشند
  const nailItems: Array<{
    id: string;
    titleFa: string;
    description: string;
    image: string;
  }> = [
    { id: "lb_nail_redheart", titleFa: "فرانس قرمز", description: "فرانس قرمز با اکسنت قلب", image: IMAGES.nailRedHeart },
    { id: "lb_nail_redcherry", titleFa: "طرح گیلاس", description: "فرانس قرمز با مایو گیلاس", image: IMAGES.nailRedCherry },
    { id: "lb_nail_lavender", titleFa: "فرانس لاوندر", description: "فرانس لاوندری با طرح گل", image: IMAGES.nailLavender },
    { id: "lb_nail_olive", titleFa: "زیتونی و توت‌فرنگی", description: "فرانس زیتونی طلایی با طراحی توت‌فرنگی", image: IMAGES.nailOliveStrawberry },
    { id: "lb_nail_navy", titleFa: "سرمه‌ای و خط سفید", description: "سرمه‌ای با خط سفید و اکسنت گل", image: IMAGES.nailNavyLine },
    { id: "lb_nail_wine", titleFa: "سرخ قهوه‌ای و لئوپارد", description: "فرانس سرخ‌تیره با لئوپارد و اکسنت سفید", image: IMAGES.nailWineLeopard },
  ];
  let maxOrder = items.reduce((m, l) => Math.max(m, l.order || 0), 0);
  for (const n of nailItems) {
    if (!items.some((l) => l.id === n.id)) {
      items = [
        ...items,
        {
          id: n.id,
          titleFa: n.titleFa,
          description: n.description,
          categoryId: "cat_nail",
          serviceName: "طراحی ناخن",
          serviceId: "svc_nail_art",
          mediaType: "single" as const,
          image: n.image,
          featured: false,
          isActive: true,
          order: ++maxOrder,
          createdAt: new Date().toISOString(),
        },
      ];
    }
  }
  return items;
}

// ---- یک‌باره‌سازی (migration) دارایی‌های رژ لب دائم / شیدینگ لب ----
// رکوردهای ذخیره‌شده تصویر placeholder «portrait» دارند؛ با این توابع
// کاور و گالری واقعی پوشه lip اعمال می‌شود (idempotent).

export function migrateLipCategories(categories: ServiceCategory[]): ServiceCategory[] {
  return categories.map((c) => (c.id === "cat_lip_blush" ? { ...c, image: IMAGES.lipCover } : c));
}

const LIP_SERVICE_IMAGES: Record<string, string> = {
  svc_lip_blush: IMAGES.lipCover,
  svc_lip_contour: IMAGES.lipBeforeAfterRosy,
};

export function migrateLipServices(services: Service[]): Service[] {
  return services.map((s) => (LIP_SERVICE_IMAGES[s.id]
    ? { ...s, image: LIP_SERVICE_IMAGES[s.id], gallery: LIP_GALLERY }
    : s
  ));
}

export function migrateLipLookbook(lookbook: LookbookItem[]): LookbookItem[] {
  // ۱) کارت «رژ لب دائم» که placeholder داشت، به کاور واقعی (لب‌های نود-پتال LINDA)
  let items = lookbook.map((l) =>
    l.id === "lb_8"
      ? { ...l, mediaType: "single" as const, image: IMAGES.lipCover, beforeImage: undefined, afterImage: undefined, videoUrl: undefined, videoThumbnail: undefined }
      : l
  );
  // ۲) نمونه‌کارهای واقعی رژ لب، اگر هنوز وجود نداشته باشند
  const lipItems: Array<{
    id: string;
    titleFa: string;
    description: string;
    serviceId: string;
    serviceName: string;
    image: string;
  }> = [
    { id: "lb_lip_hero", titleFa: "لب‌های سینمایی", description: "رژ لب دائم با تون صورتی-پتال؛ نمای کامل چهره", serviceName: "شیدینگ لب", serviceId: "svc_lip_blush", image: IMAGES.lipHeroFace },
    { id: "lb_lip_session", titleFa: "در حال جلسه", description: "جلسه رژ لب دائم — نقش زنده در اتاق", serviceName: "شیدینگ لب", serviceId: "svc_lip_blush", image: IMAGES.lipSession },
    { id: "lb_lip_ba_coral", titleFa: "قبل و بعد — مرجانی", description: "لب مرجانی طبیعی؛ قبل و بعد جلسه", serviceName: "شیدینگ لب", serviceId: "svc_lip_blush", image: IMAGES.lipBeforeAfterCoral },
    { id: "lb_lip_ba_rosey", titleFa: "قبل و بعد — رازی", description: "رژ لب رازی با مرز دقیق و حجم‌دهی", serviceName: "کانتور لب", serviceId: "svc_lip_contour", image: IMAGES.lipBeforeAfterRosy },
    { id: "lb_lip_raspberry", titleFa: "توت‌فرنگی مات", description: "رژ لب توت‌فرنگی مات", serviceName: "شیدینگ لب", serviceId: "svc_lip_blush", image: IMAGES.lipMatteRaspberry },
    { id: "lb_lip_deepred", titleFa: "سرخ تیره", description: "رژ لب سرخ تیره مات — نمای نزدیک", serviceName: "شیدینگ لب", serviceId: "svc_lip_blush", image: IMAGES.lipDeepRed },
    { id: "lb_lip_ba_red", titleFa: "قبل و بعد — سرخ", description: "رژ لب سرخ؛ نتیجه قبل و بعد", serviceName: "شیدینگ لب", serviceId: "svc_lip_blush", image: IMAGES.lipBeforeAfterRed },
    { id: "lb_lip_ba_matte", titleFa: "قبل و بعد — مات", description: "شیدینگ لب مات؛ نتیجه قبل و بعد", serviceName: "شیدینگ لب", serviceId: "svc_lip_blush", image: IMAGES.lipBeforeAfterMatte },
    { id: "lb_lip_pinkmatte", titleFa: "صورتی مات", description: "رژ لب صورتی طبیعی مات", serviceName: "شیدینگ لب", serviceId: "svc_lip_blush", image: IMAGES.lipPinkMatte },
    { id: "lb_lip_natural", titleFa: "صورتی طبیعی", description: "رژ لب صورتی طبیعی — نتیجه نهایی", serviceName: "شیدینگ لب", serviceId: "svc_lip_blush", image: IMAGES.lipNaturalPink },
    { id: "lb_lip_soft", titleFa: "صورتی ملایم", description: "رژ لب صورتی ملایم و طبیعی", serviceName: "شیدینگ لب", serviceId: "svc_lip_blush", image: IMAGES.lipSoftPink },
    { id: "lb_lip_pale", titleFa: "نود طبیعی", description: "رژ لب نود — تون طبیعی", serviceName: "شیدینگ لب", serviceId: "svc_lip_blush", image: IMAGES.lipPaleNatural },
    { id: "lb_lip_redresult", titleFa: "سرخ", description: "رژ لب سرخ — عکس جلسه", serviceName: "شیدینگ لب", serviceId: "svc_lip_blush", image: IMAGES.lipRedResult },
    { id: "lb_lip_swatch", titleFa: "سرخ با سواچ", description: "تون سرخ نهایی با نمونه رنگ", serviceName: "کانتور لب", serviceId: "svc_lip_contour", image: IMAGES.lipSwatchRed },
    { id: "lb_lip_before", titleFa: "قبل از جلسه", description: "لب طبیعی قبل از شروع جلسه", serviceName: "شیدینگ لب", serviceId: "svc_lip_blush", image: IMAGES.lipBeforeNatural },
  ];
  let maxOrder = items.reduce((m, l) => Math.max(m, l.order || 0), 0);
  for (const li of lipItems) {
    if (!items.some((l) => l.id === li.id)) {
      items = [
        ...items,
        {
          id: li.id,
          titleFa: li.titleFa,
          description: li.description,
          categoryId: "cat_lip_blush",
          serviceName: li.serviceName,
          serviceId: li.serviceId,
          mediaType: "single" as const,
          image: li.image,
          featured: false,
          isActive: true,
          order: ++maxOrder,
          createdAt: new Date().toISOString(),
        },
      ];
    }
  }
  return items;
}

// ---- دارایی‌های جدید بن مژه و خط چشم دائم (کاور + گالری + ویدیو) ----

export function migrateBonCategories(categories: ServiceCategory[]): ServiceCategory[] {
  return categories.map((c) => (c.id === "cat_lash_line" ? { ...c, image: IMAGES.bonCover } : c));
}

const BON_SERVICE_IMAGES: Record<string, string> = {
  svc_ben_moje: IMAGES.bonCover,
  svc_eyeliner: IMAGES.bonEyelinerCinematic,
};

export function migrateBonServices(services: Service[]): Service[] {
  return services.map((s) => (BON_SERVICE_IMAGES[s.id]
    ? { ...s, image: BON_SERVICE_IMAGES[s.id], gallery: BON_GALLERY }
    : s
  ));
}

export function migrateBonLookbook(lookbook: LookbookItem[]): LookbookItem[] {
  // ۱) کارت «بن مژه» که ویدیوی placeholder داشت، به ویدیوی واقعی جلسه
  let items = lookbook.map((l) =>
    l.id === "lb_7"
      ? { ...l, titleFa: "جلسه بن مژه", description: "ویدیویی از لحظه‌های جلسه بن مژه", mediaType: "video" as const, videoUrl: MEDIA.bonProcess, image: undefined, beforeImage: undefined, afterImage: undefined, videoThumbnail: undefined }
      : l
  );
  // ۲) نمونه‌کارهای واقعی بن مژه / خط چشم دائم، اگر هنوز وجود نداشته باشند
  const bonItems: Array<{
    id: string;
    titleFa: string;
    description: string;
    serviceId: string;
    serviceName: string;
    mediaType: "single" | "video";
    image?: string;
    videoUrl?: string;
  }> = [
    { id: "lb_bon_cover", titleFa: "بن مژه و خط چشم دائم", description: "نمای سینمایی از بن مژه و خط چشم دائم", serviceName: "بن مژه", serviceId: "svc_ben_moje", mediaType: "single", image: IMAGES.bonCover },
    { id: "lb_bon_ba", titleFa: "قبل و بعد — بن مژه", description: "نتیجه قبل و بعد بن مژه", serviceName: "بن مژه", serviceId: "svc_ben_moje", mediaType: "single", image: IMAGES.bonBeforeAfter },
    { id: "lb_bon_cinematic", titleFa: "خط چشم سینمایی", description: "خط چشم دائم با دنباله — نمای سینمایی", serviceName: "خط چشم دائم", serviceId: "svc_eyeliner", mediaType: "single", image: IMAGES.bonEyelinerCinematic },
    { id: "lb_bon_natural", titleFa: "خط طبیعی مژه", description: "تقویت خط مژه با تون طبیعی", serviceName: "بن مژه", serviceId: "svc_ben_moje", mediaType: "single", image: IMAGES.bonEyesNatural },
    { id: "lb_bon_process", titleFa: "جلسه بن مژه — ویدیو", description: "ویدیویی از لحظه‌های جلسه بن مژه", serviceName: "بن مژه", serviceId: "svc_ben_moje", mediaType: "video", videoUrl: MEDIA.bonProcess },
    { id: "lb_bon_v1", titleFa: "نتیجه — بن مژه ۱", description: "ویدیوی نتیجه بن مژه", serviceName: "بن مژه", serviceId: "svc_ben_moje", mediaType: "video", videoUrl: MEDIA.bonResult1 },
    { id: "lb_bon_v2", titleFa: "نتیجه — خط چشم ۲", description: "ویدیوی نتیجه خط چشم دائم", serviceName: "خط چشم دائم", serviceId: "svc_eyeliner", mediaType: "video", videoUrl: MEDIA.bonResult2 },
    { id: "lb_bon_v3", titleFa: "نتیجه — خط چشم ۳", description: "ویدیوی نتیجه خط چشم دائم", serviceName: "خط چشم دائم", serviceId: "svc_eyeliner", mediaType: "video", videoUrl: MEDIA.bonResult3 },
    { id: "lb_bon_v4", titleFa: "نتیجه — بن مژه ۴", description: "ویدیوی نتیجه بن مژه", serviceName: "بن مژه", serviceId: "svc_ben_moje", mediaType: "video", videoUrl: MEDIA.bonResult4 },
  ];
  let maxOrder = items.reduce((m, l) => Math.max(m, l.order || 0), 0);
  for (const bi of bonItems) {
    if (!items.some((l) => l.id === bi.id)) {
      items = [
        ...items,
        {
          id: bi.id,
          titleFa: bi.titleFa,
          description: bi.description,
          categoryId: "cat_lash_line",
          serviceName: bi.serviceName,
          serviceId: bi.serviceId,
          mediaType: bi.mediaType,
          image: bi.image,
          videoUrl: bi.videoUrl,
          featured: bi.id === "lb_bon_cover",
          isActive: true,
          order: ++maxOrder,
          createdAt: new Date().toISOString(),
        },
      ];
    }
  }
  return items;
}

// ---- دارایی‌های جدید بافت مو (کاور + گالری + نمونه‌کارها) ----

export function migrateBaftCategories(categories: ServiceCategory[]): ServiceCategory[] {
  return categories.map((c) => (c.id === "cat_braids" ? { ...c, image: IMAGES.baftCover } : c));
}

const BAFT_SERVICE_IMAGES: Record<string, string> = {
  svc_box_braids: IMAGES.baftCover,
  svc_cornrows: IMAGES.baftBunFront,
};

export function migrateBaftServices(services: Service[]): Service[] {
  return services.map((s) => (BAFT_SERVICE_IMAGES[s.id]
    ? { ...s, image: BAFT_SERVICE_IMAGES[s.id], gallery: BAFT_GALLERY }
    : s
  ));
}

export function migrateBaftLookbook(lookbook: LookbookItem[]): LookbookItem[] {
  // ۱) کارت «بافت هلندی» که placeholder داشت، به کاور واقعی بافت (نمای سینمایی)
  let items = lookbook.map((l) =>
    l.id === "lb_12"
      ? { ...l, mediaType: "single" as const, image: IMAGES.baftCover, description: "بافت کف سر هلندی — نمای سینمایی", beforeImage: undefined, afterImage: undefined, videoUrl: undefined, videoThumbnail: undefined }
      : l
  );
  // ۲) نمونه‌کارهای واقعی بافت مو، اگر هنوز وجود نداشته باشند
  const baftItems: Array<{
    id: string;
    titleFa: string;
    description: string;
    serviceId: string;
    serviceName: string;
    image: string;
  }> = [
    { id: "lb_baft_pink", titleFa: "بافت فانتزی صورتی", description: "بافت صورتی-قهوه‌ای با قلمه؛ استایل فانتزی", serviceName: "بافت باکس", serviceId: "svc_box_braids", image: IMAGES.baftFantasyPink },
    { id: "lb_baft_updo", titleFa: "شانپیل بافت", description: "بافت کف سر به‌صورت گره بالای سر؛ مناسب مناسبت‌ها", serviceName: "بافت کف سر", serviceId: "svc_cornrows", image: IMAGES.baftUpdoKnot },
    { id: "lb_baft_bun", titleFa: "گره بافت کف سر", description: "بافت مشکی با طرح هندسی — نمای روبه‌رو", serviceName: "بافت کف سر", serviceId: "svc_cornrows", image: IMAGES.baftBunFront },
    { id: "lb_baft_rows", titleFa: "بافت دوقلو", description: "دو بافت بلند با کورنروی هندسی", serviceName: "بافت کف سر", serviceId: "svc_cornrows", image: IMAGES.baftRowsSide },
  ];
  let maxOrder = items.reduce((m, l) => Math.max(m, l.order || 0), 0);
  for (const ba of baftItems) {
    if (!items.some((l) => l.id === ba.id)) {
      items = [
        ...items,
        {
          id: ba.id,
          titleFa: ba.titleFa,
          description: ba.description,
          categoryId: "cat_braids",
          serviceName: ba.serviceName,
          serviceId: ba.serviceId,
          mediaType: "single" as const,
          image: ba.image,
          featured: false,
          isActive: true,
          order: ++maxOrder,
          createdAt: new Date().toISOString(),
        },
      ];
    }
  }
  return items;
}

// ---- دارایی‌های جدید کوتاهی اختصاصی (کاور + گالری + نمونه‌کارها) ----

export function migrateKutCategories(categories: ServiceCategory[]): ServiceCategory[] {
  return categories.map((c) => (c.id === "cat_hair_cut" ? { ...c, image: IMAGES.kutCover } : c));
}

const KUT_SERVICE_IMAGES: Record<string, string> = {
  svc_cut_w: IMAGES.kutCover,
  svc_bangs: IMAGES.kutBobFront,
};

// «کوتاهی آقایان» عمداً دست‌نخورده مانده: این فولدار تصویری از کوتاهی مردانه ندارد
export function migrateKutServices(services: Service[]): Service[] {
  return services.map((s) => (KUT_SERVICE_IMAGES[s.id]
    ? { ...s, image: KUT_SERVICE_IMAGES[s.id], gallery: KUT_GALLERY }
    : s
  ));
}

export function migrateKutLookbook(lookbook: LookbookItem[]): LookbookItem[] {
  // ۱) کارت «کوتاهی لیر» که placeholder داشت، به کاور واقعی کوتاهی (نمای سینمایی)
  let items = lookbook.map((l) =>
    l.id === "lb_2"
      ? { ...l, mediaType: "single" as const, image: IMAGES.kutCover, description: "کوتاهی لایه‌ای هایلایت — نمای سینمایی", beforeImage: undefined, afterImage: undefined, videoUrl: undefined, videoThumbnail: undefined }
      : l
  );
  // ۲) نمونه‌کارهای واقعی کوتاهی، اگر هنوز وجود نداشته باشند
  const kutItems: Array<{
    id: string;
    titleFa: string;
    description: string;
    serviceId: string;
    serviceName: string;
    image: string;
  }> = [
    { id: "lb_kut_waves", titleFa: "استایل موج بلند", description: "موج‌های بلند مرکزی؛ استایل فانتزی", serviceName: "کوتاهی بانوان", serviceId: "svc_cut_w", image: IMAGES.kutWavesSession },
    { id: "lb_kut_hijab", titleFa: "نتیجه مشتری — حجاب", description: "کوتاهی طولی کاراملی با حجاب", serviceName: "کوتاهی بانوان", serviceId: "svc_cut_w", image: IMAGES.kutHijabResult },
    { id: "lb_kut_bob", titleFa: "بوب هایلایت", description: "بوب مرکزی با هایلایت نرم؛ فریم صورت", serviceName: "چتری و فریم", serviceId: "svc_bangs", image: IMAGES.kutBobFront },
    { id: "lb_kut_longf", titleFa: "استایل بلند مرکزی", description: "نتیجه موج‌های لایه‌ای بلند — نمای روبه‌رو", serviceName: "کوتاهی بانوان", serviceId: "svc_cut_w", image: IMAGES.kutLongFront },
    { id: "lb_kut_longb", titleFa: "موج بلند — نمای پشت", description: "نمای پشتی رنگ کاراملی بلند", serviceName: "کوتاهی بانوان", serviceId: "svc_cut_w", image: IMAGES.kutLongBack },
  ];
  let maxOrder = items.reduce((m, l) => Math.max(m, l.order || 0), 0);
  for (const ku of kutItems) {
    if (!items.some((l) => l.id === ku.id)) {
      items = [
        ...items,
        {
          id: ku.id,
          titleFa: ku.titleFa,
          description: ku.description,
          categoryId: "cat_hair_cut",
          serviceName: ku.serviceName,
          serviceId: ku.serviceId,
          mediaType: "single" as const,
          image: ku.image,
          featured: false,
          isActive: true,
          order: ++maxOrder,
          createdAt: new Date().toISOString(),
        },
      ];
    }
  }
  return items;
}

// ---- دارایی‌های جدید رنگ مو (کاور + گالری + نمونه‌کارها + ویدیوها) ----

export function migrateColorCategories(categories: ServiceCategory[]): ServiceCategory[] {
  return categories.map((c) => (c.id === "cat_hair_color" ? { ...c, image: IMAGES.colorCover } : c));
}

const COLOR_SERVICE_IMAGES: Record<string, string> = {
  svc_bal: IMAGES.colorCaramelBalayage,
  svc_color_full: IMAGES.colorCover,
  svc_omb: IMAGES.colorSilverBalayage,
  svc_highlight: IMAGES.colorHighlightFront,
};

export function migrateColorServices(services: Service[]): Service[] {
  return services.map((s) => (COLOR_SERVICE_IMAGES[s.id]
    ? { ...s, image: COLOR_SERVICE_IMAGES[s.id], gallery: COLOR_GALLERY }
    : s
  ));
}

export function migrateColorLookbook(lookbook: LookbookItem[]): LookbookItem[] {
  // ۱) کارت lb_1 که placeholder داشت، به کاور واقعی رنگ مو (نمای سینمایی)
  // ۲) کارت lb_11 که ویدیوی پلاک‌هولدر داشت، به ویدیوی واقعی رنگ مو
  let items = lookbook.map((l) => {
    if (l.id === "lb_1") {
      return { ...l, mediaType: "single" as const, image: IMAGES.colorCover, titleFa: "رنگ کامل — نمای سینمایی", description: "پوشش یکدست قهوه‌ای گرم با گلاس", serviceName: "رنگ کامل", serviceId: "svc_color_full", beforeImage: undefined, afterImage: undefined, videoUrl: undefined, videoThumbnail: undefined };
    }
    if (l.id === "lb_11") {
      return { ...l, mediaType: "video" as const, videoUrl: MEDIA.colorSilverStreaks, videoThumbnail: undefined, image: undefined };
    }
    return l;
  });
  // ۳) نمونه‌کارهای واقعی رنگ مو، اگر هنوز وجود نداشته باشند
  const colorItems: Array<{
    id: string;
    titleFa: string;
    description: string;
    serviceId: string;
    serviceName: string;
    mediaType: "single" | "video";
    image?: string;
    videoUrl?: string;
  }> = [
    { id: "lb_color_ashblonde", titleFa: "اش بلوند — نمای پشت", description: "بلوند آش یکدست با فرم لایه‌لایه از نمای پشت", serviceName: "بالیاژ فرانسوی", serviceId: "svc_bal", mediaType: "single", image: IMAGES.colorAshBlonde },
    { id: "lb_color_caramel", titleFa: "بالیاژ کاراملی", description: "بالیاژ گرم با رشد طبیعی — نمای پشت", serviceName: "بالیاژ فرانسوی", serviceId: "svc_bal", mediaType: "single", image: IMAGES.colorCaramelBalayage },
    { id: "lb_color_blond", titleFa: "بلوند کامل — نمای پشت", description: "پوشش یکدست بلوند طلایی با فرم بلند", serviceName: "رنگ کامل", serviceId: "svc_color_full", mediaType: "single", image: IMAGES.colorBlondeLengths },
    { id: "lb_color_hl", titleFa: "هایلایت فریم صورت", description: "هایلایت‌های ظریف دور فریم صورت؛ نور و عمق", serviceName: "هایلایت و لولایت", serviceId: "svc_highlight", mediaType: "single", image: IMAGES.colorHighlightFront },
    { id: "lb_color_ashbob", titleFa: "فرم اش کوتاه — نمای پشت", description: "فرم کوتاه یکدست آش با سطح صاف", serviceName: "بالیاژ فرانسوی", serviceId: "svc_bal", mediaType: "single", image: IMAGES.colorAshBob },
    { id: "lb_color_silver", titleFa: "بالیاژ سیلور", description: "گرادیانت سرد سیلور از ریشه تا نوک", serviceName: "آمبره و سامبره", serviceId: "svc_omb", mediaType: "single", image: IMAGES.colorSilverBalayage },
    { id: "lb_color_salon", titleFa: "بلوند سالنی", description: "نتیجه بلوند طبیعی؛ لحظه تحویل در سالن", serviceName: "رنگ کامل", serviceId: "svc_color_full", mediaType: "single", image: IMAGES.colorBlondeSalon },
    { id: "lb_color_v_bob", titleFa: "ویدیوی بلوند فریم", description: "بلوند فریم با فرم صاف — ویدیوی نتیجه", serviceName: "بالیاژ فرانسوی", serviceId: "svc_bal", mediaType: "video", videoUrl: MEDIA.colorBobBlonde },
    { id: "lb_color_v_ash", titleFa: "ویدیوی بلوند آش", description: "بلوند آش بلند با حرکت سبک — ویدیو", serviceName: "رنگ کامل", serviceId: "svc_color_full", mediaType: "video", videoUrl: MEDIA.colorAshLengths },
    { id: "lb_color_v_profile", titleFa: "ویدیوی هایلایت سیلور", description: "هایلایت‌های سیلور از نمای جانبی — ویدیوی کوتاه", serviceName: "هایلایت و لولایت", serviceId: "svc_highlight", mediaType: "video", videoUrl: MEDIA.colorSilverProfile },
    { id: "lb_color_v_wavy", titleFa: "ویدیوی موج سیلور", description: "موج‌های سیلور-بلوند از نمای پشت — ویدیو", serviceName: "بالیاژ فرانسوی", serviceId: "svc_bal", mediaType: "video", videoUrl: MEDIA.colorWavySilver },
  ];
  let maxOrder = items.reduce((m, l) => Math.max(m, l.order || 0), 0);
  for (const co of colorItems) {
    if (!items.some((l) => l.id === co.id)) {
      items = [
        ...items,
        {
          id: co.id,
          titleFa: co.titleFa,
          description: co.description,
          categoryId: "cat_hair_color",
          serviceName: co.serviceName,
          serviceId: co.serviceId,
          mediaType: co.mediaType,
          image: co.image,
          videoUrl: co.videoUrl,
          featured: false,
          isActive: true,
          order: ++maxOrder,
          createdAt: new Date().toISOString(),
        },
      ];
    }
  }
  return items;
}

// ---- مهاجرت ساختار دسته‌بندی‌ها (لاین مژه → زیردسته‌ی لاین پیگمنتیشن ابرو) ----
// داده‌ی قدیمی در localStorage ممکن است هنوز «لیفت مژه» و «اکستنشن مژه» را به‌عنوان
// دسته‌ی اصلی داشته باشد؛ با این توابع (idempotent) ساختار جدید بر آن اعمال می‌شود:
//   ۱- لاین تخصصی پیگمنتیشن ابرو (زیردسته‌ها: فیبروز، میکروبلیدینگ، میکرو با دستگاه،
//      شیدینگ، نانو، ترکیبی، لیفت مژه، اکستنشن مژه)
//   ۲- رنگ مو   ۳- کوتاهی اختصاصی   ۴- لاین شنیون و استایل   ۵- بافت مو
//   ۶- ناخن   ۷- بن مژه و خط چشم دائم   ۸- شیدینگ و رژ لب دائم

export const BROW_LINE_ID = "cat_brow_pigmentation";
export const LASH_LINE_SUB_IDS = ["cat_lash_lift", "cat_lash_ext"];

const CANONICAL_TOP_ORDER = [
  "cat_brow_pigmentation",
  "cat_hair_color",
  "cat_hair_cut",
  "cat_hair_styling",
  "cat_braids",
  "cat_nail",
  "cat_lash_line",
  "cat_lip_blush",
];

const CANONICAL_BROW_SUBS = [
  "sub_phi_brows",
  "sub_microblading",
  "sub_machine_brows",
  "sub_brow_shading",
  "sub_nano_brows",
  "sub_combination",
  "cat_lash_lift",
  "cat_lash_ext",
];

export function migrateBrowLineCategories(categories: ServiceCategory[]): ServiceCategory[] {
  // ۱) لیفت/اکستنشن مژه به زیردسته‌ی لاین پیگمنتیشن ابرو تبدیل می‌شوند + تغییر نام لاین شنیون
  let cats = categories.map((c) => {
    if (LASH_LINE_SUB_IDS.includes(c.id) && c.parentId !== BROW_LINE_ID) {
      return { ...c, parentId: BROW_LINE_ID };
    }
    if (c.id === "cat_hair_styling" && (c.nameFa === "شنیون و استایل مو" || c.nameFa === "شنیون و استایل")) {
      return { ...c, nameFa: "لاین شنیون و استایل", nameEn: "Blowout & Styling Line" };
    }
    return c;
  });

  // ۲) اگر رکورد زیردسته‌های مژه در داده‌ی ذخیره‌شده غایب باشد، از سید ساخته می‌شود
  const present = new Set(cats.map((c) => c.id));
  const seedCats = seedCategories();
  for (const id of LASH_LINE_SUB_IDS) {
    if (!present.has(id)) {
      const s = seedCats.find((c) => c.id === id);
      if (s) cats = [...cats, s];
    }
  }

  // ۳) ترتیب رسمی دسته‌های اصلی
  const mains = cats.filter((c) => !c.parentId).slice().sort((a, b) => a.order - b.order);
  const orderedMains: ServiceCategory[] = [
    ...(CANONICAL_TOP_ORDER.map((id) => mains.find((c) => c.id === id)).filter(Boolean) as ServiceCategory[]),
    ...mains.filter((c) => !CANONICAL_TOP_ORDER.includes(c.id)), // دسته‌های تعریف‌شده توسط مدیر، بعد از دسته‌های رسمی
  ];

  // ۴) ترتیب رسمی زیردسته‌های لاین پیگمنتیشن ابرو
  const pigSubs = cats.filter((c) => c.parentId === BROW_LINE_ID).slice().sort((a, b) => a.order - b.order);
  const orderedPigSubs: ServiceCategory[] = [
    ...(CANONICAL_BROW_SUBS.map((id) => pigSubs.find((c) => c.id === id)).filter(Boolean) as ServiceCategory[]),
    ...pigSubs.filter((c) => !CANONICAL_BROW_SUBS.includes(c.id)),
  ];

  const orderMap = new Map<string, number>();
  orderedMains.forEach((c, i) => orderMap.set(c.id, i + 1));
  orderedPigSubs.forEach((c, i) => orderMap.set(c.id, orderedMains.length + i + 1));

  return cats.map((c) => (orderMap.has(c.id) ? { ...c, order: orderMap.get(c.id)! } : c));
}

export function migrateBrowLineServices(services: Service[]): Service[] {
  return services.map((s) =>
    LASH_LINE_SUB_IDS.includes(s.categoryId)
      ? { ...s, categoryId: BROW_LINE_ID, subCategoryId: s.subCategoryId || s.categoryId }
      : s
  );
}

export function migrateBrowLineLookbook(lookbook: LookbookItem[]): LookbookItem[] {
  return lookbook.map((l) =>
    LASH_LINE_SUB_IDS.includes(l.categoryId)
      ? { ...l, categoryId: BROW_LINE_ID, subCategoryId: l.subCategoryId || l.categoryId }
      : l
  );
}

export function migrateBrowLineSpecialists(specialists: Specialist[]): Specialist[] {
  return specialists.map((sp) => {
    if (!sp.categoryIds?.some((id) => LASH_LINE_SUB_IDS.includes(id))) return sp;
    const kept = sp.categoryIds.filter((id) => !LASH_LINE_SUB_IDS.includes(id));
    const withLine = kept.includes(BROW_LINE_ID) ? kept : [...kept, BROW_LINE_ID];
    return { ...sp, categoryIds: Array.from(new Set([...withLine, ...LASH_LINE_SUB_IDS])) };
  });
}

// ---- «بن مژه و خط چشم دائم» یک دسته‌ی واحد است ----
// نسخه‌ی قبلی این PR این دو را تفکیک کرده بود؛ این مهاجرت‌های idempotent داده‌ی
// تفکیک‌شده‌ی احتمالی در localStorage را دوباره به دسته‌ی واحد برمی‌گردانند
// (کاور دسته: bon.jpg — مسیر اصلاح‌شده).

export const EYELINER_CAT_ID = "cat_eyeliner";

export function mergeEyelinerCategories(categories: ServiceCategory[]): ServiceCategory[] {
  let cats = categories.filter((c) => c.id !== EYELINER_CAT_ID);
  cats = cats.map((c) =>
    c.id === "cat_lash_line"
      ? { ...c, parentId: null, isActive: true, nameFa: "بن مژه و خط چشم دائم", nameEn: "Lash Line & Eyeliner", descriptionFa: "بن مژه ظریف و خط چشم دائم با ماندگاری بالا", descriptionEn: "Lash line enhancement and permanent eyeliner", image: IMAGES.bonCover }
      : c
  );
  if (!cats.some((c) => c.id === "cat_lash_line")) {
    cats = [...cats, seedCategories().find((c) => c.id === "cat_lash_line")!];
  }
  const mains = cats.filter((c) => !c.parentId).slice().sort((a, b) => a.order - b.order);
  const orderedMains: ServiceCategory[] = [
    ...(CANONICAL_TOP_ORDER.map((id) => mains.find((c) => c.id === id)).filter(Boolean) as ServiceCategory[]),
    ...mains.filter((c) => !CANONICAL_TOP_ORDER.includes(c.id)),
  ];
  const orderMap = new Map<string, number>();
  orderedMains.forEach((c, i) => orderMap.set(c.id, i + 1));
  return cats.map((c) => (orderMap.has(c.id) ? { ...c, order: orderMap.get(c.id)! } : c));
}

export function mergeEyelinerServices(services: Service[]): Service[] {
  return services.map((s) =>
    s.categoryId === EYELINER_CAT_ID ? { ...s, categoryId: "cat_lash_line", subCategoryId: null } : s
  );
}

export function mergeEyelinerLookbook(lookbook: LookbookItem[]): LookbookItem[] {
  return lookbook.map((l) =>
    l.categoryId === EYELINER_CAT_ID ? { ...l, categoryId: "cat_lash_line", subCategoryId: null } : l
  );
}

export function mergeEyelinerSpecialists(specialists: Specialist[]): Specialist[] {
  return specialists.map((sp) =>
    sp.categoryIds?.includes(EYELINER_CAT_ID)
      ? { ...sp, categoryIds: Array.from(new Set(sp.categoryIds.map((id) => (id === EYELINER_CAT_ID ? "cat_lash_line" : id)))) }
      : sp
  );
}

export function mergeEyelinerBookings(bookings: Booking[]): Booking[] {
  return bookings.map((b) =>
    b.categoryId === EYELINER_CAT_ID ? { ...b, categoryId: "cat_lash_line", subCategoryId: null } : b
  );
}

// ---- پاکسازی یک‌باره‌ی زیردسته‌های غیر از لاین پیگمنتیشن ابرو ----
// در نسخه‌ی کناری فقط «لاین تخصصی پیگمنتیشن ابرو» زیردسته دارد. اگر در داده‌ی قدیمی،
// زیردسته‌ای زیر دسته‌های دیگر (مثلاً مو یا ناخن) ثبت شده باشد، این پاکسازی یک‌بار
// آن را برطرف می‌کند: نمونه‌کار/خدمت/رزروهای آن به دسته‌ی اصلیِ بالادست منتقل و
// خود زیردسته حذف می‌شود. با فلگ nonBrowSubsCleanup فقط «یک‌بار» اجرا می‌شود تا
// قابلیت آینده (زیردسته برای هر دسته از پنل مدیریت) دست‌نخورده بماند.

export function cleanupNonBrowSubCategories(
  categories: ServiceCategory[],
  services: Service[],
  lookbook: LookbookItem[],
  bookings: Booking[],
  specialists: Specialist[],
  cleanupDone: boolean
): { categories: ServiceCategory[]; services: Service[]; lookbook: LookbookItem[]; bookings: Booking[]; specialists: Specialist[]; ran: boolean } {
  if (cleanupDone || categories.length === 0) {
    return { categories, services, lookbook, bookings, specialists, ran: false };
  }
  const strays = categories.filter((c) => c.parentId && c.parentId !== BROW_LINE_ID);
  const markRan = { categories, services, lookbook, bookings, specialists, ran: true };
  if (strays.length === 0) return markRan;

  const strayIds = new Set(strays.map((c) => c.id));
  const topAncestorOf = (id: string): string => {
    let cur: ServiceCategory | undefined = categories.find((c) => c.id === id);
    while (cur && cur.parentId) {
      const parentId: string = cur.parentId;
      cur = categories.find((c) => c.id === parentId);
    }
    return cur?.id || id;
  };

  const remap = <T extends { categoryId: string; subCategoryId?: string | null }>(items: T[]): T[] =>
    items.map((it) => {
      const subHit = it.subCategoryId && strayIds.has(it.subCategoryId);
      const catHit = strayIds.has(it.categoryId);
      if (!subHit && !catHit) return it;
      const target = topAncestorOf(subHit ? (it.subCategoryId as string) : it.categoryId);
      return { ...it, categoryId: target, subCategoryId: null };
    });

  return {
    categories: categories.filter((c) => !strayIds.has(c.id)),
    services: remap(services),
    lookbook: remap(lookbook),
    bookings: remap(bookings),
    specialists: specialists.map((sp) => ({ ...sp, categoryIds: (sp.categoryIds || []).filter((id) => !strayIds.has(id)) })),
    ran: true,
  };
}

// ---- آماده‌سازی اولیه‌ی کل داده‌ها در یک اجرای متمرکز ----
// همه‌ی مهاجرت‌های ذخیره‌سازی به‌ترتیب اینجا اعمال می‌شوند تا DataContext فقط
// یک‌بار نتیجه را بخواند (و پاکسازی یک‌باره هم دقیقاً قبل از بقیه‌ی مهاجرت‌ها باشد).

export interface BootData {
  categories: ServiceCategory[];
  services: Service[];
  specialists: Specialist[];
  lookbook: LookbookItem[];
  bookings: Booking[];
  cleanupRan: boolean;
}

export function runBootMigrations(opts: {
  storedCats: ServiceCategory[] | null;
  storedSvcs: Service[] | null;
  storedSp: Specialist[] | null;
  storedLb: LookbookItem[] | null;
  storedBk: Booking[] | null;
  cleanupDone: boolean;
}): BootData {
  const hasCats = !!opts.storedCats && opts.storedCats.length > 0;

  // ۰) پاکسازی یک‌باره‌ی زیردسته‌های غیر از لاین ابرو
  const cleaned = cleanupNonBrowSubCategories(
    hasCats ? opts.storedCats! : [],
    opts.storedSvcs || [],
    opts.storedLb || [],
    opts.storedBk || [],
    opts.storedSp || [],
    opts.cleanupDone
  );

  // ۱) دسته‌بندی‌ها
  const categories = hasCats
    ? mergeEyelinerCategories(
        migrateBrowLineCategories(
          migrateColorCategories(
            migrateKutCategories(
              migrateBaftCategories(
                migrateBonCategories(
                  migrateLipCategories(
                    migrateNailCategories(
                      migratePigCategories(migrateHairCategories(migrateExtCategories(migrateLiftCategories(cleaned.categories))))
                    )
                  )
                )
              )
            )
          )
        )
      )
    : seedCategories();

  // ۲) خدمات
  const services =
    opts.storedSvcs && opts.storedSvcs.length > 0
      ? mergeEyelinerServices(
          migrateBrowLineServices(
            migrateColorServices(
              migrateKutServices(
                migrateBaftServices(
                  migrateBonServices(
                    migrateLipServices(
                      migrateNailServices(
                        migratePigServices(migrateHairServices(migrateExtServices(migrateLiftServices(cleaned.services))))
                      )
                    )
                  )
                )
              )
            )
          )
        )
      : seedServices();

  // ۳) متخصصان
  const specialists =
    opts.storedSp && opts.storedSp.length > 0
      ? mergeEyelinerSpecialists(migrateBrowLineSpecialists(cleaned.specialists))
      : seedSpecialists();

  // ۴) نمونه‌کارها (مهاجرت mediaType قدیمی + زنجیره‌ی دارایی‌ها)
  let lookbook: LookbookItem[];
  if (opts.storedLb && opts.storedLb.length > 0) {
    const migratedMedia = cleaned.lookbook.map((item: any) => {
      if (!item.mediaType) {
        if (item.beforeImage && item.afterImage) return { ...item, mediaType: "beforeAfter" as const };
        if (item.beforeImage || item.image) return { ...item, mediaType: "single" as const, image: item.image || item.afterImage || item.beforeImage };
        return { ...item, mediaType: "single" as const, image: item.beforeImage || "/images/hero/hero-01.jpg" };
      }
      return item;
    });
    const lifted = migrateLiftLookbook(migratedMedia);
    const exted = migrateExtLookbook(lifted);
    const styled = migrateHairLookbook(exted);
    const pigged = migratePigLookbook(styled);
    const niled = migrateNailLookbook(pigged);
    const lipped = migrateLipLookbook(niled);
    const bonned = migrateBonLookbook(lipped);
    const bafted = migrateBaftLookbook(bonned);
    const kuted = migrateKutLookbook(bafted);
    const colored = migrateColorLookbook(kuted);
    lookbook = mergeEyelinerLookbook(migrateBrowLineLookbook(colored));
  } else {
    lookbook = seedLookbook();
  }

  // ۵) رزروها
  const bookings = mergeEyelinerBookings(cleaned.bookings);

  return { categories, services, specialists, lookbook, bookings, cleanupRan: cleaned.ran };
}
