import Image from "next/image";
import type { Locale } from "@/lib/locale";
import type { Demo } from "@/lib/site-types";
import { imageOptimizationProps } from "@/lib/image-source";
import { LocalizedLink as Link } from "@/components/localized-link";
import { Reveal } from "./home-motion";
import { getDemoPreview } from "@/lib/preview-manifest";
import { ArrowUpRight } from "lucide-react";

/**
 * « Travaux sélectionnés », sur le modèle Panda Design (« Our selected
 * work », projets numérotés 01, 02, 03…). Grille éditoriale asymétrique
 * côté serveur : le premier projet occupe une demi-largeur, les suivants
 * le complètent — images plein cadre, numéro et titre en surimpression,
 * zoom doux au survol. Seuls les projets publiés dans /admin → Contenu
 * sont affichés ; aucune statistique inventée.
 */
export function SelectedWork({ locale, demos }: { locale: Locale; demos: readonly Demo[] }) {
  const ar = locale === "ar";
  // Captures locales d'abord : affichées partout, même si le site de
  // démo ou le réseau est indisponible (une image distante cassée laisserait
  // une carte vide). Repli sur l'ordre publié si moins de cinq captures
  // locales sont disponibles.
  const localItems = demos.filter((demo) => getDemoPreview(demo, "mobile").local);
  const items = [...localItems, ...demos.filter((demo) => !localItems.includes(demo))].slice(0, 5);
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="selected-work-title" className="section">
      <div className="site-container px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="home-work-head">
            <div className="home-work-copy">
              <p className="section-eyebrow">{ar ? "أعمال مختارة" : "Selected work"}</p>
              <h2 id="selected-work-title" className="section-title">{ar ? "مواقع سلّمناها لعملائنا" : "Websites we delivered for our clients"}</h2>
              <p className="section-lead">{ar ? "نماذج حقيقية من المعرض: اختر النموذج الأقرب لنشاطك، وسيُخصص بمحتواك عند التسليم الأول." : "Real examples from the gallery: pick the model closest to your business — it will be personalized with your content at first delivery."}</p>
            </div>
            <Link href="/demos" className="home-button home-button-secondary group shrink-0">
              {ar ? "كل نماذج المواقع" : "All website examples"}
              <span className="home-button-arrow" aria-hidden="true">
                <ArrowUpRight className="h-4 w-4 rtl:rotate-[-90deg]" />
              </span>
            </Link>
          </div>
        </Reveal>
        <div className="mt-10 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {items.map((demo, index) => {
            const featured = index === 0;
            const preview = getDemoPreview(demo, "mobile");
            return (
              <Reveal key={demo.slug} className={featured ? "h-full md:col-span-2" : "h-full"} delay={index * 0.08} y={28}>
                <Link
                  href={`/demos/${demo.slug}`}
                  className={`home-work-card group${featured ? " is-featured" : ""}`}
                >
                  <span className="home-work-media" aria-hidden="true">
                    <Image
                      src={preview.src}
                      alt=""
                      fill
                      sizes="(max-width: 767px) 92vw, (max-width: 1023px) 48vw, 42vw"
                      loading="lazy"
                      className="home-work-img"
                      {...imageOptimizationProps(preview.src)}
                    />
                  </span>
                  <span className="home-work-top">
                    <span className="home-work-num">{String(index + 1).padStart(2, "0")}</span>
                    <span className="home-work-sector">{ar ? demo.sectorAr : demo.sectorEn}</span>
                  </span>
                  <span className="home-work-body">
                    <span className="home-work-title">{ar ? demo.title : demo.titleEn}</span>
                    <span className="home-work-desc">{ar ? demo.description : demo.descriptionEn}</span>
                    <span className="home-work-cta">
                      {ar ? "عرض النموذج" : "View the model"}
                      <span className="home-work-arrow" aria-hidden="true">
                        <ArrowUpRight className="h-4 w-4 rtl:rotate-[-90deg]" />
                      </span>
                    </span>
                  </span>
                </Link>
              </Reveal>
            );
          })}
        </div>
      </div>
    </section>
  );
}
