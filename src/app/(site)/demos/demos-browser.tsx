"use client";

import type { CSSProperties, ReactNode } from "react";
import { ProjectPreview } from "@/components/project-preview";
import { useSiteConfig } from "@/components/site-provider";
import type { Demo } from "@/lib/site-types";

function hostnameOf(demo: Demo): string {
  try {
    return new URL(demo.previewUrl).hostname;
  } catch {
    return "";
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
  const config = useSiteConfig();
  // Repli : le domaine configuré du site (jamais de domaine en dur ici —
  // voir scripts/site-identity.test.mjs).
  let siteHost = "";
  try {
    siteHost = new URL(config.url).hostname;
  } catch {
    /* URL du site inexploitable : barre sans nom d'hôte */
  }
  const host = hostnameOf(demo) || siteHost;
  return (
    <div
      className="dmx-browser"
      style={{ "--dmx-c": demo.color || undefined } as CSSProperties}
    >
      <div className="dmx-browser-bar" dir="ltr">
        <i />
        <i />
        <i />
        <span>{host}</span>
      </div>
      <div className="dmx-browser-view">
        <ProjectPreview demo={demo} priority={eager} />
        {children}
      </div>
    </div>
  );
}
