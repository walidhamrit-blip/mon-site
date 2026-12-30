"use client";

import { useI18n } from "@/lib/i18n";
import type { TitleLine } from "@/lib/services-experience";

/**
 * Textes de la refonte /demos (dossier Drive « refonte page demos »),
 * adaptés au site réel : aucune valeur codée en dur pour le prix ou le
 * marché (ils viennent de la configuration), et les formulations sur les
 * modules / la base de données restent celles de l'offre unifiée.
 */
const ar = {
  eyebrow(city: string, country: string) {
    return `أعمال حية · ${city}، ${country}`;
  },
  scroll: "مرّر للأسفل",
  word: "نماذج",
  hero: [
    { text: "أعمال حية" },
    { text: "ومواقع صمّمتها", accent: true },
    { text: "نخبة" },
  ] as TitleLine[],
  heroText:
    "لا تتخيّل موقعك: افتحه وجرّبه. اختر التصميم الأقرب لنشاطك وسنضع عليه اسمك وصورك وألوانك.",
  browse: "تصفّح النماذج",
  surprise: "فاجئني بنموذج",
  facts: ["مواقع حية", "السعر الأساسي يبدأ من", "قطاعات مختلفة"],
  onRequest: "حسب الطلب",
  note: "لغة واحدة وبدون قاعدة بيانات. وظائف الحجز والمتجر في المعاينة تحتاج إلى تفعيل وحداتها الإضافية.",
  guideLink: "ساعدني في اختيار الوظائف وتقدير الميزانية",
  latestEyebrow: "وصل حديثاً",
  latestTitle: [
    { text: "اختر النشاط." },
    { text: "شاهد الموقع.", accent: true },
  ] as TitleLine[],
  latestNote: "آخر الأعمال المضافة. اضغط على اسم لمعاينته مباشرة.",
  galleryEyebrow: "المعرض الكامل",
  galleryTitle: [
    { text: "كل النماذج،" },
    { text: "في مكان واحد.", accent: true },
  ] as TitleLine[],
  search: "ابحث عن موقع أو قطاع…",
  searchLabel: "بحث عن موقع",
  clearSearch: "مسح البحث",
  all: "الكل",
  saved: "المفضلة",
  grid: "شبكة",
  list: "قائمة",
  viewMode: "طريقة العرض",
  count: (n: number) => `عدد النماذج: ${n}`,
  empty: "لا توجد نتائج. جرّب كلمة أخرى أو اعرض كل النماذج.",
  reset: "عرض الكل",
  preview: "معاينة حية",
  visit: "زيارة الموقع",
  details: "تفاصيل النموذج",
  save: "أضف إلى المفضلة",
  unsave: "أزل من المفضلة",
  sendSaved: "أرسل اختياراتي",
  savedCount: (n: number) => `اخترت ${n}`,
  want: "أريد هذا التصميم",
  desktop: "حاسوب",
  tablet: "لوحي",
  mobile: "هاتف",
  prev: "السابق",
  next: "التالي",
  close: "إغلاق",
  deviceMode: "حجم الشاشة",
  noEmbed: "هذا الموقع يُفتح في نافذة مستقلة.",
  loading: "جارٍ تحميل الموقع…",
  statement:
    "كل نموذج هنا موقع حقيقي يعمل. تصفّحه من هاتفك، جرّب السلة والقوائم، ثم قرّر. ما يعجبك نبنيه حول علامتك أنت.",
  priceEyebrow: "الأسعار",
  priceTitle: [
    { text: "سعر واحد." },
    { text: "بدون مفاجآت.", accent: true },
  ] as TitleLine[],
  byQuote: "عرض سعر",
  billing: "الفوترة بالدولار، و1 دولار = 1 USDT.",
  stepsEyebrow: "الخطوات",
  stepsTitle: [{ text: "كيف نعمل معاً؟" }] as TitleLine[],
  steps: [
    ["اختر وأرسل التفاصيل", "اسم النموذج الذي أعجبك وبضعة أسطر عن نشاطك."],
    [
      "عرض سعر ثابت",
      "نحدد النطاق والمدة والسعر وجدول الدفعات كتابياً، ثم نبدأ بعد تأكيد الدفعة الأولى.",
    ],
    [
      "تسليم ومراجعة",
      "نسلّم النطاق المتفق عليه ونراجعه معك، ثم نُجري التعديلات المذكورة في العرض.",
    ],
  ] as [string, string][],
  contactEyebrow: "لنتواصل",
  contactTitle: [
    { text: "لنبنِ موقعك" },
    { text: "القادم.", accent: true },
  ] as TitleLine[],
  contactText: "بضعة أسطر على واتساب تكفي للبداية. رد خلال ساعتين عمل في أوقات العمل.",
  whatsapp: "تواصل عبر واتساب",
  quote: "اطلب عرض سعر",
  newTab: "يفتح في نافذة جديدة",
  msgOne: (t: string) => `مرحباً نخبة 👋\nأعجبني نموذج: ${t}\nأريد موقعاً مثله.`,
  msgMany: (t: string) => `مرحباً نخبة 👋\nهذه النماذج التي أعجبتني:\n${t}`,
  msg: "مرحباً نخبة 👋\nأريد موقعاً إلكترونياً.",
};

const en: typeof ar = {
  eyebrow(city, country) {
    return `Live work · ${city}, ${country}`;
  },
  scroll: "Scroll down",
  word: "WORK",
  hero: [
    { text: "Live work," },
    { text: "websites designed", accent: true },
    { text: "by Nokhba" },
  ],
  heroText:
    "Don't imagine your website: open it and try it. Pick the design closest to your business and we add your name, photos and colours.",
  browse: "Browse the designs",
  surprise: "Surprise me",
  facts: ["Live websites", "Base price from", "Business sectors"],
  onRequest: "On request",
  note: "One language, no database. Booking and store functions shown in previews require their additional modules.",
  guideLink: "Help me choose functions & estimate my budget",
  latestEyebrow: "Just in",
  latestTitle: [{ text: "Pick a trade." }, { text: "See the site.", accent: true }],
  latestNote: "The newest builds. Tap a name to preview it right away.",
  galleryEyebrow: "Full gallery",
  galleryTitle: [{ text: "Every design," }, { text: "one place.", accent: true }],
  search: "Search a site or sector…",
  searchLabel: "Search a site",
  clearSearch: "Clear search",
  all: "All",
  saved: "Favourites",
  grid: "Grid",
  list: "List",
  viewMode: "View mode",
  count: (n) => `Designs: ${n}`,
  empty: "No results. Try another word or show everything.",
  reset: "Show all",
  preview: "Live preview",
  visit: "Visit site",
  details: "Design details",
  save: "Add to favourites",
  unsave: "Remove from favourites",
  sendSaved: "Send my picks",
  savedCount: (n) => `${n} picked`,
  want: "I want this design",
  desktop: "Desktop",
  tablet: "Tablet",
  mobile: "Phone",
  prev: "Previous",
  next: "Next",
  close: "Close",
  deviceMode: "Screen size",
  noEmbed: "This site opens in its own window.",
  loading: "Loading the site…",
  statement:
    "Every design here is a real working website. Browse it on your phone, try the cart and menus, then decide. What you like, we build around your brand.",
  priceEyebrow: "Pricing",
  priceTitle: [{ text: "One price." }, { text: "No surprises.", accent: true }],
  byQuote: "Quote",
  billing: "Billed in US dollars; 1 USD = 1 USDT.",
  stepsEyebrow: "Process",
  stepsTitle: [{ text: "How we work together" }],
  steps: [
    ["Choose and send details", "The design you liked and a few lines about your business."],
    [
      "Fixed quote",
      "Scope, timeline, price and payment schedule in writing. We start once the first payment is confirmed.",
    ],
    [
      "Delivery and review",
      "We deliver the agreed scope, review it with you, then make the revisions listed in the quote.",
    ],
  ],
  contactEyebrow: "Let's talk",
  contactTitle: [{ text: "Let's build your" }, { text: "next website.", accent: true }],
  contactText: "A few lines on WhatsApp are enough to start. Replies within two working hours.",
  whatsapp: "Chat on WhatsApp",
  quote: "Get a quote",
  newTab: "opens in a new tab",
  msgOne: (t) => `Hello Nokhba 👋\nI like this design: ${t}\nI want a website like it.`,
  msgMany: (t) => `Hello Nokhba 👋\nThese are the designs I like:\n${t}`,
  msg: "Hello Nokhba 👋\nI want a website.",
};

export function useDemosCopy(): typeof ar {
  const { locale } = useI18n();
  return locale === "ar" ? ar : en;
}
