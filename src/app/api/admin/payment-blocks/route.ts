import { NextResponse } from "next/server";

import { isAdminAuthenticated } from "@/lib/auth";
import { enforceSameOrigin } from "@/lib/csrf";
import {
  listPaymentBlockIdentities,
  unblockPaymentIdentity,
} from "@/lib/payment-block";

/**
 * Panneau « Paiements bloqués » — liste des identités (e-mail / IP) qui ont
 * enchaîné des tentatives de paiement sans succès, et déblocage manuel par
 * le support (l'action demandée au client dans le message de blocage).
 *
 * GET  : liste (bloqués d'abord, puis compteurs actifs), max 200 lignes.
 * POST : `{ identityKey: "user@example.com" | "1.2.3.4" }` → débloque.
 *
 * Accès : administration uniquement, comme les autres routes /api/admin.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }
  try {
    const rows = await listPaymentBlockIdentities();
    return NextResponse.json({ ok: true, rows }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error(
      "[admin][payment-blocks] lecture impossible :",
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json(
      { ok: false, error: "read_failed" },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  if (!enforceSameOrigin(req)) {
    return NextResponse.json(
      { ok: false, error: "csrf", message: "Origine non autorisée." },
      { status: 403 },
    );
  }
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "invalid_json", message: "Corps JSON invalide." },
      { status: 400 },
    );
  }

  const identityKey =
    typeof body === "object" && body !== null
      ? String((body as { identityKey?: unknown }).identityKey ?? "").trim()
      : "";
  if (!identityKey || identityKey.length > 254) {
    return NextResponse.json(
      { ok: false, error: "invalid_identity", message: "identityKey requis." },
      { status: 400 },
    );
  }

  try {
    const unblocked = await unblockPaymentIdentity(identityKey);
    return NextResponse.json(
      { ok: true, unblocked, identityKey },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error(
      "[admin][payment-blocks] déblocage impossible :",
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json(
      { ok: false, error: "unblock_failed" },
      { status: 500 },
    );
  }
}
