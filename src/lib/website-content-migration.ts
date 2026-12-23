import { WEBSITE_BASE_PRICE_USD, WEBSITE_CONTENT_FROM_USD } from "@/lib/website-offer";

/** Exact legacy defaults only: preserve custom text, empty lists and historical orders.
 * Source: pre-offer catalogue at 4df66ec7. Read-time, no database writes.
 */
const LEGACY_TEXT: Readonly<Record<string, string>> = {
  "احجز استشارتك المجانية اليوم — نرد في أقل من ساعتين": "احجز استشارتك المجانية — نرد خلال أوقات العمل",
  "نحوّل فكرتك إلى موقع فاخر، سريع، ويبيع — مصمم على هويتك، محسّن لجوجل، وجاهز ليستقبل عملاءك من أول يوم.": `موقعك الثابت المخصص من ${WEBSITE_BASE_PRICE_USD} دولاراً: الكود، لغة واحدة، ونشر على استضافة سحابية احترافية وفق أهلية الخطة. أضف وظائف الإدارة حسب حاجتك.`,
  "We turn your idea into a luxurious, fast, selling machine — crafted on your brand, optimized for Google, ready from day one.": `Your personalized static website from $${WEBSITE_BASE_PRICE_USD}: source code, one language and deployment on professional cloud hosting, subject to plan eligibility. Add management functions as needed.`,
  "✓ تسليم 7 أيام": `✓ كل التصاميم من ${WEBSITE_BASE_PRICE_USD} $`,
  "✓ بدون دفعة كبيرة": "✓ تخصيص أولي مشمول",
  "✓ دعم واتساب": "✓ لغة واحدة",
  "✓ 7-day delivery": `✓ Every design from $${WEBSITE_BASE_PRICE_USD}`,
  "✓ No big upfront": "✓ Initial personalization included",
  "✓ WhatsApp support": "✓ One language",
  "موقعك جاهز في 7 أيام. نستخدم Next.js الأسرع في السوق — نقاط Lighthouse فوق 90 حتى على 3G.": "نموذج متجاوب يخصص بالمحتوى الذي تقدمه. موعد التسليم يؤكد قبل الطلب.",
  "Your site ready in 7 days. Built with Next.js — 90+ Lighthouse even on 3G.": "A responsive model, personalized with your supplied content. Delivery is confirmed before ordering.",
  "لسنا قوالب جاهزة. كل بيكسل مصمم على هويتك — فاخر، نظيف، ويترك أثراً.": "اختر نموذجاً من المعرض. كل التصاميم بنفس السعر الأساسي.",
  "No templates. Every pixel crafted on your brand — luxurious, clean, memorable.": "Choose a model from our gallery. Every design has the same base price.",
  "تخصيص كامل": "تخصيص المحتوى الأولي مشمول",
  "Fully Bespoke": "Initial Personalization Included",
  "ألوانك، خطوطك، أقسامك. غيّر كل شيء في دقائق — نحن نبرمج رؤيتك كما هي.": "ندمج شعارك ونصوصك وصورك وبياناتك المقدمة قبل التسليم الأول.",
  "Your colors, fonts, sections. Change everything in minutes — we code your vision.": "Your supplied logo, text, images and contact details are integrated before initial delivery.",
  "هيكلة SEO احترافية، خرائط، بيانات منظمة — عملاؤك يجدونك قبل منافسيك.": "الأسس التقنية الموجودة في النموذج مشمولة. لا نضمن الفهرسة أو ترتيباً محدداً في البحث.",
  "Pro SEO structure, maps, structured data — clients find you before competitors.": "Technical foundations included in the model. Search indexing and rankings are not guaranteed.",
  "واتساب مباشر، تدريب، وتحديثات. لسنا شركة تختفي بعد التسليم.": "تواصل مباشر عبر واتساب. التعديلات اللاحقة والصيانة خدمات منفصلة بنطاق متفق عليه.",
  "Direct WhatsApp, training & updates. We don’t disappear after delivery.": "Contact us on WhatsApp. Later changes and maintenance are separate services with an agreed scope.",
  "يوم واحد": "حسب النطاق",
  "1 day": "By agreed scope",
  "التصميم الحي": "اختيار النموذج",
  "Live Design": "Choose Your Model",
  "نصمم صفحتك الرئيسية أمامك — ترى وتعلّق فوراً. لا مفاجآت.": "اختر نموذجك وأرسل الشعار والنصوص والصور وبيانات التواصل.",
  "We design your homepage live — you see & comment instantly. No surprises.": "Choose your model and send your logo, text, images and contact details.",
  "2-3 أيام": "حسب النطاق",
  "2-3 days": "By agreed scope",
  "3-5 أيام": "حسب النطاق",
  "3-5 days": "By agreed scope",
  "جولتان من التعديلات مشمولة. نضبط حتى ترضى 100%.": "راجع تخصيص المحتوى الأولي المتفق عليه. تغيير الهيكل والصفحات الإضافية يحتاج عرضاً منفصلاً.",
  "Two revision rounds included. We tweak until 100% satisfied.": "Review the agreed initial content personalization. Structural changes and extra pages require a separate quote.",
  "1-2 أيام": "حسب النطاق",
  "1-2 days": "By agreed scope",
  "نرفع موقعك، نربط الدومين، وندرّبك على إدارة المحتوى بنفسك.": "ننشر على استضافة سحابية احترافية وفق أهلية وحدود خطة الاستضافة. تدريب الإدارة يخص وحدات الإدارة المشتراة فقط.",
  "We deploy, connect domain & train you to manage content yourself.": "We deploy on professional cloud hosting, subject to hosting-plan eligibility and limits. Admin training applies only to purchased management modules.",
  "رابط تسليم واحد يجمع موقعك ولوحة التحكم والكود وملفاتك، مع تدريب مسجّل. تعتمد الاستلام بنقرة، ويبدأ الضمان (30-90 يوماً حسب الباقة).": "تستلم الموقع والكود والملفات المتفق عليها. وصول الإدارة مشمول فقط مع وحدات الإدارة المشتراة؛ الصيانة منفصلة.",
  "One handover link with your site, admin panel, code and files, plus recorded training. Accept in one click and the warranty starts (30-90 days by plan).": "Receive the site, source code and agreed files. Admin access is included only with purchased management modules; maintenance is separate.",
  "إجمالي المدة: 7-14 يوم": "المدة تؤكد حسب نطاق الطلب",
  "Total: 7-14 days": "Timeline confirmed according to scope",
  "Clear pricing, no surprises — every dinar calculated to bring clients": "One base price for every design; add functions as needed",
  "دفع مرة واحدة + استضافة سنة مجاناً": "سعر أساسي مرة واحدة؛ وفق أهلية وحدود خطة الاستضافة",
  "One-time + 1 year hosting free": "One-time base price; hosting-plan eligibility and limits apply",
  "Book your free consult today — we reply within 2 hours": "Book your free consult — replies during opening hours",
  "✓ رد خلال ساعتين  ✓ بدون التزام  ✓ استشارة مجانية": "✓ رد في أوقات العمل  ✓ بدون التزام  ✓ استشارة مجانية",
  "✓ Reply in 2h  ✓ No commitment  ✓ Free consult": "✓ Replies during opening hours  ✓ No commitment  ✓ Free consult",
  "من 7 إلى 21 يوماً حسب الباقة. الواجهة البسيطة 7 أيام، المتجر حتى 21 يوماً. نلتزم بجدول واضح وترى التقدم يومياً على واتساب.": "نؤكد الموعد قبل الطلب حسب النموذج والمحتوى المتوفر والوظائف الإضافية. لا توجد مدد مختلفة حسب فئة التصميم.",
  "7 to 21 days by plan. Simple Vitrine 7 days, Shop up to 21. Clear timeline with daily WhatsApp updates.": "We confirm the timeline before ordering, according to the model, content availability and extra functions. There are no design-based delivery tiers.",
  "السعر يشمل سنة استضافة فائقة السرعة (Vercel) + ربط الدومين. الدومين نفسه (~12 $/سنة) تشتريه باسمك ونحن نربطه مجاناً.": "النشر على استضافة سحابية احترافية مشمول وفق أهلية وحدود خطة الاستضافة المستخدمة، وليس ضمان استضافة مجانية مدى الحياة. الدومين المخصص غير مشمول. أي تكاليف خارجية أو متكررة توضّح قبل موافقتك.",
  "Includes 1 year ultra-fast hosting (Vercel) + domain connect. Domain itself (~$12/year) you own, we connect free.": "Deployment on professional cloud hosting is included, subject to hosting-plan eligibility and limits, not a lifetime free-hosting guarantee. A custom domain is not included. Any external or recurring costs are disclosed before approval.",
  "نعم 100%. ندربك على لوحة سهلة لتغيير النصوص، الصور، الأسعار، وإضافة منتجات/مقالات بدون مبرمج.": `الموقع الأساسي ثابت ولا يضم إدارة. إدارة المحتوى خيار يبدأ من ${WEBSITE_CONTENT_FROM_USD} دولارات إضافية مع قاعدة البيانات ولوحة الإدارة اللازمة، ضمن نطاق محدد في عرض السعر. وحدات الحجز والمتجر تشمل إدارة وظائفها دون احتساب البنية الأساسية مرتين.`,
  "Yes 100%. We train you on easy dashboard to change texts, images, prices & add products/posts without dev.": `The base website is static with no admin panel. Content management starts at an extra $${WEBSITE_CONTENT_FROM_USD}, including the required database and admin panel, with scope defined in your quote. Booking and store modules include their own management tools, without charging for the foundation twice.`,
  "يمكنك أولاً حجز مكانك بعربون 1 $ (يُخصم من سعر المشروع). ثم تدفع الإجمالي بالدولار عبر العملات الرقمية — نفس المبلغ بـ USDT (1 دولار = 1 USDT) — دفعة واحدة أو على 2–3 أقساط عبر NOWPayments.": `الدفع المباشر يخص الموقع الأساسي بسعر ${WEBSITE_BASE_PRICE_USD} دولاراً، دفعة واحدة أو حسب خيارات التقسيط المتاحة. اللغات والوظائف الإضافية تؤكد قبل فوترتها منفصلة. سعر الدولار يساوي نفس المبلغ بـ USDT عند الدفع بالكريبتو.`,
  "You can first reserve your slot with a $1 deposit (deducted from the project price). Then pay the USD total in crypto — the same amount in USDT (1 USD = 1 USDT) — in one payment or 2–3 installments via NOWPayments.": `Direct checkout covers the $${WEBSITE_BASE_PRICE_USD} base website, paid in full or using the available installment options. Extra languages and modules are confirmed before separate billing. USD prices are payable at the same amount in USDT at crypto checkout.`,
  "نصمم أمامك مباشرة من اليوم الثاني — تعلّق وتعدّل فوراً. مع جولتين مراجعة مشمولة، الرضا مضمون.": "اختر النموذج من المعرض قبل الطلب. التخصيص المجاني يخص محتواك ضمن هيكل النموذج. تغيير الهيكل أو إضافة صفحات أو تعديلات بعد التسليم يحتاج اتفاقاً منفصلاً.",
  "We design live from day 2 — you comment instantly. With 2 revision rounds, satisfaction guaranteed.": "Choose your model in the gallery before ordering. Free personalization covers your content within the model’s structure. Structural changes, new pages and post-delivery changes require a separate agreement.",
  "نعم. نبني هيكلة SEO احترافية: عناوين، خرائط، بيانات منظمة، وسرعة 90+. موقعك جاهز ليتصدر نتائج سوقك أينما كنت.": "يتضمن النموذج أسسه التقنية، لكن الفهرسة والترتيب يقررهما محرك البحث ولا نضمن مركزاً محدداً. تحسين المحتوى وSEO المخصص خدمات منفصلة.",
  "Yes. Pro SEO structure: titles, sitemaps, structured data & 90+ speed. Ready to rank in your market, anywhere in the world.": "The model includes its technical foundations, but indexing and ranking are determined by search engines. No position is guaranteed. Dedicated content and SEO work are separate services.",
  "دعم مجاني 30-90 يوم حسب الباقة. بعدها صيانة اختيارية 19 $/شهر تشمل تحديثات، نسخ احتياطي، وحماية.": "التعديلات اللاحقة والصيانة خدمات اختيارية منفصلة. تصحيح عيب يخالف النطاق المتفق عليه يختلف عن طلب تغيير جديد. تكاليف الأدوات الخارجية توضح قبل الموافقة.",
  "Free 30-90 days support by plan. Then optional $19/mo for updates, backups & security.": "Later changes and maintenance are separate optional services. Fixing a defect against the agreed scope is different from a new change request. External tool costs are disclosed before approval.",
  // Hosting wording published until 23/12/2026 (named the former provider).
  "ننشر على vercel.app وفق أهلية وحدود Vercel. تدريب الإدارة يخص وحدات الإدارة المشتراة فقط.": "ننشر على استضافة سحابية احترافية وفق أهلية وحدود خطة الاستضافة. تدريب الإدارة يخص وحدات الإدارة المشتراة فقط.",
  "We deploy to vercel.app subject to Vercel eligibility and limits. Admin training applies only to purchased management modules.": "We deploy on professional cloud hosting, subject to hosting-plan eligibility and limits. Admin training applies only to purchased management modules.",
  "النشر على عنوان vercel.app مشمول وفق أهلية وحدود خطة Vercel المستخدمة، وليس ضمان استضافة مجانية مدى الحياة. الدومين المخصص غير مشمول. أي تكاليف خارجية أو متكررة توضّح قبل موافقتك.": "النشر على استضافة سحابية احترافية مشمول وفق أهلية وحدود خطة الاستضافة المستخدمة، وليس ضمان استضافة مجانية مدى الحياة. الدومين المخصص غير مشمول. أي تكاليف خارجية أو متكررة توضّح قبل موافقتك.",
  "Deployment to a vercel.app address is included, subject to Vercel plan eligibility and limits, not a lifetime free-hosting guarantee. A custom domain is not included. Any external or recurring costs are disclosed before approval.": "Deployment on professional cloud hosting is included, subject to hosting-plan eligibility and limits, not a lifetime free-hosting guarantee. A custom domain is not included. Any external or recurring costs are disclosed before approval.",
  "سعر أساسي مرة واحدة؛ وفق أهلية وحدود خطة Vercel": "سعر أساسي مرة واحدة؛ وفق أهلية وحدود خطة الاستضافة",
  "One-time base price; Vercel plan eligibility and limits apply": "One-time base price; hosting-plan eligibility and limits apply",
  [`موقعك الثابت المخصص من ${WEBSITE_BASE_PRICE_USD} دولاراً: الكود، لغة واحدة، ونشر vercel.app وفق أهلية Vercel. أضف وظائف الإدارة حسب حاجتك.`]: `موقعك الثابت المخصص من ${WEBSITE_BASE_PRICE_USD} دولاراً: الكود، لغة واحدة، ونشر على استضافة سحابية احترافية وفق أهلية الخطة. أضف وظائف الإدارة حسب حاجتك.`,
  [`Your personalized static website from $${WEBSITE_BASE_PRICE_USD}: source code, one language and vercel.app deployment subject to Vercel eligibility. Add management functions as needed.`]: `Your personalized static website from $${WEBSITE_BASE_PRICE_USD}: source code, one language and deployment on professional cloud hosting, subject to plan eligibility. Add management functions as needed.`
};

export function normalizeLegacyWebsiteContent<T>(value: T): T {
  if (typeof value === "string") return (Object.hasOwn(LEGACY_TEXT, value) ? LEGACY_TEXT[value] : value) as T;
  if (Array.isArray(value)) return value.map(item => normalizeLegacyWebsiteContent(item)) as T;
  if (value && typeof value === "object") return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, normalizeLegacyWebsiteContent(item)]),
  ) as T;
  return value;
}
