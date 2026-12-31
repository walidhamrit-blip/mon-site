"use client";

import { useEffect, useRef } from "react";

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
/** Durée d'un balayage lumineux, trou compris : la lumière repasse toutes les 7 s. */
const SWEEP_PERIOD_MS = 7000;
/** Part du cycle réellement occupée par le passage de la lumière. */
const SWEEP_TRAVEL = 0.68;
/** Hors interaction, la trame ondule lentement : 30 images par seconde suffisent. */
const IDLE_FRAME_MS = 32;

/** Rappelle `onChange` quand la langue ou le thème change la couleur du texte. */
function watchRootAppearance(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class", "data-theme", "dir", "lang"],
  });
  return () => observer.disconnect();
}

/** Ajuste la surface du canvas à son parent, en tenant compte de la densité d'écran. */
function fitCanvas(canvas: HTMLCanvasElement, context: CanvasRenderingContext2D, width: number, height: number) {
  const density = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * density);
  canvas.height = Math.round(height * density);
  context.setTransform(density, 0, 0, density, 0, 0);
}

/**
 * Styles de balayage. `linear` est le réglage livré — une large bande dorée qui
 * traverse la zone du début à la fin ; les autres restent des essais, lisibles
 * avec `?lueur=<style>` sur l'accueil.
 */
export const SWEEP_STYLES = ["linear", "ease", "comet", "diagonal", "tide", "pingpong"] as const;
export type SweepStyle = (typeof SWEEP_STYLES)[number];

/** Style livré par défaut. */
export const DEFAULT_SWEEP_STYLE: SweepStyle = "linear";

export interface Sweep {
  /** Position de la lumière sur son trajet, 0 → 1. */
  progress: number;
  /** Opacité du passage : les styles en impulsion l'estompent aux extrémités. */
  intensity: number;
}

/** Lit `?lueur=` sans casser le rendu serveur (aucun `window` au build). */
export function readSweepStyle(search = typeof window === "undefined" ? "" : window.location.search): SweepStyle {
  const value = new URLSearchParams(search).get("lueur") ?? "";
  return (SWEEP_STYLES as readonly string[]).includes(value) ? (value as SweepStyle) : DEFAULT_SWEEP_STYLE;
}

const easeInOut = (value: number) => (value < 0.5 ? 2 * value * value : 1 - 2 * (1 - value) ** 2);

/**
 * Position du balayage dans le cycle.
 *
 * `null` pendant le repos. Chaque style garde la même durée de cycle, seule la
 * répartition du mouvement change :
 *  - `linear`  : vitesse constante (réglage livré) ;
 *  - `ease`    : la lumière arrive et repart lentement, file au milieu ;
 *  - `comet`   : passage rapide à front net, longue traîne derrière ;
 *  - `diagonal` : même trajet, incliné — le reflet balaie le mot en biais ;
 *  - `tide`    : onde circulaire qui naît au centre et s'efface ;
 *  - `pingpong` : aller-retour, sans trou, la lumière repart d'où elle vient.
 */
const clamp01 = (value: number) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

export function sweepAt(elapsed: number, style: SweepStyle = DEFAULT_SWEEP_STYLE): Sweep | null {
  const phase = (elapsed % SWEEP_PERIOD_MS) / SWEEP_PERIOD_MS;
  if (style === "pingpong") {
    if (phase > 0.92) return null;
    const half = phase < 0.46 ? phase / 0.46 : 1 - (phase - 0.46) / 0.46;
    return { progress: easeInOut(Math.min(1, Math.max(0, half))), intensity: 1 };
  }
  if (phase > SWEEP_TRAVEL) return null;
  const linear = phase / SWEEP_TRAVEL;
  switch (style) {
    case "ease":
      return { progress: easeInOut(linear), intensity: 1 };
    case "comet":
      // Départ franc puis ralentissement : la traîne s'étire en fin de course.
      return { progress: linear ** 0.72, intensity: 1 };
    case "tide":
      // L'onde naît et meurt : l'intensité suit une arche. Le sinus peut
      // devenir très légèrement négatif en fin de course (1,2e-16) : une
      // puissance fractionnaire en ferait `NaN`, d'où le garde-fou.
      return { progress: clamp01(linear), intensity: clamp01(Math.sin(Math.PI * linear)) ** 0.7 };
    default:
      return { progress: linear, intensity: 1 };
  }
}

/**
 * Or solaire du balayage : cœur presque blanc, épaules ambrées, bords éteints.
 * Chaque arrêt porte sa position sur la bande, ses canaux RGB et son opacité.
 */
type SunStop = readonly [position: number, channels: string, alpha: number];

const SUN_STOPS: readonly SunStop[] = [
  [0, "255 164 26", 0],
  [0.16, "255 176 40", 0.18],
  [0.32, "255 190 54", 0.64],
  [0.42, "255 204 82", 0.92],
  [0.5, "255 222 124", 1],
  [0.58, "255 204 82", 0.92],
  [0.68, "255 190 54", 0.64],
  [0.84, "255 176 40", 0.18],
  [1, "255 164 26", 0],
];

/** Cœur additif : le reflet qui sature les points quand le soleil passe. */
const SUN_BLOOM: readonly SunStop[] = [
  [0, "255 190 50", 0],
  [0.34, "255 208 104", 0.05],
  [0.46, "255 226 156", 0.16],
  [0.5, "255 240 190", 0.22],
  [0.54, "255 226 156", 0.16],
  [0.66, "255 208 104", 0.05],
  [1, "255 190 50", 0],
];

/** Halo diffus : la lumière déborde de la trame et éclaire le fond. */
const SUN_HALO: readonly SunStop[] = [
  [0, "255 186 56", 0],
  [0.3, "255 196 72", 0.03],
  [0.44, "255 214 116", 0.1],
  [0.5, "255 236 176", 0.16],
  [0.56, "255 214 116", 0.1],
  [0.7, "255 196 72", 0.03],
  [1, "255 186 56", 0],
];

/** Axe du dégradé : départ puis arrivée, en pixels de la zone. */
type SunAxis = readonly [x0: number, y0: number, x1: number, y1: number];

/** Construit un dégradé solaire le long d'un axe. */
function sunGradient(context: CanvasRenderingContext2D, axis: SunAxis, stops: readonly SunStop[], intensity: number) {
  const gradient = context.createLinearGradient(axis[0], axis[1], axis[2], axis[3]);
  for (const [position, channels, alpha] of stops) {
    gradient.addColorStop(position, `rgb(${channels} / ${Math.min(1, alpha * intensity)})`);
  }
  return gradient;
}

interface SweepFrame {
  width: number;
  height: number;
  style: SweepStyle;
  rtl: boolean;
  /** Le halo déborde de la trame : réservé aux zones qui éclairent un fond sombre. */
  halo?: boolean;
}

/**
 * Peint la lumière du soleil *à l'intérieur* d'une trame déjà dessinée.
 *
 * La bande est large (les deux tiers de la zone, avec des bords très doux) et la
 * traverse d'un bord à l'autre : elle entre par le début et ressort par la fin,
 * sans s'arrêter au milieu. L'or se pose sur l'encre des points (`source-atop`),
 * donc il se lit aussi bien sur une trame sombre que sur une trame claire — là
 * où une lumière additive ne ferait que blanchir des points déjà blancs.
 */
function paintSweep(context: CanvasRenderingContext2D, shape: Path2D, sweep: Sweep, frame: SweepFrame) {
  const { width, height, style, rtl, halo = false } = frame;
  if (!width || !height || !Number.isFinite(width) || !Number.isFinite(height)) return;
  const progress = clamp01(sweep.progress);
  const intensity = clamp01(sweep.intensity);
  let axis: SunAxis;

  if (style === "tide") {
    // Onde : la lumière monte du bas vers le haut, la crête se penche puis se redresse.
    const band = height * 0.44;
    const cy = height * 1.15 - progress * height * 1.3;
    const tilt = Math.sin(progress * Math.PI) * height * 0.3;
    axis = [0, cy - band, width, cy + band + tilt];
  } else {
    // Bande large ; `comet` l'élargit encore pour étirer sa traîne.
    const band = Math.max(90, width * 0.36) * (style === "comet" ? 1.3 : 1);
    const travel = width + band * 2;
    const head = -band + progress * travel;
    // En arabe, la lumière remonte le mot dans le sens de lecture.
    const center = rtl ? width - head : head;
    if (style === "diagonal") {
      // Même trajet, incliné : le reflet traverse le mot en biais.
      const angle = (18 * Math.PI) / 180;
      const dx = Math.cos(angle) * band;
      const dy = Math.sin(angle) * band;
      axis = [center - dx, -dy, center + dx, height + dy];
    } else {
      // Léger biais : la lumière tombe de biais, comme un rayon de soleil.
      const lean = height * 0.14;
      axis = [center + lean, 0, center - lean, height];
    }
  }

  context.save();
  if (halo) {
    // Le halo se pose avant la découpe : il éclaire le fond autour des points.
    context.globalCompositeOperation = "lighter";
    context.fillStyle = sunGradient(context, axis, SUN_HALO, intensity);
    context.fillRect(0, 0, width, height);
  }
  context.clip(shape);
  // L'or remplace l'encre sous la bande, sans jamais déborder de la trame.
  context.globalCompositeOperation = "source-atop";
  context.fillStyle = sunGradient(context, axis, SUN_STOPS, intensity);
  context.fillRect(0, 0, width, height);
  // Éclat : un cœur additif, le reflet qui sature au passage du soleil.
  context.globalCompositeOperation = "lighter";
  context.fillStyle = sunGradient(context, axis, SUN_BLOOM, intensity);
  context.fillRect(0, 0, width, height);
  context.restore();
}

/**
 * Nom de la marque en trame de points : le mot est dessiné hors écran, sa
 * couverture est mesurée sur une grille, puis chaque case devient un point dont
 * le rayon suit cette couverture. La trame ondule et réagit au pointeur.
 *
 * Décoratif (`aria-hidden`) : le titre de la page porte l'information. Le dessin
 * s'arrête hors écran, reste fixe quand le visiteur demande moins de mouvement,
 * et tout est libéré au démontage.
 */
export function HalftoneWordmark({ text, fill = 0.9 }: { text: string; fill?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const frame = canvas?.parentElement;
    const context = canvas?.getContext("2d");
    if (!canvas || !frame || !context) return;

    const motionQuery = window.matchMedia(REDUCED_MOTION);
    const rtl = /[\u0600-\u06FF]/.test(text);
    const pointer = { x: 0, y: 0, targetX: 0, targetY: 0, strength: 0, targetStrength: 0, seen: false };
    let reduced = motionQuery.matches;
    let coverage = new Float32Array(0);
    let columns = 0;
    let rows = 0;
    let gap = 14;
    let width = 0;
    let height = 0;
    let color = "";
    let startedAt = 0;
    let lastDraw = 0;
    let request = 0;
    let visible = true;
    let disposed = false;

    const style = readSweepStyle();

    /** Relit l'encre de la trame dans la palette courante. */
    const readInk = () => {
      color = getComputedStyle(canvas).color;
    };

    const draw = (now: number) => {
      request = 0;
      if (disposed || columns === 0) return;
      const elapsed = now - startedAt;
      const sweep = reduced ? null : sweepAt(elapsed, style);
      const idle = !sweep && elapsed > 2600 && pointer.targetStrength === 0 && pointer.strength < 0.01;
      if (!reduced && idle && now - lastDraw < IDLE_FRAME_MS) {
        if (visible) request = requestAnimationFrame(draw);
        return;
      }
      lastDraw = now;

      pointer.x += (pointer.targetX - pointer.x) * 0.14;
      pointer.y += (pointer.targetY - pointer.y) * 0.14;
      pointer.strength += (pointer.targetStrength - pointer.strength) * 0.1;

      const offsetX = (width - columns * gap) / 2;
      const offsetY = (height - rows * gap) / 2;
      const maxRadius = gap * 0.5;
      const spread = 2 * (gap * 9) ** 2;

      context.clearRect(0, 0, width, height);
      const path = new Path2D();
      for (let row = 0; row < rows; row += 1) {
        const y = offsetY + row * gap + gap / 2;
        for (let column = 0; column < columns; column += 1) {
          const ink = coverage[row * columns + column];
          const x = offsetX + column * gap + gap / 2;
          let radius = maxRadius * (0.1 + 0.92 * ink ** 0.8);
          if (!reduced) {
            // Entrée dans le sens de lecture, puis ondulation et loupe du pointeur.
            const order = rtl ? 1 - column / columns : column / columns;
            const progress = Math.min(1, Math.max(0, (elapsed / 1500) * 1.6 - order * 0.6));
            const near =
              pointer.strength > 0.01
                ? Math.exp(-((x - pointer.x) ** 2 + (y - pointer.y) ** 2) / spread) * pointer.strength
                : 0;
            const wave = 0.5 + 0.5 * Math.sin(elapsed * 0.0016 + column * 0.22 + row * 0.16);
            radius += maxRadius * (0.1 * wave * ink + near * (0.55 * (1 - ink * 0.6) - 0.35 * ink));
            radius *= progress * progress * (3 - 2 * progress);
          }
          if (radius < 0.25) continue;
          const drawn = Math.min(radius, maxRadius * 1.05);
          path.moveTo(x + drawn, y);
          path.arc(x, y, drawn, 0, Math.PI * 2);
        }
      }
      context.fillStyle = color;
      context.fill(path);
      if (sweep) paintSweep(context, path, sweep, { width, height, style, rtl });
      if (!reduced && visible) request = requestAnimationFrame(draw);
    };

    const schedule = () => {
      if (!request && !disposed && visible) request = requestAnimationFrame(draw);
    };

    const build = async () => {
      const family = getComputedStyle(canvas).fontFamily;
      try {
        await document.fonts.load(`900 120px ${family}`, text);
      } catch {
        /* Police indisponible : la trame se construit avec la police de repli. */
      }
      if (disposed) return;
      const box = frame.getBoundingClientRect();
      width = Math.max(1, Math.floor(box.width));
      height = Math.max(1, Math.floor(box.height));
      fitCanvas(canvas, context, width, height);
      gap = width < 520 ? 8 : width < 900 ? 11 : 14;
      columns = Math.floor(width / gap);
      rows = Math.floor(height / gap);
      if (columns === 0 || rows === 0) return;

      // Chaque case est échantillonnée sur 4 × 4 pixels.
      const samples = 4;
      const sheet = document.createElement("canvas");
      sheet.width = columns * samples;
      sheet.height = rows * samples;
      const ink = sheet.getContext("2d", { willReadFrequently: true });
      if (!ink) return;
      ink.textAlign = "center";
      ink.textBaseline = "alphabetic";
      ink.direction = rtl ? "rtl" : "ltr";
      const measure = (size: number) => {
        ink.font = `900 ${size}px ${family}`;
        return ink.measureText(text);
      };
      const heightOf = (box: TextMetrics) => box.actualBoundingBoxAscent + box.actualBoundingBoxDescent;
      let size = sheet.height * 0.9;
      let metrics = measure(size);
      size *= Math.min(1, (sheet.width * 0.985) / metrics.width);
      metrics = measure(size);
      size *= Math.min(1, (sheet.height * fill) / heightOf(metrics));
      metrics = measure(size);
      ink.fillText(text, sheet.width / 2, (sheet.height - heightOf(metrics)) / 2 + metrics.actualBoundingBoxAscent);
      const pixels = ink.getImageData(0, 0, sheet.width, sheet.height).data;
      const next = new Float32Array(columns * rows);
      for (let row = 0; row < rows; row += 1) {
        for (let column = 0; column < columns; column += 1) {
          let sum = 0;
          for (let y = 0; y < samples; y += 1) {
            for (let x = 0; x < samples; x += 1) {
              sum += pixels[((row * samples + y) * sheet.width + column * samples + x) * 4 + 3];
            }
          }
          next[row * columns + column] = sum / (255 * samples * samples);
        }
      }
      coverage = next;
      readInk();
      if (startedAt === 0) startedAt = performance.now();
      cancelAnimationFrame(request);
      lastDraw = 0;
      draw(performance.now());
    };

    const onPointerMove = (event: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      pointer.targetX = event.clientX - box.left;
      pointer.targetY = event.clientY - box.top;
      if (!pointer.seen) {
        pointer.seen = true;
        pointer.x = pointer.targetX;
        pointer.y = pointer.targetY;
      }
      pointer.targetStrength = 1;
    };
    const onPointerLeave = () => {
      pointer.targetStrength = 0;
    };
    const onMotionChange = () => {
      reduced = motionQuery.matches;
      schedule();
    };

    let resizeTimer = 0;
    const resizeObserver = new ResizeObserver(() => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(build, 120);
    });
    const visibilityObserver = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      schedule();
    });
    const stopWatching = watchRootAppearance(() => {
      readInk();
      schedule();
    });

    frame.addEventListener("pointermove", onPointerMove);
    frame.addEventListener("pointerleave", onPointerLeave);
    motionQuery.addEventListener("change", onMotionChange);
    resizeObserver.observe(frame);
    visibilityObserver.observe(canvas);
    void build();

    return () => {
      disposed = true;
      cancelAnimationFrame(request);
      window.clearTimeout(resizeTimer);
      frame.removeEventListener("pointermove", onPointerMove);
      frame.removeEventListener("pointerleave", onPointerLeave);
      motionQuery.removeEventListener("change", onMotionChange);
      resizeObserver.disconnect();
      visibilityObserver.disconnect();
      stopWatching();
    };
  }, [text, fill]);

  return <canvas ref={canvasRef} aria-hidden="true" className="svx-wordmark-canvas" />;
}

/** Vague de points derrière l'appel à l'action de contact. Mêmes règles que la trame. */
export function DotWave() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const frame = canvas?.parentElement;
    const context = canvas?.getContext("2d");
    if (!canvas || !frame || !context) return;

    const motionQuery = window.matchMedia(REDUCED_MOTION);
    const pointer = { x: 0.5, targetX: 0.5, strength: 0, targetStrength: 0 };
    let reduced = motionQuery.matches;
    let width = 0;
    let height = 0;
    let color = "";
    let request = 0;
    let visible = false;
    let disposed = false;
    const startedAt = performance.now();
    const style = readSweepStyle();

    const draw = (now: number) => {
      request = 0;
      if (disposed || width === 0) return;
      const elapsed = reduced ? 0 : now - startedAt;
      const time = elapsed / 1000;
      const sweep = reduced ? null : sweepAt(elapsed, style);
      pointer.x += (pointer.targetX - pointer.x) * 0.06;
      pointer.strength += (pointer.targetStrength - pointer.strength) * 0.06;
      const compact = width < 600;
      const step = compact ? 11 : 15;
      const count = Math.max(1, Math.floor(width / step));

      context.clearRect(0, 0, width, height);
      const path = new Path2D();
      for (let index = 0; index <= count; index += 1) {
        const ratio = index / count;
        const x = ratio * width;
        const near = Math.exp(-(((ratio - pointer.x) * 5) ** 2));
        const amplitude = height * (0.26 + 0.1 * near * pointer.strength);
        const middle =
          height / 2 +
          Math.sin(ratio * 13 + time * 0.9) * amplitude * (0.55 + 0.45 * Math.sin(ratio * 3.1 - time * 0.35));
        for (let line = -5; line <= 5; line += 1) {
          const falloff = 1 - Math.abs(line) / 5.5;
          const radius = (compact ? 3 : 4.4) * falloff * falloff + 0.3;
          const y = middle + line * step * 0.78;
          path.moveTo(x + radius, y);
          path.arc(x, y, radius, 0, Math.PI * 2);
        }
      }
      context.fillStyle = color;
      context.fill(path);
      // Même soleil que la trame du nom : la vague s'allume d'or à son passage.
      if (sweep) paintSweep(context, path, sweep, { width, height, style, rtl: false, halo: true });
      if (!reduced && visible) request = requestAnimationFrame(draw);
    };

    const schedule = () => {
      if (!request && !disposed && visible) request = requestAnimationFrame(draw);
    };
    const resize = () => {
      const box = frame.getBoundingClientRect();
      width = Math.floor(box.width);
      height = Math.floor(box.height);
      fitCanvas(canvas, context, width, height);
      color = getComputedStyle(canvas).color;
      schedule();
    };
    const onPointerMove = (event: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      pointer.targetX = (event.clientX - box.left) / Math.max(1, box.width);
      pointer.targetStrength = 1;
    };
    const onPointerLeave = () => {
      pointer.targetStrength = 0;
    };
    const onMotionChange = () => {
      reduced = motionQuery.matches;
      schedule();
    };

    const resizeObserver = new ResizeObserver(resize);
    const visibilityObserver = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      schedule();
    });
    const stopWatching = watchRootAppearance(() => {
      color = getComputedStyle(canvas).color;
      schedule();
    });

    frame.addEventListener("pointermove", onPointerMove);
    frame.addEventListener("pointerleave", onPointerLeave);
    motionQuery.addEventListener("change", onMotionChange);
    resizeObserver.observe(frame);
    visibilityObserver.observe(canvas);
    resize();

    return () => {
      disposed = true;
      cancelAnimationFrame(request);
      frame.removeEventListener("pointermove", onPointerMove);
      frame.removeEventListener("pointerleave", onPointerLeave);
      motionQuery.removeEventListener("change", onMotionChange);
      resizeObserver.disconnect();
      visibilityObserver.disconnect();
      stopWatching();
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden="true" className="svx-wave-canvas" />;
}
