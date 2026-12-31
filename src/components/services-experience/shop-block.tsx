import { LocalizedLink as Link } from "@/components/localized-link";
import { experienceText } from "@/lib/services-experience";

/**
 * Bloc « Boutique digitale » de l'accueil.
 *
 * Volontairement sans données produit : ni prix, ni stock, ni catalogue. Il
 * présente la boutique et renvoie vers les pages existantes, qui restent la
 * seule source de vérité commerciale. Un second catalogue serait à la fois
 * faux et impossible à maintenir.
 */
export function ShopBlock({ locale }: { locale: "ar" | "en" }) {
  const ar = locale === "ar";
  return (
    <section id="shop" className="svx-sec svx-sheet svx-shop" data-tone="base" aria-labelledby="shop-title">
      <div className="svx-wrap">
        <div className="svx-shop-grid">
          <div className="svx-shop-copy">
            <p className="svx-eyebrow"><span aria-hidden="true" />{experienceText("shopEyebrow", locale)}</p>
            <h2 id="shop-title" className="svx-display svx-shop-title">{experienceText("shopTitle", locale)}</h2>
            <p className="svx-lead">{experienceText("shopLead", locale)}</p>
            <div className="svx-actions">
              <Link href="/codes" className="svx-btn svx-btn--solid">
                <span className="svx-btn-label">{experienceText("shopCta", locale)}</span>
                <span className="svx-btn-chip" aria-hidden="true"><span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M7 17 17 7M9 7h8v8" /></svg></span></span>
              </Link>
              <Link href="/codes/category/gift_card" className="svx-btn svx-btn--ghost">
                <span className="svx-btn-label">{experienceText("shopGift", locale)}</span>
                <span className="svx-btn-chip" aria-hidden="true"><span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M7 17 17 7M9 7h8v8" /></svg></span></span>
              </Link>
            </div>
            <ul className="svx-shop-points">
              {[0, 1, 2].map((index) => (
                <li key={index}>
                  <span aria-hidden="true">—</span>
                  {experienceText(`shopPoint${index + 1}` as "shopPoint1", locale)}
                </li>
              ))}
            </ul>
          </div>
          <Link href="/codes" className="svx-shop-visual" aria-label={experienceText("shopCta", locale)}>
            <span className="svx-shop-tag">{ar ? "بطاقات · مفاتيح · شحن" : "Gift cards · keys · top-ups"}</span>
            <span className="svx-shop-word svx-display" aria-hidden="true">{ar ? "المتجر" : "Shop"}</span>
            <span className="svx-shop-badge" aria-hidden="true">24/7</span>
          </Link>
        </div>
      </div>
    </section>
  );
}
