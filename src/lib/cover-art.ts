/**
 * Génération de jaquettes de couverture — repli des fiches sans visuel
 * officiel, calibré pour ressembler au plus près à une vraie jaquette
 * (key art) originale.
 *
 * Contexte : le catalogue FazerCards ne fournit AUCUNE image (les réponses
 * API ne contiennent que `category_id`, `name`, `region`, `platform`…).
 * Sur 605 fiches, une minorité a une jaquette locale ; le reste affichait
 * une simple pastille d'initiales. Pour que chaque carte du catalogue
 * porte un vrai visuel PORTRAIT 2:3 — et jamais une image absente — on
 * génère une jaquette déterministe à partir du titre et de la couleur de
 * la fiche.
 *
 * Conception (calibrée « key art » — logo + titre comme une vraie couverture) :
 *  - fond dégradé vertical + halo radial (éclairage cinématique);
 *  - **emblème scintillant** (cercle logo + monogramme) comme le logo d'un
 *    jeu, avec halo ;
 *  - **titre principal gras**, ombre portée et léger halo, comme le titre
 *    d'une jaquette ;
 *  - plateforme en haut (lettres espacées), barre d'accent en bas ;
 *  - grain subtil + vignettage pour le fini « imprimé » d'une vraie couverture.
 *
 * Module PUR (aucun import Node/Next) : importable par la route API
 * (sharp → JPEG) comme par un test `node --test`. Le SVG est produit en
 * chaîne ; c'est le routeur `/api/covers/[slug]` qui le rasterise et
 * met en cache en base.
 */

/** Palette de couleurs de marque (fond + accent). Déterministe par slug. */
const COVER_PALETTES: { base: string; accent: string }[] = [
  { base: "#1e3a8a", accent: "#3b82f6" },
  { base: "#6d28d9", accent: "#8b5cf6" },
  { base: "#0f766e", accent: "#14b8a6" },
  { base: "#9a3412", accent: "#f97316" },
  { base: "#9f1239", accent: "#f43f5e" },
  { base: "#166534", accent: "#22c55e" },
  { base: "#854d0e", accent: "#eab308" },
  { base: "#334155", accent: "#64748b" },
  { base: "#1e1b4b", accent: "#6366f1" },
  { base: "#0c4a6e", accent: "#0ea5e9" },
  { base: "#7c2d12", accent: "#ea580c" },
  { base: "#3f1d3f", accent: "#d946ef" },
];

/** Couleur de couverture pour un slug (déterministe, stable). */
export function coverPaletteFor(slug: string): { base: string; accent: string } {
  const key = (slug ?? "").trim().toLowerCase();
  let hash = 0;
  for (let index = 0; index < key.length; index += 1) {
    hash = (hash * 31 + key.charCodeAt(index)) % 99991;
  }
  return COVER_PALETTES[hash % COVER_PALETTES.length];
}

/** Échappe les caractères XML pour une insertion sûre dans le SVG. */
function escapeXml(value: string): string {
  return (value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Convertit un hex `#rrggbb` en tuple rgb. */
function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((char) => char + char)
          .join("")
      : clean;
  const value = Number.parseInt(full, 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/** Assombrit une couleur (0..1) vers le noir. */
function darken(hex: string, factor: number): string {
  const [r, g, b] = hexToRgb(hex);
  const clamp = (value: number) => Math.round(value * factor);
  return `#${[clamp(r), clamp(g), clamp(b)]
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("")}`;
}

/**
 * Titre lisible pour la jaquette.
 *
 * Les titres FazerCards portent un préfixe de famille (« Game Key — »,
 * « Gift Card — », « Game Top-Up — ») que l'on retire : la jaquette doit
 * montrer le NOM du produit, pas sa catégorie. La région entre parenthèses
 * est aussi retirée (le visuel est celui du jeu/marque, indépendamment de
 * la région de vente).
 */
export function cleanCoverTitle(
  titleEn: string | null | undefined,
  platform: string | null | undefined,
): string {
  const raw = (titleEn ?? platform ?? "").trim();
  const withoutFamily = raw.replace(/^(Game Key|Gift Card|Game Top-Up)\s*[—-]\s*/i, "");
  const withoutRegion = withoutFamily.replace(/\s*\(.*?\)\s*$/, "");
  const cleaned = withoutRegion.trim();
  return cleaned || raw;
}

/**
 * Encapsule un titre en lignes SVG.
 *
 * La jaquette est lue en vignette : on ne dépasse pas 3 lignes et on
 * agrandit le glyphe au maximum pour rester lisible.
 */
function wrapTitle(title: string, fontSize: number, maxWidth: number): string[] {
  const words = title.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];
  // Largeur approximative d'un caractère en SVG (facteurs de 0.55–0.62).
  const charWidth = fontSize * 0.6;
  const maxChars = Math.max(6, Math.floor(maxWidth / charWidth));

  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);

  // Trois lignes maximum : on resserre le texte si nécessaire.
  if (lines.length > 3) {
    return [lines[0], lines.slice(1, -1).join(" "), lines.slice(-1).join(" ")];
  }
  return lines;
}

/**
 * Construit le SVG d'une jaquette portrait 600×900, calibré pour ressembler
 * à une vraie couverture (key art) : emblème logo + titre gras + éclairage
 * cinématique + grain + vignettage.
 *
 * `color` est la couleur de la fiche (`product.color`, hex). Si absente,
 * on dérive une palette du slug pour rester déterministe.
 */
export function buildCoverSvg(input: {
  title: string;
  platform?: string | null;
  color?: string | null;
  slug?: string | null;
}): string {
  const title = cleanCoverTitle(input.title, input.platform);
  const palette = input.color
    ? { base: input.color, accent: input.color }
    : coverPaletteFor(input.slug ?? title);
  const base = palette.base;
  const accent = palette.accent;
  const dark = darken(base, 0.42);
  const darker = darken(base, 0.22);

  // Monogramme : premières lettres des mots-clés du titre (logo du jeu).
  const monogramWords = title.split(/\s+/).filter(Boolean);
  const monogram = (monogramWords[0] ?? "?").slice(0, 2).toUpperCase();

  // ---- Typographie du titre : grand, gras, comme sur une vraie jaquette.
  const baseFontSize = title.length > 28 ? 44 : title.length > 18 ? 52 : 62;
  const fontSize = Math.min(baseFontSize, 62);
  const lines = wrapTitle(title, fontSize, 500);
  const lineHeight = fontSize * 1.22;
  const totalHeight = lines.length * lineHeight;
  // Le bloc titre est placé dans le tiers inférieur, comme sur une jaquette.
  const blockTop = 560;
  const startY = blockTop + fontSize * 0.8;

  const platform = (input.platform ?? "").trim();
  const platformLabel = platform
    ? platform.replace(/\s*\(.*?\)\s*$/, "").replace(/\s+/g, " ").toUpperCase()
    : "";

  // Texte titre avec ombre portée + halo accent (le traitement d'un vrai titre).
  const textLines = lines
    .map(
      (line, index) =>
        `<text x="300" y="${startY + index * lineHeight}" font-family="'DejaVu Sans','Arial','Helvetica',sans-serif" font-size="${fontSize}" font-weight="800" fill="#ffffff" text-anchor="middle" letter-spacing="0.5" filter="url(#titleShadow)">${escapeXml(line)}</text>`,
    )
    .join("\n    ");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900" viewBox="0 0 600 900" role="img">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0.25" y2="1">
      <stop offset="0" stop-color="${base}"/>
      <stop offset="0.55" stop-color="${dark}"/>
      <stop offset="1" stop-color="${darker}"/>
    </linearGradient>
    <radialGradient id="glow" cx="50%" cy="34%" r="60%">
      <stop offset="0" stop-color="${accent}" stop-opacity="0.5"/>
      <stop offset="0.6" stop-color="${accent}" stop-opacity="0.16"/>
      <stop offset="1" stop-color="${accent}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="emblemGlow" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="${accent}" stop-opacity="0.45"/>
      <stop offset="1" stop-color="${accent}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="vignette" cx="50%" cy="48%" r="72%">
      <stop offset="0.55" stop-color="#000000" stop-opacity="0"/>
      <stop offset="1" stop-color="#000000" stop-opacity="0.62"/>
    </radialGradient>
    <filter id="titleShadow" x="-20%" y="-20%" width="140%" height="160%">
      <feDropShadow dx="0" dy="3" stdDeviation="5" flood-color="#000000" flood-opacity="0.7"/>
    </filter>
    <filter id="grain">
      <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch"/>
      <feColorMatrix type="saturate" values="0"/>
    </filter>
  </defs>

  <!-- Fond + éclairage cinématique -->
  <rect width="600" height="900" fill="url(#bg)"/>
  <rect width="600" height="900" fill="url(#glow)"/>

  <!-- Emblème logo (comme le logo d'un jeu) : halo + cercle + monogramme -->
  <circle cx="300" cy="318" r="150" fill="url(#emblemGlow)"/>
  <circle cx="300" cy="318" r="104" fill="${accent}" fill-opacity="0.16"/>
  <circle cx="300" cy="318" r="104" fill="none" stroke="${accent}" stroke-opacity="0.6" stroke-width="3"/>
  <text x="300" y="330" font-family="'DejaVu Sans','Arial','Helvetica',sans-serif" font-size="66" font-weight="800" fill="${accent}" text-anchor="middle" letter-spacing="2">${escapeXml(monogram)}</text>

  <!-- Plateforme en haut -->
  ${platformLabel ? `<text x="300" y="96" font-family="'DejaVu Sans','Arial','Helvetica',sans-serif" font-size="18" font-weight="700" fill="#ffffff" text-anchor="middle" opacity="0.78" letter-spacing="5">${escapeXml(platformLabel)}</text>` : ""}

  <!-- Titre gras (traitement d'un vrai titre de jaquette) -->
  ${textLines}

  <!-- Barre d'accent -->
  <rect x="220" y="788" width="160" height="6" rx="3" fill="${accent}"/>

  <!-- Fini « imprimé » : grain + vignettage -->
  <rect width="600" height="900" filter="url(#grain)" opacity="0.05"/>
  <rect width="600" height="900" fill="url(#vignette)"/>
</svg>`;
}

/**
 * Clé de cache en base pour une jaquette générée (déterministe par slug).
 * La route `/api/covers/[slug]` la reutilise pour ne générer qu'une fois.
 */
export function coverCacheId(slug: string): string {
  const key = (slug ?? "").trim().toLowerCase();
  let hash = 0;
  for (let index = 0; index < key.length; index += 1) {
    hash = (hash * 31 + key.charCodeAt(index)) % 1000000007;
  }
  return `cover-${hash.toString(16).padStart(8, "0")}`;
}
