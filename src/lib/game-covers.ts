/**
 * Couvertures de jeux — visuels locaux des fiches `/codes`.
 *
 * Le catalogue FazerCards ne fournit AUCUNE image : les 120 fiches de la
 * vitrine s'affichaient donc avec une simple pastille d'initiales. Or un
 * magasin de clés de jeux vit de ses visuels : le client reconnaît une
 * jaquette avant de lire un titre.
 *
 * Choix structurants :
 *  - **Fichiers locaux** (`public/game-covers/<slug>.jpg`, 600×900, ~70 Ko) :
 *    aucune requête vers un site tiers (CSP `img-src 'self'`, RGPD, pas de
 *    lien mort quand un CDN change d'URL), et un rendu instantané ;
 *  - **Correspondance par mots-clés** : le slug et le titre viennent du
 *    fournisseur et changent (« 7 Days to Die », « 7 Days To Die (PC) »…).
 *    On normalise (minuscules, sans accents, ponctuation → espaces) puis on
 *    cherche la clé la plus LONGUE d'abord, pour que « age of mythology
 *    retold » ne soit pas capté par « age of mythology » ;
 *  - **Aucune invention** : une fiche sans correspondance renvoie `null` et
 *    le composant dessine un visuel de repli (dégradé + initiales). On ne
 *    colle jamais la jaquette d'un autre jeu sur une fiche.
 *
 * Module PUR (aucun import Node/Next) : il est importable par un composant
 * client comme par un test `node --test`.
 */

/** Une jaquette : le fichier local + les mots-clés qui la désignent. */
export interface GameCover {
  /** Chemin public servi par Next (`/game-covers/...`). */
  file: string;
  /** Mots-clés normalisés (minuscules, sans accent, espaces simples). */
  keys: string[];
  /**
   * Formules à exclure AVANT toute correspondance.
   *
   * Le catalogue contient des jeux dont le titre COMMENCE par celui d'un
   * autre : « Mobile Legends » (MOBA) et « Mobile Legends: Adventure »
   * (idle game) sont deux produits distincts. Sans exclusion, la seconde
   * fiche porterait le visuel de la première.
   */
  excludes?: string[];
}

/**
 * Table des jaquettes disponibles.
 *
 * Ajouter un jeu = déposer `public/game-covers/<slug>.jpg` (portrait 2:3)
 * puis ajouter une entrée ici. Aucun autre fichier à modifier.
 */
export const GAME_COVERS: GameCover[] = [
  {
    file: "/game-covers/7-days-to-die.jpg",
    keys: ["7 days to die", "seven days to die"],
  },
  {
    file: "/game-covers/abyssus.jpg",
    keys: ["abyssus"],
  },
  {
    file: "/game-covers/ace-attorney-investigations-collection.jpg",
    keys: [
      "ace attorney investigations collection",
      "ace attorney investigations",
      "ace attorney",
    ],
  },
  {
    file: "/game-covers/against-the-storm.jpg",
    keys: ["against the storm"],
  },
  {
    file: "/game-covers/age-of-mythology-retold.jpg",
    keys: ["age of mythology retold", "age of mythology"],
  },
  {
    file: "/game-covers/pubg-mobile.jpg",
    keys: ["pubg mobile", "pubg"],
  },
  {
    file: "/game-covers/pubg-new-state.jpg",
    keys: ["pubg new state", "new state"],
  },
  {
    file: "/game-covers/genshin-impact.jpg",
    keys: ["genshin impact", "genshin"],
  },
  {
    file: "/game-covers/valorant.jpg",
    keys: ["valorant"],
  },
  {
    file: "/game-covers/call-of-duty-mobile.jpg",
    keys: ["call of duty mobile", "cod mobile", "call of duty"],
  },
  {
    file: "/game-covers/alan-wake-2.jpg",
    keys: ["alan wake 2", "alan wake ii", "alan wake"],
  },
  {
    file: "/game-covers/borderlands-3.jpg",
    // « borderlands » nu capturerait Borderlands 4 / 2 / Pre-Sequel :
    // chaque épisode a sa jaquette, les autres tombent sur le repli neutre.
    keys: ["borderlands 3"],
    excludes: ["borderlands 4", "borderlands 2", "borderlands the pre sequel"],
  },
  {
    file: "/game-covers/borderlands-4.jpg",
    keys: ["borderlands 4"],
    excludes: ["borderlands 3"],
  },
  {
    file: "/game-covers/battlefield-4.jpg",
    keys: ["battlefield 4", "battlefield iv"],
    excludes: ["battlefield 2042", "battlefield 1", "battlefield v", "battlefield 5"],
  },
  {
    file: "/game-covers/the-sims-4.jpg",
    keys: ["the sims 4", "sims 4"],
    excludes: ["the sims 3"],
  },
  {
    file: "/game-covers/among-us.jpg",
    keys: ["among us"],
  },
  {
    file: "/game-covers/warhammer-40-000-space-marine-2.jpg",
    // Clé complète uniquement : un exclude « space marine » serait un
    // PRÉFIXE de « space marine 2 » et s'auto-exclurait (le padded
    // « space marine 2 » contient « space marine␣ »).
    keys: ["warhammer 40 000 space marine 2", "warhammer 40000 space marine 2"],
  },
  {
    file: "/game-covers/dark-souls-remastered.jpg",
    keys: ["dark souls remastered", "dark souls remaster"],
    excludes: ["dark souls ii", "dark souls 2", "dark souls iii", "dark souls 3"],
  },
  {
    file: "/game-covers/dark-souls-ii-scholar-of-the-first-sin.jpg",
    keys: ["dark souls ii", "dark souls 2", "scholar of the first sin"],
    excludes: ["dark souls iii", "dark souls 3", "dark souls remastered"],
  },
  {
    file: "/game-covers/age-of-empires-ii-definitive-edition.jpg",
    // Clé par épisode : AoE Online/Mobile, III et IV ont leurs propres fiches.
    keys: ["age of empires ii", "age of empires 2"],
    excludes: ["age of empires iv", "age of empires 4", "age of empires iii"],
  },
  {
    file: "/game-covers/crusader-kings-iii.jpg",
    keys: ["crusader kings iii", "crusader kings 3"],
    excludes: ["crusader kings ii"],
  },
  {
    file: "/game-covers/code-vein.jpg",
    keys: ["code vein"],
  },
  {
    file: "/game-covers/castlevania-anniversary-collection.jpg",
    // Clé exacte : Advance/Dominus Collection sont des produits distincts
    // qui doivent garder leur repli neutre.
    keys: ["castlevania anniversary collection"],
  },
  {
    file: "/game-covers/beyond-two-souls.jpg",
    keys: ["beyond two souls", "beyond: two souls"],
  },
  {
    file: "/game-covers/space-engineers.jpg",
    keys: ["space engineers"],
  },
  {
    file: "/game-covers/squad.jpg",
    keys: ["squad"],
    // « squadron » (Ace Combat, Squadron 42…) contient « squad » en
    // sous-chaîne mais jamais en mot entier : le matching à mots entiers
    // suffit, on exclut quand même par prudence.
    excludes: ["squadron 42", "squadron"],
  },
  {
    file: "/game-covers/construction-simulator.jpg",
    keys: ["construction simulator"],
  },
  {
    file: "/game-covers/sniper-ghost-warrior-3.jpg",
    // Contracts / Contracts 2 sont des jeux distincts : repli neutre pour eux.
    keys: ["sniper ghost warrior 3"],
    excludes: ["sniper ghost warrior contracts"],
  },
  {
    file: "/game-covers/dayz.jpg",
    keys: ["dayz"],
  },
  {
    file: "/game-covers/arma-3.jpg",
    keys: ["arma 3"],
    excludes: ["arma reforger"],
  },
  {
    file: "/game-covers/snowrunner.jpg",
    keys: ["snowrunner"],
  },
  {
    file: "/game-covers/american-truck-simulator.jpg",
    keys: ["american truck simulator", "american truck"],
  },
  {
    file: "/game-covers/baldurs-gate-3.jpg",
    keys: ["baldurs gate 3", "baldurs gate iii", "baldur s gate 3", "baldur s gate"],
  },
  {
    file: "/game-covers/black-myth-wukong.jpg",
    keys: ["black myth wukong", "black myth"],
  },
  {
    file: "/game-covers/call-of-duty-black-ops-6.jpg",
    keys: ["black ops 6", "call of duty black ops", "call of duty"],
  },
  {
    file: "/game-covers/cyberpunk-2077.jpg",
    keys: ["cyberpunk 2077", "cyberpunk"],
  },
  {
    file: "/game-covers/ea-sports-fc-25.jpg",
    keys: ["ea sports fc 25", "ea sports fc", "fifa 25", "fifa"],
  },
  {
    file: "/game-covers/elden-ring.jpg",
    keys: ["elden ring", "shadow of the erdtree"],
  },
  {
    file: "/game-covers/euro-truck-simulator-2.jpg",
    keys: ["euro truck simulator 2", "euro truck simulator", "euro truck"],
  },
  {
    file: "/game-covers/god-of-war-ragnarok.jpg",
    keys: ["god of war ragnarok", "god of war"],
  },
  {
    file: "/game-covers/grand-theft-auto-v.jpg",
    keys: ["grand theft auto v", "grand theft auto 5", "gta v", "gta 5", "gta"],
  },
  {
    file: "/game-covers/helldivers-2.jpg",
    keys: ["helldivers 2", "helldivers ii", "helldivers"],
  },
  {
    file: "/game-covers/hogwarts-legacy.jpg",
    keys: ["hogwarts legacy", "hogwarts"],
  },
  {
    file: "/game-covers/minecraft.jpg",
    keys: ["minecraft"],
  },
  {
    file: "/game-covers/palworld.jpg",
    keys: ["palworld"],
  },
  {
    file: "/game-covers/red-dead-redemption-2.jpg",
    keys: ["red dead redemption 2", "red dead redemption ii", "red dead redemption", "rdr2"],
  },
  {
    file: "/game-covers/rust.jpg",
    keys: ["rust"],
  },
  {
    file: "/game-covers/free-fire.jpg",
    keys: ["free fire", "garena free fire", "freefire"],
  },
  {
    file: "/game-covers/mobile-legends.jpg",
    // Visuel de marque (logo officiel) : un MOBA n'a pas de jaquette 2:3.
    keys: ["mobile legends", "mobile legends bang bang", "mlbb"],
    excludes: ["mobile legends adventure"],
  },
  {
    file: "/game-covers/the-witcher-3.jpg",
    keys: ["the witcher 3 wild hunt", "witcher 3", "the witcher"],
  },

  /* ----- Marques : cartes cadeaux, abonnements, recharges de monnaie ----- */
  // Ces fiches n'ont pas de « jaquette » : elles portent le visuel de la
  // marque (déjà livré dans /digital-products), présenté en portrait.
  {
    file: "/game-covers/brand-steam.jpg",
    keys: ["steam wallet", "steam"],
  },
  {
    file: "/game-covers/brand-playstation.jpg",
    keys: ["playstation store", "playstation network", "psn", "playstation"],
  },
  {
    file: "/game-covers/brand-xbox.jpg",
    keys: ["xbox live", "xbox"],
  },
  {
    file: "/game-covers/brand-xbox-game-pass.jpg",
    keys: ["xbox game pass", "game pass"],
  },
  {
    file: "/game-covers/brand-google-play.jpg",
    keys: ["google play"],
  },
  {
    file: "/game-covers/brand-amazon.jpg",
    keys: ["amazon"],
  },
  {
    file: "/game-covers/brand-spotify.jpg",
    keys: ["spotify premium", "spotify"],
  },
  {
    file: "/game-covers/brand-nvidia.jpg",
    keys: ["nvidia geforce", "geforce now", "nvidia"],
  },
  {
    file: "/game-covers/brand-roblox.jpg",
    keys: ["roblox robux", "robux", "roblox"],
  },
  {
    file: "/game-covers/brand-airbnb.jpg",
    keys: ["airbnb"],
  },

  /* --- Cartes-cadeaux & abonnements : visuels officiels des cartes. --- */
  {
    file: "/game-covers/brand-itunes.jpg",
    keys: ["app store itunes", "app store", "itunes"],
  },
  {
    file: "/game-covers/brand-netflix.jpg",
    keys: ["netflix"],
  },
  {
    file: "/game-covers/brand-nintendo.jpg",
    keys: ["nintendo eshop", "nintendo"],
  },
  {
    file: "/game-covers/brand-battle-net.jpg",
    keys: ["battle net", "blizzard"],
  },
  {
    file: "/game-covers/brand-razer-gold.jpg",
    keys: ["razer gold"],
  },
  {
    file: "/game-covers/brand-riot.jpg",
    keys: ["riot access", "riot"],
  },
  {
    file: "/game-covers/brand-discord.jpg",
    keys: ["discord nitro", "discord"],
  },
  {
    file: "/game-covers/brand-fortnite.jpg",
    keys: ["fortnite", "v bucks", "vbucks"],
  },
  {
    file: "/game-covers/brand-tiktok.jpg",
    keys: ["tiktok", "tik tok"],
  },
  {
    file: "/game-covers/brand-binance.jpg",
    keys: ["binance"],
  },
  {
    file: "/game-covers/brand-ea.jpg",
    keys: ["electronic arts", "ea"],
    excludes: ["ea sports"],
  },
  {
    file: "/game-covers/brand-pubg-gcoin.jpg",
    keys: ["pubg battlegrounds", "g coin", "gcoin"],
  },
  {
    file: "/game-covers/brand-adobe.jpg",
    keys: ["adobe", "creative cloud"],
  },
  {
    file: "/game-covers/brand-airalo.jpg",
    keys: ["airalo"],
  },
  {
    file: "/game-covers/brand-capcut.jpg",
    keys: ["capcut", "cap cut"],
  },

  /* --- Recharges & clés : jaquettes / key arts officiels des jeux. --- */
  {
    file: "/game-covers/honkai-star-rail.jpg",
    keys: ["honkai star rail", "star rail"],
  },
  {
    file: "/game-covers/zenless-zone-zero.jpg",
    keys: ["zenless zone zero", "zenless"],
  },
  {
    file: "/game-covers/wuthering-waves.jpg",
    keys: ["wuthering waves", "wuthering"],
  },
  {
    file: "/game-covers/honor-of-kings.jpg",
    keys: ["honor of kings"],
  },
  {
    file: "/game-covers/wild-rift.jpg",
    keys: ["wild rift"],
  },
  {
    file: "/game-covers/arena-breakout.jpg",
    keys: ["arena breakout"],
  },
  {
    file: "/game-covers/mobile-legends-adventure.jpg",
    keys: ["mobile legends adventure"],
  },
  {
    file: "/game-covers/blood-strike.jpg",
    keys: ["blood strike"],
  },
  {
    file: "/game-covers/delta-force.jpg",
    keys: ["delta force"],
  },
  {
    file: "/game-covers/league-of-legends.jpg",
    keys: ["league of legends"],
    excludes: ["wild rift"],
  },
  {
    file: "/game-covers/apex-legends.jpg",
    keys: ["apex legends"],
  },
  {
    file: "/game-covers/asphalt-9.jpg",
    keys: ["asphalt 9", "asphalt legends", "asphalt"],
  },
  {
    file: "/game-covers/destiny-rising.jpg",
    keys: ["destiny rising"],
  },
  {
    file: "/game-covers/stumble-guys.jpg",
    keys: ["stumble guys"],
  },
  {
    file: "/game-covers/marvel-rivals.jpg",
    keys: ["marvel rivals"],
  },
  {
    file: "/game-covers/once-human.jpg",
    keys: ["once human"],
  },
  {
    file: "/game-covers/lords-mobile.jpg",
    keys: ["lords mobile"],
  },
  {
    file: "/game-covers/yalla-ludo.jpg",
    keys: ["yalla ludo"],
  },
  {
    file: "/game-covers/whiteout-survival.jpg",
    keys: ["whiteout survival", "whiteout"],
  },
  {
    file: "/game-covers/azur-lane.jpg",
    keys: ["azur lane"],
  },
  {
    file: "/game-covers/8-ball-pool.jpg",
    keys: ["8 ball pool", "8 ball"],
  },
  {
    file: "/game-covers/bigo-live.jpg",
    keys: ["bigo live", "bigo"],
  },
  {
    file: "/game-covers/honkai-impact-3rd.jpg",
    keys: ["honkai impact 3rd", "honkai impact"],
  },
  {
    file: "/game-covers/forza-horizon-5.jpg",
    keys: ["forza horizon 5", "forza horizon", "forza"],
  },
  {
    file: "/game-covers/sekiro.jpg",
    keys: ["sekiro"],
  },
  {
    file: "/game-covers/resident-evil-4.jpg",
    keys: ["resident evil 4"],
  },
  {
    file: "/game-covers/resident-evil-2.jpg",
    keys: ["resident evil 2"],
  },
  {
    file: "/game-covers/resident-evil-village.jpg",
    keys: ["resident evil village", "resident evil 8"],
  },
  {
    file: "/game-covers/monster-hunter-world.jpg",
    keys: ["monster hunter world"],
  },
  {
    file: "/game-covers/marvel-s-spider-man-remastered.jpg",
    keys: ["spider man remastered", "spider man"],
  },
  {
    file: "/game-covers/metro-exodus.jpg",
    keys: ["metro exodus"],
  },
  {
    file: "/game-covers/the-elder-scrolls-v-skyrim.jpg",
    keys: ["skyrim", "elder scrolls v"],
  },
  {
    file: "/game-covers/tekken-8.jpg",
    keys: ["tekken 8"],
  },
  {
    file: "/game-covers/starfield.jpg",
    keys: ["starfield"],
  },
];

/**
 * Normalise un texte pour la comparaison : minuscules, accents retirés,
 * toute ponctuation remplacée par une espace.
 */
export function normalizeCoverKey(value: string): string {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/** Toutes les clés, de la plus longue à la plus courte (précision d'abord). */
const SORTED_KEYS: { key: string; file: string; excludes: string[] }[] = GAME_COVERS.flatMap(
  (cover) =>
    cover.keys.map((key) => ({
      key: normalizeCoverKey(key),
      file: cover.file,
      excludes: (cover.excludes ?? []).map(normalizeCoverKey),
    })),
).sort((a, b) => b.key.length - a.key.length);

/**
 * Jaquette d'une fiche, ou `null` si le jeu n'a pas de visuel local.
 *
 * Le texte analysé est le slug (tirets → espaces) PUIS le titre anglais et
 * arabe : le titre FazerCards d'une clé est « Game Key — 7 Days to Die »,
 * le nom du jeu y est donc toujours présent.
 */
export function gameCoverFor(input: {
  slug?: string | null;
  titleEn?: string | null;
  titleAr?: string | null;
  platform?: string | null;
}): string | null {
  /**
   * Le champ `platform` est volontairement EXCLU du texte analysé.
   *
   * Panne constatée en production (30/11/2026, catalogue ~750 fiches) : les
   * clés de jeux du fournisseur portent une plateforme (« Steam », « EA »,
   * « Xbox »…) qui, une fois injectée dans le haystack, captait la MARQUE —
   * « Battlefield 4 » (plateforme EA) affichait le logo EA, « Arma 3 » et
   * « Among Us » (Steam) le logo Steam, « Warhammer » (Xbox) le logo Xbox.
   * Toutes les correspondances de marque LÉGITIMES passent déjà par le
   * titre (« Gift Card — Steam Wallet », « Netflix (US) »…) : retirer la
   * plateforme ne perd aucun visuel de marque, mais rend aux jeux sans
   * jaquette dédiée leur repli neutre (jaquette générée) au lieu d'un
   * logo hors sujet.
   */
  const haystack = normalizeCoverKey(
    [input.slug?.replace(/-/g, " ") ?? "", input.titleEn ?? "", input.titleAr ?? ""]
      .filter(Boolean)
      .join(" "),
  );
  if (!haystack) return null;

  // On exige une correspondance sur des MOTS entiers : « rust » ne doit pas
  // être trouvé dans « trust ». D'où les espaces ajoutées autour.
  const padded = ` ${haystack} `;
  for (const { key, file, excludes } of SORTED_KEYS) {
    // Un titre explicitement exclu (« Mobile Legends: Adventure ») ne doit
    // jamais hériter du visuel de son homonyme plus court.
    if (excludes.some((excluded) => padded.includes(` ${excluded} `))) continue;
    if (padded.includes(` ${key} `)) return file;
  }
  return null;
}

/**
 * URL de la jaquette générée — repli des fiches sans visuel officiel.
 *
 * Le catalogue FazerCards ne fournit aucune image. Pour que la carte ne
 * tombe jamais sur une image absente, on renvoie une jaquette déterministe
 * générée côté serveur (`/api/covers/[slug]`) : 600×900, 2:3, construite
 * à partir du titre et de la couleur réels de la fiche. Le slug est la
 * clé de cache en base, donc une fiche retrouve toujours la même image.
 */
export function generatedCoverUrl(input: {
  slug?: string | null;
  titleEn?: string | null;
  titleAr?: string | null;
  platform?: string | null;
  color?: string | null;
}): string {
  const rawSlug = (input.slug ?? "").trim();
  const slug = rawSlug || (input.titleEn ?? input.titleAr ?? "product").trim();
  const params = new URLSearchParams();
  const title = (input.titleEn ?? "").trim();
  if (title) params.set("title", title);
  if (input.platform) params.set("platform", input.platform);
  if (input.color) params.set("color", input.color);
  const query = params.toString();
  return `/api/covers/${encodeURIComponent(slug)}${query ? `?${query}` : ""}`;
}

/**
 * Visuel d'une fiche : l'image enregistrée (admin) sinon la jaquette
 * locale sinon la jaquette générée.
 *
 * Priorité : image admin > jaquette locale réelle > jaquette générée.
 * Une image vide en base signifie « pas de visuel enregistré », pas « pas
 * de visuel du tout » : on ne laisse jamais une carte sans image.
 */
export function productVisual(input: {
  image?: string | null;
  slug?: string | null;
  titleEn?: string | null;
  titleAr?: string | null;
  platform?: string | null;
  color?: string | null;
}): string | null {
  const stored = (input.image ?? "").trim();
  if (stored) return stored;
  const cover = gameCoverFor(input);
  if (cover) return cover;
  return generatedCoverUrl(input);
}

/**
 * Cadrage à appliquer au visuel dans une vignette PORTRAIT (2:3).
 *
 *  - `cover`   : la jaquette locale du jeu est déjà en 2:3 → plein cadre ;
 *  - `contain` : l'image vient de l'admin (`product.image`), ratio inconnu.
 *    Le composant `AdminCoverImage` mesure le ratio réel au chargement :
 *    2:3 → plein cadre (`object-cover`), autre ratio → contenu sur fond
 *    flou (`object-contain`) pour ne jamais rogner le logo.
 */
export function productVisualFit(input: {
  image?: string | null;
}): "cover" | "contain" {
  return (input.image ?? "").trim() ? "contain" : "cover";
}
