import type {
  HeroContent,
  HomeLayoutConfig,
  RibbonContent,
  SectionHeadings,
  ShowcasePageConfig,
  SiteVisuals,
  WhyUsItem,
  ProcessStep,
} from "./site-types";
import { BUILTIN_SECTION_IDS } from "./site-types";
import {
  WEBSITE_BASE_PRICE_USD,
  WEBSITE_CONTENT_FROM_USD,
  WEBSITE_LANGUAGE_PRICE_USD,
} from "./website-offer";

/**
 * Dates de première publication sur le catalogue Nokhba : date UTC du premier
 * merge du slug dans ce fichier sur `main`, qui déclenche le déploiement.
 * Les dates `capturedAt` des screenshots ne sont jamais utilisées pour le tri.
 */
export const demos = [
  {
    slug: "myphone-tripoli",
    publishedAt: "2026-10-18",
    sector: "electronics",
    sectorAr: "هواتف ذكية وإلكترونيات",
    sectorEn: "Smartphones & Electronics",
    title: "ماي فون — متجر الهواتف الذكية في طرابلس",
    titleEn: "MyPhone — Smartphone Store in Tripoli",
    description:
      "متجر إلكتروني متكامل للهواتف الذكية والأجهزة اللوحية والسماعات في طرابلس — كتالوج بالعلامات، سلة ودفع عبر واتساب، وتتبّع الطلب برقم مرجعي مع توصيل لكل ليبيا",
    descriptionEn:
      "Full smartphone, tablet & audio store in Tripoli — branded catalog, cart with WhatsApp checkout, order tracking by reference and delivery across Libya",
    image: "https://myphone-tripoli.pages.dev/images/hero-phone.jpg",
    color: "#0EA5E9",
    features: ["هواتف ذكية وأجهزة لوحية", "تتبّع الطلب برقم مرجعي", "سلة + دفع عبر واتساب", "عربي + إنجليزي"],
    featuresEn: ["Phones, tablets & audio", "Order tracking by reference", "Cart & WhatsApp checkout", "Arabic + English"],
    previewUrl: "https://myphone-tripoli.pages.dev/",
    planId: "boutique",
    categoryTier: 3,
  },
  {
    slug: "al-manhaj-company",
    publishedAt: "2026-10-17",
    sector: "stationery",
    sectorAr: "قرطاسية وتقنية وجملة",
    sectorEn: "Stationery, Tech & B2B",
    title: "شركة المنهج للقرطاسية والتقنية",
    titleEn: "Al-Manhaj Stationery & Tech",
    description:
      "متجر إلكتروني حقيقي للتجزئة والجملة في طرابلس — كتالوج شامل، سلة تسوق، حاسبة جملة للمدارس والشركات، وتتبع الطلبات",
    descriptionEn:
      "Live retail & B2B wholesale store in Tripoli — full catalog, cart, wholesale calculator & order tracking",
    image: "https://al-manhaj-company.pages.dev/images/new/landscape-01.jpg",
    color: "#C6A664",
    features: ["تجزئة وجملة B2B", "سلة وتتبع طلبات", "حاسبة خصومات الجملة", "عربي + إنجليزي"],
    featuresEn: ["Retail & B2B Store", "Cart & Order Tracking", "Wholesale Calculator", "Arabic + English"],
    previewUrl: "https://al-manhaj-company.pages.dev/",
    planId: "boutique",
    categoryTier: 3,
    metaTitle: "شركة المنهج للقرطاسية والتقنية طرابلس — متجر جملة وتجزئة",
    metaTitleEn: "Al-Manhaj Stationery & Tech Tripoli — B2B & Retail Store",
    metaDescription:
      "موقع ومتجر شركة المنهج للقرطاسية والتقنية في طرابلس ليبيا — تسوق تجزئة وحاسبة خصومات الجملة للمدارس والشركات مع تتبع فوري للطلبات.",
    metaDescriptionEn:
      "Al-Manhaj Stationery & Tech online store in Tripoli, Libya — retail & B2B wholesale pricing calculator for schools and offices with live order tracking.",
    imageAltAr: "واجهة متجر شركة المنهج للقرطاسية والتقنية في طرابلس لتجارة الجملة والتجزئة",
    imageAltEn: "Al-Manhaj Stationery & Tech B2B and retail online store in Tripoli, Libya",
  },
  {
    slug: "tripo-teck-outillage",
    publishedAt: "2026-10-17",
    sector: "hardware",
    sectorAr: "مواد البناء والعدد",
    sectorEn: "Hardware & Construction",
    title: "تريبو-تيك — مواد البناء والعدد الاحترافية",
    titleEn: "TRIPO-TECK — Hardware & Construction",
    description:
      "متجر متكامل للعدد الكهربائية واليدوية ومواد البناء والدهانات ومعدات السلامة في طرابلس — سلة تسوق وعروض أسعار للمقاولين والورشات",
    descriptionEn:
      "Power tools, building materials, paints and safety gear store — online cart and B2B contractor quotes.",
    image: "https://ripo-teck-outillage.pages.dev/images/hero1.jpg",
    color: "#D97706",
    features: ["عدد ومواد بناء", "سلة وطلب فوري", "عروض أسعار للمقاولين", "8 أقسام متخصصة"],
    featuresEn: ["Tools & Construction", "Instant Cart & Order", "Contractor B2B Quotes", "8 Pro Categories"],
    previewUrl: "https://ripo-teck-outillage.pages.dev/",
    planId: "boutique",
    categoryTier: 3,
  },
  {
    slug: "tulin-magazin",
    publishedAt: "2026-10-17",
    sector: "appliances",
    sectorAr: "أثاث وأجهزة أوروبية",
    sectorEn: "European Home & Appliances",
    title: "تولين — بضائع أوروبية لبيت ليبي",
    titleEn: "Tulin — European Home & Appliances",
    description:
      "معرض ومتجر إلكتروني للبضائع الأوروبية في طرابلس — أثاث منزلي، أجهزة كهربائية أصلية، وعدة بريكولاج مع سلة وطلب عبر واتساب",
    descriptionEn:
      "European furniture, home appliances and DIY store — 8 categories, countdown deals, cart and WhatsApp checkout.",
    image: "https://images.pexels.com/photos/6585763/pexels-photo-6585763.jpeg?auto=compress&cs=tinysrgb&fit=crop&w=1200&h=800",
    color: "#0F766E",
    features: ["8 أقسام منزلية", "عروض بعدّاد تنازلي", "سلة وطلب واتساب", "توصيل 22 مدينة"],
    featuresEn: ["8 Home Categories", "Countdown Deals", "Cart & WhatsApp Order", "22-City Delivery"],
    previewUrl: "https://tulin-magazin.pages.dev/",
    planId: "boutique",
    categoryTier: 3,
  },
  {
    slug: "pizzeria-forno-tripoli",
    publishedAt: "2026-10-17",
    sector: "restaurant",
    sectorAr: "مطاعم وبيتزا إيطالية",
    sectorEn: "Restaurants & Pizzeria",
    title: "بيتزا فورنو — مطعم إيطالي على الحطب",
    titleEn: "Pizza Forno — Wood-Fired Pizzeria",
    description:
      "موقع مطعم بيتزا إيطالي في حي الأندلس بطرابلس — قائمة تفاعلية، استوديو تخصيص البيتزا خطوة بخطوة، سلة طلبات وتوصيل سريع",
    descriptionEn:
      "Wood-fired Italian pizzeria in Tripoli — interactive menu, custom Pizza Studio builder, cart & fast delivery",
    image: "https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=900&q=80",
    color: "#DC2626",
    features: ["استوديو تخصيص البيتزا", "قائمة تفاعلية بالفلترة", "باقات عائلية وعروض", "طلب وتوصيل فوري"],
    featuresEn: ["Custom Pizza Studio", "Interactive Menu", "Family Packs & Deals", "Instant Delivery Order"],
    previewUrl: "https://pizzeria-demo1.pages.dev/",
    planId: "boutique",
    categoryTier: 3,
    metaTitle: "بيتزا فورنو طرابلس — منيو بيتزا على الحطب وطلب توصيل",
    metaTitleEn: "Pizza Forno Tripoli — Wood-Fired Pizza & Delivery",
    metaDescription:
      "معاينة موقع مطعم بيتزا فورنو الإيطالي في حي الأندلس طرابلس — منيو تفاعلي، استوديو تخصيص البيتزا على الحطب، باقات عائلية وسلة توصيل سريع.",
    metaDescriptionEn:
      "Live Pizza Forno Italian restaurant website in Hay Al-Andalus, Tripoli — wood-fired menu, custom Pizza Studio builder, family deals & fast delivery cart.",
    imageAltAr: "واجهة موقع مطعم بيتزا فورنو الإيطالي على الحطب في حي الأندلس طرابلس مع منيو وطلب توصيل",
    imageAltEn: "Pizza Forno wood-fired Italian pizzeria website in Tripoli with interactive menu and delivery cart",
  },
  {
    slug: "maison-tripoli-meubles",
    publishedAt: "2026-10-17",
    sector: "furniture",
    sectorAr: "مفروشات وتصميم داخلي",
    sectorEn: "Luxury Furniture & Interiors",
    title: "ميزون طرابلس — مفروشات فاخرة وتصميم داخلي",
    titleEn: "Maison Tripoli — Luxury Furniture & Interiors",
    description:
      "معرض مفروشات فاخرة وتصميم داخلي حسب الطلب — كتالوج تفاعلي، اختيار الخامات والأخشاب، طلب تسعير وحجز زيارة خاصة للمعرض",
    descriptionEn:
      "Bespoke furniture and interior showroom — wood and stone selector, custom quote cart and private visit booking.",
    image: "https://images.unsplash.com/photo-1618221195710-dd6b41faaea6?auto=format&fit=crop&w=1600&q=90",
    color: "#8B5A2B",
    features: ["تخصيص الأخشاب والرخام", "طلب تسعير ومقاسات خاصة", "حجز زيارة خاصة للمعرض", "معرض أعمال القصور والفلل"],
    featuresEn: ["Material & Wood Selector", "Custom Quote Builder", "Private Showroom Booking", "Luxury Villa Portfolio"],
    previewUrl: "https://demo-meubles.pages.dev/",
    planId: "vitrine-plus",
    categoryTier: 2,
  },
  {
    slug: "hala-perfumes",
    publishedAt: "2026-10-17",
    sector: "beauty",
    sectorAr: "عطور وتجميل فاخر",
    sectorEn: "Perfumes & Beauty",
    title: "حلا للعطور والتجميل الفاخر",
    titleEn: "HALA Perfumes & Luxury Beauty",
    description:
      "متجر عطور ومستحضرات تجميل وعناية بالبشرة — باقات «3 بسعر واحد»، أكواد خصم داخل المتجر، مجموعات هدايا، وتجربة ثنائية اللغة",
    descriptionEn:
      "Luxury fragrances, cosmetics and skincare store — Mix & Match bundles, promo codes, gift sets and AR/EN checkout.",
    image: "https://hala-ak1.pages.dev/images/hero-perfume.jpg",
    color: "#9D174D",
    features: ["عروض Mix & Match", "عطور ومكياج وعناية", "أكواد خصم وسلة ذكية", "عربي + إنجليزي"],
    featuresEn: ["Mix & Match Bundles", "Perfumes & Beauty", "Promo Codes & Smart Cart", "Arabic + English"],
    previewUrl: "https://hala-ak1.pages.dev/",
    planId: "boutique",
    categoryTier: 3,
  },
  {
    slug: "la-dolce-maison",
    publishedAt: "2026-12-26",
    sector: "beauty",
    sectorAr: "عطور وتجميل فاخر",
    sectorEn: "Perfumes & Beauty",
    title: "La Dolce Maison — عطور طرابلس الفاخرة",
    titleEn: "La Dolce Maison — Luxury Perfumes of Tripoli",
    description:
      "متجر عطور فاخر في طرابلس — كتالوج ثنائي اللغة (عربي/إنجليزي) لمجموعات IBRAQ والمسك والماء عطر والبوكسات الهدايا، مكتبة نفحات تشرح كل عطر، بحث عن عطر بثلاث أسئلة، وطلب أونلاين مع الدفع عند الاستلام",
    descriptionEn:
      "Luxury perfume boutique in Tripoli — bilingual AR/EN catalogue of IBRAQ collections, musks, eaux de parfum and gift sets, an olfactory notes library, a 3-question fragrance finder and online ordering with cash on delivery",
    image: "https://dolce.org.ly/images/produits/white-regent-diamond-01.jpeg",
    color: "#8B5A2B",
    features: ["كتالوج ثنائي اللغة AR/EN", "مكتبة النفحات العطرية", "البحث عن عطر بثلاث أسئلة", "دفع عند الاستلام"],
    featuresEn: ["Bilingual AR/EN catalogue", "Olfactory notes library", "3-question fragrance finder", "Cash on delivery"],
    // Domaine officiel du client ( Worker Cloudflare « la-dolce-maison » ).
    previewUrl: "https://dolce.org.ly/",
    planId: "boutique",
    categoryTier: 3,
  },
  {
    slug: "toy-store-tripoly",
    publishedAt: "2026-10-17",
    sector: "toys",
    sectorAr: "ألعاب وهدايا أطفال",
    sectorEn: "Kids & Toys Store",
    title: "توي ستور طرابلس — عالم ألعاب الأطفال",
    titleEn: "Toy Store Tripoly — Kids & Toys Mega-Store",
    description:
      "متجر ألعاب أطفال متكامل في طرابلس — تشكيلات ليغو، دمى باربي، سكوترات ودراجات وألعاب ذكاء مع الدفع عند الاستلام وفروع متعددة",
    descriptionEn:
      "Mega toy store in Tripoli — LEGO, Barbie, electric scooters, bikes & educational games with Cash-on-Delivery and multi-branch locator",
    image: "https://images.unsplash.com/photo-1596461404969-9ae70f2830c1?q=80&w=1200&auto=format&fit=crop",
    color: "#E11D48",
    features: ["ليغو وباربي وسكوترات", "سلة ودفع عند الاستلام", "فروع طرابلس التفاعلية", "عربي + إنجليزي"],
    featuresEn: ["LEGO, Barbie & Scooters", "Cart & Cash on Delivery", "Tripoli Branch Locator", "Arabic + English"],
    previewUrl: "https://demo-jouets.pages.dev/",
    planId: "boutique",
    categoryTier: 3,
    metaTitle: "توي ستور طرابلس (Toy Store) — متجر ألعاب وهدايا أطفال",
    metaTitleEn: "Toy Store Tripoli — Kids Toys, LEGO & Scooters in Libya",
    metaDescription:
      "متجر توي ستور طرابلس لألعاب وهدايا الأطفال في ليبيا — ليغو، باربي، سكوترات كهربائية وألعاب تعليمية مع فروع طرابلس والدفع عند الاستلام.",
    metaDescriptionEn:
      "Toy Store Tripoli kids & toys mega-store in Libya — LEGO, Barbie, electric scooters, bikes & educational games with Cash on Delivery across Tripoli.",
    imageAltAr: "واجهة متجر توي ستور طرابلس لألعاب وهدايا الأطفال وليغو والسكوترات في ليبيا",
    imageAltEn: "Toy Store Tripoli kids toys, LEGO and electric scooters online store in Libya",
  },
  {
    slug: "al-bay-family-restaurant",
    publishedAt: "2026-10-17",
    sector: "restaurant",
    sectorAr: "مطاعم وطبخ ليبية",
    sectorEn: "Restaurants & Libyan Cuisine",
    title: "مطعم العيلة — مطبخ طرابلس الأصيل",
    titleEn: "Al-Bay — Family Restaurant, Tripoli",
    description:
      "مطعم عائلي في قلب طرابلس — قائمة ليبية أصيلة (كسكس، بازين، مشاوي، رشتة، مبخبقة) بأسعار واضحة، سلة طلب، وقائمة رقمية للتصفح والمشاركة",
    descriptionEn:
      "Family restaurant in the heart of Tripoli — authentic Libyan menu (couscous, bazin, grills, rishta, mbakbaka) with clear prices, a basket and a shareable digital menu",
    image: "https://al-bay.pages.dev/assets/family-table.jpg",
    color: "#C2410C",
    features: ["قائمة ليبية أصيلة", "سلة طلب + واتساب", "قائمة رقمية للمشاركة", "هوية دافئة بلمسة عصرية"],
    featuresEn: ["Authentic Libyan menu", "Basket & WhatsApp", "Shareable digital menu", "Warm modern identity"],
    previewUrl: "https://al-bay.pages.dev/",
    planId: "vitrine-plus",
    categoryTier: 2,
  },
  {
    slug: "alssadaka-sanitary",
    publishedAt: "2026-10-17",
    sector: "sanitary",
    sectorAr: "أطقم صحية وسيراميك",
    sectorEn: "Sanitary & Ceramics",
    title: "الصداقة الراقية — مواد صحية وسيراميك في طرابلس",
    titleEn: "Assadaka Alraqia — Sanitary & Ceramics, Tripoli",
    description:
      "موقع شركة الصداقة الراقية في طرابلس — كتالوج 35 صنفاً في 8 أقسام (أدوات صحية، سيراميك وبورسلان، خلاطات، دش، أثاث حمام)، زيارة افتراضية 360° للمعرض، وقائمة استفسار لكل صنف مع تأكيد الموديل والسعر عبر واتساب",
    descriptionEn:
      "Assadaka Alraqia in Tripoli — 35-item catalogue across 8 categories (sanitary ware, ceramic & porcelain, mixers, showers, bathroom furniture), a 360° virtual showroom tour and per-item WhatsApp enquiries for model, price and availability",
    image: "https://images.pexels.com/photos/11701114/pexels-photo-11701114.jpeg?auto=compress&cs=tinysrgb&fit=crop&w=1200&h=800",
    color: "#0F766E",
    features: ["كتالوج 35 صنفاً في 8 أقسام", "زيارة افتراضية 360° للمعرض", "استفسار واتساب لكل صنف", "عربي + إنجليزي"],
    featuresEn: ["35 items in 8 categories", "360° virtual showroom tour", "WhatsApp enquiry per item", "Arabic + English"],
    previewUrl: "https://sanitary-assadaka.onrender.com/",
    planId: "vitrine",
    categoryTier: 1,
  },
  {
    slug: "fashion-2",
    publishedAt: "2026-12-24",
    sector: "fashion",
    sectorAr: "أزياء وملابس فاخرة",
    sectorEn: "Fashion & Clothing",
    title: "أتيليه فيرا — أزياء فاخرة تُصنع على مهل",
    titleEn: "ATELIER VÉRA — Quiet Luxury Fashion, AW26",
    description:
      "متجر أزياء ثنائي اللغة (عربي/إنجليزي) لمجموعة خريف وشتاء 2026 — لوكبوك بثلاث فصول، كتالوج قطع بتفاصيل الأقمشة، حقيبة تسوق ودفع عند الاستلام في كل ليبيا، مجلة محتوى وثيم فاتح وداكن",
    descriptionEn:
      "Bilingual (AR/EN) fashion store for the Autumn/Winter 2026 collection — three-chapter lookbook, product catalog with fabric details, shopping bag with cash-on-delivery across Libya, editorial journal and light/dark themes",
    image: "/previews/fashion-2-visual.webp",
    color: "#7A4B32",
    features: [
      "لوكبوك موسمي بثلاث فصول",
      "سلة + دفع عند الاستلام",
      "عربي + إنجليزي، فاتح وداكن",
      "لوحة إدارة المنتجات والطلبات",
    ],
    featuresEn: [
      "Three-chapter seasonal lookbook",
      "Cart & cash on delivery",
      "Arabic + English, light & dark",
      "Products & orders admin",
    ],
    previewUrl: "https://atelier-vera.walidhamrit.workers.dev/",
    planId: "boutique",
    categoryTier: 3,
  },
  {
    slug: "boutique-vetements-orientales",
    publishedAt: "2026-12-24",
    sector: "fashion",
    sectorAr: "أزياء وملابس فاخرة",
    sectorEn: "Fashion & Clothing",
    title: "أولفا كرياسيون — أزياء شرقية فاخرة في طرابلس",
    titleEn: "Olfa Création — Luxury Oriental Fashion, Tripoli",
    description:
      "دار أزياء فاخرة في طرابلس (عبايات، قفاطين وقطع كوتور) — واجهة سينمائية بحركة Framer Motion، معرض البوتيك، سلة ومفضلة داخل المتصفح، وتجهيز الطلب عبر البريد مع مواعيد خاصة",
    descriptionEn:
      "Luxury fashion house in Tripoli (abayas, kaftans & couture pieces) — cinematic Framer Motion storefront, boutique gallery, in-browser cart & favourites, email order request and private appointments",
    image: "/previews/boutique-vetements-orientales-visual.jpg",
    color: "#B89A63",
    features: [
      "عبايات وقفاطين وقطع كوتور",
      "سلة ومفضلة داخل المتصفح",
      "طلب عبر البريد + مواعيد خاصة",
      "حركة سينمائية وتصميم فاخر",
    ],
    featuresEn: [
      "Abayas, kaftans & couture",
      "In-browser cart & favourites",
      "Email orders + private appointments",
      "Cinematic motion & luxury design",
    ],
    previewUrl: "https://boutiques-vetements-orientales.pages.dev/",
    planId: "vitrine-plus",
    categoryTier: 2,
  },
  {
    slug: "elara-maison-beaute",
    publishedAt: "2026-12-27",
    sector: "beauty",
    sectorAr: "عطور وتجميل فاخر",
    sectorEn: "Perfumes & Beauty",
    title: "إيلارا — دار الجمال الباريسية",
    titleEn: "Élara — Parisian Beauty House",
    description:
      "دار جمال باريسية منذ 1998 — متجر عطور ومكياج وعناية بثلاث لغات (فرنسي/إنجليزي/عربي): أحمر شفاه مخملي، خلاصة عطر غراس محدودة، سيروم الذهب وباليتات بألوان دقيقة، مع سلة ووضع فاتح وداكن",
    descriptionEn:
      "Parisian beauty house since 1998 — trilingual (FR/EN/AR) perfume, makeup & skincare boutique: velvet lipstick, limited Grasse extrait, colloidal-gold serum and finely shaded palettes, with cart and light/dark themes",
    // Visuel local : l'image distante du Pages ne doit jamais casser la
    // carte si le déploiement externe est absent ou momentanément down
    // (même patron que fashion-2 / ARGIMA). Le hero du projet, recadré.
    image: "/previews/elara-maison-beaute-visual.webp",
    color: "#8E1F24",
    features: ["عطور ومكياج وعناية فاخرة", "ثلاث لغات FR/EN/AR", "سلة + وضع فاتح وداكن", "قصص ومجلة الجمال"],
    featuresEn: ["Luxury perfume, makeup & care", "FR/EN/AR trilingual", "Cart + light/dark themes", "Beauty journal & rituals"],
    previewUrl: "https://goood-perfume-cosmetic.pages.dev/",
    planId: "boutique",
    categoryTier: 3,
    metaTitle: "إيلارا — دار الجمال الباريسية: عطور ومكياج وعناية فاخرة",
    metaTitleEn: "Élara Paris Beauty House — Luxury Perfumes & Cosmetics",
    metaDescription:
      "معاينة موقع إيلارا، دار جمال باريسية منذ 1998 بثلاث لغات — عطور غراس، مكياج وعناية فاخرة، سلة ووضع فاتح وداكن.",
    metaDescriptionEn:
      "Live Élara Parisian beauty house demo (FR/EN/AR) — Grasse perfumes, luxury makeup & skincare, cart and light/dark themes.",
    imageAltAr: "واجهة دار إيلارا للجمال الباريسية — عطور ومكياج وعناية فاخرة بثلاث لغات",
    imageAltEn: "Élara Parisian beauty house storefront — luxury perfumes, makeup and skincare in three languages",
  },
  {
    slug: "argima-maison-beaute",
    publishedAt: "2026-12-27",
    sector: "beauty",
    sectorAr: "عطور وتجميل فاخر",
    sectorEn: "Perfumes & Beauty",
    title: "أرجيما — دار مستحضرات التجميل الفاخرة",
    titleEn: "ARGIMA — Luxury Cosmetics House",
    description:
      "متجر مستحضرات تجميل فاخر ثنائي اللغة (عربي/إنجليزي) — مكياج وعناية بالبشرة وإكسسوارات: زيت جسم متلألئ، أحمر شفاه مخملي، رموش حريرية وباليت تحديد، مع سلة ومفضلة وعرض أسبوع بعدّاد تنازلي ومجلة جمال",
    descriptionEn:
      "Luxury cosmetics boutique in Arabic & English — makeup, skincare and accessories: shimmer body oil, velvet lipstick, silk lashes and sculpting palette, with bag & wishlist, a countdown deal of the week and a beauty journal",
    // Visuel local : les images ARGIMA sont inlinées dans le HTML single-file
    // du site déployé (aucune URL d'asset publique) — hero du projet recadré.
    image: "/previews/argima-maison-beaute-visual.webp",
    color: "#D14D68",
    features: ["مكياج وعناية بالبشرة وإكسسوارات", "عربي + إنجليزي", "سلة ومفضلة + عرض الأسبوع", "مجلة وآراء عميلات"],
    featuresEn: ["Makeup, skincare & accessories", "Arabic + English", "Bag, wishlist & weekly deal", "Journal & testimonials"],
    previewUrl: "https://top-top-perfume-design.pages.dev/",
    planId: "boutique",
    categoryTier: 3,
    metaTitle: "أرجيما — دار مستحضرات التجميل الفاخرة: مكياج وعناية",
    metaTitleEn: "ARGIMA Luxury Cosmetics — Makeup, Skincare & Beauty",
    metaDescription:
      "معاينة موقع أرجيما لمستحضرات التجميل الفاخرة بالعربية والإنجليزية — مكياج وعناية بالبشرة، سلة ومفضلة، عرض أسبوع ومجلة جمال.",
    metaDescriptionEn:
      "Live ARGIMA luxury cosmetics demo in Arabic & English — makeup, skincare and accessories with bag, wishlist, weekly deal and beauty journal.",
    imageAltAr: "واجهة دار أرجيما لمستحضرات التجميل الفاخرة — مكياج وعناية بالبشرة بالعربية والإنجليزية",
    imageAltEn: "ARGIMA luxury cosmetics storefront — makeup and skincare in Arabic and English",
  },
] as const;

export const sectors = [
  { id: "all", labelAr: "الكل", labelEn: "All" },
  { id: "medical", labelAr: "عيادات وصحة", labelEn: "Clinics & Health" },
  { id: "restaurant", labelAr: "مطاعم", labelEn: "Restaurants" },
  { id: "beauty", labelAr: "عطور وتجميل", labelEn: "Perfumes & Beauty" },
  { id: "fashion", labelAr: "أزياء وملابس", labelEn: "Fashion & Clothing" },
  { id: "furniture", labelAr: "مفروشات ومراتب", labelEn: "Furniture & Bedding" },
  { id: "toys", labelAr: "ألعاب أطفال", labelEn: "Kids & Toys" },
  { id: "appliances", labelAr: "أجهزة ومنزل", labelEn: "Home & Appliances" },
  { id: "electronics", labelAr: "هواتف ذكية وإلكترونيات", labelEn: "Smartphones & Electronics" },
  { id: "hardware", labelAr: "مواد بناء وعدد", labelEn: "Tools & Construction" },
  { id: "stationery", labelAr: "قرطاسية وتقنية", labelEn: "Stationery & Tech" },
  { id: "sanitary", labelAr: "أطقم صحية وصنابير", labelEn: "Sanitary & Brassware" },
  { id: "watches", labelAr: "ساعات ومجوهرات", labelEn: "Watches & Jewelry" },
] as const;

export const whyUs = [
  {
    icon: "zap",
    titleAr: "سرعة تذهل",
    titleEn: "Blazing Fast",
    descAr: "نموذج متجاوب يخصص بالمحتوى الذي تقدمه. موعد التسليم يؤكد قبل الطلب.",
    descEn: "A responsive model, personalized with your supplied content. Delivery is confirmed before ordering.",
  },
  {
    icon: "palette",
    titleAr: "تصميم نخبوي",
    titleEn: "Elite Design",
    descAr: "اختر نموذجاً من المعرض. كل التصاميم بنفس السعر الأساسي.",
    descEn: "Choose a model from our gallery. Every design has the same base price.",
  },
  {
    icon: "sliders",
    titleAr: "تخصيص المحتوى الأولي مشمول",
    titleEn: "Initial Personalization Included",
    descAr: "ندمج شعارك ونصوصك وصورك وبياناتك المقدمة قبل التسليم الأول.",
    descEn: "Your supplied logo, text, images and contact details are integrated before initial delivery.",
  },
  {
    icon: "search",
    titleAr: "ظهور في جوجل",
    titleEn: "Google Ready",
    descAr: "الأسس التقنية الموجودة في النموذج مشمولة. لا نضمن الفهرسة أو ترتيباً محدداً في البحث.",
    descEn: "Technical foundations included in the model. Search indexing and rankings are not guaranteed.",
  },
  {
    icon: "headset",
    titleAr: "دعم حقيقي",
    titleEn: "Real Support",
    descAr: "تواصل مباشر عبر واتساب. التعديلات اللاحقة والصيانة خدمات منفصلة بنطاق متفق عليه.",
    descEn: "Contact us on WhatsApp. Later changes and maintenance are separate services with an agreed scope.",
  },
] as const;

export const processSteps = [
  {
    num: "01",
    titleAr: "جلسة الاكتشاف",
    titleEn: "Discovery Call",
    descAr: "30 دقيقة نفهم نشاطك، جمهورك، وأهدافك. نخرج بخارطة طريق واضحة.",
    descEn: "30 min to understand your business, audience & goals. Clear roadmap out.",
    durationAr: "حسب النطاق",
    durationEn: "By agreed scope",
  },
  {
    num: "02",
    titleAr: "اختيار النموذج",
    titleEn: "Choose Your Model",
    descAr: "اختر نموذجك وأرسل الشعار والنصوص والصور وبيانات التواصل.",
    descEn: "Choose your model and send your logo, text, images and contact details.",
    durationAr: "حسب النطاق",
    durationEn: "By agreed scope",
  },
  {
    num: "03",
    titleAr: "التطوير السريع",
    titleEn: "Rapid Build",
    descAr: "نحوّل التصميم إلى موقع سريع، متجاوب، ومحسّن. تحديث يومي على واتساب.",
    descEn: "Design to fast, responsive, optimized site. Daily WhatsApp updates.",
    durationAr: "حسب النطاق",
    durationEn: "By agreed scope",
  },
  {
    num: "04",
    titleAr: "المراجعة الدقيقة",
    titleEn: "Refinement",
    descAr: "راجع تخصيص المحتوى الأولي المتفق عليه. تغيير الهيكل والصفحات الإضافية يحتاج عرضاً منفصلاً.",
    descEn: "Review the agreed initial content personalization. Structural changes and extra pages require a separate quote.",
    durationAr: "حسب النطاق",
    durationEn: "By agreed scope",
  },
  {
    num: "05",
    titleAr: "الإطلاق والتدريب",
    titleEn: "Launch & Train",
    descAr: "ننشر على vercel.app وفق أهلية وحدود Vercel. تدريب الإدارة يخص وحدات الإدارة المشتراة فقط.",
    descEn: "We deploy to vercel.app subject to Vercel eligibility and limits. Admin training applies only to purchased management modules.",
    durationAr: "حسب النطاق",
    durationEn: "By agreed scope",
  },
  {
    num: "06",
    titleAr: "التسليم والضمان",
    titleEn: "Handover & Warranty",
    descAr: "تستلم الموقع والكود والملفات المتفق عليها. وصول الإدارة مشمول فقط مع وحدات الإدارة المشتراة؛ الصيانة منفصلة.",
    descEn: "Receive the site, source code and agreed files. Admin access is included only with purchased management modules; maintenance is separate.",
    durationAr: "حسب النطاق",
    durationEn: "By agreed scope",
  },
] as const;

export const testimonials = [
  {
    name: "أحمد الطرابلسي",
    nameEn: "Ahmed Trabelsi",
    role: "صاحب مطعم السرايا",
    roleEn: "Owner, Saraya Restaurant",
    text: "طلبات الواتساب زادت 3 أضعاف في أول شهر. التصميم يجعل الزبون يثق فوراً. فريق نخبة محترف بمعنى الكلمة.",
    textEn: "WhatsApp orders tripled in first month. Design builds instant trust. Nokhba team is truly pro.",
    image: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=200&q=80&auto=format&fit=crop&crop=face",
    rating: 5,
    beforeAfter: { before: "صفحة فيسبوك فقط", after: "موقع + حجوزات + طلبات" },
    beforeAfterEn: { before: "Facebook only", after: "Site + bookings + orders" },
  },
  {
    name: "د. سارة المنصوري",
    nameEn: "Dr. Sara Mansouri",
    text: "عيادتي الآن تحجز مواعيد حتى وأنا نائمة. واجهة راقية وسهلة لكبار السن أيضاً. أنصح بهم بشدة.",
    textEn: "My clinic now books even while I sleep. Elegant & easy even for elderly. Highly recommend.",
    role: "عيادة النور للأسنان",
    roleEn: "Noor Dental Clinic",
    image: "https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=200&q=80&auto=format&fit=crop&crop=face",
    rating: 5,
    beforeAfter: { before: "حجوزات هاتفية", after: "حجز ذاتي 24/7" },
    beforeAfterEn: { before: "Phone bookings", after: "Self-booking 24/7" },
  },
  {
    name: "محمد الزنتاني",
    nameEn: "Mohamed Zentani",
    role: "دار العقار — طرابلس",
    roleEn: "Dar Real Estate — Tripoli",
    text: "كنت أدفع إعلانات كثيرة بلا فائدة. الآن العملاء يأتون من جوجل مباشرة. استثمار رجع أضعافه.",
    textEn: "I wasted on ads with no return. Now clients come from Google directly. Investment paid manifold.",
    image: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=200&q=80&auto=format&fit=crop&crop=face",
    rating: 5,
    beforeAfter: { before: "إعلانات مدفوعة", after: "ظهور طبيعي في جوجل" },
    beforeAfterEn: { before: "Paid ads", after: "Organic Google ranking" },
  },
] as const;

export const faqs = [
  { qAr: `ماذا يشمل سعر ${WEBSITE_BASE_PRICE_USD} دولاراً؟`, qEn: `What is included in the $${WEBSITE_BASE_PRICE_USD} base offer?`,
    aAr: "كود النموذج المختار، لغة واحدة، تصميم متجاوب، وتخصيص مجاني للمحتوى الذي تقدمه قبل التسليم الأول ضمن صفحات وأقسام النموذج. لا يشمل قاعدة بيانات أو لوحة إدارة. كل التصاميم بنفس السعر.",
    aEn: "Your chosen model’s source code, one language, responsive layout and free initial personalization with your supplied content within the model’s existing pages and sections. No database or admin panel. Every design has the same price." },
  { qAr: "كم يستغرق إنجاز موقعي؟", qEn: "How long to build my site?",
    aAr: "نؤكد الموعد قبل الطلب حسب النموذج والمحتوى المتوفر والوظائف الإضافية. لا توجد مدد مختلفة حسب فئة التصميم.",
    aEn: "We confirm the timeline before ordering, according to the model, content availability and extra functions. There are no design-based delivery tiers." },
  { qAr: "هل السعر يشمل الاستضافة والدومين؟", qEn: "Does price include hosting & domain?",
    aAr: "النشر على عنوان vercel.app مشمول وفق أهلية وحدود خطة Vercel المستخدمة، وليس ضمان استضافة مجانية مدى الحياة. الدومين المخصص غير مشمول. أي تكاليف خارجية أو متكررة توضّح قبل موافقتك.",
    aEn: "Deployment to a vercel.app address is included, subject to Vercel plan eligibility and limits, not a lifetime free-hosting guarantee. A custom domain is not included. Any external or recurring costs are disclosed before approval." },
  { qAr: "هل أستطيع تعديل المحتوى بنفسي؟", qEn: "Can I edit content myself?",
    aAr: `الموقع الأساسي ثابت ولا يضم إدارة. إدارة المحتوى خيار يبدأ من ${WEBSITE_CONTENT_FROM_USD} دولارات إضافية مع قاعدة البيانات ولوحة الإدارة اللازمة، ضمن نطاق محدد في عرض السعر. وحدات الحجز والمتجر تشمل إدارة وظائفها دون احتساب البنية الأساسية مرتين.`,
    aEn: `The base website is static with no admin panel. Content management starts at an extra $${WEBSITE_CONTENT_FROM_USD}, including the required database and admin panel, with scope defined in your quote. Booking and store modules include their own management tools, without charging for the foundation twice.` },
  { qAr: "كيف أضيف لغة أو حجوزات أو متجراً؟", qEn: "How do I add languages, bookings or a store?",
    aAr: `اللغة الإضافية ${WEBSITE_LANGUAGE_PRICE_USD} دولارات لكل لغة، والترجمة يقدمها العميل. الحجوزات والمتجر والدفع الإلكتروني بعرض سعر مكتوب. الوظائف الظاهرة في المعاينة غير مفعّلة في العرض الثابت. زر واتساب يعني معالجة الطلبات يدوياً.`,
    aEn: `Each additional language costs $${WEBSITE_LANGUAGE_PRICE_USD} with client-supplied translation. Booking, store and online payment modules require a written quote. Functions shown in previews are not activated in the static offer. A WhatsApp button means requests are handled manually.` },
  { qAr: "ماذا عن الدفع؟ تقسيط؟", qEn: "Payment? Installments?",
    aAr: `الدفع المباشر يخص الموقع الأساسي بسعر ${WEBSITE_BASE_PRICE_USD} دولاراً، دفعة واحدة أو حسب خيارات التقسيط المتاحة. اللغات والوظائف الإضافية تؤكد قبل فوترتها منفصلة. سعر الدولار يساوي نفس المبلغ بـ USDT عند الدفع بالكريبتو.`,
    aEn: `Direct checkout covers the $${WEBSITE_BASE_PRICE_USD} base website, paid in full or using the available installment options. Extra languages and modules are confirmed before separate billing. USD prices are payable at the same amount in USDT at crypto checkout.` },
  { qAr: "ماذا لو لم يعجبني التصميم؟", qEn: "What if I don't like design?",
    aAr: "اختر النموذج من المعرض قبل الطلب. التخصيص المجاني يخص محتواك ضمن هيكل النموذج. تغيير الهيكل أو إضافة صفحات أو تعديلات بعد التسليم يحتاج اتفاقاً منفصلاً.",
    aEn: "Choose your model in the gallery before ordering. Free personalization covers your content within the model’s structure. Structural changes, new pages and post-delivery changes require a separate agreement." },
  { qAr: "هل الموقع يظهر في جوجل؟", qEn: "Will site show on Google?",
    aAr: "يتضمن النموذج أسسه التقنية، لكن الفهرسة والترتيب يقررهما محرك البحث ولا نضمن مركزاً محدداً. تحسين المحتوى وSEO المخصص خدمات منفصلة.",
    aEn: "The model includes its technical foundations, but indexing and ranking are determined by search engines. No position is guaranteed. Dedicated content and SEO work are separate services." },
  { qAr: "ماذا بعد التسليم؟ صيانة؟", qEn: "After delivery? Maintenance?",
    aAr: "التعديلات اللاحقة والصيانة خدمات اختيارية منفصلة. تصحيح عيب يخالف النطاق المتفق عليه يختلف عن طلب تغيير جديد. تكاليف الأدوات الخارجية توضح قبل الموافقة.",
    aEn: "Later changes and maintenance are separate optional services. Fixing a defect against the agreed scope is different from a new change request. External tool costs are disclosed before approval." },
] as const;

/* ---------- Sections éditables de la page d'accueil ---------- */

/** Textes par défaut du Hero (modifiables dans /admin → Contenu → Accueil). */
export const heroContent: HeroContent = {
  badgeAr: "✦ وكالة مواقع فاخرة — عملاء من كل العالم",
  badgeEn: "✦ Premium Web Agency — Clients Worldwide",
  title1Ar: "موقعك الاحترافي",
  title1En: "Your pro website",
  title2Ar: "جاهز في أيام",
  title2En: "ready in days",
  title3Ar: "وليس شهور",
  title3En: "not months",
  subtitleAr:
    `موقعك الثابت المخصص من ${WEBSITE_BASE_PRICE_USD} دولاراً: الكود، لغة واحدة، ونشر vercel.app وفق أهلية Vercel. أضف وظائف الإدارة حسب حاجتك.`,
  subtitleEn:
    `Your personalized static website from $${WEBSITE_BASE_PRICE_USD}: source code, one language and vercel.app deployment subject to Vercel eligibility. Add management functions as needed.`,
  ctaPrimaryAr: "اطلب عرض سعر مجاني",
  ctaPrimaryEn: "Get free quote",
  ctaSecondaryAr: "شاهد المعارض الحية",
  ctaSecondaryEn: "View live demos",
  // A11 : formulations sans chiffre non vérifiable (voir config.stats).
  trustedAr: "مواقع حقيقية منشورة في معرض أعمالنا",
  trustedEn: "Real websites published in our portfolio",
  ratingAr: "شهادات عملاء منشورة في الموقع",
  ratingEn: "Client testimonials published on this site",
  chipsAr: [`✓ كل التصاميم من ${WEBSITE_BASE_PRICE_USD} $`, "✓ تخصيص أولي مشمول", "✓ لغة واحدة"],
  chipsEn: [`✓ Every design from $${WEBSITE_BASE_PRICE_USD}`, "✓ Initial personalization included", "✓ One language"],
};

/** Bandeau défilant « services / points forts » (modifiable dans l'admin). */
export const servicesRibbonContent: RibbonContent = {
  taglineAr: "كل ما يحتاجه نشاطك لينمو",
  taglineEn: "Everything your business needs to grow",
  items: [
    { ar: "تصميم مواقع حسب الطلب", en: "Bespoke web design" },
    { ar: "متاجر إلكترونية", en: "E-commerce" },
    { ar: "تصميم متجاوب", en: "Mobile-first design" },
    { ar: "تحسين محركات البحث", en: "Search engine optimization" },
    { ar: "عربي + إنجليزي", en: "Arabic + English" },
    { ar: "طلبات عبر واتساب", en: "WhatsApp ordering" },
    { ar: "سرعة وأداء", en: "Speed & performance" },
    { ar: "دعم وتدريب", en: "Support & training" },
  ],
};

/** Cartes « Pourquoi nous ? ». */
export const defaultWhyUs: WhyUsItem[] = whyUs.map((item) => ({ ...item }));

/** Étapes du processus. */
export const defaultProcess: ProcessStep[] = processSteps.map((step) => ({ ...step }));

/** Titres / sous-titres par défaut des sections du site. */
export const defaultSectionHeadings: SectionHeadings = {
  why: {
    titleAr: "لماذا نخبة؟",
    titleEn: "Why Nokhba?",
    subtitleAr: "لسنا مجرد مصممين — نحن شريك نموك الرقمي",
    subtitleEn: "Not just designers — your digital growth partner",
  },
  demos: {
    titleAr: "معارض تنطق بالفخامة",
    titleEn: "Showcases that speak luxury",
    subtitleAr:
      "تصفّح مواقع عملائنا الحقيقية مباشرةً أو افتحها بملء الشاشة مع إمكانية التبديل بين عرض الحاسوب والهاتف",
    subtitleEn:
      "Browse our real client websites live or open them in fullscreen with Desktop and Mobile view options",
  },
  identityCustomizer: {
    titleAr: "جرّب قوة التخصيص",
    titleEn: "Feel the customization",
    subtitleAr:
      "غيّر الألوان والخطوط وشاهد الموقع يتشكل أمامك مباشرةً — هذه هي المرونة التي ستحصل عليها",
    subtitleEn:
      "Change colors & fonts live and watch the site take shape — this is the flexibility you'll get",
  },
  identityThemes: {
    titleAr: "ثيمات جاهزة… اختر هوية موقعك",
    titleEn: "Ready-made themes… pick your identity",
    subtitleAr:
      "6 ثيمات — أكثر لوحات الألوان تقديراً في مجال الوكالات ومواقع الشركات، مرتبة حسب الطلب. كل ثيم يعمل بنسخة فاتحة وأخرى داكنة، والتبديل بينهما يتم بزر مستقل تماماً عن اختيار الثيم.",
    subtitleEn:
      "6 themes — the most appreciated palettes in the agency & corporate web field, ranked by demand. Each one runs in a light and a dark version, switched by a button of its own.",
  },
  process: {
    titleAr: "من الفكرة إلى الإطلاق",
    titleEn: "From idea to launch",
    subtitleAr: "6 خطوات واضحة — تعرف أين نحن كل يوم",
    subtitleEn: "6 clear steps — you know where we are every day",
    noteAr: "المدة تؤكد حسب نطاق الطلب",
    noteEn: "Timeline confirmed according to scope",
  },
  pricing: {
    titleAr: "استثمار يعود أضعافاً",
    titleEn: "Investment that pays back",
    subtitleAr: "أسعار واضحة بالدولار، بلا مفاجآت — وكل دولار محسوب ليجلب عملاء",
    subtitleEn: "One base price for every design; add functions as needed",
    noteAr: "سعر أساسي مرة واحدة؛ وفق أهلية وحدود خطة Vercel",
    noteEn: "One-time base price; Vercel plan eligibility and limits apply",
  },
  flexPay: {
    titleAr: "ادفع ما تشاء — 1 دولار أو أكثر",
    titleEn: "Pay what you want — $1 or more",
    subtitleAr:
      "حدّد المبلغ بنفسك — مفتوح من 1 دولار. مفيد خصوصاً عندما تفرض منصات العملات الرقمية حدوداً دنيا على المبلغ.",
    subtitleEn:
      "Set your own amount — open from $1 up. Especially handy when crypto platforms enforce minimum payment limits.",
  },
  services: {
    titleAr: "خدماتنا المفتوحة — اختر ما تحتاجه فقط",
    titleEn: "Open-serve services — pick only what you need",
    subtitleAr:
      "مهام صغيرة بأسعار واضحة — إعادة تصميم موقع قديم، إضافة قسم، بناء شرائح وعروض تقديمية، تصميم وهوية والمزيد.",
    subtitleEn:
      "Small tasks, clear prices — restyle an old site, add a section, build slides & decks, branding & design and more.",
  },
  testimonials: {
    titleAr: "قصص نجاح عملائنا",
    titleEn: "Client success stories",
    subtitleAr: "قبل وبعد — كيف غيّر الموقع أعمالهم",
    subtitleEn: "Before & after — how the site transformed them",
  },
  faq: {
    titleAr: "أسئلة تهمك",
    titleEn: "Good to know",
    subtitleAr: "كل ما تريد معرفته قبل أن نبدأ",
    subtitleEn: "Everything before we start",
  },
  cta: {
    titleAr: "جاهز لتنطلق؟",
    titleEn: "Ready to launch?",
    subtitleAr: "احجز استشارتك المجانية — نرد خلال أوقات العمل",
    subtitleEn: "Book your free consult — replies during opening hours",
    noteAr: "✓ رد في أوقات العمل  ✓ بدون التزام  ✓ استشارة مجانية",
    noteEn: "✓ Replies during opening hours  ✓ No commitment  ✓ Free consult",
  },
};

/** Ordre et état par défaut des sections de la page d'accueil. */
export const defaultHomeLayout: HomeLayoutConfig = {
  entries: BUILTIN_SECTION_IDS.map((builtinId) => ({
    key: builtinId,
    kind: "builtin" as const,
    builtinId,
    enabled: true,
  })),
  customSections: [],
};

/**
 * Photos des bannières et cartes de sections actuellement visibles sur le site.
 * Chaque visuel est remplaçable depuis /admin/media, sans redéploiement.
 */
export const defaultVisuals: SiteVisuals = {
  homeHero: {
    src: "/visuals/futuristic-gaming-hero.webp",
    altAr: "مشهد توضيحي واقعي لمحطة حاسوب وألعاب مستقبلية بإضاءة زرقاء وبنفسجية",
    altEn: "Photorealistic illustration of a futuristic computing and gaming workstation with blue and violet lighting",
  },
  webBanner: {
    src: "/previews/al-manhaj-company-desktop.webp",
    altAr: "نموذج تصميم موقع إلكتروني من إنجاز نخبة",
    altEn: "Website design example created by Nokhba",
  },
  storeBanner: {
    src: "/visuals/futuristic-gaming-hero.webp",
    altAr: "مشهد حاسوب وألعاب مستقبلي بإضاءة زرقاء وبنفسجية",
    altEn: "Futuristic computing and gaming illustration with blue and violet lighting",
  },
  gatewayWebsites: {
    src: "/previews/al-manhaj-company-desktop.webp",
    altAr: "معاينة موقع ومتجر إلكتروني احترافي",
    altEn: "Professional website and online store preview",
  },
  gatewayGiftCards: {
    src: "/digital-products/steam-wallet.jpg",
    altAr: "بطاقات هدايا ومفاتيح رقمية",
    altEn: "Gift cards and digital keys",
  },
  gatewayTopUps: {
    src: "/visuals/digital-universe.webp",
    altAr: "عالم الألعاب وشحن الرصيد الرقمي",
    altEn: "Gaming and digital top-up universe",
  },
};

/** Page « Nos applications » (en cours de préparation / prochainement). */
export const defaultAppsPage: ShowcasePageConfig = {
  statusBadgeAr: "قيد التحضير • قريباً",
  statusBadgeEn: "In Preparation • Coming Soon",
  titleAr: "تطبيقاتنا الذكية",
  titleEn: "Our Smart Applications",
  highlightAr: "قيد التحضير للإطلاق القريب",
  highlightEn: "Currently in final preparation",
  subtitleAr:
    "نطوّر الجيل القادم من تطبيقات الجوال والويب للشركات والعيادات والمتاجر حول العالم — تجربة سريعة، إشعارات فورية، وربط مباشر بواتساب ونظام الإدارة.",
  subtitleEn:
    "We are crafting our flagship line of iOS, Android & Web applications for clinics, stores and restaurants worldwide — fast native feel, instant alerts and seamless WhatsApp sync.",
  bannerNoteAr:
    "هذه التطبيقات قيد التحضير حالياً — سجّل اهتمامك لتكون أول من يجرّب النسخة التجريبية أو اطلب تطبيقاً مخصّصاً لهويتك.",
  bannerNoteEn:
    "These applications are currently in preparation — join the priority list for early access or request your custom branded app today.",
  ctaLabelAr: "أعلمني فور الإطلاق",
  ctaLabelEn: "Notify me at launch",
  items: [
    {
      id: "app-clinic-mobile",
      slug: "nukhba-clinic-app",
      status: "in_preparation",
      badgeAr: "قيد التحضير",
      badgeEn: "In Preparation",
      categoryAr: "صحة وعيادات",
      categoryEn: "Clinics & Health",
      titleAr: "نخبة كلينك — تطبيق حجز المواعيد والعيادات",
      titleEn: "Nokhba Clinic — Patient & Booking App",
      descriptionAr:
        "تطبيق جوال للعيادات والمراكز الطبية يتيح للمرضى حجز المواعيد في ثوانٍ، استلام تذكيرات تلقائية عبر الإشعارات وواتساب، ومتابعة الوصفات والزيارات.",
      descriptionEn:
        "Mobile app for clinics & medical centers letting patients book appointments in seconds, receive automatic push & WhatsApp reminders, and access visit history.",
      image:
        "https://images.unsplash.com/photo-1576091160550-2173dba999ef?auto=format&fit=crop&w=1200&q=80",
      color: "#059669",
      platforms: ["iOS", "Android", "Web App"],
      featuresAr: [
        "حجز مواعيد ذكي حسب الطبيب والتخصص",
        "تذكيرات فورية لتقليل الغياب",
        "ملف متابعة رقمي لكل مريض",
        "عربي + إنجليزي بواجهة مريحة",
      ],
      featuresEn: [
        "Smart slot booking by doctor & specialty",
        "Instant reminders cutting no-shows",
        "Digital follow-up file per patient",
        "Bilingual Arabic & English UI",
      ],
      progress: 85,
      priceHintUsd: null,
      demoUrl: "",
    },
    {
      id: "app-commerce-go",
      slug: "nukhba-shop-app",
      status: "in_preparation",
      badgeAr: "قيد التحضير",
      badgeEn: "In Preparation",
      categoryAr: "تجارة إلكترونية",
      categoryEn: "E-Commerce",
      titleAr: "نخبة شوب — تطبيق المتجر والتوصيل السريع",
      titleEn: "Nokhba Shop — Native Store & Delivery App",
      descriptionAr:
        "تطبيق متجر إلكتروني بهويتك الخاصة على App Store وGoogle Play: تصفح فائق السرعة، إشعارات عروض وتخفيضات، دفع عند الاستلام وتتبع حالة المندوب مباشرة.",
      descriptionEn:
        "Branded mobile store for iOS & Android with instant browsing, push flash-sale notifications, cash-on-delivery checkout and live courier status tracking.",
      image:
        "https://images.unsplash.com/photo-1512941937669-90a1b58e7e9c?auto=format&fit=crop&w=1200&q=80",
      color: "#C6A664",
      platforms: ["iOS", "Android"],
      featuresAr: [
        "إشعارات عروض تزيد تكرار الشراء",
        "سلة سريعة ودفع عند الاستلام",
        "تتبع الطلب خطوة بخطوة",
        "مزامنة كاملة مع موقع المتجر",
      ],
      featuresEn: [
        "Push promos boosting repeat orders",
        "1-minute cart & Cash on Delivery",
        "Step-by-step order tracking",
        "Real-time sync with web store",
      ],
      progress: 80,
      priceHintUsd: null,
      demoUrl: "",
    },
    {
      id: "app-food-qr",
      slug: "nukhba-food-order",
      status: "coming_soon",
      badgeAr: "قريباً",
      badgeEn: "Coming Soon",
      categoryAr: "مطاعم ومقاهي",
      categoryEn: "Restaurants & Cafés",
      titleAr: "نخبة فود — تطبيق الطلب والمنيو التفاعلي",
      titleEn: "Nokhba Food — Ordering, Loyalty & QR App",
      descriptionAr:
        "منظومة طلب متكاملة للمطاعم والمقاهي تجمع تطبيق العميل للطلب والتوصيل، قائمة الطاولة عبر QR، وبرنامج نقاط الولاء لعملائك الدائمين.",
      descriptionEn:
        "All-in-one restaurant ordering app uniting delivery & pickup orders, QR table menu ordering, kitchen ticket screen and customer loyalty points.",
      image:
        "https://images.unsplash.com/photo-1555396273-367ea4eb4db5?auto=format&fit=crop&w=1200&q=80",
      color: "#DC2626",
      platforms: ["iOS", "Android", "QR Web"],
      featuresAr: [
        "طلب توصيل أو استلام بدون عمولة وسيط",
        "تخصيص الإضافات والوجبات بسهولة",
        "نقاط ولاء وكوبونات خصم",
        "شاشة استقبال فورية للمطبخ",
      ],
      featuresEn: [
        "Zero-commission delivery & pickup",
        "Easy meal & topping customization",
        "Built-in loyalty points & coupons",
        "Live kitchen order display",
      ],
      progress: 65,
      priceHintUsd: null,
      demoUrl: "",
    },
    {
      id: "app-business-pilot",
      slug: "nukhba-pilot-app",
      status: "coming_soon",
      badgeAr: "قريباً",
      badgeEn: "Coming Soon",
      categoryAr: "إدارة الأعمال",
      categoryEn: "Business Control",
      titleAr: "نخبة بايلوت — لوحة قيادة مشروعك في جيبك",
      titleEn: "Nokhba Pilot — Owner Dashboard in Your Pocket",
      descriptionAr:
        "تطبيق مخصّص لأصحاب المشاريع لمتابعة مبيعات اليوم، الطلبات الجديدة، تنبيهات المخزون ورسائل العملاء لحظة بلحظة من الهاتف أينما كنت.",
      descriptionEn:
        "Executive mobile companion giving business owners real-time daily sales, incoming web orders, low-stock alerts and one-tap WhatsApp replies anywhere.",
      image:
        "https://images.unsplash.com/photo-1551288049-bebda4e38f71?auto=format&fit=crop&w=1200&q=80",
      color: "#0EA5E9",
      platforms: ["iOS", "Android", "Web"],
      featuresAr: [
        "ملخص مبيعات وطلبات لحظي",
        "تنبيه فوري لكل طلب أو حجز جديد",
        "تقارير يومية وأسبوعية مبسّطة",
        "صلاحيات متعددة لفريق العمل",
      ],
      featuresEn: [
        "Live daily revenue & order pulse",
        "Instant alert on every new lead/order",
        "Clean daily & weekly summaries",
        "Role-based team access",
      ],
      progress: 55,
      priceHintUsd: null,
      demoUrl: "",
    },
  ],
};

/** Page « Nos produits numériques & logiciels » (prochainement). */
export const defaultProductsPage: ShowcasePageConfig = {
  statusBadgeAr: "قريباً • منتجات وبرامج نخبة",
  statusBadgeEn: "Coming Soon • Nokhba Software Suite",
  titleAr: "منتجاتنا الرقمية وبرامجنا",
  titleEn: "Digital Products & Software",
  highlightAr: "قريباً للشركات والروّاد",
  highlightEn: "Coming soon for modern businesses",
  subtitleAr:
    "حزمة متكاملة من البرامج السحابية والأنظمة الإدارية والمنتجات الرقمية الجاهزة — مصممة لبيئات العمل حول العالم بواجهة عربية وإنجليزية فائقة السلاسة.",
  subtitleEn:
    "A curated suite of cloud software, POS & ERP systems, and ready-to-launch digital assets tailored for businesses worldwide.",
  bannerNoteAr:
    "جميع البرامج والمنتجات الرقمية أدناه تُطرح قريباً — احجز نسختك المبكرة بسعر الإطلاق التفضيلي.",
  bannerNoteEn:
    "All digital products & software packages below are launching soon — reserve early-bird access via WhatsApp.",
  ctaLabelAr: "احجز نسختك عند الإطلاق",
  ctaLabelEn: "Reserve launch access",
  items: [
    {
      id: "prod-cloud-pos",
      slug: "nukhba-cloud-pos",
      status: "coming_soon",
      badgeAr: "قريباً",
      badgeEn: "Coming Soon",
      categoryAr: "نقاط بيع ومخزون",
      categoryEn: "POS & Inventory",
      titleAr: "نخبة POS السحابي — نظام المبيعات والمخزون والفوترة",
      titleEn: "Nokhba Cloud POS — Billing, Barcode & Multi-Store Stock",
      descriptionAr:
        "برنامج كاشير ومخازن سريع يعمل على الحاسوب والتابلت مع دعم قارئ الباركود، تعدد العملات ($ / USDT)، جرد الفروع، وتقارير الأرباح اليومية بضغطة زر.",
      descriptionEn:
        "Fast desktop & tablet POS software supporting barcode scanners, USD & USDT pricing, multi-branch stock transfers and instant daily profit reports.",
      image:
        "https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?auto=format&fit=crop&w=1200&q=80",
      color: "#C6A664",
      platforms: ["Windows / Mac", "Web Cloud", "Tablet"],
      featuresAr: [
        "فواتير سريعة ودعم قارئ الباركود",
        "إدارة مخزون وتنبيهات النفاد",
        "حسابات بالدولار وUSDT",
        "يعمل أونلاين وبدون انقطاع",
      ],
      featuresEn: [
        "Instant invoicing & barcode scanning",
        "Multi-warehouse stock & low-stock alerts",
        "USD & USDT accounting",
        "Offline-resilient cloud sync",
      ],
      progress: 80,
      priceHintUsd: null,
      demoUrl: "",
    },
    {
      id: "prod-whatsapp-crm",
      slug: "nukhba-whatsapp-crm",
      status: "coming_soon",
      badgeAr: "قريباً",
      badgeEn: "Coming Soon",
      categoryAr: "إدارة عملاء CRM",
      categoryEn: "CRM & Automation",
      titleAr: "نخبة CRM — نظام إدارة العملاء ومبيعات واتساب",
      titleEn: "Nokhba CRM — Lead Pipeline & WhatsApp Sales Desk",
      descriptionAr:
        "نظّم كل رسائل العملاء وعروض الأسعار في لوحة واحدة: تصنيف تلقائي للعملاء المحتملين، قوالب ردود جاهزة، تذكير بالمتابعة، وقياس أداء المبيعات.",
      descriptionEn:
        "Centralize every prospect, quote and follow-up in one clean workspace with smart status pipelines, quick reply templates and conversion analytics.",
      image:
        "https://images.unsplash.com/photo-1460925895917-afdab827c52f?auto=format&fit=crop&w=1200&q=80",
      color: "#0F766E",
      platforms: ["Web SaaS", "Mobile Web", "API"],
      featuresAr: [
        "مسار مبيعات مرئي من أول رسالة حتى الإغلاق",
        "عروض أسعار PDF احترافية في دقيقة",
        "تذكيرات متابعة تلقائية للفريق",
        "تصدير تقارير وبيانات Excel / CSV",
      ],
      featuresEn: [
        "Visual Kanban pipeline from lead to deal",
        "1-minute branded PDF quotes",
        "Automated team follow-up reminders",
        "One-click CSV / Excel exports",
      ],
      progress: 75,
      priceHintUsd: null,
      demoUrl: "",
    },
    {
      id: "prod-medsuite-erp",
      slug: "nukhba-medsuite",
      status: "in_preparation",
      badgeAr: "قيد التحضير",
      badgeEn: "In Preparation",
      categoryAr: "برامج طبية وإدارية",
      categoryEn: "Medical & Clinic Software",
      titleAr: "نخبة ميد سويت — برنامج إدارة العيادات والمصحات",
      titleEn: "Nokhba MedSuite — Complete Clinic & Polyclinic Software",
      descriptionAr:
        "برنامج متكامل لإدارة الاستقبال، طابور الانتظار، السجلات الطبية، الوصفات المطبوعة، وحسابات الأطباء والخزينة اليومية بخصوصية وأمان عالٍ.",
      descriptionEn:
        "Comprehensive clinic management software covering reception queue, electronic patient records, printed prescriptions and doctor revenue split.",
      image:
        "https://images.unsplash.com/photo-1516549655169-df83a0774514?auto=format&fit=crop&w=1200&q=80",
      color: "#2563EB",
      platforms: ["Desktop", "Local Network", "Cloud"],
      featuresAr: [
        "إدارة استقبال وطابور انتظار ذكي",
        "أرشيف إلكتروني آمن لملفات المرضى",
        "طباعة وصفات وتقارير بهوية العيادة",
        "حساب نسب الأطباء والخزينة تلقائياً",
      ],
      featuresEn: [
        "Smart reception & waiting-room queue",
        "Secure searchable patient records",
        "Branded prescription & report printing",
        "Automated doctor payout & cashbox",
      ],
      progress: 70,
      priceHintUsd: null,
      demoUrl: "",
    },
    {
      id: "prod-launch-kits",
      slug: "nukhba-digital-kits",
      status: "coming_soon",
      badgeAr: "قريباً",
      badgeEn: "Coming Soon",
      categoryAr: "منتجات وقوالب رقمية",
      categoryEn: "Digital Kits & Templates",
      titleAr: "حزم نخبة الرقمية — قوالب أعمال وهوية جاهزة للانطلاق",
      titleEn: "Nokhba Digital Kits — Ready-to-Use Business & Brand Packs",
      descriptionAr:
        "منتجات رقمية فورية التحميل لأصحاب المشاريع: عروض تقديمية تفاعلية، قوائم أسعار رقمية، حزم محتوى سوشيال ميديا، وجداول إدارة مالية احترافية.",
      descriptionEn:
        "Instant-download digital packs for founders: interactive pitch decks, digital price menus, social brand kits and financial planning dashboards.",
      image:
        "https://images.unsplash.com/photo-1542744173-8e7e53415bb0?auto=format&fit=crop&w=1200&q=80",
      color: "#9333EA",
      platforms: ["Instant Download", "Figma / PDF / Web"],
      featuresAr: [
        "جاهزة للتعديل الفوري باسم مشروعك",
        "تصميم عربي وإنجليزي متقن",
        "تحديثات مجانية مدى الحياة",
        "شرح فيديو مبسّط خطوة بخطوة",
      ],
      featuresEn: [
        " Customize in minutes with your brand",
        "Crafted for Arabic & English layouts",
        "Lifetime free updates included",
        "Step-by-step video walkthrough",
      ],
      progress: 90,
      priceHintUsd: null,
      demoUrl: "",
    },
  ],
};

