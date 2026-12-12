import type { Booking, LookbookItem, ServiceCategory, Specialist, SiteSection, SiteSettings } from "@/types";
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
      price: 4800000, priceMax: 6500000, durationMinutes: 120, depositEnabled: true, depositType: "percent" as const, depositValue: 30,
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
      price: 2800000, priceMax: 6500000, durationMinutes: 180, depositEnabled: true, depositType: "percent" as const, depositValue: 20,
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
      price: 1200000, durationMinutes: 60,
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
      price: 900000, priceMax: 8500000, durationMinutes: 120, depositEnabled: true, depositType: "percent" as const, depositValue: 20,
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
      price: 2500000, durationMinutes: 180, depositEnabled: true, depositType: "percent" as const, depositValue: 20,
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
      price: 1200000, durationMinutes: 90, depositEnabled: true, depositType: "percent" as const, depositValue: 20,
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
      price: 3500000, durationMinutes: 90, depositEnabled: true, depositType: "percent" as const, depositValue: 30,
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
      price: 4000000, durationMinutes: 120, depositEnabled: true, depositType: "percent" as const, depositValue: 30,
      isActive: true,
    },
  ];

  // زیردسته‌ها — لاین مژه (لیفت و اکستنشن) هم اکنون زیر لاین تخصصی پیگمنتیشن ابرو قرار دارد
  const subCats: Omit<ServiceCategory, "order">[] = [
    { id: "sub_phi_brows", slug: "phibrows", nameFa: "فیبروز ابرو", nameEn: "PhiBrows", descriptionFa: "فیبروز با متد آکادمی فی", descriptionEn: "PhiBrows technique", parentId: "cat_brow_pigmentation", price: 5500000, durationMinutes: 120, depositEnabled: true, depositType: "percent" as const, depositValue: 30, isActive: true },
    { id: "sub_microblading", slug: "microblading", nameFa: "میکروبلیدینگ", nameEn: "Microblading", descriptionFa: "میکروبلیدینگ دستی با ظرافت تار به تار", descriptionEn: "Handmade microblading", parentId: "cat_brow_pigmentation", price: 4800000, durationMinutes: 120, depositEnabled: true, depositType: "percent" as const, depositValue: 30, isActive: true },
    { id: "sub_machine_brows", slug: "machine-brows", nameFa: "میکرو ابرو با دستگاه", nameEn: "Machine Brows", descriptionFa: "اجرای دقیق با دستگاه دیجیتال", descriptionEn: "Digital machine brows", parentId: "cat_brow_pigmentation", price: 4200000, durationMinutes: 90, depositEnabled: true, depositType: "percent" as const, depositValue: 25, isActive: true },
    { id: "sub_brow_shading", slug: "brow-shading", nameFa: "شیدینگ ابرو", nameEn: "Brow Shading", descriptionFa: "سایه پودری نرم و طبیعی", descriptionEn: "Powder shading", parentId: "cat_brow_pigmentation", price: 4000000, durationMinutes: 90, depositEnabled: true, depositType: "percent" as const, depositValue: 25, isActive: true },
    { id: "sub_nano_brows", slug: "nano-brows", nameFa: "نانو بروز", nameEn: "Nano Brows", descriptionFa: "تارهای نانویی فوق ظریف با ماندگاری بالا", descriptionEn: "Ultra-fine nano strokes", parentId: "cat_brow_pigmentation", price: 6000000, durationMinutes: 150, depositEnabled: true, depositType: "percent" as const, depositValue: 30, isActive: true },
    { id: "sub_combination", slug: "combination-brows", nameFa: "تکنیک ترکیبی ابرو", nameEn: "Combination Brows", descriptionFa: "ترکیب میکروبلیدینگ و شیدینگ", descriptionEn: "Microblading + shading combo", parentId: "cat_brow_pigmentation", price: 5800000, durationMinutes: 150, depositEnabled: true, depositType: "percent" as const, depositValue: 30, isActive: true },
    { id: "cat_lash_lift", slug: "lash-lift", nameFa: "لیفت مژه", nameEn: "Lash Lift", descriptionFa: "لیفت، لمینت و کراتینه مژه برای فر طبیعی و جذاب", descriptionEn: "Lash lift and lamination", parentId: "cat_brow_pigmentation", price: 1500000, durationMinutes: 60, isActive: true },
    { id: "cat_lash_ext", slug: "lash-extension", nameFa: "اکستنشن مژه", nameEn: "Lash Extension", descriptionFa: "اکستنشن کلاسیک، والیوم و مگاوالیوم", descriptionEn: "Classic, volume and mega volume extensions", parentId: "cat_brow_pigmentation", price: 2000000, durationMinutes: 90, depositEnabled: true, depositType: "percent" as const, depositValue: 20, isActive: true },
  ];

  const all = [...cats, ...subCats].map((c, idx) => ({ ...c, order: idx + 1 }));
  return all;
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
    // فعلاً تنها هنرمند: لیندا جعفرپناه — با پرترین رسمی و پوشش همه‌ی
    // دسته‌های اصلی تا رزروِ هر خدمتی زیر نام او ممکن باشد
    { id: "sp_1", name: "لیندا جعفرپناه", role: "مؤسس و هنرمند", bio: "بنیان‌گذار لیندا، متخصص پیگمنتیشن و رنگ با ۱۵ سال تجربه بین‌المللی.", image: "/images/about/jafar.png", categoryIds: ["cat_brow_pigmentation", "cat_hair_color", "cat_hair_cut", "cat_hair_styling", "cat_braids", "cat_nail", "cat_lash_line", "cat_lip_blush"], isActive: true, workingHours: makeHours(), capacityPerSlot: 1 },
  ];
}

export function seedLookbook(): LookbookItem[] {
  return [
    { id: "lb_1", titleFa: "رنگ کامل — نمای سینمایی", description: "پوشش یکدست قهوه‌ای گرم با گلاس", categoryId: "cat_hair_color", mediaType: "single", image: IMAGES.colorCover, featured: true, isActive: true, order: 1, createdAt: new Date().toISOString() },
    { id: "lb_2", titleFa: "کوتاهی لیر", description: "کوتاهی لایه‌ای هایلایت — نمای سینمایی", categoryId: "cat_hair_cut", mediaType: "single", image: IMAGES.kutCover, featured: false, isActive: true, order: 2, createdAt: new Date().toISOString() },
    { id: "lb_3", titleFa: "شنیون عروس", description: "شنیون کلاسیک با تاج مروارید", categoryId: "cat_hair_styling", mediaType: "single", image: IMAGES.styleBridal, featured: true, isActive: true, order: 3, createdAt: new Date().toISOString() },
    { id: "lb_style_halfup", titleFa: "نیم‌آپ ادیتوریال", description: "نیم‌آپ با موج‌های آزاد و حجم طبیعی روی موی بالیاژ", categoryId: "cat_hair_styling", mediaType: "single", image: IMAGES.styleHalfUp, featured: false, isActive: true, order: 16, createdAt: new Date().toISOString() },
    { id: "lb_style_pony", titleFa: "پونی‌تل بلند با حجم", description: "پونی‌تل بلند و پف‌دار با فرم‌دهی ادیتوریال", categoryId: "cat_hair_styling", mediaType: "single", image: IMAGES.stylePony, featured: false, isActive: true, order: 17, createdAt: new Date().toISOString() },
    { id: "lb_style_braid", titleFa: "بافت روی سر با موج", description: "بافت دوگانه روی سر که به موج‌های کاراملی ادامه می‌یابد", categoryId: "cat_hair_styling", mediaType: "single", image: IMAGES.styleBraid, featured: false, isActive: true, order: 18, createdAt: new Date().toISOString() },
    { id: "lb_style_flower", titleFa: "استایل بافت‌دار با گل", description: "بافت جانبی گل‌دار؛ مناسب عروس و مناسبت‌ها", categoryId: "cat_hair_styling", mediaType: "single", image: IMAGES.styleFlower, featured: false, isActive: true, order: 19, createdAt: new Date().toISOString() },
    { id: "lb_style_knot", titleFa: "شانپیل امضایی", description: "گره بافته‌شده برای استایل‌های شبانه و ادیتوریال", categoryId: "cat_hair_styling", mediaType: "single", image: IMAGES.styleKnot, featured: false, isActive: true, order: 20, createdAt: new Date().toISOString() },
    { id: "lb_4", titleFa: "فیبروز طبیعی", description: "فیبروز ابرو با تار نانو", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_phi_brows", mediaType: "beforeAfter", beforeImage: IMAGES.pigSessionBefore, afterImage: IMAGES.pigSessionAfter, featured: true, isActive: true, order: 4, createdAt: new Date().toISOString() },
    { id: "lb_5", titleFa: "ترکیب ابرو", description: "کامبینیشن بروز با شیدینگ", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_combination", mediaType: "beforeAfter", beforeImage: IMAGES.pigNaturalA, afterImage: IMAGES.pigResultA, featured: false, isActive: true, order: 5, createdAt: new Date().toISOString() },
    { id: "lb_6", titleFa: "مانیکور شامپاین", description: "کاشت ژل با طراحی مینیمال", categoryId: "cat_nail", mediaType: "single", image: IMAGES.nailCover, featured: false, isActive: true, order: 6, createdAt: new Date().toISOString() },
    { id: "lb_7", titleFa: "جلسه بن مژه", description: "ویدیویی از لحظه‌های جلسه بن مژه", categoryId: "cat_lash_line", mediaType: "video", videoUrl: MEDIA.bonProcess, featured: true, isActive: true, order: 7, createdAt: new Date().toISOString() },
    { id: "lb_8", titleFa: "رژ لب دائم", description: "شیدینگ لب نود", categoryId: "cat_lip_blush", mediaType: "single", image: IMAGES.lipCover, featured: false, isActive: true, order: 8, createdAt: new Date().toISOString() },
    { id: "lb_9", titleFa: "لیفت مژه", description: "لیفت و لمینت مژه — قبل، حین و بعد", categoryId: "cat_brow_pigmentation", subCategoryId: "cat_lash_lift", mediaType: "single", image: IMAGES.lashLiftResult, featured: false, isActive: true, order: 9, createdAt: new Date().toISOString() },
    { id: "lb_10", titleFa: "اکستنشن والیوم", description: "نتیجه قبل و بعد اکستنشن والیوم", categoryId: "cat_brow_pigmentation", subCategoryId: "cat_lash_ext", mediaType: "single", image: IMAGES.lashExtResult, featured: true, isActive: true, order: 10, createdAt: new Date().toISOString() },
    { id: "lb_11", titleFa: "رنگ مو ویدیو", description: "پروسه بالیاژ از نزدیک — ویدیو", categoryId: "cat_hair_color", mediaType: "video", videoUrl: MEDIA.colorSilverStreaks, featured: false, isActive: true, order: 11, createdAt: new Date().toISOString() },
    { id: "lb_12", titleFa: "بافت هلندی", description: "بافت کف سر هلندی — نمای سینمایی", categoryId: "cat_braids", mediaType: "single", image: IMAGES.baftCover, featured: false, isActive: true, order: 12, createdAt: new Date().toISOString() },
    { id: "lb_13", titleFa: "پروسه لیفت مژه", description: "ویدیوی کوتاه از مراحل لیفت و لمینت مژه", categoryId: "cat_brow_pigmentation", subCategoryId: "cat_lash_lift", mediaType: "video", videoUrl: MEDIA.lashLiftProcess, featured: false, isActive: true, order: 13, createdAt: new Date().toISOString() },
    { id: "lb_14", titleFa: "پروسه اکستنشن مژه ۱", description: "ویدیوی کوتاه از مراحل اکستنشن مژه", categoryId: "cat_brow_pigmentation", subCategoryId: "cat_lash_ext", mediaType: "video", videoUrl: MEDIA.lashExtProcess1, featured: false, isActive: true, order: 14, createdAt: new Date().toISOString() },
    { id: "lb_15", titleFa: "پروسه اکستنشن مژه ۲", description: "ویدیوی کوتاه از مراحل اکستنشن مژه", categoryId: "cat_brow_pigmentation", subCategoryId: "cat_lash_ext", mediaType: "video", videoUrl: MEDIA.lashExtProcess2, featured: false, isActive: true, order: 15, createdAt: new Date().toISOString() },
    { id: "lb_pig_phi", titleFa: "فیبروز ابرو امضایی", description: "تارهای فیبروزی ظریف و پر از فرم با متد فی", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_phi_brows", mediaType: "single", image: IMAGES.pigHero, featured: false, isActive: true, order: 21, createdAt: new Date().toISOString() },
    { id: "lb_pig_nano", titleFa: "تارهای طبیعی", description: "نانو بروز؛ تارهایی که با ابروی واقعی اشتباه گرفته می‌شوند", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_nano_brows", mediaType: "single", image: IMAGES.pigNaturalB, featured: false, isActive: true, order: 22, createdAt: new Date().toISOString() },
    { id: "lb_pig_machine", titleFa: "فرم دقیق و پر", description: "پودر بروز با دستگاه؛ خطوط قاطع و حجم یکنواخت", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_machine_brows", mediaType: "single", image: IMAGES.pigResultB, featured: false, isActive: true, order: 23, createdAt: new Date().toISOString() },
    { id: "lb_pig_ba1", titleFa: "قبل و بعد — ۱", description: "مقایسه قبل و بعد؛ فرم تازه‌شده ابرو", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_microblading", mediaType: "single", image: IMAGES.pigBeforeAfter1, featured: false, isActive: true, order: 24, createdAt: new Date().toISOString() },
    { id: "lb_pig_ba2", titleFa: "قبل و بعد — ۲", description: "مقایسه پیش و پس از سایه‌گذاری", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_brow_shading", mediaType: "single", image: IMAGES.pigBeforeAfter2, featured: false, isActive: true, order: 25, createdAt: new Date().toISOString() },
    { id: "lb_pig_ba3", titleFa: "قبل و بعد — ۳", description: "مقایسه زاویه‌ای پیش و پس از اجرا", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_microblading", mediaType: "single", image: IMAGES.pigBeforeAfter3, featured: false, isActive: true, order: 26, createdAt: new Date().toISOString() },
    { id: "lb_pig_compare", titleFa: "مقایسه کامل چهره", description: "چهره کامل پیش و پس از پیگمنتیشن", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_combination", mediaType: "single", image: IMAGES.pigCompareFull, featured: false, isActive: true, order: 27, createdAt: new Date().toISOString() },
    { id: "lb_pig_detail", titleFa: "نزدیک‌نگری", description: "جزئیات نتیجه در نمای نزدیک", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_brow_shading", mediaType: "single", image: IMAGES.pigBeforeAfterDetail, featured: false, isActive: true, order: 28, createdAt: new Date().toISOString() },
    { id: "lb_pig_ba4", titleFa: "قبل و بعد با چشمان بسته", description: "نتیجه نهایی با فرم ابریشمی", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_microblading", mediaType: "single", image: IMAGES.pigBeforeAfter4, featured: false, isActive: true, order: 29, createdAt: new Date().toISOString() },
    { id: "lb_pig_ba5", titleFa: "خط و فرم دقیق", description: "قبل و بعد؛ خط تمیز و فرم دقیق ابرو", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_microblading", mediaType: "single", image: IMAGES.pigBeforeAfter5, featured: false, isActive: true, order: 30, createdAt: new Date().toISOString() },
    { id: "lb_pig_design", titleFa: "طراحی اولیه ابرو", description: "طراحی خط و فرم ابرو پیش از اجرا", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_microblading", mediaType: "single", image: IMAGES.pigDesignMarker, featured: false, isActive: true, order: 31, createdAt: new Date().toISOString() },
    { id: "lb_pig_chair", titleFa: "لحظه تحویل نتیجه", description: "نتیجه نهایی در سالن، لحظه تحویل", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_combination", mediaType: "single", image: IMAGES.pigSalonChair, featured: false, isActive: true, order: 32, createdAt: new Date().toISOString() },
    { id: "lb_pig_video_result", titleFa: "ویدیوی نتیجه", description: "نزدیک‌نگری به ابروی نهایی — ویدیو", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_brow_shading", mediaType: "video", videoUrl: MEDIA.pigResult, featured: false, isActive: true, order: 33, createdAt: new Date().toISOString() },
    { id: "lb_pig_video_p1", titleFa: "ویدیوی فرآیند ۱", description: "برس‌کشی و فینیشینگ — ویدیو", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_microblading", mediaType: "video", videoUrl: MEDIA.pigProcess1, featured: false, isActive: true, order: 34, createdAt: new Date().toISOString() },
    { id: "lb_pig_video_p2", titleFa: "ویدیوی فرآیند ۲", description: "برس‌کشی تارهای ابرو — ویدیو", categoryId: "cat_brow_pigmentation", subCategoryId: "sub_brow_shading", mediaType: "video", videoUrl: MEDIA.pigProcess2, featured: false, isActive: true, order: 35, createdAt: new Date().toISOString() },
    { id: "lb_nail_redheart", titleFa: "فرانس قرمز", description: "فرانس قرمز با اکسنت قلب", categoryId: "cat_nail", mediaType: "single", image: IMAGES.nailRedHeart, featured: false, isActive: true, order: 36, createdAt: new Date().toISOString() },
    { id: "lb_nail_redcherry", titleFa: "طرح گیلاس", description: "فرانس قرمز با مایو گیلاس", categoryId: "cat_nail", mediaType: "single", image: IMAGES.nailRedCherry, featured: false, isActive: true, order: 37, createdAt: new Date().toISOString() },
    { id: "lb_nail_lavender", titleFa: "فرانس لاوندر", description: "فرانس لاوندری با طرح گل", categoryId: "cat_nail", mediaType: "single", image: IMAGES.nailLavender, featured: false, isActive: true, order: 38, createdAt: new Date().toISOString() },
    { id: "lb_nail_olive", titleFa: "زیتونی و توت‌فرنگی", description: "فرانس زیتونی طلایی با طراحی توت‌فرنگی", categoryId: "cat_nail", mediaType: "single", image: IMAGES.nailOliveStrawberry, featured: false, isActive: true, order: 39, createdAt: new Date().toISOString() },
    { id: "lb_nail_navy", titleFa: "سرمه‌ای و خط سفید", description: "سرمه‌ای با خط سفید و اکسنت گل", categoryId: "cat_nail", mediaType: "single", image: IMAGES.nailNavyLine, featured: false, isActive: true, order: 40, createdAt: new Date().toISOString() },
    { id: "lb_nail_wine", titleFa: "سرخ قهوه‌ای و لئوپارد", description: "فرانس سرخ‌تیره با لئوپارد و اکسنت سفید", categoryId: "cat_nail", mediaType: "single", image: IMAGES.nailWineLeopard, featured: false, isActive: true, order: 41, createdAt: new Date().toISOString() },
    { id: "lb_lip_hero", titleFa: "لب‌های سینمایی", description: "رژ لب دائم با تون صورتی-پتال؛ نمای کامل چهره", categoryId: "cat_lip_blush", mediaType: "single", image: IMAGES.lipHeroFace, featured: false, isActive: true, order: 42, createdAt: new Date().toISOString() },
    { id: "lb_lip_session", titleFa: "در حال جلسه", description: "جلسه رژ لب دائم — نقش زنده در اتاق", categoryId: "cat_lip_blush", mediaType: "single", image: IMAGES.lipSession, featured: false, isActive: true, order: 43, createdAt: new Date().toISOString() },
    { id: "lb_lip_ba_coral", titleFa: "قبل و بعد — مرجانی", description: "لب مرجانی طبیعی؛ قبل و بعد جلسه", categoryId: "cat_lip_blush", mediaType: "single", image: IMAGES.lipBeforeAfterCoral, featured: false, isActive: true, order: 44, createdAt: new Date().toISOString() },
    { id: "lb_lip_ba_rosey", titleFa: "قبل و بعد — رازی", description: "رژ لب رازی با مرز دقیق و حجم‌دهی", categoryId: "cat_lip_blush", mediaType: "single", image: IMAGES.lipBeforeAfterRosy, featured: false, isActive: true, order: 45, createdAt: new Date().toISOString() },
    { id: "lb_lip_raspberry", titleFa: "توت‌فرنگی مات", description: "رژ لب توت‌فرنگی مات", categoryId: "cat_lip_blush", mediaType: "single", image: IMAGES.lipMatteRaspberry, featured: false, isActive: true, order: 46, createdAt: new Date().toISOString() },
    { id: "lb_lip_deepred", titleFa: "سرخ تیره", description: "رژ لب سرخ تیره مات — نمای نزدیک", categoryId: "cat_lip_blush", mediaType: "single", image: IMAGES.lipDeepRed, featured: false, isActive: true, order: 47, createdAt: new Date().toISOString() },
    { id: "lb_lip_ba_red", titleFa: "قبل و بعد — سرخ", description: "رژ لب سرخ؛ نتیجه قبل و بعد", categoryId: "cat_lip_blush", mediaType: "single", image: IMAGES.lipBeforeAfterRed, featured: false, isActive: true, order: 48, createdAt: new Date().toISOString() },
    { id: "lb_lip_ba_matte", titleFa: "قبل و بعد — مات", description: "شیدینگ لب مات؛ نتیجه قبل و بعد", categoryId: "cat_lip_blush", mediaType: "single", image: IMAGES.lipBeforeAfterMatte, featured: false, isActive: true, order: 49, createdAt: new Date().toISOString() },
    { id: "lb_lip_pinkmatte", titleFa: "صورتی مات", description: "رژ لب صورتی طبیعی مات", categoryId: "cat_lip_blush", mediaType: "single", image: IMAGES.lipPinkMatte, featured: false, isActive: true, order: 50, createdAt: new Date().toISOString() },
    { id: "lb_lip_natural", titleFa: "صورتی طبیعی", description: "رژ لب صورتی طبیعی — نتیجه نهایی", categoryId: "cat_lip_blush", mediaType: "single", image: IMAGES.lipNaturalPink, featured: false, isActive: true, order: 51, createdAt: new Date().toISOString() },
    { id: "lb_lip_soft", titleFa: "صورتی ملایم", description: "رژ لب صورتی ملایم و طبیعی", categoryId: "cat_lip_blush", mediaType: "single", image: IMAGES.lipSoftPink, featured: false, isActive: true, order: 52, createdAt: new Date().toISOString() },
    { id: "lb_lip_pale", titleFa: "نود طبیعی", description: "رژ لب نود — تون طبیعی", categoryId: "cat_lip_blush", mediaType: "single", image: IMAGES.lipPaleNatural, featured: false, isActive: true, order: 53, createdAt: new Date().toISOString() },
    { id: "lb_lip_redresult", titleFa: "سرخ", description: "رژ لب سرخ — عکس جلسه", categoryId: "cat_lip_blush", mediaType: "single", image: IMAGES.lipRedResult, featured: false, isActive: true, order: 54, createdAt: new Date().toISOString() },
    { id: "lb_lip_swatch", titleFa: "سرخ با سواچ", description: "تون سرخ نهایی با نمونه رنگ", categoryId: "cat_lip_blush", mediaType: "single", image: IMAGES.lipSwatchRed, featured: false, isActive: true, order: 55, createdAt: new Date().toISOString() },
    { id: "lb_lip_before", titleFa: "قبل از جلسه", description: "لب طبیعی قبل از شروع جلسه", categoryId: "cat_lip_blush", mediaType: "single", image: IMAGES.lipBeforeNatural, featured: false, isActive: true, order: 56, createdAt: new Date().toISOString() },
    { id: "lb_bon_cover", titleFa: "بن مژه و خط چشم دائم", description: "نمای سینمایی از بن مژه و خط چشم دائم", categoryId: "cat_lash_line", mediaType: "single", image: IMAGES.bonCover, featured: true, isActive: true, order: 57, createdAt: new Date().toISOString() },
    { id: "lb_bon_ba", titleFa: "قبل و بعد — بن مژه", description: "نتیجه قبل و بعد بن مژه", categoryId: "cat_lash_line", mediaType: "single", image: IMAGES.bonBeforeAfter, featured: false, isActive: true, order: 58, createdAt: new Date().toISOString() },
    { id: "lb_bon_cinematic", titleFa: "خط چشم سینمایی", description: "خط چشم دائم با دنباله — نمای سینمایی", categoryId: "cat_lash_line", mediaType: "single", image: IMAGES.bonEyelinerCinematic, featured: false, isActive: true, order: 59, createdAt: new Date().toISOString() },
    { id: "lb_bon_natural", titleFa: "خط طبیعی مژه", description: "تقویت خط مژه با تون طبیعی", categoryId: "cat_lash_line", mediaType: "single", image: IMAGES.bonEyesNatural, featured: false, isActive: true, order: 60, createdAt: new Date().toISOString() },
    { id: "lb_bon_process", titleFa: "جلسه بن مژه — ویدیو", description: "ویدیویی از لحظه‌های جلسه بن مژه", categoryId: "cat_lash_line", mediaType: "video", videoUrl: MEDIA.bonProcess, featured: false, isActive: true, order: 61, createdAt: new Date().toISOString() },
    { id: "lb_bon_v1", titleFa: "نتیجه — بن مژه ۱", description: "ویدیوی نتیجه بن مژه", categoryId: "cat_lash_line", mediaType: "video", videoUrl: MEDIA.bonResult1, featured: false, isActive: true, order: 62, createdAt: new Date().toISOString() },
    { id: "lb_bon_v2", titleFa: "نتیجه — خط چشم ۲", description: "ویدیوی نتیجه خط چشم دائم", categoryId: "cat_lash_line", mediaType: "video", videoUrl: MEDIA.bonResult2, featured: false, isActive: true, order: 63, createdAt: new Date().toISOString() },
    { id: "lb_bon_v3", titleFa: "نتیجه — خط چشم ۳", description: "ویدیوی نتیجه خط چشم دائم", categoryId: "cat_lash_line", mediaType: "video", videoUrl: MEDIA.bonResult3, featured: false, isActive: true, order: 64, createdAt: new Date().toISOString() },
    { id: "lb_bon_v4", titleFa: "نتیجه — بن مژه ۴", description: "ویدیوی نتیجه بن مژه", categoryId: "cat_lash_line", mediaType: "video", videoUrl: MEDIA.bonResult4, featured: false, isActive: true, order: 65, createdAt: new Date().toISOString() },
    { id: "lb_baft_pink", titleFa: "بافت فانتزی صورتی", description: "بافت صورتی-قهوه‌ای با قلمه؛ استایل فانتزی", categoryId: "cat_braids", mediaType: "single", image: IMAGES.baftFantasyPink, featured: false, isActive: true, order: 66, createdAt: new Date().toISOString() },
    { id: "lb_baft_updo", titleFa: "شانپیل بافت", description: "بافت کف سر به‌صورت گره بالای سر؛ مناسب مناسبت‌ها", categoryId: "cat_braids", mediaType: "single", image: IMAGES.baftUpdoKnot, featured: false, isActive: true, order: 67, createdAt: new Date().toISOString() },
    { id: "lb_baft_bun", titleFa: "گره بافت کف سر", description: "بافت مشکی با طرح هندسی — نمای روبه‌رو", categoryId: "cat_braids", mediaType: "single", image: IMAGES.baftBunFront, featured: false, isActive: true, order: 68, createdAt: new Date().toISOString() },
    { id: "lb_baft_rows", titleFa: "بافت دوقلو", description: "دو بافت بلند با کورنروی هندسی", categoryId: "cat_braids", mediaType: "single", image: IMAGES.baftRowsSide, featured: false, isActive: true, order: 69, createdAt: new Date().toISOString() },
    { id: "lb_kut_waves", titleFa: "استایل موج بلند", description: "موج‌های بلند مرکزی؛ استایل فانتزی", categoryId: "cat_hair_cut", mediaType: "single", image: IMAGES.kutWavesSession, featured: false, isActive: true, order: 70, createdAt: new Date().toISOString() },
    { id: "lb_kut_hijab", titleFa: "نتیجه مشتری — حجاب", description: "کوتاهی طولی کاراملی با حجاب", categoryId: "cat_hair_cut", mediaType: "single", image: IMAGES.kutHijabResult, featured: false, isActive: true, order: 71, createdAt: new Date().toISOString() },
    { id: "lb_kut_bob", titleFa: "بوب هایلایت", description: "بوب مرکزی با هایلایت نرم؛ فریم صورت", categoryId: "cat_hair_cut", mediaType: "single", image: IMAGES.kutBobFront, featured: false, isActive: true, order: 72, createdAt: new Date().toISOString() },
    { id: "lb_kut_longf", titleFa: "استایل بلند مرکزی", description: "نتیجه موج‌های لایه‌ای بلند — نمای روبه‌رو", categoryId: "cat_hair_cut", mediaType: "single", image: IMAGES.kutLongFront, featured: false, isActive: true, order: 73, createdAt: new Date().toISOString() },
    { id: "lb_kut_longb", titleFa: "موج بلند — نمای پشت", description: "نمای پشتی رنگ کاراملی بلند", categoryId: "cat_hair_cut", mediaType: "single", image: IMAGES.kutLongBack, featured: false, isActive: true, order: 74, createdAt: new Date().toISOString() },
    { id: "lb_color_ashblonde", titleFa: "اش بلوند — نمای پشت", description: "بلوند آش یکدست با فرم لایه‌لایه از نمای پشت", categoryId: "cat_hair_color", mediaType: "single", image: IMAGES.colorAshBlonde, featured: false, isActive: true, order: 75, createdAt: new Date().toISOString() },
    { id: "lb_color_caramel", titleFa: "بالیاژ کاراملی", description: "بالیاژ گرم با رشد طبیعی — نمای پشت", categoryId: "cat_hair_color", mediaType: "single", image: IMAGES.colorCaramelBalayage, featured: false, isActive: true, order: 76, createdAt: new Date().toISOString() },
    { id: "lb_color_blond", titleFa: "بلوند کامل — نمای پشت", description: "پوشش یکدست بلوند طلایی با فرم بلند", categoryId: "cat_hair_color", mediaType: "single", image: IMAGES.colorBlondeLengths, featured: false, isActive: true, order: 77, createdAt: new Date().toISOString() },
    { id: "lb_color_hl", titleFa: "هایلایت فریم صورت", description: "هایلایت‌های ظریف دور فریم صورت؛ نور و عمق", categoryId: "cat_hair_color", mediaType: "single", image: IMAGES.colorHighlightFront, featured: false, isActive: true, order: 78, createdAt: new Date().toISOString() },
    { id: "lb_color_ashbob", titleFa: "فرم اش کوتاه — نمای پشت", description: "فرم کوتاه یکدست آش با سطح صاف", categoryId: "cat_hair_color", mediaType: "single", image: IMAGES.colorAshBob, featured: false, isActive: true, order: 79, createdAt: new Date().toISOString() },
    { id: "lb_color_silver", titleFa: "بالیاژ سیلور", description: "گرادیانت سرد سیلور از ریشه تا نوک", categoryId: "cat_hair_color", mediaType: "single", image: IMAGES.colorSilverBalayage, featured: false, isActive: true, order: 80, createdAt: new Date().toISOString() },
    { id: "lb_color_salon", titleFa: "بلوند سالنی", description: "نتیجه بلوند طبیعی؛ لحظه تحویل در سالن", categoryId: "cat_hair_color", mediaType: "single", image: IMAGES.colorBlondeSalon, featured: false, isActive: true, order: 81, createdAt: new Date().toISOString() },
    { id: "lb_color_v_bob", titleFa: "ویدیوی بلوند فریم", description: "بلوند فریم با فرم صاف — ویدیوی نتیجه", categoryId: "cat_hair_color", mediaType: "video", videoUrl: MEDIA.colorBobBlonde, featured: false, isActive: true, order: 82, createdAt: new Date().toISOString() },
    { id: "lb_color_v_ash", titleFa: "ویدیوی بلوند آش", description: "بلوند آش بلند با حرکت سبک — ویدیو", categoryId: "cat_hair_color", mediaType: "video", videoUrl: MEDIA.colorAshLengths, featured: false, isActive: true, order: 83, createdAt: new Date().toISOString() },
    { id: "lb_color_v_profile", titleFa: "ویدیوی هایلایت سیلور", description: "هایلایت‌های سیلور از نمای جانبی — ویدیوی کوتاه", categoryId: "cat_hair_color", mediaType: "video", videoUrl: MEDIA.colorSilverProfile, featured: false, isActive: true, order: 84, createdAt: new Date().toISOString() },
    { id: "lb_color_v_wavy", titleFa: "ویدیوی موج سیلور", description: "موج‌های سیلور-بلوند از نمای پشت — ویدیو", categoryId: "cat_hair_color", mediaType: "video", videoUrl: MEDIA.colorWavySilver, featured: false, isActive: true, order: 85, createdAt: new Date().toISOString() },
  ];
}

// ---- یک‌باره‌سازی (migration) دارایی‌های لیفت مژه ----
// رکوردهای سیدهای قدیمی در localStorage قبلاً ذخیره شده‌اند؛ با این توابع
// کاور جدید بدون نیاز به رست دستی روی آن‌ها اعمال می‌شود (idempotent).

export function migrateLiftCategories(categories: ServiceCategory[]): ServiceCategory[] {
  return categories.map((c) => (c.id === "cat_lash_lift" ? { ...c, image: IMAGES.lashLiftCover } : c));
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
      { id: "lb_13", titleFa: "پروسه لیفت مژه", description: "ویدیوی کوتاه از مراحل لیفت و لمینت مژه", categoryId: "cat_brow_pigmentation", subCategoryId: "cat_lash_lift", mediaType: "video", videoUrl: MEDIA.lashLiftProcess, featured: false, isActive: true, order: maxOrder + 1, createdAt: new Date().toISOString() },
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


export function migrateExtLookbook(lookbook: LookbookItem[]): LookbookItem[] {
  let items = lookbook.map((l) =>
    l.id === "lb_10"
      ? { ...l, mediaType: "single" as const, image: IMAGES.lashExtResult, beforeImage: undefined, afterImage: undefined, videoUrl: undefined, videoThumbnail: undefined }
      : l
  );
  const want1 = { id: "lb_14", titleFa: "پروسه اکستنشن مژه ۱", description: "ویدیوی کوتاه از مراحل اکستنشن مژه", categoryId: "cat_brow_pigmentation", subCategoryId: "cat_lash_ext", mediaType: "video" as const, videoUrl: MEDIA.lashExtProcess1, featured: false, isActive: true };
  const want2 = { id: "lb_15", titleFa: "پروسه اکستنشن مژه ۲", description: "ویدیوی کوتاه از مراحل اکستنشن مژه", categoryId: "cat_brow_pigmentation", subCategoryId: "cat_lash_ext", mediaType: "video" as const, videoUrl: MEDIA.lashExtProcess2, featured: false, isActive: true };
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

export function migrateHairLookbook(lookbook: LookbookItem[]): LookbookItem[] {
  // ۱) حذف آیتم‌های قبل/بعدی که قبلاً (به‌اشتباه) به این دسته افزوده شده بودند
  let items = lookbook.filter((l) => l.id !== "lb_17" && l.id !== "lb_18");
  // ۲) کارت منتخب «شنیون عروس» به تصویر واقعی این دسته (شنیون عروس با تاج مروارید) اشاره کند
  items = items.map((l) =>
    l.id === "lb_3" && l.mediaType === "single" ? { ...l, image: IMAGES.styleBridal } : l
  );
  // ۳) افزودن نمونه‌کارهای شنیون و استایل مو (اگر هنوز وجود نداشته باشند)
  const styleItems = [
    { id: "lb_style_halfup", titleFa: "نیم‌آپ ادیتوریال", description: "نیم‌آپ با موج‌های آزاد و حجم طبیعی روی موی بالیاژ", image: IMAGES.styleHalfUp },
    { id: "lb_style_pony", titleFa: "پونی‌تل بلند با حجم", description: "پونی‌تل بلند و پف‌دار با فرم‌دهی ادیتوریال", image: IMAGES.stylePony },
    { id: "lb_style_braid", titleFa: "بافت روی سر با موج", description: "بافت دوگانه روی سر که به موج‌های کاراملی ادامه می‌یابد", image: IMAGES.styleBraid },
    { id: "lb_style_flower", titleFa: "استایل بافت‌دار با گل", description: "بافت جانبی گل‌دار؛ مناسب عروس و مناسبت‌ها", image: IMAGES.styleFlower },
    { id: "lb_style_knot", titleFa: "شانپیل امضایی", description: "گره بافته‌شده برای استایل‌های شبانه و ادیتوریال", image: IMAGES.styleKnot },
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

// فقط دسته‌ی اصلی کاور دارد؛ زیردسته‌ها کاور ندارند
const PIG_CATEGORY_IMAGES: Record<string, string> = {
  cat_brow_pigmentation: IMAGES.pigCover,
};

export function migratePigCategories(categories: ServiceCategory[]): ServiceCategory[] {
  return categories.map((c) => (PIG_CATEGORY_IMAGES[c.id] ? { ...c, image: PIG_CATEGORY_IMAGES[c.id] } : c));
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
    image?: string;
    videoUrl?: string;
  }> = [
    { id: "lb_pig_phi", titleFa: "فیبروز ابرو امضایی", description: "تارهای فیبروزی ظریف و پر از فرم با متد فی", subCategoryId: "sub_phi_brows", image: IMAGES.pigHero },
    { id: "lb_pig_nano", titleFa: "تارهای طبیعی", description: "نانو بروز؛ تارهایی که با ابروی واقعی اشتباه گرفته می‌شوند", subCategoryId: "sub_nano_brows", image: IMAGES.pigNaturalB },
    { id: "lb_pig_machine", titleFa: "فرم دقیق و پر", description: "پودر بروز با دستگاه؛ خطوط قاطع و حجم یکنواخت", subCategoryId: "sub_machine_brows", image: IMAGES.pigResultB },
    { id: "lb_pig_ba1", titleFa: "قبل و بعد — ۱", description: "مقایسه قبل و بعد؛ فرم تازه‌شده ابرو", subCategoryId: "sub_microblading", image: IMAGES.pigBeforeAfter1 },
    { id: "lb_pig_ba2", titleFa: "قبل و بعد — ۲", description: "مقایسه پیش و پس از سایه‌گذاری", subCategoryId: "sub_brow_shading", image: IMAGES.pigBeforeAfter2 },
    { id: "lb_pig_ba3", titleFa: "قبل و بعد — ۳", description: "مقایسه زاویه‌ای پیش و پس از اجرا", subCategoryId: "sub_microblading", image: IMAGES.pigBeforeAfter3 },
    { id: "lb_pig_compare", titleFa: "مقایسه کامل چهره", description: "چهره کامل پیش و پس از پیگمنتیشن", subCategoryId: "sub_combination", image: IMAGES.pigCompareFull },
    { id: "lb_pig_detail", titleFa: "نزدیک‌نگری", description: "جزئیات نتیجه در نمای نزدیک", subCategoryId: "sub_brow_shading", image: IMAGES.pigBeforeAfterDetail },
    { id: "lb_pig_ba4", titleFa: "قبل و بعد با چشمان بسته", description: "نتیجه نهایی با فرم ابریشمی", subCategoryId: "sub_microblading", image: IMAGES.pigBeforeAfter4 },
    { id: "lb_pig_ba5", titleFa: "خط و فرم دقیق", description: "قبل و بعد؛ خط تمیز و فرم دقیق ابرو", subCategoryId: "sub_microblading", image: IMAGES.pigBeforeAfter5 },
    { id: "lb_pig_design", titleFa: "طراحی اولیه ابرو", description: "طراحی خط و فرم ابرو پیش از اجرا", subCategoryId: "sub_microblading", image: IMAGES.pigDesignMarker },
    { id: "lb_pig_chair", titleFa: "لحظه تحویل نتیجه", description: "نتیجه نهایی در سالن، لحظه تحویل", subCategoryId: "sub_combination", image: IMAGES.pigSalonChair },
    { id: "lb_pig_video_result", titleFa: "ویدیوی نتیجه", description: "نزدیک‌نگری به ابروی نهایی — ویدیو", subCategoryId: "sub_brow_shading", videoUrl: MEDIA.pigResult },
    { id: "lb_pig_video_p1", titleFa: "ویدیوی فرآیند ۱", description: "برس‌کشی و فینیشینگ — ویدیو", subCategoryId: "sub_microblading", videoUrl: MEDIA.pigProcess1 },
    { id: "lb_pig_video_p2", titleFa: "ویدیوی فرآیند ۲", description: "برس‌کشی تارهای ابرو — ویدیو", subCategoryId: "sub_brow_shading", videoUrl: MEDIA.pigProcess2 },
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
    image: string;
  }> = [
    { id: "lb_lip_hero", titleFa: "لب‌های سینمایی", description: "رژ لب دائم با تون صورتی-پتال؛ نمای کامل چهره", image: IMAGES.lipHeroFace },
    { id: "lb_lip_session", titleFa: "در حال جلسه", description: "جلسه رژ لب دائم — نقش زنده در اتاق", image: IMAGES.lipSession },
    { id: "lb_lip_ba_coral", titleFa: "قبل و بعد — مرجانی", description: "لب مرجانی طبیعی؛ قبل و بعد جلسه", image: IMAGES.lipBeforeAfterCoral },
    { id: "lb_lip_ba_rosey", titleFa: "قبل و بعد — رازی", description: "رژ لب رازی با مرز دقیق و حجم‌دهی", image: IMAGES.lipBeforeAfterRosy },
    { id: "lb_lip_raspberry", titleFa: "توت‌فرنگی مات", description: "رژ لب توت‌فرنگی مات", image: IMAGES.lipMatteRaspberry },
    { id: "lb_lip_deepred", titleFa: "سرخ تیره", description: "رژ لب سرخ تیره مات — نمای نزدیک", image: IMAGES.lipDeepRed },
    { id: "lb_lip_ba_red", titleFa: "قبل و بعد — سرخ", description: "رژ لب سرخ؛ نتیجه قبل و بعد", image: IMAGES.lipBeforeAfterRed },
    { id: "lb_lip_ba_matte", titleFa: "قبل و بعد — مات", description: "شیدینگ لب مات؛ نتیجه قبل و بعد", image: IMAGES.lipBeforeAfterMatte },
    { id: "lb_lip_pinkmatte", titleFa: "صورتی مات", description: "رژ لب صورتی طبیعی مات", image: IMAGES.lipPinkMatte },
    { id: "lb_lip_natural", titleFa: "صورتی طبیعی", description: "رژ لب صورتی طبیعی — نتیجه نهایی", image: IMAGES.lipNaturalPink },
    { id: "lb_lip_soft", titleFa: "صورتی ملایم", description: "رژ لب صورتی ملایم و طبیعی", image: IMAGES.lipSoftPink },
    { id: "lb_lip_pale", titleFa: "نود طبیعی", description: "رژ لب نود — تون طبیعی", image: IMAGES.lipPaleNatural },
    { id: "lb_lip_redresult", titleFa: "سرخ", description: "رژ لب سرخ — عکس جلسه", image: IMAGES.lipRedResult },
    { id: "lb_lip_swatch", titleFa: "سرخ با سواچ", description: "تون سرخ نهایی با نمونه رنگ", image: IMAGES.lipSwatchRed },
    { id: "lb_lip_before", titleFa: "قبل از جلسه", description: "لب طبیعی قبل از شروع جلسه", image: IMAGES.lipBeforeNatural },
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
    mediaType: "single" | "video";
    image?: string;
    videoUrl?: string;
  }> = [
    { id: "lb_bon_cover", titleFa: "بن مژه و خط چشم دائم", description: "نمای سینمایی از بن مژه و خط چشم دائم", mediaType: "single", image: IMAGES.bonCover },
    { id: "lb_bon_ba", titleFa: "قبل و بعد — بن مژه", description: "نتیجه قبل و بعد بن مژه", mediaType: "single", image: IMAGES.bonBeforeAfter },
    { id: "lb_bon_cinematic", titleFa: "خط چشم سینمایی", description: "خط چشم دائم با دنباله — نمای سینمایی", mediaType: "single", image: IMAGES.bonEyelinerCinematic },
    { id: "lb_bon_natural", titleFa: "خط طبیعی مژه", description: "تقویت خط مژه با تون طبیعی", mediaType: "single", image: IMAGES.bonEyesNatural },
    { id: "lb_bon_process", titleFa: "جلسه بن مژه — ویدیو", description: "ویدیویی از لحظه‌های جلسه بن مژه", mediaType: "video", videoUrl: MEDIA.bonProcess },
    { id: "lb_bon_v1", titleFa: "نتیجه — بن مژه ۱", description: "ویدیوی نتیجه بن مژه", mediaType: "video", videoUrl: MEDIA.bonResult1 },
    { id: "lb_bon_v2", titleFa: "نتیجه — خط چشم ۲", description: "ویدیوی نتیجه خط چشم دائم", mediaType: "video", videoUrl: MEDIA.bonResult2 },
    { id: "lb_bon_v3", titleFa: "نتیجه — خط چشم ۳", description: "ویدیوی نتیجه خط چشم دائم", mediaType: "video", videoUrl: MEDIA.bonResult3 },
    { id: "lb_bon_v4", titleFa: "نتیجه — بن مژه ۴", description: "ویدیوی نتیجه بن مژه", mediaType: "video", videoUrl: MEDIA.bonResult4 },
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
    image: string;
  }> = [
    { id: "lb_baft_pink", titleFa: "بافت فانتزی صورتی", description: "بافت صورتی-قهوه‌ای با قلمه؛ استایل فانتزی", image: IMAGES.baftFantasyPink },
    { id: "lb_baft_updo", titleFa: "شانپیل بافت", description: "بافت کف سر به‌صورت گره بالای سر؛ مناسب مناسبت‌ها", image: IMAGES.baftUpdoKnot },
    { id: "lb_baft_bun", titleFa: "گره بافت کف سر", description: "بافت مشکی با طرح هندسی — نمای روبه‌رو", image: IMAGES.baftBunFront },
    { id: "lb_baft_rows", titleFa: "بافت دوقلو", description: "دو بافت بلند با کورنروی هندسی", image: IMAGES.baftRowsSide },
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

// «کوتاهی آقایان» عمداً دست‌نخورده مانده: این فولدار تصویری از کوتاهی مردانه ندارد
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
    image: string;
  }> = [
    { id: "lb_kut_waves", titleFa: "استایل موج بلند", description: "موج‌های بلند مرکزی؛ استایل فانتزی", image: IMAGES.kutWavesSession },
    { id: "lb_kut_hijab", titleFa: "نتیجه مشتری — حجاب", description: "کوتاهی طولی کاراملی با حجاب", image: IMAGES.kutHijabResult },
    { id: "lb_kut_bob", titleFa: "بوب هایلایت", description: "بوب مرکزی با هایلایت نرم؛ فریم صورت", image: IMAGES.kutBobFront },
    { id: "lb_kut_longf", titleFa: "استایل بلند مرکزی", description: "نتیجه موج‌های لایه‌ای بلند — نمای روبه‌رو", image: IMAGES.kutLongFront },
    { id: "lb_kut_longb", titleFa: "موج بلند — نمای پشت", description: "نمای پشتی رنگ کاراملی بلند", image: IMAGES.kutLongBack },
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

export function migrateColorLookbook(lookbook: LookbookItem[]): LookbookItem[] {
  // ۱) کارت lb_1 که placeholder داشت، به کاور واقعی رنگ مو (نمای سینمایی)
  // ۲) کارت lb_11 که ویدیوی پلاک‌هولدر داشت، به ویدیوی واقعی رنگ مو
  let items = lookbook.map((l) => {
    if (l.id === "lb_1") {
      return { ...l, mediaType: "single" as const, image: IMAGES.colorCover, titleFa: "رنگ کامل — نمای سینمایی", description: "پوشش یکدست قهوه‌ای گرم با گلاس", beforeImage: undefined, afterImage: undefined, videoUrl: undefined, videoThumbnail: undefined };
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
    mediaType: "single" | "video";
    image?: string;
    videoUrl?: string;
  }> = [
    { id: "lb_color_ashblonde", titleFa: "اش بلوند — نمای پشت", description: "بلوند آش یکدست با فرم لایه‌لایه از نمای پشت", mediaType: "single", image: IMAGES.colorAshBlonde },
    { id: "lb_color_caramel", titleFa: "بالیاژ کاراملی", description: "بالیاژ گرم با رشد طبیعی — نمای پشت", mediaType: "single", image: IMAGES.colorCaramelBalayage },
    { id: "lb_color_blond", titleFa: "بلوند کامل — نمای پشت", description: "پوشش یکدست بلوند طلایی با فرم بلند", mediaType: "single", image: IMAGES.colorBlondeLengths },
    { id: "lb_color_hl", titleFa: "هایلایت فریم صورت", description: "هایلایت‌های ظریف دور فریم صورت؛ نور و عمق", mediaType: "single", image: IMAGES.colorHighlightFront },
    { id: "lb_color_ashbob", titleFa: "فرم اش کوتاه — نمای پشت", description: "فرم کوتاه یکدست آش با سطح صاف", mediaType: "single", image: IMAGES.colorAshBob },
    { id: "lb_color_silver", titleFa: "بالیاژ سیلور", description: "گرادیانت سرد سیلور از ریشه تا نوک", mediaType: "single", image: IMAGES.colorSilverBalayage },
    { id: "lb_color_salon", titleFa: "بلوند سالنی", description: "نتیجه بلوند طبیعی؛ لحظه تحویل در سالن", mediaType: "single", image: IMAGES.colorBlondeSalon },
    { id: "lb_color_v_bob", titleFa: "ویدیوی بلوند فریم", description: "بلوند فریم با فرم صاف — ویدیوی نتیجه", mediaType: "video", videoUrl: MEDIA.colorBobBlonde },
    { id: "lb_color_v_ash", titleFa: "ویدیوی بلوند آش", description: "بلوند آش بلند با حرکت سبک — ویدیو", mediaType: "video", videoUrl: MEDIA.colorAshLengths },
    { id: "lb_color_v_profile", titleFa: "ویدیوی هایلایت سیلور", description: "هایلایت‌های سیلور از نمای جانبی — ویدیوی کوتاه", mediaType: "video", videoUrl: MEDIA.colorSilverProfile },
    { id: "lb_color_v_wavy", titleFa: "ویدیوی موج سیلور", description: "موج‌های سیلور-بلوند از نمای پشت — ویدیو", mediaType: "video", videoUrl: MEDIA.colorWavySilver },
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

// ---- فعلاً فقط یک هنرمند داریم: لیندا جعفرپناه ----
// هنرمندان نمایشیِ قدیمی (سارا، نگار، آوا) را از داده‌ی ذخیره‌شده در
// localStorage حذف می‌کنیم؛ فقط لیندا با پورت‌ریت رسمی و پوشش همه‌ی دسته‌ها
// باقی می‌ماند. این مهاجرت idempotent و بدون فلگ است: محرک آن حضور خودِ
// رکوردهای نمایشی است، پس هر موقع داده‌ی قدیمی خوانده شود به‌طور خودکار
// درست می‌شود (حتی اگر فلگ قبلی به‌اشتباه ذخیره شده باشد). اگر مدیر
// بعداً از پنل مدیریت هنرمند تازه‌ای با شناسه‌ی جدید اضافه کند، این
// مهاجرت آن را دست‌نخورده می‌گذارد (چون رکورد نمایشی در کار نیست).
const OLD_DEMO_SPECIALIST_IDS = new Set(["sp_2", "sp_3", "sp_4"]);
const OLD_DEMO_SPECIALIST_NAMES = new Set(["سارا رحیمی", "نگار عباسی", "آوا کریمی"]);

export function soloLindaSpecialists(specialists: Specialist[]): Specialist[] {
  const hasOldDemo = specialists.some(
    (sp) => OLD_DEMO_SPECIALIST_IDS.has(sp.id) || OLD_DEMO_SPECIALIST_NAMES.has(sp.name)
  );
  if (!hasOldDemo) return specialists;
  const base = seedSpecialists()[0]; // لیندا با مقادیر پیش‌فرض کامل
  const stored = specialists.find((sp) => sp.id === "sp_1" || (sp.name || "").includes("لیندا"));
  return [
    {
      ...base,
      workingHours: stored && stored.workingHours && stored.workingHours.length > 0 ? stored.workingHours : base.workingHours,
      capacityPerSlot: stored ? stored.capacityPerSlot : base.capacityPerSlot,
      phone: stored ? stored.phone : undefined,
    },
  ];
}

// ---- «بن مژه و خط چشم دائم» یک دسته‌ی واحد است ----
// نسخه‌ی قبلی این PR این دو را تفکیک کرده بود؛ این مهاجرت‌های idempotent داده‌ی
// تفکیک‌شده‌ی احتمالی در localStorage را دوباره به دسته‌ی واحد برمی‌گردانند
// (کاور دسته: bon.jpg — مسیر اصلاح‌شده).

/** رزروهای لاین مژه (قدیمی) به لاین پیگمنتیشن ابرو برمی‌گردند */
export function migrateBrowLineBookings(bookings: Booking[]): Booking[] {
  return bookings.map((b) =>
    LASH_LINE_SUB_IDS.includes(b.categoryId)
      ? { ...b, categoryId: BROW_LINE_ID, subCategoryId: b.subCategoryId || b.categoryId }
      : b
  );
}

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
  lookbook: LookbookItem[],
  bookings: Booking[],
  specialists: Specialist[],
  cleanupDone: boolean
): { categories: ServiceCategory[]; lookbook: LookbookItem[]; bookings: Booking[]; specialists: Specialist[]; ran: boolean } {
  if (cleanupDone || categories.length === 0) {
    return { categories, lookbook, bookings, specialists, ran: false };
  }
  const strays = categories.filter((c) => c.parentId && c.parentId !== BROW_LINE_ID);
  const markRan = { categories, lookbook, bookings, specialists, ran: true };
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
  specialists: Specialist[];
  lookbook: LookbookItem[];
  bookings: Booking[];
  cleanupRan: boolean;
}

export function runBootMigrations(opts: {
  storedCats: ServiceCategory[] | null;
  storedSp: Specialist[] | null;
  storedLb: LookbookItem[] | null;
  storedBk: Booking[] | null;
  cleanupDone: boolean;
}): BootData {
  const hasCats = !!opts.storedCats && opts.storedCats.length > 0;

  // ۰) پاکسازی یک‌باره‌ی زیردسته‌های غیر از لاین پیگمنتیشن ابرو
  const cleaned = cleanupNonBrowSubCategories(
    hasCats ? opts.storedCats! : [],
    opts.storedLb || [],
    opts.storedBk || [],
    opts.storedSp || [],
    opts.cleanupDone
  );

  // ۱) دسته‌بندی‌ها — زیردسته‌ها کاور ندارند (idempotent)
  const cleanedCats = cleaned.categories.map((c) => (c.parentId ? { ...c, image: undefined } : c));
  const categories = hasCats
    ? mergeEyelinerCategories(
        migrateBrowLineCategories(
          migrateColorCategories(
            migrateKutCategories(
              migrateBaftCategories(
                migrateBonCategories(
                  migrateLipCategories(
                    migrateNailCategories(
                      migratePigCategories(migrateHairCategories(migrateExtCategories(migrateLiftCategories(cleanedCats))))
                    )
                  )
                )
              )
            )
          )
        )
      )
    : seedCategories();

  // ۲) متخصصان — فعلاً فقط هنرمند واقع (لیندا جعفرپناه) باقی می‌ماند
  // (مهاجرت idempotent؛ بدون فلگ تا در هر حالت ذخیره‌سازی درست شود)
  const specialists =
    opts.storedSp && opts.storedSp.length > 0
      ? soloLindaSpecialists(mergeEyelinerSpecialists(migrateBrowLineSpecialists(cleaned.specialists)))
      : seedSpecialists();

  // ۳) نمونه‌کارها (مهاجرت mediaType قدیمی + زنجیره‌ی دارایی‌ها) — بدون فیلدهای خدمت
  let lookbook: LookbookItem[];
  if (opts.storedLb && opts.storedLb.length > 0) {
    const withoutService = cleaned.lookbook.map((item) => {
      const { serviceId: _sid, serviceName: _sn, ...rest } = item as LookbookItem & { serviceId?: string; serviceName?: string };
      return rest as LookbookItem;
    });
    const migratedMedia = withoutService.map((item: any) => {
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

  // ۴) رزروها — ادغام بن مژه/خط چشم + بازچینی لاین مژه (فیلد serviceId قدیمی نادیده گرفته می‌شود)
  const bookings = migrateBrowLineBookings(mergeEyelinerBookings(cleaned.bookings));

  return { categories, specialists, lookbook, bookings, cleanupRan: cleaned.ran };
}
