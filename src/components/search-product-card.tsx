import Image from "next/image";
import { LocalizedLink as Link } from "@/components/localized-link";
import { Price } from "@/components/price";
import { imageOptimizationProps } from "@/lib/image-source";
import { productDisplayName } from "@/lib/digital-seo";
import {
  DIGITAL_KIND_LABELS,
  isSellable,
  lowestPriceUsd,
  primaryRegionOf,
  regionLabel,
  type DigitalProduct,
} from "@/lib/digital-types";

/**
 * Carte produit rendue CÔTÉ SERVEUR, pour les pages de résultats.
 *
 * ── Pourquoi ce composant existe (08/12/2026) ──
 * La page `/search` (destination du formulaire de la page d'accueil) rendait
 * chaque produit comme une **simple ligne de texte** : un titre cliquable,
 * sans image, sans prix, sans disponibilité. Un visiteur qui cherchait
 * « steam » arrivait donc sur « une page de texte » au lieu de produits — le
 * défaut constaté. Cette carte rétablit ce qu'un résultat de boutique doit
 * montrer : visuel, nom, prix, disponibilité, accès à la fiche.
 *
 * ── Pourquoi pas la carte de `digital-catalog.tsx` ? ──
 * Celle de la vitrine est un composant client (filtres, animations, état) :
 * l'importer dans une page serveur aurait envoyé tout le catalogue client
 * dans le bundle de `/search`. Celle-ci est un Server Component pur — pas de
 * `"use client"`, pas de state, pas d'animation — donc zéro JavaScript ajouté.
 *
 * ── Choix d'affichage ──
 * - `loading="lazy"` sur toutes les images : une page de résultats n'a jamais
 *   d'image LCP à précharger, et précharger des cartes sous la ligne de
 *   flottaison entre en concurrence avec le contenu utile (leçon mesurée sur
 *   `/codes`, 08/12/2026 : deux cartes préchargées coûtaient ~2 points).
 * - `sizes` de 2 à 4 colonnes selon la largeur, comme la vitrine.
 * - La disponibilité est écrite, pas seulement colorée : « disponible » /
 *   « bientôt » / « non disponible » reste lisible sans couleur ni infobulle.
 */
export function SearchProductCard({
  product,
  locale,
  priority = false,
}: {
  product: DigitalProduct;
  locale: "ar" | "en";
  /** Première carte d'une page de résultats : seule à charger tôt. */
  priority?: boolean;
}) {
  const ar = locale === "ar";
  const visual = (product.image ?? "").trim();
  const displayName = productDisplayName(product, locale);
  const price = lowestPriceUsd(product);
  const sellable = isSellable(product);
  const kindLabel = ar ? DIGITAL_KIND_LABELS[product.kind].ar : DIGITAL_KIND_LABELS[product.kind].en;
  const region = primaryRegionOf(product);

  return (
    <article className="group flex flex-col overflow-hidden rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--card)] shadow-[var(--shadow-xs)] transition-[border-color,box-shadow] duration-200 hover:border-[color-mix(in_srgb,var(--accent)_55%,var(--border))] hover:shadow-[var(--shadow-md)]">
      {/* Visuel — décoratif ici : le nom accessible est porté par le lien du
          titre juste en dessous, un doublon serait redondant pour un lecteur
          d'écran. */}
      <Link
        href={`/codes/${product.slug}`}
        tabIndex={-1}
        aria-hidden="true"
        className="relative block aspect-[2/3] overflow-hidden bg-[#0b1220]"
      >
        {visual ? (
          <Image
            src={visual}
            {...imageOptimizationProps(visual)}
            alt=""
            width={600}
            height={900}
            sizes="(max-width: 359px) 100vw, (max-width: 767px) 50vw, (max-width: 1023px) 33vw, 22vw"
            quality={80}
            loading={priority ? "eager" : "lazy"}
            fetchPriority={priority ? "high" : "auto"}
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          <span
            aria-hidden="true"
            className="absolute inset-0 grid place-items-center text-3xl font-black text-white/25"
          >
            {displayName.slice(0, 2)}
          </span>
        )}
        {/* Badges en pastilles : `inset-x-*` les étirait sur toute la largeur
            de la jaquette (constaté au rendu du 08/12/2026). */}
        <span className="pointer-events-none absolute start-2 top-2 inline-flex max-w-[calc(100%-1rem)] items-center gap-1 rounded-full border border-white/25 bg-black/55 px-2 py-0.5 text-[10px] font-black text-white backdrop-blur-md">
          {kindLabel}
        </span>
        <span className="pointer-events-none absolute start-2 bottom-2 inline-flex max-w-[calc(100%-1rem)] items-center gap-1 rounded-md border border-white/25 bg-white/12 px-1.5 py-0.5 text-[10px] font-bold text-white backdrop-blur-sm">
          {regionLabel(region, locale)}
        </span>
      </Link>

      <div className="flex flex-1 flex-col p-3">
        <h3 className="line-clamp-2 text-[14px] font-black leading-[1.35] tracking-[-0.01em] sm:text-[15px]">
          <Link href={`/codes/${product.slug}`} className="hover:text-[var(--accent)]">
            {displayName}
          </Link>
        </h3>

        {product.platform ? (
          <p className="mt-1 text-[11.5px] font-bold text-[var(--muted-foreground)]">
            {product.platform}
          </p>
        ) : null}

        <div className="mt-auto flex items-center justify-between gap-2 pt-3">
          <span className="text-[15px] font-black text-[var(--accent)]">
            {price != null ? <Price usd={price} /> : ar ? "السعر عند الطلب" : "Price on request"}
          </span>
          {/* L'état est écrit : lisible sans couleur, sans infobulle, et pour
              un lecteur d'écran. */}
          <span
            className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10.5px] font-bold ${
              sellable
                ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                : "bg-[var(--secondary)] text-[var(--muted-foreground)]"
            }`}
          >
            {sellable
              ? ar
                ? "متوفر"
                : "Available"
              : product.status === "coming_soon"
                ? ar
                  ? "قريباً"
                  : "Coming soon"
                : ar
                  ? "غير متاح"
                  : "Unavailable"}
          </span>
        </div>

        <Link
          href={`/codes/${product.slug}`}
          className="mt-3 inline-flex min-h-9 items-center justify-center rounded-full border border-[var(--border)] px-3 text-[12px] font-black transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
        >
          {ar ? "عرض التفاصيل" : "View details"}
        </Link>
      </div>
    </article>
  );
}
