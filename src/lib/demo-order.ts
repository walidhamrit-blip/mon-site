import type { Demo } from "@/lib/site-types";

/**
 * Date de publication éditoriale d'une démo, au format `AAAA-MM-JJ`.
 *
 * Le tri ne doit jamais dépendre de l'heure du navigateur : on parse la date
 * en UTC et on refuse les dates impossibles (par exemple 2026-02-31).
 */
export function parseDemoPublicationDate(value?: string): number | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const timestamp = Date.parse(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(timestamp)) return null;
  return new Date(timestamp).toISOString().slice(0, 10) === value
    ? timestamp
    : null;
}

/** Validation partagée par le formulaire d'administration et les données stockées. */
export function isValidDemoPublicationDate(value: string): boolean {
  return value === "" || parseDemoPublicationDate(value) !== null;
}

/**
 * Ordre public unique des démos : la plus récente d'abord.
 *
 * - une date valide prime sur une démo sans date ;
 * - à date égale, l'ordre manuel de la galerie est conservé ;
 * - les démos sans date conservent leur ordre relatif après les démos datées ;
 * - le tableau et les props React ne sont jamais mutés.
 */
export function sortDemosByRecency<T extends Pick<Demo, "publishedAt">>(
  demos: ReadonlyArray<T>,
): T[] {
  return demos
    .map((demo, index) => ({ demo, index }))
    .toSorted((a, b) => {
      const aDate = parseDemoPublicationDate(a.demo.publishedAt);
      const bDate = parseDemoPublicationDate(b.demo.publishedAt);

      if (aDate === null && bDate === null) return a.index - b.index;
      if (aDate === null) return 1;
      if (bDate === null) return -1;
      return bDate - aDate || a.index - b.index;
    })
    .map(({ demo }) => demo);
}
