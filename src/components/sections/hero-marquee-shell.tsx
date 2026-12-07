"use client";

import { useState, type ReactNode } from "react";
import { MarqueePauseButton } from "@/components/marquee-pause-button";

/** Interactive pause control around server-rendered marquee content. */
export function HeroMarqueeShell({ ar, label, children }: { ar: boolean; label: string; children: ReactNode }) {
  const [paused, setPaused] = useState(false);
  return (
    <section className="panoramic-hero" aria-label={label} data-paused={paused || undefined}>
      <MarqueePauseButton paused={paused} onToggle={() => setPaused((value) => !value)} ar={ar} label={label} className="hero-marquee-pause" />
      {children}
    </section>
  );
}
