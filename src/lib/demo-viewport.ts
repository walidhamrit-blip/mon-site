/**
 * Dimensions des viewports de démonstration.
 *
 * Desktop conserve un viewport logique d'au moins 1280×800 px, puis réduit
 * uniquement sa présentation proportionnellement pour tenir dans la zone
 * disponible. Mobile conserve un viewport téléphone fixe de 390×844 px en
 * portrait et propose un viewport 844×390 px en paysage.
 */
export const DEMO_VIEWPORT = {
  desktop: { minWidth: 1280, minHeight: 800 },
  mobile: { width: 390, height: 844 },
} as const;

export const DEMO_MOBILE_LANDSCAPE = { width: 844, height: 390 } as const;

export type MobileOrientation = "portrait" | "landscape";

export function getMobileViewport(orientation: MobileOrientation) {
  return orientation === "landscape" ? DEMO_MOBILE_LANDSCAPE : DEMO_VIEWPORT.mobile;
}

export type DesktopViewportLayout = {
  width: number;
  height: number;
  scale: number;
};

/**
 * Calcule le viewport Desktop. Avec `fitToHeight=false`, seule la largeur est
 * ajustée : le téléphone en paysage peut ainsi défiler verticalement.
 */
export function getDesktopViewportLayout(
  availableWidth: number,
  availableHeight: number,
  fitToHeight = true,
): DesktopViewportLayout {
  if (availableWidth <= 0 || availableHeight <= 0) {
    return {
      width: DEMO_VIEWPORT.desktop.minWidth,
      height: DEMO_VIEWPORT.desktop.minHeight,
      scale: 1,
    };
  }

  const width = Math.max(availableWidth, DEMO_VIEWPORT.desktop.minWidth);
  const height = Math.max(availableHeight, DEMO_VIEWPORT.desktop.minHeight);
  const scale = fitToHeight
    ? Math.min(1, availableWidth / width, availableHeight / height)
    : availableWidth / width;

  return { width, height, scale };
}
