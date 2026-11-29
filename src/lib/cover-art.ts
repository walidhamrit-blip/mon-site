/**
 * Génération de jaquettes de couverture uniformes — repli des fiches sans
 * visuel officiel.
 *
 * Contexte : le catalogue FazerCards ne fournit AUCUNE image (les réponses
 * API ne contiennent que `category_id`, `name`, `region`, `platform`…).
 * Sur 605 fiches, une minorité a une jaquette locale ; le reste affichait
 * une simple pastille d'initiales. Pour que chaque carte du catalogue
 * porte un vrai visuel PORTRAIT 2:3 — et jamais une image absente ou de
 * format incohérent — on génère une jaquette déterministe à partir du
 * titre et de la couleur de la fiche.
 *
 * Conception (volontairement sobre et lisible en vignette) :
 *  - dégradé vertical fond → couleur de marque, avec halo radial ;
 *  - monogramme discret en arrière-plan (premières lettres du titre) ;
 *  - nom de la marque/plateforme en haut, lettres espacées ;
 *  - titre principal gras, encapsulé (max 3 lignes) au centre ;
 *  - barre d'accent en bas.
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
 * Les titres FazerCards portent un préfixe de famille  (« Game Key — »,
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
 * Construit le SVG d'une jaquette portrait 600×900.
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
  const dark = darken(base, 0.35);
  const darker = darken(base, 0.22);

  // Monogramme discret : premières lettres des mots-clés du titre.
  const monogramWords = title.split(/\s+/).filter(Boolean);
  const monogram = (monogramWords[0] ?? "?").slice(0, 2).toUpperCase();

  // Taille de police adaptée à la longueur du titre.
  const baseFontSize = title.length > 28 ? 38 : title.length > 18 ? 46 : 56;
  const lines = wrapTitle(title, baseFontSize, 500);
  const fontSize = Math.min(baseFontSize, 56);
  const lineHeight = fontSize * 1.18;
  const totalHeight = lines.length * lineHeight;
  const startY = 470 - totalHeight / 2 + fontSize * 0.8;

  const platform = (input.platform ?? "").trim();
  const platformLabel = platform
    ? platform.replace(/\s*\(.*?\)\s*$/, "").replace(/\s+/g, " ").toUpperCase()
    : "";

  // Trame diagonale discrète pour éviter l'aplat.
  const pattern = `
    <pattern id="grid" width="42" height="42" patternUnits="userSpaceOnUse" patternTransform="rotate(20)">
      <path d="M 42 0 L 0 0 0 42" fill="none" stroke="${accent}" stroke-opacity="0.08" stroke-width="1"/>
    </pattern>`;

  const textLines = lines
    .map(
      (line, index) =>
        `<text x="300" y="${startY + index * lineHeight}" font-family="'DejaVu Sans', 'Arial', 'Helvetica', sans-serif" font-size="${fontSize}" font-weight="700" fill="#ffffff" text-anchor="middle" letter-spacing="0.5">${escapeXml(line)}</text>`,
    )
    .join("\n    ");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900" viewBox="0 0 600 900" role="img">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0.2" y2="1">
      <stop offset="0" stop-color="${base}"/>
      <stop offset="1" stop-color="${darker}"/>
    </linearGradient>
    <radialGradient id="glow" cx="50%" cy="32%" r="62%">
      <stop offset="0" stop-color="${accent}" stop-opacity="0.42"/>
      <stop offset="1" stop-color="${accent}" stop-opacity="0"/>
    </radialGradient>
    ${pattern}
  </defs>
  <rect width="600" height="900" fill="url(#bg)"/>
  <rect width="600" height="900" fill="url(#grid)"/>
  <rect width="600" height="900" fill="url(#glow)"/>
  <text x="300" y="300" font-family="'DejaVu Sans', 'Arial', 'Helvetica', sans-serif" font-size="150" font-weight="800" fill="${accent}" text-anchor="middle" opacity="0.16" letter-spacing="2">${escapeXml(monogram)}</text>
  ${platformLabel ? `<text x="300" y="118" font-family="'DejaVu Sans', 'Arial', 'Helvetica', sans-serif" font-size="20" font-weight="700" fill="#ffffff" text-anchor="middle" opacity="0.72" letter-spacing="4">${escapeXml(platformLabel)}</text>` : ""}
  <rect x="60" y="${startY - fontSize * 1.4}" width="480" height="${totalHeight + fontSize * 0.6}" rx="18" fill="#000000" opacity="0.28"/>
    ${textLines}
  <rect x="220" y="790" width="160" height="6" rx="3" fill="${accent}"/>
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
