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

/** Position du balayage : 0 → 1 pendant le passage, `null` pendant le trou. */
function sweepAt(elapsed: number): number | null {
  const phase = (elapsed % SWEEP_PERIOD_MS) / SWEEP_PERIOD_MS;
  if (phase > SWEEP_TRAVEL) return null;
  return phase / SWEEP_TRAVEL;
}

/** Résout une couleur CSS (`var(--…)`, `color-mix(…)`) en `rgb()` via une sonde. */
function resolveColor(host: HTMLElement, value: string): string {
  const probe = document.createElement("span");
  probe.style.cssText = `position:absolute;left:-9999px;top:0;width:0;height:0;color:${value}`;
  host.appendChild(probe);
  const resolved = getComputedStyle(probe).color;
  probe.remove();
  return resolved;
}

/** Luminance relative (0 = noir, 1 = blanc) d'une couleur `rgb()`/`rgba()`. */
function luminance(color: string): number {
  const parts = color.match(/[\d.]+/g);
  if (!parts || parts.length < 3) return 0;
  const [r, g, b] = parts.slice(0, 3).map((value) => {
    const channel = Number(value) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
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
    let glowRgb = "255 255 255";
    let glowAlpha = 0.92;
    // « add » ajoute de la lumière, « fade » en retire : sur une encre déjà
    // blanche (palette N&B sombre) seul un retrait reste perceptible.
    let glowMode: "add" | "fade" = "add";
    let startedAt = 0;
    let lastDraw = 0;
    let request = 0;
    let visible = true;
    let disposed = false;

    /** Relit l'encre et la couleur de lumière de la palette courante. */
    const readPalette = () => {
      color = getComputedStyle(canvas).color;
      const signal = resolveColor(canvas, "var(--svx-signal, currentColor)");
      const inkLight = luminance(color);
      const signalLight = luminance(signal);
      const channels = signal.match(/[\d.]+/g) ?? [];
      if (inkLight > 0.72) {
        // Encre claire : la lumière se lit en retirant de la matière.
        glowMode = "fade";
        glowRgb = "255 255 255";
        glowAlpha = 0.78;
      } else if (signalLight > inkLight + 0.12 && channels.length >= 3) {
        glowMode = "add";
        glowRgb = channels.slice(0, 3).map((value) => Math.round(Number(value))).join(" ");
        glowAlpha = 0.95;
      } else {
        glowMode = "add";
        glowRgb = "255 255 255";
        glowAlpha = 0.9;
      }
    };

    /**
     * Peint la lumière *à l'intérieur* des lettres : le chemin des points sert
     * de découpe, puis la bande est remplie d'un dégradé doux. Les points hors
     * de la bande ne bougent pas et rien ne déborde sur le fond.
     */
    const paintSweep = (ctx: CanvasRenderingContext2D, shape: Path2D, progress: number) => {
      if (width === 0) return;
      const band = Math.max(90, width * 0.24);
      const travel = width + band * 2;
      const head = -band + progress * travel;
      // En arabe, la lumière remonte le mot dans le sens de lecture.
      const center = rtl ? width - head : head;
      const gradient = ctx.createLinearGradient(center - band, 0, center + band, 0);
      const tint = (alpha: number) => `rgb(${glowRgb} / ${Math.min(1, alpha * glowAlpha)})`;
      // Frange courte : la lumière reste franche au lieu de salir la trame.
      gradient.addColorStop(0, tint(0));
      gradient.addColorStop(0.33, tint(0.05));
      gradient.addColorStop(0.45, tint(0.7));
      // Cœur à pleine intensité de la teinte : la lumière reste celle de la
      // palette, un blanc pur se lirait comme une tache grise sur la trame.
      gradient.addColorStop(0.5, tint(1));
      gradient.addColorStop(0.55, tint(0.7));
      gradient.addColorStop(0.67, tint(0.05));
      gradient.addColorStop(1, tint(0));
      ctx.save();
      ctx.clip(shape);
      // Sur une encre claire, la lumière ne peut pas éclaircir des points déjà
      // blancs : elle retire de la matière, ce qui se lit comme un reflet.
      ctx.globalCompositeOperation = glowMode === "fade" ? "destination-out" : "lighter";
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    };

    const draw = (now: number) => {
      request = 0;
      if (disposed || columns === 0) return;
      const elapsed = now - startedAt;
      const sweep = reduced ? null : sweepAt(elapsed);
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
      if (sweep) paintSweep(context, path, sweep);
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
      readPalette();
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
      readPalette();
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

    const draw = (now: number) => {
      request = 0;
      if (disposed || width === 0) return;
      const time = reduced ? 0 : (now - startedAt) / 1000;
      pointer.x += (pointer.targetX - pointer.x) * 0.06;
      pointer.strength += (pointer.targetStrength - pointer.strength) * 0.06;
      const compact = width < 600;
      const step = compact ? 11 : 15;
      const count = Math.max(1, Math.floor(width / step));

      context.clearRect(0, 0, width, height);
      context.fillStyle = color;
      context.beginPath();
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
          context.moveTo(x + radius, y);
          context.arc(x, y, radius, 0, Math.PI * 2);
        }
      }
      context.fill();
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
