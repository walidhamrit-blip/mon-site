"use client";

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { cn } from "@/lib/utils";

const TWO_COLUMNS = "(min-width: 1024px)";
/** Le survol ne change la scène que si le pointeur s'arrête un instant. */
const HOVER_INTENT_MS = 70;

export interface PickerItem {
  id: string;
  title: string;
  tint: string;
  price: ReactNode;
  panel: ReactNode;
}

/**
 * Index des services et scène du service choisi.
 *
 * Tous les panneaux sont dans le HTML initial (textes, prix et liens lisibles
 * par les moteurs de recherche) ; le CSS les place à côté de l'index sur
 * grand écran et sous chaque ligne, en accordéon, sur petit écran. Aucune
 * largeur n'est lue pendant le rendu : pas de différence serveur / navigateur.
 */
export function ServicePicker({
  items,
  fromLabel,
  hint,
}: {
  items: ReadonlyArray<PickerItem>;
  fromLabel: string;
  hint: string;
}) {
  const [active, setActive] = useState(0);
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const timer = useRef(0);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  // Les illustrations ne s'animent que lorsque la section est à l'écran
  // (`data-live`, services-experience.css) : rien ne tourne hors de vue.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) root.dataset.live = "";
      else delete root.dataset.live;
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  const twoColumns = () => window.matchMedia(TWO_COLUMNS).matches;

  const onClick = (index: number) => {
    window.clearTimeout(timer.current);
    if (twoColumns()) {
      setActive(index);
      return;
    }
    // Accordéon : ouvrir une ligne referme celle du dessus. La ligne touchée
    // garde sa place à l'écran au lieu de remonter hors de vue.
    const button = buttons.current[index];
    const before = button?.getBoundingClientRect().top ?? 0;
    flushSync(() => setActive((current) => (current === index ? -1 : index)));
    const shift = (button?.getBoundingClientRect().top ?? 0) - before;
    if (Math.abs(shift) > 1) window.scrollBy({ top: shift, behavior: "instant" });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const moves: Record<string, number> = {
      ArrowDown: (index + 1) % items.length,
      ArrowUp: (index - 1 + items.length) % items.length,
      Home: 0,
      End: items.length - 1,
    };
    const next = moves[event.key];
    if (next === undefined) return;
    event.preventDefault();
    if (twoColumns()) setActive(next);
    buttons.current[next]?.focus();
  };

  return (
    <div ref={rootRef} className="svx-picker" style={{ "--svx-count": items.length } as CSSProperties}>
      {items.map((item, index) => {
        const on = index === active;
        return (
          <div
            key={item.id}
            className={cn("svx-picker-item", on && "is-active")}
            style={{ "--svx-tint": item.tint } as CSSProperties}
          >
            <h3 className="svx-picker-head" data-reveal="" style={{ "--d": `${index * 60}ms` } as CSSProperties}>
              <button
                ref={(element) => {
                  buttons.current[index] = element;
                }}
                type="button"
                id={`service-${item.id}`}
                aria-expanded={on}
                aria-controls={`service-${item.id}-panel`}
                onClick={() => onClick(index)}
                onFocus={(event) => {
                  if (event.currentTarget.matches(":focus-visible") && twoColumns()) setActive(index);
                }}
                onKeyDown={(event) => onKeyDown(event, index)}
                onPointerEnter={(event) => {
                  if (event.pointerType !== "mouse" || !twoColumns()) return;
                  window.clearTimeout(timer.current);
                  timer.current = window.setTimeout(() => setActive(index), HOVER_INTENT_MS);
                }}
                onPointerLeave={() => window.clearTimeout(timer.current)}
              >
                <span aria-hidden="true" className="svx-picker-fill" />
                <span aria-hidden="true" className="svx-label svx-num svx-picker-index">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span className="svx-display svx-picker-name">{item.title}</span>
                <span className="svx-picker-price">
                  <span className="svx-label">{fromLabel}</span>
                  {item.price}
                </span>
              </button>
            </h3>
            <div id={`service-${item.id}-panel`} role="region" aria-labelledby={`service-${item.id}`} className="svx-stage">
              {item.panel}
            </div>
          </div>
        );
      })}
      <p className="svx-label svx-picker-hint">{hint}</p>
    </div>
  );
}
