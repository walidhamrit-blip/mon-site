"use client";

import { useState, type CSSProperties, type ReactNode } from "react";

/**
 * Curseur avant / après. La position d'ouverture est animée en CSS quand la
 * scène devient active ; dès que le visiteur agit, sa valeur prend le relais.
 * C'est un vrai `input range` : souris, toucher et flèches du clavier.
 */
export function BeforeAfter({
  before,
  after,
  beforeLabel,
  afterLabel,
  label,
}: {
  before: ReactNode;
  after: ReactNode;
  beforeLabel: string;
  afterLabel: string;
  label: string;
}) {
  const [position, setPosition] = useState<number | null>(null);
  return (
    <div
      className="svx-compare-frame"
      dir="ltr"
      data-touched={position !== null || undefined}
      style={position === null ? undefined : ({ "--svx-cut": `${position}%` } as CSSProperties)}
    >
      <div aria-hidden="true">{after}</div>
      <div aria-hidden="true" className="svx-compare-before">
        {before}
      </div>
      <span aria-hidden="true" className="svx-compare-tag svx-compare-tag--before">
        {beforeLabel}
      </span>
      <span aria-hidden="true" className="svx-compare-tag svx-compare-tag--after">
        {afterLabel}
      </span>
      <span aria-hidden="true" className="svx-compare-handle">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <path d="M5.5 4L2 8l3.5 4M10.5 4L14 8l-3.5 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <input
        type="range"
        min={0}
        max={100}
        value={position ?? 52}
        aria-label={label}
        onChange={(event) => setPosition(Number(event.target.value))}
      />
    </div>
  );
}
