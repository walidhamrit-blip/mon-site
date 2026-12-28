/**
 * A05 (audit SEO/GEO 2026-11-01) — repli de la page fiche `/codes/[slug]`
 * quand le slug est absent du catalogue actuellement servi.
 *
 * Deux cas, deux réponses :
 *  - panne déclarée (`degraded`, base + fournisseur indisponibles) →
 *    `"unavailable"` : on rend une page « temporairement indisponible » en
 *    200 + `noindex`. Jamais de 404 : Google lirait une suppression
 *    définitive et désindexerait une fiche qui existe encore chez le
 *    fournisseur (elle reviendra au prochain rafraîchissement du cache).
 *  - aucune panne → `"not_found"` : 404 classique, sauf si le slug correspond
 *    à l'une des 8 fiches historiques indexées avant la bascule FazerCards
 *    (ex. `/codes/steam-wallet`), auquel cas une redirection 308 transfère le
 *    trafic organique vers une destination réellement équivalente.
 *
 * Une ancienne URL ne redirige que vers une destination vérifiable :
 *  - fiche EXACTE (`exactSlug`) présente et publiée → 308 vers cette fiche ;
 *  - sinon, rapprochement thématique historique (`pattern`) → fiche publiée,
 *    à défaut le rayon de repli (`fallbackPath`) ;
 *  - sans aucune destination fiable (`exactSlug` absent du catalogue, ou règle
 *    volontairement sans cible), la 404 légitime est conservée : jamais de
 *    redirection vers un produit approximatif, une page générique ou un rayon
 *    vide. (`/codes/spotify-premium` : aucun produit Spotify publié.)
 */
export type ProductPageFallback = "unavailable" | "not_found";

export function productPageFallback(degraded: boolean): ProductPageFallback {
  return degraded ? "unavailable" : "not_found";
}

interface LegacySlugRule {
  /**
   * Slug public complet de la fiche fonctionnellement identique à l'ancienne
   * URL. Prioritaire et exclusif : aucune correspondance partielle n'est
   * tentée à sa place, et il faut que la fiche soit publiée (`available`).
   */
  exactSlug?: string;
  /** Motif de rapprochement thématique des règles historiques. */
  pattern?: RegExp;
  /** Rayon de repli, uniquement quand aucun rapprochement n'est publié. */
  fallbackPath?: string;
}

const LEGACY_SEED_SLUG_RULES: Record<string, LegacySlugRule> = {
  // Aucun produit Spotify (ni abonnement `subscription_code`) n'est publié au
  // catalogue : l'ancienne URL garde une 404 franche plutôt que de renvoyer
  // vers un rayon vide ou un produit sans rapport.
  "spotify-premium": {},
  // Carte Steam Wallet uniquement : le mot « steam » ne suffit pas (il
  // désignerait aussi des jeux Steam, ex. SteamWorld Heist II).
  "steam-wallet": {
    exactSlug: "fzr-giftcard-steam-wallet-global",
  },
  "playstation-store": {
    pattern: /\b(playstation|psn)\b/i,
    fallbackPath: "/codes/category/gift_card",
  },
  "xbox-gift-card": {
    pattern: /\bxbox\b/i,
    fallbackPath: "/codes/category/gift_card",
  },
  "robux-roblox": {
    pattern: /\b(roblox|robux)\b/i,
    fallbackPath: "/codes/category/gift_card",
  },
  "google-play-gift": {
    pattern: /\bgoogle\s*play\b/i,
    fallbackPath: "/codes/category/gift_card",
  },
  "amazon-gift-card": {
    pattern: /\bamazon\b/i,
    fallbackPath: "/codes/category/gift_card",
  },
  "nvidia-redeem": {
    pattern: /\bnvidia\b/i,
    fallbackPath: "/codes/category/software_key",
  },
};

export interface LegacyProductCandidate {
  slug: string;
  platform?: string;
  titleEn?: string;
  status?: string;
}

/**
 * Résout une ancienne URL indexée (`/codes/steam-wallet`, etc.) vers la
 * fiche FazerCards réellement équivalente (ou vers son rayon thématique).
 * Renvoie `null` pour tout slug inconnu — et pour tout slug connu dont la
 * destination fiable n'est pas publiée — afin de conserver la 404 légitime.
 */
export function isLegacySeedSlug(slug: string | null | undefined): boolean {
  const normalized = (slug ?? "").trim().toLowerCase();
  return Boolean(normalized && Object.hasOwn(LEGACY_SEED_SLUG_RULES, normalized));
}

export function resolveLegacyDigitalSlugRedirect(
  slug: string,
  products: readonly LegacyProductCandidate[],
): string | null {
  const normalized = slug.trim().toLowerCase();
  const rule = LEGACY_SEED_SLUG_RULES[normalized];
  if (!rule) return null;

  // Correspondance exacte : la seule fiche autorisée, et seulement si elle
  // est réellement publiée. Aucun repli approximatif (un jeu Steam n'est pas
  // une carte Steam Wallet).
  if (rule.exactSlug) {
    const exact = products.find((p) => p.slug === rule.exactSlug);
    return exact && exact.status === "available" ? `/codes/${exact.slug}` : null;
  }

  // Règle sans cible (ex. `spotify-premium`) : 404 assumée.
  const pattern = rule.pattern;
  if (!pattern) return null;

  const candidates = products.filter(
    (p) =>
      p.slug !== normalized &&
      (pattern.test(p.platform ?? "") || pattern.test(p.titleEn ?? "")),
  );
  const availableMatch = candidates.find((p) => p.status === "available");
  const chosen = availableMatch ?? candidates[0];
  if (chosen) return `/codes/${chosen.slug}`;
  return rule.fallbackPath ?? null;
}
