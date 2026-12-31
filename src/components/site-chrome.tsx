"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";

/**
 * Pages qui portent leur propre en-tête, pied de page, bandeau de paiement et
 * polices. Elles reprennent elles-mêmes les liens et fonctions communs.
 */
const PAGES_WITH_OWN_CHROME: ReadonlySet<string> = new Set(["/services", "/creation-sites"]);

/**
 * Éléments communs du site, absents du HTML des pages ci-dessus.
 * Ne pas les rendre évite de les masquer en CSS, avec deux en-têtes et deux
 * pieds de page dans le document.
 */
export function SiteChrome({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return PAGES_WITH_OWN_CHROME.has(pathname) ? null : <>{children}</>;
}
