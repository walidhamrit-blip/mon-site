/**
 * Dimensions des viewports de démonstration.
 *
 * Desktop conserve un viewport logique d'au moins 1280×800 px, puis réduit
 * uniquement sa présentation proportionnellement pour tenir dans la zone
 * disponible. Mobile conserve un viewport téléphone fixe de 390×844 px.
 */
export const DEMO_VIEWPORT = {
  desktop: { minWidth: 1280, minHeight: 800 },
  mobile: { width: 390, height: 844 },
} as const;

export type DesktopViewportLayout = {
  width: number;
  height: number;
  scale: number;
};

export function getDesktopViewportLayout(
  availableWidth: number,
  availableHeight: number,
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
  const scale = Math.min(1, availableWidth / width, availableHeight / height);

  return { width, height, scale };
}
