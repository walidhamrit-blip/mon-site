/**
 * Bordure « skyline pixel » recréée en SVG original (rectangles générés
 * déterministiquement, aucune ressource reprise de la référence).
 * Variantes : `up` = barres qui montent depuis la bande noire ;
 * `down` = barres qui pendent depuis la bande noire vers le blanc.
 */
function seededRandom(seed: number) {
  let state = seed;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function PixelEdge({ down = false, className }: { down?: boolean; className?: string }) {
  const rand = seededRandom(down ? 4041 : 4040);
  // Arrondi systématique : les flottants de Math.pow peuvent différer d'un
  // moteur JS à l'autre (SSR Node vs navigateur) et casser l'hydratation.
  const round2 = (v: number) => Math.round(v * 100) / 100;
  const bars: Array<{ x: number; h: number; w: number }> = [];
  let x = -4;
  while (x < 1204) {
    const w = 2.5 + rand() * 11;
    const h = 12 + Math.pow(rand(), 1.7) * 88;
    bars.push({ x: round2(x), h: round2(h), w: round2(w) });
    x += w + 1 + rand() * 3.5;
  }
  const particles: Array<{ x: number; y: number; s: number }> = [];
  for (let i = 0; i < 64; i++) {
    const s = 1.4 + rand() * 3.6;
    particles.push({
      x: round2(rand() * 1200),
      y: round2(down ? 30 + rand() * 62 : 8 + rand() * 62),
      s: round2(s),
    });
  }
  return (
    <svg className={className} viewBox="0 0 1200 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      {particles.map((p, i) => (
        <rect key={`p${i}`} x={p.x} y={p.y} width={p.s} height={p.s} />
      ))}
      {bars.map((b, i) => (
        <rect key={`b${i}`} x={b.x} y={down ? 0 : 100 - b.h} width={b.w} height={b.h} />
      ))}
    </svg>
  );
}
