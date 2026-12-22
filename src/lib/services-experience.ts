/**
 * Page /services — textes d'interface et calculs purs.
 *
 * Module sans React ni Next : il est lu par les composants serveur de la page,
 * par ses composants client et par les tests.
 *
 * Règles :
 *  - aucun prix, délai ou nombre de services écrit en dur. Les textes portent
 *    des jetons (`{services}`, `{from}`, `{fast}`…) remplis avec la
 *    configuration vivante (/admin → Réglages) ;
 *  - chaque libellé existe en paire `…Ar` / `…En` (verrouillé par
 *    `scripts/services-experience.test.mjs`) ;
 *  - ces textes ne sont pas dans `src/lib/i18n.tsx`, chargé par toutes les
 *    pages du site : seule /services les télécharge.
 */
import { resolveServiceLanding, type ServiceLike } from "@/lib/services";
import type { Locale } from "@/lib/locale";
import type { Demo } from "@/lib/site-types";
import { formatServicePrice } from "@/lib/service-pricing";

/* ── Textes ─────────────────────────────────────────────────────────────── */

export const servicesExperienceCopy = {
  // En-tête et menu
  navStudioAr: "الاستوديو",
  navStudioEn: "Studio",
  navServicesAr: "الخدمات",
  navServicesEn: "Services",
  navWorkAr: "الأعمال",
  navWorkEn: "Work",
  navWhyAr: "لماذا {brand}",
  navWhyEn: "Why {brand}",
  navCompareAr: "المقارنة",
  navCompareEn: "Compare",
  navProcessAr: "الخطوات",
  navProcessEn: "Process",
  navFaqAr: "الأسئلة",
  navOffersAr: "الخيارات",
  navOffersEn: "Offers",
  navShopAr: "المتجر",
  navShopEn: "Shop",
  navFaqEn: "FAQ",
  navContactAr: "تواصل",
  navContactEn: "Contact",
  navSectionsAr: "أقسام هذه الصفحة",
  navSectionsEn: "On this page",
  navSiteAr: "بقية الموقع",
  navSiteEn: "Rest of the site",
  navStoreAr: "منتجاتنا الرقمية",
  navStoreEn: "Our digital products",
  homeAr: "الرئيسية",
  homeEn: "Home",
  quoteAr: "اطلب عرض سعر",
  quoteEn: "Get a quote",
  menuOpenAr: "فتح القائمة",
  menuOpenEn: "Open menu",
  menuCloseAr: "إغلاق القائمة",
  menuCloseEn: "Close menu",
  menuTitleAr: "القائمة",
  menuTitleEn: "Menu",
  languageAr: "اللغة",
  languageEn: "Language",
  themeAr: "تبديل الوضع الفاتح والداكن",
  themeEn: "Toggle light and dark mode",
  currencyAr: "عملة عرض الأسعار",
  currencyEn: "Price display currency",

  // Ouverture
  heroEyebrowAr: "خدمات مفتوحة · {place}",
  heroEyebrowEn: "Open services · {place}",
  heroAccentAr: "بأسعار معلنة",
  heroAccentEn: "at published prices",
  scrollAr: "مرّر للأسفل",
  scrollEn: "Scroll",
  exploreServicesAr: "استعرض {theServices}",
  exploreServicesEn: "Explore {theServices}",
  factServicesAr: "خدمات بنطاق ثابت",
  factServicesEn: "fixed-scope services",
  factPriceAr: "أقل سعر يبدأ منه",
  factPriceEn: "lowest starting price",
  factDeliveryAr: "أسرع مدة تسليم",
  factDeliveryEn: "fastest delivery window",
  factWrittenAr: "مكتوب",
  factWrittenEn: "Written",
  factWrittenLabelAr: "سعر ثابت قبل بدء العمل",
  factWrittenLabelEn: "price fixed before work starts",

  // Présentation du studio
  studioEyebrowAr: "الاستوديو",
  studioEyebrowEn: "The studio",
  studioStatementAr:
    "{brand} استوديو رقمي في {place}. نصمّم المواقع ونبنيها — وللحظات التي بينها نقدّم {services} بنطاق ثابت: وجه جديد لموقع قديم، قسم ناقص، عرض يُقنع، هوية، صفحة هبوط، أو إصلاح تقني. نطاق واضح. سعر مكتوب. تسليم عن بُعد.",
  studioStatementEn:
    "{brand} is a digital studio in {place}. We design and engineer websites — and for the moments in between, we offer {services} with a fixed scope: a fresh face for an old site, a missing section, a deck that persuades, an identity, a landing page, a technical fix. Clear scope. Written price. Remote delivery.",
  pillar1KeyAr: "التصميم",
  pillar1KeyEn: "Design",
  pillar1TitleAr: "على هويتك دائماً",
  pillar1TitleEn: "On-brand by default",
  pillar1TextAr: "واجهات وعروض وإنفوغرافيك وهويات تُبنى حول علامتك — لا قالب جاهز يوضع فوقها.",
  pillar1TextEn: "Interfaces, decks, infographics and identities built around your brand — not a template dropped over it.",
  pillar2KeyAr: "الهندسة",
  pillar2KeyEn: "Engineering",
  pillar2TitleAr: "سريع، متجاوب، ظاهر",
  pillar2TitleEn: "Fast, responsive, findable",
  pillar2TextAr: "السرعة والتجاوب وتحسين SEO والأمان جزء من العمل، وليست إضافة في آخره.",
  pillar2TextEn: "Speed, responsiveness, technical SEO and security are part of the work, not an afterthought.",
  pillar3KeyAr: "التسليم",
  pillar3KeyEn: "Delivery",
  pillar3TitleAr: "نطاق مكتوب",
  pillar3TitleEn: "Scoped in writing",
  pillar3TextAr: "النطاق والمدة والسعر وجدول الدفعات تُحدَّد كتابياً في عرض السعر قبل الدفعة الأولى.",
  pillar3TextEn: "Scope, timeline, price and payment schedule are agreed in a written quote before the first payment.",
  marqueeAr: "شريط أسماء الخدمات",
  marqueeEn: "Service names ticker",

  // Services
  servicesTitle1Ar: "اختر المهمة.",
  servicesTitle1En: "Pick the job.",
  servicesTitle2Ar: "شاهد السعر.",
  servicesTitle2En: "See the price.",
  servicesNoteAr:
    "الأسعار «تبدأ من»، ويُثبَّت السعر النهائي في عرض مكتوب قبل بدء العمل. الفوترة بالدولار، و1 دولار = 1 USDT.",
  servicesNoteEn:
    "Prices are “starting from”; the final price is fixed in a written quote before work starts. Billing is in USD, and 1 USD = 1 USDT.",
  servicesHintAr: "مرّر المؤشر أو استخدم سهمي الأعلى والأسفل لاستعراض الخدمات",
  servicesHintEn: "Hover, or use the up and down arrow keys, to browse the services",
  fromAr: "تبدأ من",
  fromEn: "Starting from",
  deliveryAr: "التسليم",
  deliveryEn: "Delivery",
  includedAr: "ماذا تشمل",
  includedEn: "What’s included",
  bestAr: "مناسبة لمن",
  bestEn: "Best for",
  requestAr: "اطلب هذه الخدمة",
  requestEn: "Request this service",
  detailsAr: "تفاصيل الخدمة",
  detailsEn: "Service details",
  parityAr: "الفوترة بالدولار · 1 دولار = 1 USDT",
  parityEn: "Billed in USD · 1 USD = 1 USDT",
  illustrationAr: "رسم توضيحي أصلي — وليس مشروع عميل",
  illustrationEn: "Original illustration — not a client project",
  beforeAr: "قبل",
  beforeEn: "Before",
  afterAr: "بعد",
  afterEn: "After",
  compareSliderAr: "قارن بين قبل وبعد",
  compareSliderEn: "Compare before and after",
  auditSpeedAr: "السرعة",
  auditSpeedEn: "Speed",
  auditResponsiveAr: "التجاوب",
  auditResponsiveEn: "Responsiveness",
  auditBugsAr: "الأخطاء",
  auditBugsEn: "Bugs",
  auditSeoAr: "الظهور في البحث",
  auditSeoEn: "SEO",
  auditSecurityAr: "الأمان",
  auditSecurityEn: "Security",
  auditReportAr: "تقرير قبل وبعد",
  auditReportEn: "Before / after report",
  sectionPortfolioAr: "معرض أعمال",
  sectionPortfolioEn: "Portfolio",
  sectionBlogAr: "مدونة",
  sectionBlogEn: "Blog",
  sectionBookingAr: "حجز مواعيد",
  sectionBookingEn: "Booking",
  sectionShopAr: "متجر مصغّر",
  sectionShopEn: "Mini-shop",
  sectionFaqAr: "أسئلة شائعة",
  sectionFaqEn: "FAQ",
  askServiceAr: "مرحباً {brand}، أرغب بعرض سعر لخدمة: {service}.",
  askServiceEn: "Hello {brand}, I’d like a quote for: {service}.",
  otherOfferAr: "عرض مختلف",
  otherOfferEn: "A different offer",
  otherOfferTitleAr: "تبحث عن موقع كامل؟",
  otherOfferTitleEn: "Looking for a complete website?",
  separateAr:
    "هذه خدمات مستقلة بنطاق خاص، وليست رسوماً إلزامية لتخصيص المحتوى الأولي المشمول في عرض الموقع الأساسي. إنشاء نصوص أو صفحات أو تصميم جديد يختلف عن إدخال محتواك في نموذج موجود.",
  separateEn:
    "These are separate scoped services, not mandatory fees for the initial content personalization included in the base website offer. Creating copy, pages or a new design is different from inserting your content into an existing model.",
  otherOfferFactAr: "الموقع الأساسي",
  otherOfferFactEn: "Base website",
  otherOfferLanguageAr: "لغة إضافية",
  otherOfferLanguageEn: "Extra language",
  otherOfferCtaAr: "شاهد عرض الموقع الأساسي",
  otherOfferCtaEn: "See the base website offer",
  otherOfferDemosAr: "تصفّح الأمثلة الحية",
  otherOfferDemosEn: "Browse live examples",

  // Réalisations
  workEyebrowAr: "أعمال مختارة",
  workEyebrowEn: "Selected work",
  workTitle1Ar: "أمثلة حية من",
  workTitle1En: "Live examples from",
  workTitle2Ar: "معرض أعمالنا",
  workTitle2En: "our portfolio",
  workLeadAr:
    "أمثلة لمواقع كاملة منشورة في معرض أعمال {brand}، وعددها {count}. تعكس عمل الاستوديو في المواقع — وليست أمثلة على {theServices} أعلاه.",
  workLeadEn:
    "Complete-website examples published in the {brand} portfolio ({count} in total). They show the studio’s website work — they are not examples of {theServices} above.",
  workTagAr: "مثال من المعرض",
  workTagEn: "Portfolio example",
  workOpenAr: "افتح المعاينة",
  workOpenEn: "Open the preview",
  workAllAr: "شاهد كل الأمثلة ({count})",
  workAllEn: "See all {count} examples",
  workCaptionAr: "لقطات مأخوذة من الأمثلة الحية المنشورة.",
  workCaptionEn: "Screenshots taken from the published live examples.",

  // Arguments
  whyTitle1Ar: "مهام صغيرة،",
  whyTitle1En: "Small jobs,",
  whyTitle2Ar: "بجدية كاملة.",
  whyTitle2En: "handled seriously.",
  why1TitleAr: "السعر مكتوب أولاً",
  why1TitleEn: "Price written first",
  why1TextAr: "السعر النهائي يُثبَّت في عرض مكتوب قبل أن نبدأ، ولا تتغير التكلفة بعد الاتفاق.",
  why1TextEn: "The final price is fixed in a written quote before we start, and never changes after agreement.",
  why2TitleAr: "رد خلال ساعتين عمل",
  why2TitleEn: "Reply in two business hours",
  why2TextAr: "أرسل تفاصيلك عبر واتساب أو نموذج التواصل — نرد بعرض سعر واضح وموعد تسليم.",
  why2TextEn: "Send your details by WhatsApp or the contact form — we answer with a clear quote and delivery date.",
  why3TitleAr: "موعد لكل خدمة",
  why3TitleEn: "A date per service",
  why3TextAr: "مدة التسليم معلنة لكل خدمة — من {fast} إلى {slow} — وتُؤكَّد في عرض السعر.",
  why3TextEn: "Delivery windows are published for each service — from {fast} to {slow} — and confirmed in the quote.",
  why3FallbackAr: "مدة التسليم معلنة لكل خدمة، وتُؤكَّد في عرض السعر.",
  why3FallbackEn: "Delivery windows are published for each service and confirmed in the quote.",
  why4TitleAr: "عن بُعد بالتصميم",
  why4TitleEn: "Remote by design",
  why4TextAr:
    "عملاء في كل ليبيا، وعن بُعد في الخليج وأوروبا. كل التواصل والتسليم أونلاين مع اجتماعات فيديو عند الحاجة.",
  why4TextEn:
    "Clients across Libya, and remotely in the Gulf and Europe. Communication and delivery happen online, with video calls when needed.",
  why5TitleAr: "ادفع بالدولار أو USDT",
  why5TitleEn: "Pay in USD or USDT",
  why5TextAr: "الفوترة بالدولار، والدفع بالكريبتو بنفس المبلغ بـ USDT. جدول الدفعات يُحدَّد في الاتفاق.",
  why5TextEn: "Billing is in USD; crypto checkout is the same amount in USDT. The payment schedule is defined in the agreement.",
  why6TitleAr: "حدود واضحة",
  why6TitleEn: "Honest boundaries",
  why6TextAr:
    "عدد المراجعات وفترة المتابعة يُحدَّدان في كل عرض. الطلبات الإضافية والصيانة منفصلة — وتُذكر مسبقاً.",
  why6TextEn:
    "Revisions and follow-up are set in each quote. Extra requests and maintenance are separate — and always stated up front.",

  // Comparaisons
  compareAccentAr: "خيارين؟",
  compareAccentEn: "two options?",
  compareVersusAr: "أم",
  compareVersusEn: "or",
  compareTheirsAr: "الخيار الآخر",
  compareTheirsEn: "The alternative",
  compareOursAr: "مع {brand}",
  compareOursEn: "With {brand}",

  // Étapes
  processEyebrowAr: "الخطوات",
  processEyebrowEn: "Process",

  // Questions
  faqTitle1Ar: "أسئلة",
  faqTitle1En: "Questions,",
  faqTitle2Ar: "وأجوبتها.",
  faqTitle2En: "answered.",

  // Contact
  contactEyebrowAr: "لنتواصل",
  contactEyebrowEn: "Get in touch",
  contactTitle1Ar: "أخبرنا",
  contactTitle1En: "Tell us",
  contactTitle2Ar: "بما تحتاجه.",
  contactTitle2En: "what you need.",
  contactLeadAr:
    "اختر خدمة أو أكثر، أضف رابطاً أو نبذة قصيرة، وأرسلها عبر واتساب. نرد خلال ساعتين في أوقات العمل بعرض سعر واضح وموعد تسليم.",
  contactLeadEn:
    "Pick one or more services, add a link or a short brief, and send it on WhatsApp. We reply within two business hours with a clear quote and delivery date.",
  contactPickAr: "1 — ماذا تحتاج؟",
  contactPickEn: "1 — What do you need?",
  contactBriefAr: "2 — رابط أو نبذة قصيرة (اختياري)",
  contactBriefEn: "2 — Link or short brief (optional)",
  contactPlaceholderAr: "رابط موقعك، ملف العرض، أو سطر عن هدفك…",
  contactPlaceholderEn: "Your website link, deck file, or a line about your goal…",
  contactSendAr: "أرسل طلب العرض عبر واتساب",
  contactSendEn: "Send quote request on WhatsApp",
  contactNoteAr: "لا يُطلب أي دفع في هذه الخطوة.",
  contactNoteEn: "No payment is requested at this step.",
  contactPrivacyAr: "لا ترسل كلمات المرور أو بيانات الدفع الحساسة.",
  contactPrivacyEn: "Please do not share passwords or sensitive payment details.",
  contactSelectedAr: "عدد الخدمات المختارة: {count}",
  contactSelectedEn: "Services selected: {count}",
  contactGeneralAr: "مرحباً {brand}، أرغب بعرض سعر مجاني لإحدى خدماتكم الرقمية.",
  contactGeneralEn: "Hello {brand}, I’d like a free quote for one of your digital services.",
  contactGreetingAr: "مرحباً {brand}، أرغب بعرض سعر لـ: {services}.",
  contactGreetingEn: "Hello {brand}, I’d like a quote for: {services}.",
  contactDetailsAr: "التفاصيل",
  contactDetailsEn: "Details",
  contactWhatsappAr: "واتساب",
  contactWhatsappEn: "WhatsApp",
  contactEmailAr: "البريد الإلكتروني",
  contactEmailEn: "Email",
  contactPhoneAr: "الهاتف",
  contactPhoneEn: "Phone",
  contactFormAr: "نموذج التواصل",
  contactFormEn: "Contact form",
  contactFormLinkAr: "افتح النموذج",
  contactFormLinkEn: "Open the form",
  contactHoursAr: "أوقات العمل",
  contactHoursEn: "Opening hours",
  contactAddressAr: "الاستوديو",
  contactAddressEn: "Studio",
  copyAr: "نسخ",
  copyEn: "Copy",
  copiedAr: "تم النسخ",
  copiedEn: "Copied",
  newTabAr: "يفتح في نافذة جديدة",
  newTabEn: "opens in a new tab",

  // Pied de page
  footerBlurbAr: "مواقع ومتاجر إلكترونية وتطبيقات حسب الطلب: نطاق واضح، أسعار معلنة، ومتابعة بعد الإطلاق.",
  footerBlurbEn: "Custom websites, online stores and apps: clear scope, published pricing and support after launch.",
  footerServicesAr: "الخدمات",
  footerServicesEn: "Services",
  footerStudioAr: "إنشاء المواقع",
  footerStudioEn: "Website creation",
  footerResourcesAr: "موارد",
  footerResourcesEn: "Resources",
  footerSiblingAr: "أيضاً من {brand}:",
  footerSiblingEn: "Also by {brand}:",
  footerTopAr: "عودة إلى الأعلى",
  footerTopEn: "Back to top",
  offersEyebrowAr: "خيارات الاستوديو",
  offersEyebrowEn: "Studio offers",
  offersTitleAr: "أربع عائلات، بلا تكرار",
  offersTitleEn: "Four families, no repetition",
  shopEyebrowAr: "متجر رقمي مستقل",
  shopEyebrowEn: "An independent digital store",
  shopTitleAr: "المتجر الرقمي",
  shopTitleEn: "Digital shop",
  shopLeadAr:
    "بطاقات هدايا، مفاتيح ألعاب وبرامج، شحن ومحفظة: كتالوج منفصل عن خدمات الاستوديو، بمخزون وأسعار تُدار في لوحة التحكم.",
  shopLeadEn:
    "Gift cards, game and software keys, top-ups and subscriptions: a catalogue separate from the Studio services, with stock and prices managed in the admin panel.",
  shopCtaAr: "استكشف المتجر",
  shopCtaEn: "Explore the shop",
  shopGiftAr: "بطاقات الهدايا",
  shopGiftEn: "Gift cards",
  shopPoint1Ar: "بحث وتصنيفات ومخزون محدَّث",
  shopPoint1En: "Search, categories and live stock",
  shopPoint2Ar: "دفع بالعملات الرقمية أو بطاقة رصيد",
  shopPoint2En: "Crypto or phone-credit payment",
  shopPoint3Ar: "تسليم ومتابعة الطلب في نفس الصفحة",
  shopPoint3En: "Delivery and order tracking on the same page",
};

type CopyKey<K> = K extends `${infer Base}Ar` ? Base : never;
/** Nom d'un libellé, sans son suffixe de langue. */
export type ExperienceCopyKey = CopyKey<keyof typeof servicesExperienceCopy>;

/** Lit un libellé dans la langue demandée et remplit ses jetons `{…}`. */
export function experienceText(
  key: ExperienceCopyKey,
  locale: Locale,
  values: Record<string, string | number> = {},
): string {
  const template = servicesExperienceCopy[`${key}${locale === "ar" ? "Ar" : "En"}`];
  return template.replace(/\{(\w+)\}/g, (token, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : token,
  );
}

/* ── Nombre de services ─────────────────────────────────────────────────── */

const AR_COUNT = ["", "", "", "ثلاث", "أربع", "خمس", "ست", "سبع", "ثماني", "تسع", "عشر"];
const EN_COUNT = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

/** « ست خدمات » / « six services », accordé avec le nombre réel de services. */
export function countedServices(count: number, locale: Locale): string {
  if (locale === "en") return `${EN_COUNT[count] || count} ${count === 1 ? "service" : "services"}`;
  if (count === 1) return "خدمة واحدة";
  if (count === 2) return "خدمتين";
  return AR_COUNT[count] ? `${AR_COUNT[count]} خدمات` : `${count} خدمة`;
}

/** « الخدمات الست » / « the six services » ; sans nombre au-delà de dix. */
export function theServices(count: number, locale: Locale): string {
  if (locale === "en") return count > 1 && EN_COUNT[count] ? `the ${EN_COUNT[count]} services` : "all services";
  return AR_COUNT[count] ? `الخدمات ال${AR_COUNT[count]}` : "كل الخدمات";
}

/* ── Délais ─────────────────────────────────────────────────────────────── */

export interface DeliveryWindow {
  minHours: number;
  maxHours: number;
}

/**
 * Fenêtre de livraison lue dans le délai publié d'un service
 * (« 24 – 48 hours », « 3 – 5 days »). `null` si le texte n'est pas chiffré.
 */
export function parseDeliveryWindow(text: string): DeliveryWindow | null {
  const match = /(\d+)(?:\s*[–—-]\s*(\d+))?\s*(hour|day)/i.exec(text);
  if (!match) return null;
  const unit = match[3].toLowerCase() === "day" ? 24 : 1;
  const first = Number(match[1]) * unit;
  const last = Number(match[2] ?? match[1]) * unit;
  return { minHours: Math.min(first, last), maxHours: Math.max(first, last) };
}

/** Délai le plus court et le plus long parmi les services réellement publiés. */
export function deliveryRange(services: ReadonlyArray<ServiceLike>): DeliveryWindow | null {
  const windows = services
    .map((service) => parseDeliveryWindow(resolveServiceLanding(service).deliveryEn))
    .filter((window): window is DeliveryWindow => window !== null);
  if (windows.length === 0) return null;
  return {
    minHours: Math.min(...windows.map((window) => window.minHours)),
    maxHours: Math.max(...windows.map((window) => window.maxHours)),
  };
}

/** 24 → « 24 hours », 120 → « 5 days » (jours à partir de trois jours pleins). */
export function formatDuration(hours: number, locale: Locale): string {
  const inDays = hours >= 72 && hours % 24 === 0;
  const value = inDays ? hours / 24 : hours;
  if (locale === "en") return `${value} ${inDays ? "day" : "hour"}${value === 1 ? "" : "s"}`;
  if (inDays) return value <= 10 ? `${value} أيام` : `${value} يوماً`;
  return value >= 3 && value <= 10 ? `${value} ساعات` : `${value} ساعة`;
}

/* ── Titre ──────────────────────────────────────────────────────────────── */

export interface TitleLine {
  text: string;
  accent?: boolean;
}

/**
 * Découpe le titre existant de la page en lignes de composition, sans changer
 * un mot : ce qui précède l'expression mise en valeur, l'expression, puis la
 * localisation. Si le titre change dans les libellés, il reste affiché entier.
 */
export function titleLines(title: string, accent: string): TitleLine[] {
  const at = title.indexOf(accent);
  if (at < 0) return [{ text: title }];
  const lines: TitleLine[] = [
    { text: title.slice(0, at).trim() },
    { text: accent, accent: true },
    { text: title.slice(at + accent.length).trim() },
  ];
  return lines.filter((line) => line.text.length > 0);
}

/* ── Nom de marque ──────────────────────────────────────────────────────── */

const ARABIC_NON_JOINING = new Set("اأإآدذرزوؤةىء");
const TATWEEL = "ـ";

/**
 * Nom étiré à la kashida pour le grand mot en trame : « نخبة » devient
 * « نخــــبــــة ». Seules les lettres qui se lient à la suivante s'étirent,
 * et la première garde sa forme.
 */
export function stretchArabicName(name: string, length = 4): string {
  const letters = Array.from(name.trim());
  if (letters.length < 3 || letters.includes(" ")) return name.trim();
  return letters
    .map((letter, index) => {
      const joins = index > 0 && index < letters.length - 1 && !ARABIC_NON_JOINING.has(letter);
      return joins ? letter + TATWEEL.repeat(length) : letter;
    })
    .join("");
}

/* ── Couleurs des services ──────────────────────────────────────────────── */

const SERVICE_TINTS: Record<string, string> = {
  restyle: "#ffb800",
  "add-section": "#9db4ff",
  slides: "#ff8f70",
  branding: "#7fd8a8",
  landing: "#c9a8ff",
  "fix-optimize": "#cdeb5f",
};
const FALLBACK_TINTS = ["#ffb800", "#9db4ff", "#ff8f70", "#7fd8a8", "#c9a8ff", "#cdeb5f"];

/** Teinte de la scène d'un service. Un service ajouté dans /admin en reçoit une aussi. */
export function serviceTint(id: string, index: number): string {
  return SERVICE_TINTS[id] ?? FALLBACK_TINTS[index % FALLBACK_TINTS.length];
}

/* ── Réalisations ───────────────────────────────────────────────────────── */

const SHOWCASE_ORDER = [
  "maison-tripoli-meubles",
  "hala-perfumes",
  "pizzeria-forno-tripoli",
  "myphone-tripoli",
  "tripo-teck-outillage",
  "al-bay-family-restaurant",
];

/**
 * Démos mises en avant : la sélection éditoriale d'abord, complétée par les
 * autres démos publiées. Une démo retirée dans /admin disparaît d'elle-même.
 */
export function showcaseDemos<T extends Pick<Demo, "slug">>(demos: ReadonlyArray<T>, limit = 6): T[] {
  const picked = SHOWCASE_ORDER.map((slug) => demos.find((demo) => demo.slug === slug)).filter(
    (demo): demo is T => demo !== undefined,
  );
  const others = demos.filter((demo) => !picked.includes(demo));
  return [...picked, ...others].slice(0, limit);
}

/** « Maison Tripoli — Luxury Furniture » → « Maison Tripoli ». */
export function demoName(title: string): string {
  return title.split(/\s+[—–]\s+/)[0].trim();
}

/* ── Onglets d'offres du Studio ──────────────────────────────────────────── */

export interface OfferItem {
  title: string;
  text: string;
  href: string;
  /** Étiquette courte : prix réel, ou mention « bientôt ». */
  meta?: string;
}

export interface OfferGroup {
  id: string;
  label: string;
  hint: string;
  items: OfferItem[];
}

/**
 * Les quatre familles d'offres du Studio, dans la langue de la page.
 *
 * Source unique : l'accueil affiche ces onglets et /services renvoie vers eux.
 * Aucun prix n'est écrit ici : les prestations rapides arrivent de la
 * configuration (`services`), et les familles sans prix publié n'en affichent
 * pas — mieux vaut une phrase honnête qu'un chiffre inventé.
 */
export function studioOfferGroups(
  locale: "ar" | "en",
  services: ReadonlyArray<{ id: string; titleAr: string; titleEn: string; priceFromUsd?: number }>,
  sectors: ReadonlyArray<{ id: string; labelAr: string; labelEn: string }>,
): OfferGroup[] {
  const ar = locale === "ar";
  return [
    {
      id: "sites-apps",
      label: ar ? "مواقع وتطبيقات" : "Sites & applications",
      hint: ar ? "مشروع كامل، من الفكرة إلى الإطلاق" : "A complete project, from idea to launch",
      items: [
        {
          title: ar ? "إنشاء مواقع مهنية" : "Professional website creation",
          text: ar
            ? "موقع تعريفي بمقاس نشاطك، بنطاق واضح وأسعار معلنة ومتابعة بعد التسليم."
            : "A showcase site sized to your business, with a clear scope, published prices and follow-up after delivery.",
          href: "/creation-sites",
        },
        {
          title: ar ? "متاجر إلكترونية" : "Online stores",
          text: ar
            ? "كتالوج، سلة، دفع، متابعة الطلبات: متجر يعمل من اليوم الأول."
            : "Catalogue, cart, payment, order tracking: a store that works from day one.",
          href: "/creation-sites",
        },
        {
          title: ar ? "نماذج وأعمال" : "Examples & work",
          text: ar ? "مواقع حقيقية نشرناها، بالصور والصفحات." : "Real sites we published, with screenshots and pages.",
          href: "/demos",
        },
        {
          title: ar ? "تطبيقات" : "Applications",
          text: ar ? "تطبيقات الويب والجوال: نطاق يُدرَس لكل مشروع." : "Web and mobile apps: scope studied for each project.",
          href: "/apps",
          meta: ar ? "قريباً" : "Soon",
        },
      ],
    },
    {
      id: "quick",
      label: ar ? "خدمات سريعة" : "Quick services",
      hint: ar ? "مهمة محددة، سعر معلن، تسليم سريع" : "A fixed task, a published price, fast delivery",
      items: services.map((service) => ({
        title: ar ? service.titleAr : service.titleEn,
        text: ar ? "مهمة محددة بسعر معلن وتسليم واضح." : "A scoped task with a published price and a clear delivery.",
        href: `/services/${service.id}`,
        // Prix vivant de la configuration : jamais de valeur en dur ici.
        meta: service.priceFromUsd
          ? ar
            ? `من ${formatServicePrice(service.priceFromUsd, "ar")}`
            : `from ${formatServicePrice(service.priceFromUsd, "en")}`
          : undefined,
      })),
    },
    {
      id: "maintenance",
      label: ar ? "الصيانة والاشتراكات" : "Maintenance & subscriptions",
      hint: ar ? "موقع يبقى سليماً وسريعاً بعد الإطلاق" : "A site that stays healthy and fast after launch",
      items: [
        {
          title: ar ? "صيانة شهرية" : "Monthly maintenance",
          text: ar
            ? "تحديثات، نسخ احتياطية، مراقبة الأخطاء ووقت استجابة محدد."
            : "Updates, backups, error monitoring and a defined response time.",
          href: "/abonnements",
        },
        {
          title: ar ? "إصلاح وتحسين" : "Fix & optimize",
          text: ar ? "أخطاء، سرعة، فهرسة: إصلاح بند واحد بسعر معلن." : "Bugs, speed, indexing: one item fixed at a published price.",
          href: "/services/fix-optimize",
        },
      ],
    },
    {
      id: "sectors",
      label: ar ? "حلول حسب القطاع" : "Solutions by sector",
      hint: ar ? "صفحة لكل قطاع، بأمثلة وأسئلة خاصة به" : "One page per sector, with its own examples and questions",
      items: sectors.slice(0, 6).map((sector) => ({
        title: ar ? sector.labelAr : sector.labelEn,
        text: ar ? "موقع وأمثلة وأسئلة خاصة بهذا القطاع." : "A site, examples and questions specific to this sector.",
        href: `/sectors/${sector.id}`,
      })),
    },
  ];
}
