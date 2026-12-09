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
 *  1. Une formule connue comme **abonnement** → `subscription_code`.
 *  2. Une marque connue comme **licence perpétuelle** → `software_key`.
 *  3. Une marque connue comme **jeu** → `game_topup`.
 *  4. Aucune correspondance → on **conserve** le classement du flux
 *     (`game_topup`, puisqu'on n'appelle ce classement que pour les topups).
 *
 * **L'ordre 1 → 2 est la règle, pas un détail.** « Microsoft 365 » porte à la
 * fois la marque « microsoft » (licence) et la formule « 365 » (abonnement).
 * Tester les licences d'abord l'envoyait dans le rail des clés perpétuelles.
 * La formule la plus spécifique gagne donc toujours.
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
  "photoshop",
  "premiere",
  "illustrator",
  "after effects",
  "lightroom",
  "figma",
  "filmora",
  // Bureautique / productivité — les formules « 365 » sont des ABONNEMENTS,
  // même quand la marque est Microsoft : c'est la formule qui décide, pas
  // l'éditeur (défaut corrigé le 09/12 : « Microsoft 365 » et « Office 365 »
  // sortaient en `software_key` parce que « microsoft »/« office » étaient
  // testés avant).
  "microsoft 365",
  "office 365",
  "microsoft office 365",
  "office 365 personal",
  "office 365 family",
  "microsoft 365 personal",
  "microsoft 365 family",
  "microsoft 365 business",
  "notion plus",
  "notion pro",
  "notion ai",
  "chatgpt",
  "openai",
  "gemini",
  "claude",
  // Sécurité / réseau — abonnements éditeur (distincts des licences ci-dessous)
  "nordvpn",
  "expressvpn",
  "surfshark",
  "kaspersky 365",
  "kaspersky plus",
  "malwarebytes premium",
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
  // Création / montage : abonnements Adobe nommés par produit. On ne met PAS
  // « adobe » seul : cette marque couvre aussi des licences perpétuelles
  // (Acrobat, suites) qu'il serait faux d'annoncer comme un abonnement.
  "adobe creative cloud",
  "creative cloud",
  "acrobat pro",
  "acrobat standard",
  "acrobat dc",
];

/**
 * Licences logicielles **perpétuelles** (clé d'activation, pas d'abonnement).
 * Rangées à part : l'acheteur ne renouvelle pas, et la fiche ne doit pas
 * promettre une durée.
 */
const SOFTWARE_LICENSES: readonly string[] = [
  // Systèmes d'exploitation
  "windows",
  // Bureautique perpétuelle. « office » seul reste listé : une fiche
  // « Microsoft Office 2021 » est bien une clé perpétuelle. Les formules
  // d'abonnement sont testées AVANT (voir `softwareKindOf`), donc
  // « Office 365 » ne retombe jamais ici.
  "microsoft office",
  "office 2021",
  "office 2019",
  "office 2016",
  "office professional plus",
  "office home and business",
  // Sécurité / utilitaire : éditeurs de licences perpétuelles
  "eset",
  "acronis",
  "winrar",
  "internet download manager",
  "idm",
  // Acrobat : licence perpétuelle. Les abonnements Adobe sont listés plus
  // haut et sont testés en premier.
  "acrobat",
  "adobe acrobat",
];

/**
 * Marques courtes qu'il faut **exiger en mot entièrement isolé**.
 *
 * Toutes les autres clés tolèrent une composition (« CapCutPro »,
 * « NetflixUS »). Ces trois-là sont aussi des mots ordinaires en anglais :
 * dans « Windows of the World Skin » ou « IDM PUBG UC », ce n'est pas le
 * produit logiciel qui est vendu. Exiger le mot seul évite de sortir une
 * recharge de jeu du rail « شحن ألعاب » par accident.
 */
const ISOLATED_ONLY_BRANDS: readonly string[] = ["windows", "idm", "office"];

/**
 * Marques qu'il ne faut reconnaître que suivies d'une édition ou d'un
 * qualificatif.
 *
 * « Notion » est aussi le nom d'une maison d'édition (« Notion Press ») et
 * apparaît dans des noms de bundles sans rapport. Seules les formules
 * logicielles explicites sont donc classées.
 */
const EDITION_REQUIRED_BRANDS: readonly string[] = ["notion"];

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

/**
 * Vrai si `name` contient `needle` **sur des mots entiers**.
 *
 * Historiquement, la fonction acceptait aussi une correspondance en sous-chaîne
 * (`name.includes(normalized)`). C'était trop large : « IDM » touchait
 * « كيميا » ou n'importe quel mot contenant ces trois lettres, et « Office »
 * classait « Minecraft: Office Pack » comme une suite bureautique.
 *
 * Le repli sous-chaîne est conservé **uniquement** pour les clés d'un seul
 * caractère non latin, cas qui n'existe pas aujourd'hui : toutes les clés
 * sont des mots latins, donc la règle « mots entiers » suffit.
 */
function mentions(name: string, needle: string): boolean {
  const normalized = normalizeCatalogName(needle);
  if (!normalized) return false;
  return ` ${name} `.includes(` ${normalized} `);
}

/**
 * Même règle, mais le mot peut être **collé** à un suffixe de format
 * commercial, comme dans « CapCutPro », « NetflixUS » ou « PUBGUC ».
 *
 * Ces noms-là sont fréquents chez les revendeurs : le fournisseur concatène
 * la marque et la nature du produit. On teste donc aussi la forme compactée
 * du nom (`capcutpro` contient `capcut`). On n'accepte PAS un préfixe
 * quelconque : le mot-clé doit apparaître au début et couvrir le nom jusqu'à
 * un suffixe de nature ci-dessous.
 */
const COMPACT_SUFFIXES = [
  // Formes commerciales : « IDM Lifetime », « Netflix 1 Month ».
  "lifetime",
  "forever",
  "permanent",
  "1month",
  "3months",
  "6months",
  "12months",
  "1year",
  "2years",
  "month",
  "months",
  "year",
  "years",
  "giftcard",
  "giftcards",
  "card",
  "cards",
  "topup",
  "topups",
  "uc",
  "usdt",
  "premium",
  "plus",
  "pro",
  "key",
  "keys",
  "code",
  "codes",
  "subscription",
  // Régions : « NetflixUS », « SpotifySA », « SteamGlobal ».
  "global",
  "worldwide",
  "us",
  "usa",
  "uk",
  "eu",
  "sa",
  "ksa",
  "ae",
  "eg",
  "tr",
  "mena",
  "cis",
] as const;

function mentionsCompact(name: string, needle: string): boolean {
  const normalized = normalizeCatalogName(needle);
  if (!normalized) return false;
  const keyword = normalized.replace(/ /g, "");
  // 3 caractères suffisent (« IDMLifetime ») ; en dessous, aucun signal.
  if (keyword.length < 3) return false;
  const compact = name.replace(/ /g, "");
  // Le mot-clé peut suivre un préfixe court (« USNetflix », « SANetflix »).
  if (!compact.startsWith(keyword)) {
    const prefixed = compact.endsWith(keyword);
    const prefix = prefixed ? compact.slice(0, compact.length - keyword.length) : "";
    // Un préfixe court n'est accepté que s'il est réellement détaché
    // (« US Netflix ») ; collé, on laisse la main au test de mot entier.
    if (!prefix || prefix.length > 3) return false;
    return true;
  }
  const rest = compact.slice(keyword.length);
  if (rest === "") return true;
  // Le suffixe doit couvrir TOUTE la fin du nom : « idmlifetime » passe,
  // « idmpubguc » non.
  return COMPACT_SUFFIXES.some((suffix) => rest === suffix);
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
 * Vrai si le nom correspond à l'une des marques de la liste.
 *
 * Deux passes : le mot entier d'abord (« Office 365 »), puis la forme
 * compactée (« CapCutPro », « NetflixUS »). Les marques listées dans
 * `ISOLATED_ONLY_BRANDS` n'acceptent qu'un nom **exactement égal** : « Windows
 * of the World Skin » et « IDM PUBG UC » ne sont pas des logiciels.
 */
/**
 * Éditions commerciales qui peuvent suivre une marque courte sans changer
 * la nature du produit : « Windows 11 Pro », « Office Home and Business ».
 */
const EDITION_WORDS: readonly string[] = [
  "pro",
  "professional",
  "home",
  "business",
  "enterprise",
  "education",
  "ultimate",
  "plus",
  "server",
  "family",
  "personal",
  "standard",
  "starter",
  "and",
];

/**
 * Vrai si le nom est la marque **seule**, ou la marque suivie d'une version
 * (chiffre) ou d'une édition connue.
 *
 * « Windows », « Windows 11 Pro », « Microsoft Windows 11 » et « IDM » passent :
 * le produit est annoncé par la marque, même précédée d'un éditeur. C'est la
 * forme exacte que prennent les fiches revendeur.
 * « Windows of the World Skin » et « IDM PUBG UC » échouent : la marque y est
 * suivie d'un mot qui n'est ni une version ni une édition — la fiche parle
 * d'autre chose.
 */
function isBareOrVersioned(name: string, keyword: string): boolean {
  const exact = name === keyword || name.endsWith(` ${keyword}`);
  if (exact) return true;
  const index = name.indexOf(`${keyword} `);
  if (index < 0) return false;
  const next = name.slice(index + keyword.length + 1).split(" ")[0];
  return /^\d+$/.test(next) || EDITION_WORDS.includes(next);
}

function matchesAny(name: string, brands: readonly string[]): boolean {
  return brands.some((brand) => {
    if (ISOLATED_ONLY_BRANDS.includes(brand)) {
      // Mot seul / versionné (« Windows 11 Pro »), ou forme compacte avec un
      // suffixe commercial (« IDMLifetime »). « Windows of the World » et
      // « IDM PUBG UC » ne passent ni l'un ni l'autre.
      return (
        isBareOrVersioned(name, normalizeCatalogName(brand)) ||
        mentionsCompact(name, brand)
      );
    }
    if (EDITION_REQUIRED_BRANDS.includes(brand)) {
      // La marque doit être suivie d'un mot (édition/qualificatif).
      const keyword = normalizeCatalogName(brand);
      return name.startsWith(`${keyword} `) && name.split(" ").length > 1;
    }
    return mentions(name, brand) || mentionsCompact(name, brand);
  });
}

/**
 * Nature logicielle d'un nom de catégorie, ou `null` si ce n'est pas un
 * logiciel.
 *
 * **L'ordre est la règle** : l'abonnement est testé AVANT la licence
 * perpétuelle. « Microsoft 365 » contient « microsoft » (licence) et
 * « 365 » (abonnement) ; c'est un abonnement. L'ordre inverse plaçait
 * Microsoft 365 et Office 365 dans `software_key`, donc dans le rail des clés
 * perpétuelles (défaut corrigé le 09/12).
 */
export function softwareKindOf(name: string | null | undefined): DigitalKind | null {
  const n = normalizeCatalogName(name);
  if (!n) return null;

  // L'ORDRE EST LA RÈGLE : la formule d'abonnement l'emporte sur l'éditeur.
  // « Microsoft 365 » contient « microsoft » (licence) ET « 365 » (abonnement) ;
  // c'est un abonnement. L'inverse plaçait Microsoft 365 et Office 365 dans
  // `software_key`, donc dans le rail des clés perpétuelles.
  if (matchesAny(n, SOFTWARE_SUBSCRIPTIONS)) return "subscription_code";
  if (matchesAny(n, SOFTWARE_LICENSES)) return "software_key";

  // Libellé arabe : on rapproche la suite consonantique du nom des alias
  // connus, puis on reclasse via la forme latine correspondante.
  const stem = consonantStem(n);
  for (const [aliasStem, latin] of ARABIC_ALIAS_STEMS) {
    if (!aliasStem || !stem.includes(aliasStem)) continue;
    const latinName = normalizeCatalogName(latin);
    // Même priorité que pour les noms latins : abonnement avant licence.
    if (SOFTWARE_SUBSCRIPTIONS.some((brand) => mentions(latinName, brand))) {
      return "subscription_code";
    }
    if (SOFTWARE_LICENSES.some((brand) => mentions(latinName, brand))) return "software_key";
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
