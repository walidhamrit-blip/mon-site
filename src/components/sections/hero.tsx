import type { Locale } from "@/lib/locale";
import type { Demo, SiteVisuals } from "@/lib/site-types";
import Image from "next/image";
import { imageOptimizationProps } from "@/lib/image-source";
import { HeroMarqueeShell } from "./hero-marquee-shell";
import { getDemoPreview } from "@/lib/preview-manifest";

/**
 * Bannière d'accueil DÉFILANTE : les visuels défilent en boucle horizontale
 * infinie (deux copies identiques → boucle parfaite à -50 %), sur le même
 * principe que le ruban de services.
 *
 * Mise en page : la section fait 100vw, la piste fait `width: max-content` et
 * chaque tuile a `height: 100%; width: auto` — chaque image garde son ratio
 * et le bandeau s'adapte ainsi ENTIÈrement à toutes les largeurs d'écran.
 * Format conseillé par image : 1920×720 (2,67:1) ou 1280×720 (16:9),
 * WebP qualité 80-85, < 250 Ko, 8 images maximum.
 */
export function Hero({ locale, visuals, demos = [] }: { locale: Locale; visuals: SiteVisuals; demos?: readonly Demo[] }) {
  const ar = locale === "ar";
  const label = ar ? "شريط صور نخبة" : "Nukhba visuals marquee";
  // homeHero en tête, puis les visuels du studio uniquement (refonte
  // 2026-12-21) : l'accueil présente les services de création, la boutique
  // n'y apparaît qu'en tout dernier comme un lien. Les visuels boutique
  // (storeBanner, gatewayGiftCards, gatewayTopUps) restent gérés dans
  // /admin → Médias et utilisés sur les pages /codes. Les aperçus de démos
  // publiés prolongent le bandeau pour en faire une bande « travaux » plutôt
  // qu'un simple défilement de visuels administratifs.
  const ordered = [visuals.homeHero, visuals.webBanner, visuals.gatewayWebsites].filter((v) => v.src !== visuals.homeHero.src || v === visuals.homeHero);
  const visualItems = ordered.map((visual) => ({ src: visual.src, altAr: visual.altAr, altEn: visual.altEn }));
  // Aperçus de démos : captures locales d'abord (affichage garanti),
  // repli sur l'ordre publié ensuite.
  const localDemos = demos.filter((demo) => getDemoPreview(demo, "mobile").local);
  const selectedDemos = [...localDemos, ...demos.filter((demo) => !localDemos.includes(demo))].slice(0, 4);
  const demoItems = selectedDemos.map((demo) => ({
    src: getDemoPreview(demo, "mobile").src,
    altAr: demo.imageAltAr || demo.title,
    altEn: demo.imageAltEn || demo.titleEn,
  }));
  const items = [...visualItems, ...demoItems].filter((visual, index, all) => visual.src && all.findIndex((v) => v.src === visual.src) === index);
  return (
    <HeroMarqueeShell ar={ar} label={label}>
      <div className="hero-marquee-window" dir="ltr">
        <div className="hero-marquee-track" style={{ animationDirection: ar ? "reverse" : "normal" }}>
          {[0, 1].map((copy) => (
            <ul key={copy} aria-hidden={copy === 1 ? true : undefined} className="hero-marquee-group">
              {items.map((visual, index) => (
                <li key={`${visual.src}-${index}`} className="hero-marquee-item">
                  <Image
                    src={visual.src}
                    {...imageOptimizationProps(visual.src)}
                    alt={ar ? visual.altAr : visual.altEn}
                    width={1920}
                    height={720}
                    sizes="(max-width: 640px) 100vw, 45vw"
                    quality={85}
                    className="hero-marquee-image"
                  />
                </li>
              ))}
            </ul>
          ))}
        </div>
      </div>
      <div className="home-marquee-caption" aria-hidden="true">
        <span className="home-pulse-dot is-small" />
        <span>{ar ? "من أعمال الاستوديو" : "From the studio"}</span>
      </div>
    </HeroMarqueeShell>
  );
}
