/**
 * Hôtes distants dont on accepte de payer l'optimisation `next/image`.
 *
 * Cette liste est la SEULE source de vérité : `next.config.ts` en dérive
 * `images.remotePatterns`, et les composants s'en servent pour décider s'ils
 * peuvent passer par l'optimiseur.
 *
 * Pourquoi une liste fermée : avec `hostname: "**"`, `/_next/image` devient un
 * proxy d'images ouvert. N'importe qui peut demander
 * `/_next/image?url=https://attaquant.example/photo-8000x8000.jpg&w=3840&q=90`
 * et faire payer à ce déploiement le téléchargement, le décodage et le
 * transcodage d'une image arbitraire — sans jamais passer par une page du site.
 *
 * Un domaine non listé n'est PAS une impasse : les composants retombent sur
 * `unoptimized` (chargement direct par le navigateur, autorisé par la CSP
 * `img-src https:`). On perd le srcset, jamais l'image.
 */

/** Hôtes dont l'optimisation est assurée (contenu éditorial maîtrisé). */
export const OPTIMIZED_IMAGE_HOSTS = [
  "images.unsplash.com",
  "images.pexels.com",
  // Sites clients déployés, nommés un par un (Cloudflare Pages pour les
  // démos migrées, Vercel pour les dernières non migrées) : un wildcard
  // `**.pages.dev` / `**.vercel.app` proxifierait n'importe quel site tiers.
  "al-manhaj-company.pages.dev",
  "ripo-teck-outillage.pages.dev",
  "tulin-magazin.pages.dev",
  "pizzeria-demo1.pages.dev",
  "demo-meubles.pages.dev",
  "hala-ak1.pages.dev",
  "demo-jouets.pages.dev",
  "al-bay.pages.dev",
  "myphone-tripoli.pages.dev",
  "goood-perfume-cosmetic.pages.dev",
  // La Dolce Maison (Worker Cloudflare + assets R2, domaine officiel du
  // client) : visuel du catalogue utilisé comme image de la fiche démo
  // (Open Graph, cartes de secteur).
  "dolce.org.ly",
] as const;

const OPTIMIZED = new Set<string>(OPTIMIZED_IMAGE_HOSTS);

/**
 * Vrai si la source peut passer par l'optimiseur Next :
 *  - chemin local (`/visuals/…`, `/previews/…`, `/api/media/…`) ;
 *  - hôte explicitement listé ci-dessus.
 *
 * Tout le reste (domaine client ajouté depuis /admin, CDN inconnu) est chargé
 * directement, sans optimisation.
 */
export function isOptimizableImageSource(src: string): boolean {
  const value = src?.trim() ?? "";
  if (!value) return false;
  if (value.startsWith("/") && !value.startsWith("//")) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && OPTIMIZED.has(url.host.toLowerCase());
  } catch {
    return false;
  }
}

/** Props à étaler sur `<Image>` : désactive l'optimiseur pour un hôte inconnu. */
export function imageOptimizationProps(src: string): { unoptimized?: true } {
  return isOptimizableImageSource(src) ? {} : { unoptimized: true };
}
