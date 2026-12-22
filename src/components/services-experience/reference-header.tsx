"use client";

import { useEffect, useRef, useState } from "react";
import { LocalizedLink as Link } from "@/components/localized-link";
import { ArrowUpRight, Menu, Moon, Sun, X } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { useTheme } from "@/components/theme-provider";

/**
 * Header autonome de la page /services, construit sur la logique de la
 * référence (marque courte à gauche, navigation centrale en capsule,
 * bouton contrasté à droite) avec les vraies destinations Nokhba.
 * Il n'existe que sur cette route : le layout global continue d'afficher
 * son header partout ailleurs (il est masqué ici par CSS scopé).
 * Les ancres « capsule » pointent vers les sections de cette page ;
 * la marque ramène à l'accueil, le CTA noir au devis (/contact).
 * Langue et thème réutilisent les providers globaux du site.
 */
export function ReferenceHeader() {
  const { locale, toggleLocale, t } = useI18n();
  const { mode, toggle } = useTheme();
  const ar = locale === "ar";
  const pick = <T,>(arValue: T, enValue: T): T => (ar ? arValue : enValue);
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const links = [
    { href: "#svc2-about", label: pick("من نحن", "About") },
    { href: "#svc2-work", label: pick("الأعمال", "Work") },
    { href: "#svc2-services", label: pick("خدماتنا", "Services"), active: true },
    { href: "#svc2-process", label: pick("كيف نعمل", "How it works") },
    { href: "#svc2-faq", label: pick("الأسئلة الشائعة", "FAQ") },
    { href: "#svc2-contact", label: pick("تواصل معنا", "Contact") },
  ];

  const themeButton = (
    <button
      type="button"
      className="svc2-icon-btn"
      onClick={toggle}
      aria-label={ar ? "تبديل الوضع الفاتح والداكن" : "Toggle light / dark mode"}
      title={ar ? "فاتح / داكن" : "Light / dark"}
    >
      {mode === "dark" ? <Sun className="h-[17px] w-[17px]" aria-hidden="true" /> : <Moon className="h-[17px] w-[17px]" aria-hidden="true" />}
    </button>
  );
  const langButton = (
    <button
      type="button"
      className="svc2-icon-btn"
      onClick={toggleLocale}
      aria-label={ar ? "Switch to English" : "التبديل إلى العربية"}
    >
      {ar ? "EN" : "العربية"}
    </button>
  );

  return (
    <header className={`svc2-header${scrolled ? " is-scrolled" : ""}`}>
      <div className="svc2-header-bar">
        <Link href="/" className="svc2-brand" dir="ltr" aria-label={pick("نخبة — الرئيسية", "Nukhba — home")}>
          NUKHBA
        </Link>

        <nav className="svc2-capsule" aria-label={pick("أقسام هذه الصفحة", "Sections of this page")}>
          {links.map((link) => (
            <a key={link.href} href={link.href} className={link.active ? "is-active" : undefined} aria-current={link.active ? "true" : undefined}>
              {link.label}
            </a>
          ))}
        </nav>

        <div className="svc2-header-actions">
          {langButton}
          {themeButton}
          <Link href="/contact" className="svc2-cta">
            {pick(t.servicesHub.ctaQuoteAr, t.servicesHub.ctaQuoteEn)}
            <ArrowUpRight className="svc2-arrow h-4 w-4" aria-hidden="true" />
          </Link>
          <button
            type="button"
            className="svc2-icon-btn svc2-burger"
            aria-expanded={open}
            aria-controls="svc2-mobile-menu"
            aria-label={pick("فتح القائمة", "Open menu")}
            onClick={() => setOpen(true)}
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {open && (
        <div id="svc2-mobile-menu" className="svc2-mobile-menu" role="dialog" aria-modal="true" aria-label={pick("القائمة", "Menu")}>
          <div className="svc2-mobile-head">
            <span className="svc2-brand" dir="ltr">NUKHBA</span>
            <button
              ref={closeRef}
              type="button"
              className="svc2-icon-btn"
              aria-label={pick("إغلاق القائمة", "Close menu")}
              onClick={() => setOpen(false)}
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <nav className="svc2-mobile-links" aria-label={pick("أقسام هذه الصفحة", "Sections of this page")}>
            {links.map((link) => (
              <a key={link.href} href={link.href} onClick={() => setOpen(false)}>
                <span>{link.label}</span>
                <ArrowUpRight className="svc2-arrow h-6 w-6" aria-hidden="true" />
              </a>
            ))}
          </nav>
          <div className="svc2-mobile-foot">
            <Link href="/contact" className="svc2-cta" onClick={() => setOpen(false)}>
              {pick(t.servicesHub.ctaQuoteAr, t.servicesHub.ctaQuoteEn)}
              <ArrowUpRight className="svc2-arrow h-4 w-4" aria-hidden="true" />
            </Link>
            {langButton}
            {themeButton}
          </div>
        </div>
      )}
    </header>
  );
}
