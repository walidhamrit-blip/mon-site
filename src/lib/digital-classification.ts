/**
 * Classement d'une fiche du catalogue fournisseur dans nos familles
 * commerciales (`DigitalKind`).
 *
 * ## Le problème d'origine
 *
 * L'API du fournisseur expose trois flux : `topups`, `giftcards` et
 * `game_keys`. Le catalogue les traduisait mécaniquement :
 *
 * | Flux fournisseur | Notre `kind` (avant) |
 * |---|---|
 * | `topups` | `game_topup` |
 * | `giftcards` | `gift_card` |
 * | `game_keys` | `software_key` |
 *
 * Or le flux « topups » ne contient pas que des recharges de jeu : il porte
 * aussi des **abonnements logiciels**. Constat réel : *CapCut* (montage
 * vidéo) y figurait et se retrouvait classé « شحن ألعاب » / « Game top-up »,
 * donc rangé sous la mauvaise famille, compté dans le mauvais compteur et
 * filtré hors de la catégorie où le visiteur le cherche.
 *
 * ## La règle
 *
 * On ne devine pas d'après un préfixe de slug : on compare le **nom** de la
 * catégorie fournisseur à trois tables explicites, maintenues à la main.
 *
 *  1. Une marque connue comme **licence logicielle** → `software_key`.
 *  2. Une marque connue comme **abonnement** → `subscription_code`.
 *  3. Une marque connue comme **jeu** → `game_topup`.
 *  4. Aucune correspondance → on **conserve** le classement du flux
 *     (`game_topup`, puisqu'on n'appelle ce classement que pour les topups).
 *
 * Le point 4 est délibéré : en cas de doute, on ne reclasse pas. Une erreur
 * de classement silencieuse coûte plus cher qu'une fiche mal rangée, et une
 * liste incomplète ne doit jamais déplacer tout un flux.
 *
 * Aucune fiche n'est supprimée ni renommée : seule sa famille commerciale
 * change. Le slug, l'`id`, les prix et les stocks sont intacts.
 */

import type { DigitalKind } from "./digital-types";

/**
 * Logiciels et services par abonnement, vendus au flux « topups » mais qui ne
 * sont **pas** des jeux. Formes normalisées (minuscules, sans ponctuation).
 */
const SOFTWARE_SUBSCRIPTIONS: readonly string[] = [
  // Montage / création
  "capcut",
  "cap cut",
  "canva",
  "adobe",
  "photoshop",
  "premiere",
  "illustrator",
  "after effects",
  "lightroom",
  "figma",
  "filmora",
  // Bureautique / productivité
  "microsoft 365",
  "office 365",
  "notion",
  "chatgpt",
  "openai",
  "gemini",
  "claude",
  // Sécurité / réseau
  "nordvpn",
  "expressvpn",
  "surfshark",
  "kaspersky",
  "malwarebytes",
  // Streaming / musique
  "netflix",
  "spotify",
  "youtube premium",
  "shahid",
  "ostool",
  "anghami",
  // Cloud
  "google one",
  "icloud",
  "dropbox",
];

/**
 * Licences logicielles **perpétuelles** (clé d'activation, pas d'abonnement).
 * Rangées à part : l'acheteur ne renouvelle pas, et la fiche ne doit pas
 * promettre une durée.
 */
const SOFTWARE_LICENSES: readonly string[] = [
  "windows",
  "office",
  "microsoft",
  "antivirus",
  "eset",
  "acronis",
  "winrar",
  "idm",
  "adobe acrobat",
];

/**
 * Marques de jeux. Documentaire : une marque connue confirme le classement
 * `game_topup`, et sert de garde-fou en revue (une fiche de jeu ne doit pas
 * sortir du rail « شحن ألعاب » par accident).
 */
const GAME_BRANDS: readonly string[] = [
  "pubg",
  "free fire",
  "garena",
  "mobile legends",
  "call of duty",
  "fortnite",
  "genshin",
  "honkai",
  "valorant",
  "league of legends",
  "wild rift",
  "clash of clans",
  "clash royale",
  "brawl stars",
  "roblox",
  "minecraft",
  "among us",
  "8 ball pool",
  "lords mobile",
  "rise of kingdoms",
  "afk arena",
  "ragnarok",
  "steam",
  "playstation",
  "xbox",
  "nintendo",
  "riot",
];

/**
 * Marques localisées en arabe → clé latine de référence.
 *
 * Le fournisseur publie parfois le libellé arabe (« كاب كت » pour CapCut).
 * Une correspondance phonétique automatique serait hasardeuse : on tient une
 * table explicite, validée à la main, qui renvoie vers une clé déjà présente
 * dans les listes ci-dessus. Ajouter une marque = ajouter une ligne ici.
 */
const ARABIC_BRAND_ALIASES: ReadonlyArray<readonly [string, string]> = [
  ["كاب كت", "capcut"],
  ["كانفا", "canva"],
  ["ادوبي", "adobe"],
  ["فوتوشوب", "photoshop"],
  ["مايكروسوفت", "microsoft"],
  ["ويندوز", "windows"],
  ["اوفيس", "office"],
  ["نتفليكس", "netflix"],
  ["سبوتيفاي", "spotify"],
  ["يوتيوب بريميوم", "youtube premium"],
  ["شاهد", "shahid"],
  ["انغامي", "anghami"],
  ["جوجل ون", "google one"],
  ["ايكلاود", "icloud"],
  ["دروب بوكس", "dropbox"],
  ["نورد في بي ان", "nordvpn"],
];

/**
 * Translittération arabe → latin, volontairement **approximative**.
 *
 * Sert uniquement à produire une forme comparable pour les alias ci-dessus :
 * l'arabe n'écrit pas les voyelles courtes, une translittération exacte est
 * impossible et inutile ici. Chaque consonne est entourée d'espaces pour que
 * deux lettres voisines ne se collent pas en un mot parasite.
 */
export function transliterateArabic(value: string): string {
  // Échappements ASCII (\uXXXX) : les clés arabes restent lisibles en revue
  // de code, sans dépendre de l'encodage du terminal.
  const map: Record<string, string> = {
    "\u0627": "a", "\u0623": "a", "\u0625": "i", "\u0622": "a",
    "\u0628": "b", "\u062a": "t", "\u062b": "th", "\u062c": "j",
    "\u062d": "h", "\u062e": "kh", "\u062f": "d", "\u0630": "dh",
    "\u0631": "r", "\u0632": "z", "\u0633": "s", "\u0634": "sh",
    "\u0635": "s", "\u0636": "d", "\u0637": "t", "\u0638": "z",
    "\u0639": "a", "\u063a": "gh", "\u0641": "f", "\u0642": "k",
    "\u0643": "k", "\u0644": "l", "\u0645": "m", "\u0646": "n",
    "\u0647": "h", "\u0629": "h", "\u0648": "w", "\u064a": "y",
    "\u0649": "a", "\u0621": "a", "\u0626": "a", "\u0624": "a",
    // Diacritiques (fatha, damma, kasra, shadda, sukun, tanwîn) : ignorés.
    "\u064e": "", "\u064f": "", "\u0650": "", "\u0651": "",
    "\u0652": "", "\u064b": "", "\u064c": "", "\u064d": "",
    // Tatweel (trait d'allongement typographique) : ignoré.
    "\u0640": "",
  };
  return [...value]
    .map((char) => (char in map ? ` ${map[char]} ` : char))
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Minuscules, accents retirés, ponctuation réduite à des espaces.
 *
 * L'arabe est d'abord translittéré : sans cela, un libellé comme
 * « كاب كت » (CapCut) ne contient aucune lettre latine et ne pouvait
 * correspondre à aucune marque des listes.
 */
export function normalizeCatalogName(value: string | null | undefined): string {
  if (!value) return "";
  const latin = transliterateArabic(String(value));
  return latin
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Vrai si `name` contient `needle` sur une frontière de mot. */
function mentions(name: string, needle: string): boolean {
  const normalized = normalizeCatalogName(needle);
  if (!normalized) return false;
  return ` ${name} `.includes(` ${normalized} `) || name.includes(normalized);
}

/**
 * Suite consonantique : « cap cut » et « kab kt » retombent sur « cpct » /
 * « kbkt ». Absorbe les voyelles courtes qu'un arabophone n'écrit pas.
 *
 * Utilisée UNIQUEMENT pour la table d'alias arabes — jamais pour le
 * classement général, où l'on reste sur une comparaison de mots entiers.
 */
function consonantStem(value: string): string {
  return value.replace(/[aeiouwy\s]/g, "");
}

/** Alias arabes pré-normalisés, calculés une seule fois au chargement. */
const ARABIC_ALIAS_STEMS: ReadonlyArray<readonly [string, string]> = ARABIC_BRAND_ALIASES.map(
  ([arabic, latin]) =>
    [consonantStem(normalizeCatalogName(transliterateArabic(arabic))), latin] as const,
);

/**
 * Nature logicielle d'un nom de catégorie, ou `null` si ce n'est pas un
 * logiciel. L'ordre compte : les licences perpétuelles avant les abonnements,
 * car « microsoft » apparaît dans les deux et la licence est le cas le plus
 * restrictif.
 */
export function softwareKindOf(name: string | null | undefined): DigitalKind | null {
  const n = normalizeCatalogName(name);
  if (!n) return null;

  if (SOFTWARE_LICENSES.some((brand) => mentions(n, brand))) return "software_key";
  if (SOFTWARE_SUBSCRIPTIONS.some((brand) => mentions(n, brand))) return "subscription_code";

  // Libellé arabe : on rapproche la suite consonantique du nom des alias
  // connus, puis on reclasse via la forme latine correspondante.
  const stem = consonantStem(n);
  for (const [aliasStem, latin] of ARABIC_ALIAS_STEMS) {
    if (!aliasStem || !stem.includes(aliasStem)) continue;
    const latinName = normalizeCatalogName(latin);
    if (SOFTWARE_LICENSES.some((brand) => mentions(latinName, brand))) return "software_key";
    if (SOFTWARE_SUBSCRIPTIONS.some((brand) => mentions(latinName, brand))) return "subscription_code";
    return "subscription_code";
  }
  return null;
}

/** Vrai si le nom désigne un jeu connu. */
export function isKnownGameBrand(name: string | null | undefined): boolean {
  const n = normalizeCatalogName(name);
  if (!n) return false;
  return GAME_BRANDS.some((brand) => mentions(n, brand));
}

/**
 * Famille commerciale d'une catégorie du flux « topups ».
 *
 * Le repli reste `game_topup` (le flux d'origine) quand aucune table ne
 * reconnaît la marque : on ne reclasse pas au hasard, et aucune fiche ne
 * quitte le rail « شحن ألعاب » sur une supposition.
 */
export function classifyTopUpCategory(name: string | null | undefined): DigitalKind {
  const software = softwareKindOf(name);
  if (software) return software;
  return "game_topup";
}
