"use client";

import { useI18n } from "@/lib/i18n";
import { ProfessionalContact } from "@/components/professional-contact";
import { LegalLinks } from "@/components/legal-links";
import { WEBSITE_BASE_PRICE_USD } from "@/lib/website-offer";

interface Section {
  title: string;
  paragraphs?: string[];
  items?: string[];
}

const CONTENT: Record<"ar" | "en", { title: string; updated: string; intro: string; sections: Section[]; contactTitle: string; contactText: string }> = {
  ar: {
    title: "الشروط العامة للبيع والخدمة",
    updated: "آخر تحديث: 23/11/2026",
    intro:
      "تحدد هذه الشروط الأحكام التي تنظم العلاقة بين نخبة Nokhba Studio («نخبة») وكل عميل يطلب موقعاً إلكترونياً أو يشترك في إحدى باقاتنا عبر هذا الموقع.",
    sections: [
      {
        title: "1. الأسعار والدفع",
        items: [
          "الأسعار معروضة بالدولار الأمريكي (USD).",
          "يتم الدفع بالعملات الرقمية عبر بوابة NOWPayments، وتُحتسب المبالغ بالدولار وتُدفع بنفس القيمة بـ USDT (1 USD = 1 USDT) أو بعملات أخرى يدعمها البوابة.",
          "في متجر الأكواد فقط، يمكن اختيار بطاقة تعبئة Libyana أو Al Madar. إرسال رمز البطاقة لا يعني قبول الدفع: نتحقق منها يدوياً أولاً، ثم نقبلها أو نرفضها، ولا يتم تسليم الكود المطلوب إلا بعد القبول والتجهيز اليدوي.",
          "عند الدفع ببطاقة الهاتف، يظهر سعر تقديري بالدينار = إجمالي الطلب بـ USDT × سعر الدولار في السوق الموازي × 120%. تعرض الصفحة مصدر السعر ووقت تحديثه، وتوافق على الحساب قبل إرسال الرمز. نسبة 20% تعوّض نقص قيمة البطاقات عند إعادة بيعها؛ هذا ليس سعر صرف رسمياً ولا يعني قبول الدفع.",
          "يمكن الدفع أيضاً بتحويل يدوي بدون بوابة: Binance Pay أو OKX Pay أو Bybit Pay أو RedotPay (عبر المعرّف/UID) أو تحويل USDT مباشر (BEP20 / TRC20 / TON / Polygon / Solana) أو عبر Skrill أو Neteller أو Airtm أو D17 (بريد تونس / eDinar) أو Volet (AdvCash) أو WebMoney أو Kashy أو IZI Zitouna (TND). تحوّل المبلغ بنفسك إلى الحساب أو المحفظة المعروضة في صفحة الدفع، ثم تُدخل اسم صاحب الحساب وحساب/محفظة المُرسِل ومعرّف العملية (Order ID / TxHash). لا يعني إرسال هذه البيانات قبول الدفع: نتحقق يدوياً من وصول المبلغ، وقد يبقى الطلب معلّقاً حتى ذلك الحين. لا تُعد التحويل قبل أن نتواصل معك.",
          "في الدفع اليدوي، يُحتسب المبلغ المطلوب من إعدادات كل وسيلة: إجمالي الطلب بالدولار × سعر الصرف المعلن × نسبة الزيادة إن وُجدت (مثلاً الدولار = 5.40 دينار ليبي مع زيادة 8%). تعرض صفحة الدفع المبلغ النهائي بالعملة المطلوبة ومصدره، ويجب أن توافق عليه قبل الإرسال. أي تغيير في السعر من طرف الإدارة يُلزمك بالاطلاع على المبلغ الجديد قبل إعادة الإرسال.",
          "يُعتبر الطلب مؤكداً بعد استلام الدفعة المطلوبة (العربون أو أول دفعة للاشتراك) أو بعد قبول بطاقة الهاتف أو التحويل اليدوي من الإدارة.",
        ],
      },
      {
        title: "2. الحجز والعربون",
        items: [
          "الحجز يتطلب دفع عربون يُحتسب في فاتورة الرصيد بعد تأكيدنا. الدفع المباشر للسعر الكامل لا يخصمه تلقائياً؛ تواصل معنا بمرجع الحجز قبل دفع الباقي.",
          "لا يُسترد العربون بعد بدء العمل، إلا في حال تقصير ثابت من نخبة.",
        ],
      },
      {
        title: "3. الاشتراكات",
        items: [
          "الاشتراك الشهري يتجدد كل 30 يوماً، والاشتراك السنوي كل 365 يوماً.",
          "يصلك بالبريد الإلكتروني رابط الدفع لكل تجديد، ونرسل لك تذكيراً قبل ثلاثة أيام من موعده.",
          "فترة السماح بعد موعد الاستحقاق لا تتجاوز 5 أيام، وفق قواعد بوابة الدفع. بعد انتهائها يُعلَّق الاشتراك، ويمكنك الاشتراك من جديد في أي وقت.",
          "يمكنك إلغاء اشتراكك في أي وقت من صفحة متابعة الاشتراك. يبقى الوصول مفتوحاً حتى نهاية الفترة المدفوعة، دون استرداد للفترة الجارية.",
        ],
      },
      {
        title: "4. النطاق والاستضافة",
        paragraphs: [
          `العرض الأساسي بسعر ${WEBSITE_BASE_PRICE_USD} دولاراً يشمل كوداً ثابتاً ولغة واحدة وتخصيص المحتوى المقدم عند التسليم الأول ونشر على استضافة سحابية احترافية وفق أهلية وحدود خطة الاستضافة. الدومين الخاص غير مشمول. الإدارة بقاعدة بيانات واللغات والوظائف الإضافية خدمات منفصلة. التكاليف الخارجية والمتكررة وملكية الحسابات تؤكد كتابياً قبل الموافقة.`,
        ],
      },
      {
        title: "5. الملكية الفكرية",
        items: [
          "تنتقل ملكية الموقع إلى العميل بعد السداد الكامل للمستحقات. قبل ذلك، تحتفظ نخبة بحقوق الموقع وكوده.",
          "يحق لنخبة الإشارة إلى المشروع في مراجعها، ما لم يُتفق على خلاف ذلك كتابياً.",
        ],
      },
      {
        title: "6. التزامات العميل",
        items: [
          "تزويد نخبة بالمحتوى اللازم (النصوص والصور والشعار والبيانات) في الوقت المتفق عليه.",
          "يضمن العميل أن المحتوى الذي يقدمه لا ينتهك حقوق الغير.",
        ],
      },
      {
        title: "7. المراجعة والتسليم",
        items: [
          "تُعرض على العميل نسخة تجريبية للمراجعة، وتُنفَّذ التعديلات المتفق عليها في عرض السعر.",
          "يُعتبر الموقع مقبولاً إذا لم يرسل العميل ملاحظاته خلال 7 أيام من عرض النسخة التجريبية.",
        ],
      },
      {
        title: "8. حدود المسؤولية",
        paragraphs: [
          "تبذل نخبة عنايتها المعقولة في تقديم الخدمة، ولا تتحمل الخسائر غير المباشرة. وتقتصر مسؤوليتها على المبلغ المدفوع عن الخدمة المعنية.",
        ],
      },
      {
        title: "9. البيانات الشخصية",
        paragraphs: [
          "نستخدم بياناتك (الاسم والبريد الإلكتروني والهاتف) لتقديم الخدمة والتواصل معك بشأنها فقط، ولا نبيعها لأي طرف ثالث. عند اختيار الدفع ببطاقة هاتف، يُحفظ رمز التعبئة مشفّراً ويُستخدم حصرياً للتحقق من الدفع وإدارة الطلب، ولا يظهر في صفحة التتبع العامة.",
        ],
      },
      {
        title: "10. تعديل الشروط",
        paragraphs: [
          "قد نحدّث هذه الشروط. يسري التعديل عند نشره على هذه الصفحة.",
        ],
      },
      {
        title: "11. القانون المطبق والاختصاص",
        paragraphs: [
          "تخضع هذه الشروط للقانون الليبي، ويكون الاختصاص لمحاكم طرابلس.",
        ],
      },
    ],
    contactTitle: "12. التواصل",
    contactText: "للاستفسار عن هذه الشروط راسلنا على البريد الإلكتروني أو عبر واتساب.",
  },
  en: {
    title: "Terms & conditions of sale",
    updated: "Last updated: November 23, 2026",
    intro:
      "These terms set out the rules that govern the relationship between Nokhba Studio (\"Nokhba\") and each client who orders a website or subscribes to one of our plans through this site.",
    sections: [
      {
        title: "1. Prices and payment",
        items: [
          "Prices are shown in US dollars (USD).",
          "Payments are made in cryptocurrency through the NOWPayments gateway; amounts are priced in USD and paid at the same value in USDT (1 USD = 1 USDT) or another supported coin.",
          "In the digital codes store only, you may choose a Libyana or Al Madar recharge card. Submitting a card code does not constitute accepted payment: we verify it manually before accepting or rejecting it, and the purchased code is delivered only after acceptance and manual preparation.",
          "For phone card payment, the indicative LYD price is the order total in USDT × the parallel-market USD/LYD rate × 120%. The checkout shows the rate source and update time and asks you to accept the calculation before submitting the code. The 20% offsets the loss of value when reselling cards; it is not an official exchange rate and does not mean payment is accepted.",
          "Manual transfer is also available, without any gateway: Binance Pay, OKX Pay, Bybit Pay, RedotPay (by ID/UID), direct USDT transfer (BEP20 / TRC20 / TON / Polygon / Solana), as well as Skrill, Neteller, Airtm, D17 (Poste Tunisienne / eDinar), Volet (AdvCash), WebMoney, Kashy or IZI Zitouna (TND). You send the money yourself to the account, ID or wallet shown at checkout, then enter the account holder name, the sender account/wallet and the transaction ID (Order ID / TxHash). Submitting those details does not constitute accepted payment: we verify receipt by hand, and the order stays pending until then. Do not send the transfer twice before hearing from us.",
          "For a manual transfer, the amount due is derived from each method's settings: order total in USD × the published exchange rate × any markup (for example 1 USD = 5.40 LYD with an 8% markup). The checkout shows the final amount in the requested currency and its basis, and you must accept it before sending. If the rate changes on our side, you must review the new amount before resubmitting.",
          "An order is confirmed once the required payment (deposit or first subscription payment) is received, or once a phone card or manual transfer is accepted by our team.",
        ],
      },
      {
        title: "2. Booking and deposit",
        items: [
          "Booking requires a deposit credited on a confirmed balance invoice. Direct full-price checkout does not deduct it automatically; contact us with your reservation reference before paying the balance.",
          "The deposit is not refunded once work has started, unless Nokhba is clearly at fault.",
        ],
      },
      {
        title: "3. Subscriptions",
        items: [
          "Monthly subscriptions renew every 30 days, and annual subscriptions every 365 days.",
          "A payment link for each renewal is sent to you by e-mail, and we send you a reminder three days before the renewal date.",
          "The grace period after the due date lasts at most 5 days, in line with the payment gateway's rules. After it ends, the subscription is suspended, and you can subscribe again at any time.",
          "You can cancel your subscription at any time from the subscription tracking page. Access remains open until the end of the paid period. The current period is not refunded.",
        ],
      },
      {
        title: "4. Domain name and hosting",
        paragraphs: [
          `The $${WEBSITE_BASE_PRICE_USD} base offer includes static source code, one language, initial personalization with supplied content and deployment on professional cloud hosting subject to hosting-plan eligibility and limits. A custom domain is excluded. Database-backed management, extra languages and other modules are additional services. External and recurring costs and account ownership are confirmed in writing before approval.`,
        ],
      },
      {
        title: "5. Intellectual property",
        items: [
          "Ownership of the website passes to the client once all amounts due have been paid in full. Until then, Nokhba keeps the rights to the website and its code.",
          "Nokhba may mention the project in its portfolio, unless otherwise agreed in writing.",
        ],
      },
      {
        title: "6. Client obligations",
        items: [
          "The client provides the content Nokhba needs (texts, images, logo and information) on the agreed timeline.",
          "The client warrants that the content provided does not infringe the rights of third parties.",
        ],
      },
      {
        title: "7. Review and delivery",
        items: [
          "The client reviews a test version of the website, and the changes agreed in the quote are carried out.",
          "The website is deemed accepted if the client sends no feedback within 7 days of the test version being shared.",
        ],
      },
      {
        title: "8. Limitation of liability",
        paragraphs: [
          "Nokhba takes reasonable care in providing its services and is not liable for indirect losses. Its liability is limited to the amount paid for the service concerned.",
        ],
      },
      {
        title: "9. Personal data",
        paragraphs: [
          "We use your data (name, e-mail and phone number) only to provide the service and to contact you about it. We do not sell it to any third party. When you choose phone card payment, the recharge code is stored encrypted and used exclusively to verify payment and administer your order; it is never displayed on the public tracking page.",
        ],
      },
      {
        title: "10. Changes to these terms",
        paragraphs: [
          "We may update these terms. Changes take effect when they are published on this page.",
        ],
      },
      {
        title: "11. Governing law and jurisdiction",
        paragraphs: [
          "These terms are governed by Libyan law, and the courts of Tripoli have jurisdiction.",
        ],
      },
    ],
    contactTitle: "12. Contact",
    contactText: "For questions about these terms, contact us by e-mail or on WhatsApp.",
  },
};

export function ConditionsClient() {
  const { locale } = useI18n();
  const ar = locale === "ar";
  const content = CONTENT[ar ? "ar" : "en"];

  return (
    <article className="space-y-8">
      <header className="space-y-3">
        <h1 className="text-3xl sm:text-4xl font-black">{content.title}</h1>
        <p className="text-sm text-[var(--muted-foreground)]">{content.updated}</p>
        <p className="text-[var(--muted-foreground)] leading-relaxed">{content.intro}</p>
      </header>

      <LegalLinks />

      {content.sections.map((section) => (
        <section key={section.title} className="space-y-3">
          <h2 className="text-xl font-black">{section.title}</h2>
          {section.paragraphs?.map((p) => (
            <p key={p} className="leading-relaxed">
              {p}
            </p>
          ))}
          {section.items && (
            <ul className="list-disc space-y-2 ps-6 leading-relaxed">
              {section.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          )}
        </section>
      ))}

      <section className="space-y-3">
        <h2 className="text-xl font-black">{content.contactTitle}</h2>
        <p className="leading-relaxed">{content.contactText}</p>

      </section>
      <ProfessionalContact />
    </article>
  );
}
