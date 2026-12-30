"use client";

import type { CSSProperties, ReactNode } from "react";
import { ProjectPreview } from "@/components/project-preview";
import type { Demo } from "@/lib/site-types";

function hostnameOf(demo: Demo): string {
  try {
    return new URL(demo.previewUrl).hostname;
  } catch {
    return "nokhba.net.ly";
  }
}

/**
 * Maquette de navigateur du prototype : barre teintée de la couleur du
 * projet, nom d'hôte du site réel, et capture servie par le pipeline
 * d'aperçus du site (repli vectoriel inclus si la capture échoue).
 */
export function DemosBrowser({
  demo,
  eager = false,
  children,
}: {
  demo: Demo;
  eager?: boolean;
  children?: ReactNode;
}) {
  return (
    <div
      className="dmx-browser"
      style={{ "--dmx-c": demo.color || undefined } as CSSProperties}
    >
      <div className="dmx-browser-bar" dir="ltr">
        <i />
        <i />
        <i />
        <span>{hostnameOf(demo)}</span>
      </div>
      <div className="dmx-browser-view">
        <ProjectPreview demo={demo} priority={eager} />
        {children}
      </div>
    </div>
  );
}
