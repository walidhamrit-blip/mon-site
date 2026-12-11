import "@/app/globals.css";
import type { ReactNode } from "react";

/**
 * Les routes d’administration ne font pas partie du groupe `(site)` :
 * elles doivent charger leurs propres styles globaux, sinon le navigateur
 * affiche le tableau de bord en HTML brut.
 */
export default function AdminLayout({ children }: { children: ReactNode }) {
  return children;
}
