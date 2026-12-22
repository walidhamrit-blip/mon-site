"use client";

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Moon, Sun } from "lucide-react";
import { LocalizedLink as Link } from "@/components/localized-link";
import { useTheme } from "@/components/theme-provider";
import { useI18n } from "@/lib/i18n";
import { localizedPath, rememberLocale, type Locale } from "@/lib/locale";
import { CurrencyField } from "./price";
import { Arrow, Brand } from "./ui";

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
/** Durée d'un passage du rideau de langue (voir `.svx-curtain`). */
const CURTAIN_MS = 620;
/** Sans réponse au bout de ce délai, la page est rechargée à l'adresse demandée. */
const LANGUAGE_TIMEOUT_MS = 8000;

type CurtainPhase = "idle" | "cover" | "reveal";

/**
 * Changement de langue : un rideau couvre l'écran, l'URL localisée est demandée
 * au serveur, puis le rideau se lève sur la page dans l'autre langue.
 *
 * `router.replace` seul ne suffit pas : la langue du site est fournie par le
 * layout racine, conservé pendant une navigation interne. `router.refresh`
 * redemande aussi ce layout.
 */
function useLanguageCurtain() {
  const { locale, defaultLocale } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const query = useSearchParams().toString();
  const [phase, setPhase] = useState<CurtainPhase>("idle");
  const [target, setTarget] = useState<{ locale: Locale; url: string }>({ locale, url: "" });
  const currentPath = `${pathname}${query ? `?${query}` : ""}`;
  const urlFor = (next: Locale) => localizedPath(currentPath, next, defaultLocale);

  const change = (next: Locale) => {
    if (next === locale || phase !== "idle") return;
    rememberLocale(next);
    const url = urlFor(next);
    if (window.matchMedia(REDUCED_MOTION).matches) {
      router.replace(url, { scroll: false });
      router.refresh();
      return;
    }
    setTarget({ locale: next, url });
    setPhase("cover");
  };

  // Rideau baissé : on navigue une fois l'écran couvert.
  useEffect(() => {
    if (phase !== "cover") return;
    const navigate = window.setTimeout(() => {
      router.replace(target.url, { scroll: false });
      router.refresh();
    }, CURTAIN_MS);
    const giveUp = window.setTimeout(() => window.location.assign(target.url), LANGUAGE_TIMEOUT_MS);
    return () => {
      window.clearTimeout(navigate);
      window.clearTimeout(giveUp);
    };
  }, [phase, target.url, router]);

  // La nouvelle langue est arrivée : le rideau se lève, puis se range.
  const arrived = phase === "cover" && locale === target.locale;
  useEffect(() => {
    if (!arrived && phase !== "reveal") return;
    const timer = window.setTimeout(() => setPhase(arrived ? "reveal" : "idle"), arrived ? 80 : CURTAIN_MS + 80);
    return () => window.clearTimeout(timer);
  }, [arrived, phase]);

  return { locale, phase, target: target.locale, urlFor, change };
}

export interface HeaderTexts {
  sections: string;
  site: string;
  home: string;
  quote: string;
  menuOpen: string;
  menuClose: string;
  menuTitle: string;
  language: string;
  theme: string;
  currency: string;
}

/**
 * En-tête propre à /services : pastille flottante claire au sommet, sombre et
 * compacte après défilement, progression de lecture, menu plein écran.
 *
 * Elle remplace l'en-tête du site sur cette seule page (voir `SiteChrome`) et
 * en garde les fonctions : pages du site, langue, thème, devise, devis.
 */
export function ExperienceHeader({
  brand,
  sections,
  siteLinks,
  email,
  phone,
  place,
  texts,
}: {
  brand: string;
  sections: ReadonlyArray<{ id: string; label: string }>;
  siteLinks: ReadonlyArray<{ href: string; label: string }>;
  email: string;
  phone: string;
  place: string;
  texts: HeaderTexts;
}) {
  const { mode, toggle } = useTheme();
  const language = useLanguageCurtain();
  const [scrolled, setScrolled] = useState(false);
  const [engaged, setEngaged] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState("");
  const [origin, setOrigin] = useState({ x: 0, y: 0 });
  const shellRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let request = 0;
    const update = () => {
      request = 0;
      const y = window.scrollY;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      setScrolled(y > 90);
      progressRef.current?.style.setProperty("transform", `scaleX(${max > 0 ? Math.min(1, y / max) : 0})`);
    };
    const schedule = () => {
      if (!request) request = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      cancelAnimationFrame(request);
    };
  }, []);

  const sectionKey = sections.map((section) => section.id).join(" ");
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActive(entry.target.id);
          else setActive((current) => (current === entry.target.id ? "" : current));
        }
      },
      { rootMargin: "-45% 0px -50% 0px" },
    );
    for (const id of sectionKey.split(" ")) {
      const element = document.getElementById(id);
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
  }, [sectionKey]);

  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    const previousOverflow = root.style.overflow;
    // Masque les widgets flottants du site pendant l'ouverture (globals.css).
    root.dataset.mobileMenu = "open";
    root.style.overflow = "hidden";
    return () => {
      delete root.dataset.mobileMenu;
      root.style.overflow = previousOverflow;
    };
  }, [open]);

  const closeMenu = (restoreFocus = true) => {
    setOpen(false);
    if (restoreFocus) menuButtonRef.current?.focus();
  };
  const toggleMenu = () => {
    const box = menuButtonRef.current?.getBoundingClientRect();
    if (box) setOrigin({ x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) });
    setOpen((value) => !value);
  };

  // Menu ouvert : Échap ferme, Tab reste dans l'en-tête et le menu.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!open) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeMenu();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = Array.from(
      shellRef.current?.querySelectorAll<HTMLElement>("a[href], button:not(:disabled), select") ?? [],
    ).filter((element) => element.getClientRects().length > 0 && !element.closest("[inert]"));
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const onLanguageClick = (event: MouseEvent<HTMLAnchorElement>, next: Locale) => {
    // Clic molette, Ctrl ou Cmd : le lien garde son comportement normal.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    language.change(next);
  };

  const expanded = !scrolled || engaged;
  const current = sections.find((section) => section.id === active)?.label ?? "";
  const step = (index: number) => ({ "--i": index }) as CSSProperties;

  return (
    <>
      <div ref={progressRef} aria-hidden="true" className="svx-progress" />
      {/* Le bouton de fermeture est dans l'en-tête : la boîte de dialogue englobe les deux. */}
      <div
        ref={shellRef}
        onKeyDown={onKeyDown}
        role={open ? "dialog" : undefined}
        aria-modal={open || undefined}
        aria-label={open ? texts.menuTitle : undefined}
      >
        <header className="svx-header" data-scrolled={scrolled || undefined} data-open={open || undefined}>
          <div
            className="svx-bar"
            onMouseEnter={() => setEngaged(true)}
            onMouseLeave={() => setEngaged(false)}
            onFocus={() => setEngaged(true)}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setEngaged(false);
            }}
          >
            <Link href="/" className="svx-bar-brand" aria-label={`${brand} — ${texts.home}`}>
              <Brand name={brand} />
            </Link>

            <div className="svx-bar-current" data-shown={(!expanded && current !== "") || undefined} aria-hidden="true">
              <span>
                <i />
                {current}
              </span>
            </div>

            <nav
              className="svx-bar-links"
              data-shown={expanded || undefined}
              inert={!expanded}
              aria-label={texts.sections}
            >
              <ul>
                {sections.map((section) => (
                  <li key={section.id}>
                    <a href={`#${section.id}`} aria-current={active === section.id ? "true" : undefined}>
                      {section.label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>

            <div role="group" aria-label={texts.language} className="svx-language" dir="ltr">
              {(["ar", "en"] as const).map((code) => (
                <a
                  key={code}
                  href={language.urlFor(code)}
                  hrefLang={code}
                  lang={code}
                  aria-current={language.locale === code ? "true" : undefined}
                  onClick={(event) => onLanguageClick(event, code)}
                >
                  {code === "ar" ? "عربي" : "EN"}
                  <span className="sr-only">{code === "ar" ? " — العربية" : " — English"}</span>
                </a>
              ))}
            </div>

            <button type="button" className="svx-icon-button svx-theme" onClick={toggle} aria-label={texts.theme} title={texts.theme}>
              {mode === "dark" ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
            </button>

            <a href="#contact" className="svx-bar-quote" onClick={() => open && closeMenu(false)}>
              {texts.quote}
              <Arrow size={13} />
            </a>

            <button
              ref={menuButtonRef}
              type="button"
              className="svx-icon-button svx-burger"
              onClick={toggleMenu}
              aria-expanded={open}
              aria-controls="svx-menu"
              aria-label={open ? texts.menuClose : texts.menuOpen}
            >
              <span aria-hidden="true">
                <i />
                <i />
              </span>
            </button>
          </div>
        </header>

        <div
          id="svx-menu"
          className="svx-menu"
          data-open={open || undefined}
          inert={!open}
          style={{ "--x": `${origin.x}px`, "--y": `${origin.y}px` } as CSSProperties}
        >
          <div className="svx-menu-inner">
            <nav aria-label={texts.sections}>
              <p className="svx-label">{texts.sections}</p>
              <ul className="svx-menu-sections">
                {sections.map((section, index) => (
                  <li key={section.id} style={step(index)}>
                    <a
                      href={`#${section.id}`}
                      aria-current={active === section.id ? "true" : undefined}
                      onClick={() => closeMenu(false)}
                    >
                      <span className="svx-label svx-num" aria-hidden="true">
                        {String(index + 1).padStart(2, "0")}
                      </span>
                      <span className="svx-display">{section.label}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </nav>

            <div className="svx-menu-side" style={step(sections.length)}>
              <nav aria-label={texts.site}>
                <p className="svx-label">{texts.site}</p>
                <ul className="svx-menu-pages">
                  {siteLinks.map((link) => (
                    <li key={link.href}>
                      <Link href={link.href} onClick={() => closeMenu(false)}>
                        {link.label}
                        <Arrow size={14} />
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
              <div className="svx-menu-tools">
                <CurrencyField label={texts.currency} />
                <button type="button" className="svx-menu-theme" onClick={toggle}>
                  {mode === "dark" ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
                  {texts.theme}
                </button>
              </div>
              <a href="#contact" className="svx-btn svx-btn--signal" onClick={() => closeMenu(false)}>
                <span>{texts.quote}</span>
                <span className="svx-btn-chip">
                  <Arrow />
                </span>
              </a>
              <p className="svx-menu-contact">
                <a href={`mailto:${email}`} className="svx-ulink" dir="ltr">
                  {email}
                </a>
                <a href={`tel:${phone.replace(/\s/g, "")}`} className="svx-ulink svx-num" dir="ltr">
                  {phone}
                </a>
                <span>{place}</span>
              </p>
            </div>
          </div>
        </div>
      </div>

      <div aria-hidden="true" className="svx-curtain" data-phase={language.phase} data-target={language.target}>
        <span>{language.target === "ar" ? "عربي" : "EN"}</span>
      </div>
    </>
  );
}
