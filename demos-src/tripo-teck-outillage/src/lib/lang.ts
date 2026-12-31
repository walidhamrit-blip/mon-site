// Helpers serveur : langue courante et fonction de traduction.
// Vitrine statique : pas de cookie côté serveur — langue par défaut au
// premier rendu, le basculeur client (LangProvider) prend le relais ensuite.
import { DEFAULT_LANG, translate, type Lang, type MessageKey } from "@/lib/i18n";

export async function getLang(): Promise<Lang> {
  return DEFAULT_LANG;
}

export async function getServerT() {
  const lang = await getLang();
  const t = (key: MessageKey, vars?: Record<string, string | number>) => translate(lang, key, vars);
  return { lang, t };
}
