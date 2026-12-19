// Secret serveur-à-serveur — logique PURE, sans dépendance Next.
//
// Utilisé par `/api/health` (diagnostic complet) et réutilisable par toute
// route de service qui doit accepter un appelant automatisé (cron, script de
// supervision) sans session navigateur.
//
// Isolé dans son propre module pour deux raisons :
//  - il est testable par `node --test` (aucun import Next) ;
//  - la comparaison est à temps constant, ce qui mérite d'être centralisé
//    plutôt que recopié dans chaque route.

/**
 * Vrai en déploiement de production, quel que soit l'hébergeur : sur Vercel,
 * `VERCEL_ENV` fait foi (une Preview garde l'accès `?key=` de diagnostic) ;
 * ailleurs (Docker, VPS, Railway…), c'est `NODE_ENV=production` qui ferme
 * cette voie — sans quoi le secret fuiterait dans les URL journalisées.
 */
function isProductionDeployment(): boolean {
  const hosted = process.env.VERCEL_ENV?.trim();
  return hosted ? hosted === "production" : process.env.NODE_ENV === "production";
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Vrai si la requête présente `CRON_SECRET` — en-tête `Authorization: Bearer`
 * ou paramètre `?key=`.
 *
 * Le paramètre `?key=` n'est accepté HORS production : une URL contenant le
 * secret est journalisée par les proxys, les navigateurs et les outils de
 * monitoring. En production, le diagnostic complet exige donc l'en-tête
 * `Authorization` (script de supervision) ou une session administrateur.
 *
 * Sans secret configuré, aucune voie serveur-à-serveur n'est ouverte : seul
 * un administrateur authentifié obtient alors les informations détaillées.
 */
export function hasServerSecret(req: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;

  const header = req.headers.get("authorization")?.trim() ?? "";
  const bearer = header.toLowerCase().startsWith("bearer ")
    ? header.slice(7).trim()
    : "";

  let queryKey = "";
  if (!isProductionDeployment()) {
    try {
      queryKey = new URL(req.url).searchParams.get("key")?.trim() ?? "";
    } catch {
      /* requête sans URL absolue : on ignore le paramètre */
    }
  }

  return (
    (bearer.length > 0 && timingSafeEqual(bearer, secret)) ||
    (queryKey.length > 0 && timingSafeEqual(queryKey, secret))
  );
}

/**
 * Vrai si la requête présente `CRON_SECRET` dans l'en-tête
 * `Authorization: Bearer <secret>` — et uniquement là.
 *
 * Contrairement à `hasServerSecret`, le paramètre `?key=` n'est PAS accepté :
 * une URL contenant le secret serait journalisée par les proxys, les
 * navigateurs et les outils de monitoring. Les routes cron de Vercel
 * envoient toujours l'en-tête.
 *
 * Sans secret configuré, aucune route cron ne s'exécute (échec fermé).
 */
export function hasCronSecret(req: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;

  const header = req.headers.get("authorization")?.trim() ?? "";
  if (!header.toLowerCase().startsWith("bearer ")) return false;
  return timingSafeEqual(header.slice(7).trim(), secret);
}
