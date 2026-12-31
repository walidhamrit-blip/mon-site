import type { Lang } from "@/lib/i18n";

export const LANG_COOKIE = "mp_lang";

/**
 * Vitrine statique : pas de cookies côté serveur. Le rendu initial est en
 * anglais et le basculeur de langue du client prend le relais ensuite.
 */
export async function getServerLang(): Promise<Lang> {
  return "en";
}
