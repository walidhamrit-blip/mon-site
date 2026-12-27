/**
 * Dimensions des viewports de démonstration.
 *
 * Desktop utilise la place disponible avec un minimum de 1280×800 px : il
 * reste un vrai viewport de bureau sur smartphone et ne réduit pas artificiellement
 * le site pour le faire tenir. Mobile conserve un viewport téléphone fixe.
 */
export const DEMO_VIEWPORT = {
  desktop: { minWidth: 1280, minHeight: 800 },
  mobile: { width: 390, height: 844 },
} as const;
