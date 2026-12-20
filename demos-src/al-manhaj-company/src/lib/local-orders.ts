import type { OrderLineItem, OrderStatus, OrderStatusEvent } from "@/db/schema";

/**
 * Vitrine statique : les commandes créées au checkout sont conservées
 * localement (localStorage) pour que le suivi par numéro + téléphone
 * fonctionne dans le navigateur du visiteur, sans backend.
 */
export interface LocalOrder {
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  customerPhoneNormalized: string;
  items: OrderLineItem[];
  total: number;
  currency: string;
  status: OrderStatus;
  statusHistory: OrderStatusEvent[];
  createdAt: string;
}

const STORAGE_KEY = "alm_local_orders_v1";

/** Même normalisation que l'ancien endpoint de suivi (lib/orders). */
export function normalizePhoneDigits(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return digits.startsWith("00") ? digits.slice(2) : digits;
}

export function saveLocalOrder(order: LocalOrder): void {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const orders: Record<string, LocalOrder> = raw
      ? (JSON.parse(raw) as Record<string, LocalOrder>)
      : {};
    orders[order.orderNumber.toUpperCase()] = order;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(orders));
  } catch {
    // Stockage indisponible (navigation privée…) : la commande part quand même sur WhatsApp.
  }
}

export function findLocalOrder(orderNumber: string, phone: string): LocalOrder | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const orders = JSON.parse(raw) as Record<string, LocalOrder>;
    const order = orders[orderNumber.trim().toUpperCase()];
    if (!order) return null;
    if (order.customerPhoneNormalized !== normalizePhoneDigits(phone)) return null;
    return order;
  } catch {
    return null;
  }
}
