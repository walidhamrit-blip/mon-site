"use client";

import { useCallback, useId, useRef, useState } from "react";
import type { OfferGroup } from "@/lib/services-experience";

/**
 * Onglets d'offres du Studio.
 *
 * Accessible : `tablist` horizontal, une seule tabulation entre dans la liste,
 * flèches gauche/droite (inversées en RTL), Début/Fin, panneaux reliés par
 * `aria-controls` / `aria-labelledby`. Aucun contenu n'est chargé à la demande :
 * tous les panneaux sont rendus côté serveur et le navigateur n'échange que
 * l'attribut `hidden`, donc pas de saut de mise en page ni de requête.
 */
export function ServiceTabs({
  groups,
  locale,
  idPrefix = "svx-offer",
}: {
  groups: ReadonlyArray<OfferGroup>;
  locale: "ar" | "en";
  idPrefix?: string;
}) {
  const [active, setActive] = useState(0);
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const uid = useId();
  const ar = locale === "ar";

  const focusTab = useCallback((index: number) => {
    const next = (index + groups.length) % groups.length;
    setActive(next);
    buttons.current[next]?.focus();
  }, [groups.length]);

  const onKeyDown = useCallback((event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    switch (event.key) {
      case "ArrowRight":
        event.preventDefault();
        focusTab(ar ? index - 1 : index + 1);
        break;
      case "ArrowLeft":
        event.preventDefault();
        focusTab(ar ? index + 1 : index - 1);
        break;
      case "Home":
        event.preventDefault();
        focusTab(0);
        break;
      case "End":
        event.preventDefault();
        focusTab(groups.length - 1);
        break;
      default:
        break;
    }
  }, [ar, focusTab, groups.length]);

  return (
    <div className="svx-tabs">
      <div className="svx-tabs-list" role="tablist" aria-label={ar ? "فئات الخدمات" : "Service categories"}>
        {groups.map((group, index) => {
          const selected = index === active;
          const tabId = `${idPrefix}-${uid}-tab-${group.id}`;
          const panelId = `${idPrefix}-${uid}-panel-${group.id}`;
          return (
            <button
              key={group.id}
              ref={(node) => { buttons.current[index] = node; }}
              type="button"
              role="tab"
              id={tabId}
              aria-selected={selected}
              aria-controls={panelId}
              tabIndex={selected ? 0 : -1}
              className="svx-tab"
              onClick={() => setActive(index)}
              onKeyDown={(event) => onKeyDown(event, index)}
            >
              <span className="svx-tab-index" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
              <span className="svx-tab-label">{group.label}</span>
            </button>
          );
        })}
      </div>

      {groups.map((group, index) => (
        <div
          key={group.id}
          role="tabpanel"
          id={`${idPrefix}-${uid}-panel-${group.id}`}
          aria-labelledby={`${idPrefix}-${uid}-tab-${group.id}`}
          hidden={index !== active}
          tabIndex={0}
          className="svx-tab-panel"
        >
          <p className="svx-tab-hint">{group.hint}</p>
          <ul className="svx-tab-grid">
            {group.items.map((item) => (
              <li key={`${group.id}-${item.href}-${item.title}`} className="svx-tab-card">
                <a href={item.href} className="svx-tab-link">
                  <span className="svx-tab-title svx-display">{item.title}</span>
                  {item.text ? <span className="svx-tab-text">{item.text}</span> : null}
                  <span className="svx-tab-foot">
                    {item.meta ? <span className="svx-tab-meta">{item.meta}</span> : null}
                    <span className="svx-tab-arrow" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M7 17 17 7M9 7h8v8" /></svg></span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
