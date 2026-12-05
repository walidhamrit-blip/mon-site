import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import type { PhoneCardQuoteReference } from "@/lib/phone-card-pricing-core";
import type { ManualPaymentOnchainCheck } from "@/lib/manual-onchain-core";

// Tables du panneau d'administration.
// Note : `src/db/index.ts` crée aussi ces tables automatiquement
// (CREATE TABLE IF NOT EXISTS) au premier accès — inutile d'exécuter
// `drizzle-kit push` pour que le site fonctionne sur Vercel.
// Si vous modifiez ce schéma, mettez à jour le DDL de ensureSchema() en conséquence.

export const leads = pgTable("leads", {
  id: serial("id").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  name: text("name").notNull(),
  business: text("business").notNull(),
  phone: text("phone").notNull(),
  email: text("email"),
  sector: text("sector").notNull(),
  need: text("need").notNull(),
  budget: text("budget").notNull(),
  deadline: text("deadline").notNull(),
  message: text("message"),
  utm: text("utm"),
  locale: text("locale"),
  status: text("status").notNull().default("new"),
  notes: text("notes"),
});

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type Lead = typeof leads.$inferSelect;
export type NewLead = typeof leads.$inferInsert;
export type Setting = typeof settings.$inferSelect;

// Images importées depuis l'admin. Le contenu WebP est stocké en base pour
// survivre aux déploiements serverless (le système de fichiers Vercel est
// éphémère). Les URLs publiques sont immuables : /api/media/<uuid>.
export const mediaAssets = pgTable("media_assets", {
  id: text("id").primaryKey(),
  mimeType: text("mime_type").notNull(),
  data: text("data").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  originalName: text("original_name"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type MediaAsset = typeof mediaAssets.$inferSelect;

// Commandes payées en crypto via NOWPayments.
export const orders = pgTable("orders", {
  id: serial("id").primaryKey(),
  /**
   * Dernière interrogation SORTANTE du fournisseur de paiement (NOWPayments)
   * pour cette commande, depuis une route de suivi.
   *
   * Throttle DURABLE : la mémoire d'une instance serverless disparaît entre
   * deux requêtes, un compteur en mémoire ne peut donc pas empêcher un onglet
   * laissé ouvert (ou un lien de suivi rejoué) de marteler l'API facturée, dont
   * le quota est partagé par tout le site. Voir `decideReconcileThrottle`.
   */
  lastProviderSyncAt: timestamp("last_provider_sync_at", { withTimezone: true }),
  pendingAlertClaimedAt: timestamp("pending_alert_claimed_at", { withTimezone: true }),
  pendingAlertSentAt: timestamp("pending_alert_sent_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  /** Référence interne affichée au client (ex. NKH-9F2C…). */
  ref: text("ref").notNull().unique(),
  /**
   * SHA-256 du jeton de suivi public (jamais le jeton en clair).
   * `null` sur les commandes créées avant cette protection.
   */
  trackingTokenHash: text("tracking_token_hash"),
  /** « plan » = formule complète ; « reservation » = acompte prioritaire 1 $. */
  kind: text("kind").notNull().default("plan"),
  /** Site du portfolio concerné par une réservation. */
  demoSlug: text("demo_slug"),
  planId: text("plan_id").notNull(),
  planName: text("plan_name").notNull(),
  /** Colonne historique (ancien montant LYD). Devise unique USD : on y écrit désormais le montant USD ; plus aucun affichage ne la lit. */
  amountLyd: text("amount_lyd").notNull(),
  /** Montant facturé à NOWPayments (devise fiat, ex. USD). */
  amountUsd: text("amount_usd").notNull(),
  currency: text("currency").notNull().default("usd"),
  /** Nombre total de tranches du plan de paiement (1 = paiement total). */
  installments: integer("installments").notNull().default(1),
  /** Numéro de la tranche que représente cette commande (1…installments). */
  installmentIndex: integer("installment_index").notNull().default(1),
  /** Référence commune à toutes les tranches d'un même plan. */
  groupRef: text("group_ref"),
  clientName: text("client_name"),
  email: text("email"),
  phone: text("phone"),
  /**
   * Identité Telegram du client quand la commande vient du bot
   * (`/api/telegram-webhook`) : le suivi et la livraison manuelle savent
   * alors « parler » au bon chat (`src/lib/telegram-delivery.ts`).
   */
  telegramChatId: text("telegram_chat_id"),
  telegramUsername: text("telegram_username"),
  /** Identifiant du paiement chez NOWPayments. */
  paymentId: text("payment_id").unique(),
  payAddress: text("pay_address"),
  payCurrency: text("pay_currency"),
  payAmount: text("pay_amount"),
  /** Instantané des montants du même paiement terminé, avant frais marchands. */
  actualPaid: text("actual_paid"),
  actualPaidExpected: text("actual_paid_expected"),
  actualPaidCurrency: text("actual_paid_currency"),
  paymentUrl: text("payment_url"),
  /** pending | paid | failed | expired (statut interne). */
  status: text("status").notNull().default("pending"),
  /** Statut brut renvoyé par NOWPayments (waiting, confirming, finished…). */
  ipnStatus: text("ipn_status"),
  /** Canal d'encaissement : NOWPayments ou carte de recharge téléphonique à vérifier. */
  paymentMethod: text("payment_method").notNull().default("nowpayments"),
  utm: text("utm"),
  locale: text("locale"),
  /**
   * Clé IP du client au moment de la création de la commande (normalisée
   * comme le limiteur de débit, IPv6 /64). Sert au compteur d'échecs de
   * paiement (`payment-block.ts`) quand seul l'IPN observe l'échec — un
   * webhook serveur-à-serveur n'expose jamais l'IP du client — et au
   * plafond de commandes impayées par IP.
   */
  checkoutIp: text("checkout_ip"),
  /** Abonné auquel appartient ce paiement (null = paiement ponctuel). */
  subscriptionId: integer("subscription_id").references(() => subscriptions.id),
  /**
   * Commande digitale (codes / cartes cadeaux achetés à la commande).
   * Renseigné pour les commandes `kind = "digital"` : c'est le lien vers
   * la fiche de livraison (produit, destinataire, codes reçus).
   */
  digitalOrderId: integer("digital_order_id").references(() => digitalOrders.id),
});

export type Order = typeof orders.$inferSelect;
export type NewOrder = typeof orders.$inferInsert;

/**
 * Paiement par carte de recharge téléphonique, vérifié manuellement.
 *
 * Le code est chiffré en AES-256-GCM et son empreinte HMAC, unique, empêche
 * de le soumettre sur deux commandes. Aucun code n'apparaît dans les journaux,
 * les e-mails ou les réponses publiques de suivi.
 */
export const phoneCardPayments = pgTable("phone_card_payments", {
  id: serial("id").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  orderRef: text("order_ref")
    .notNull()
    .unique()
    .references(() => orders.ref, { onDelete: "cascade" }),
  operator: text("operator").notNull(),
  cardValueLyd: text("card_value_lyd").notNull(),
  /** Devis accepté par le client ; null sur les commandes antérieures au devis. */
  quoteAmountUsdt: text("quote_amount_usdt"),
  quoteRateLyd: text("quote_rate_lyd"),
  quoteTotalLyd: text("quote_total_lyd"),
  quoteMarkupPercent: integer("quote_markup_percent"),
  quoteSource: text("quote_source"),
  quoteRateUpdatedAt: timestamp("quote_rate_updated_at", { withTimezone: true }),
  quoteFetchedAt: timestamp("quote_fetched_at", { withTimezone: true }),
  /** Liens et valeurs figés des publications utilisées pour une médiane Telegram. */
  quoteReferences: jsonb("quote_references").$type<PhoneCardQuoteReference[]>(),
  codeCipher: text("code_cipher").notNull(),
  codeFingerprint: text("code_fingerprint").notNull().unique(),
  codeHint: text("code_hint").notNull(),
  /** pending | approved | rejected — seul approved autorise la livraison. */
  status: text("status").notNull().default("pending"),
  /**
   * Abonnement concerné, le cas échéant. Renseigné uniquement quand la preuve
   * porte sur une souscription (aucune commande `orders` dans ce cas) :
   * l'approbation admin active alors l'abonnement.
   */
  subscriptionId: integer("subscription_id"),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  reviewNote: text("review_note"),
  /** IP de l'administrateur qui a accepté/refusé la carte (audit). */
  reviewedByIp: text("reviewed_by_ip"),
});

export type PhoneCardPayment = typeof phoneCardPayments.$inferSelect;
export type NewPhoneCardPayment = typeof phoneCardPayments.$inferInsert;

/**
 * Paiement manuel sans passerelle : Skrill, Neteller, Airtm, D17, Volet, WebMoney, Kashy et IZI Zitouna.
 *
 * Le client transfère LUI-MÊME le montant sur le compte de l'agence, puis
 * déclare sa preuve (titulaire, compte expéditeur, identifiant de
 * transaction). Rien n'est débloqué automatiquement : un administrateur
 * vérifie la réception puis accepte ou refuse.
 *
 * Le devis (devise, taux, majoration, montant exact) est FIGÉ ici au moment
 * de la commande : recalculer plus tard ferait payer un montant différent de
 * celui que le client a lu.
 */
export const manualPayments = pgTable("manual_payments", {
  id: serial("id").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  orderRef: text("order_ref")
    .notNull()
    .unique()
    .references(() => orders.ref, { onDelete: "cascade" }),
  /** skrill | neteller | airtm | d17 | advcash | webmoney | kashy | izi_zitouna */
  method: text("method").notNull(),
  /** Compte de l'agence à créditer, tel qu'affiché au client. */
  targetAccount: text("target_account").notNull(),
  targetBeneficiary: text("target_beneficiary"),
  /** RIB bancaire alternatif affiché au client (ex. IZI Zitouna), s'il existait. */
  targetBankRib: text("target_bank_rib"),
  /** Total dû de la commande en USD (recalculé côté serveur). */
  amountUsd: text("amount_usd").notNull(),
  /** Devise envoyée par le client + taux + majoration du devis accepté. */
  payCurrency: text("pay_currency").notNull(),
  payRate: text("pay_rate").notNull(),
  feePercent: text("fee_percent").notNull(),
  /** Montant exact à envoyer dans `payCurrency`. */
  payAmount: text("pay_amount").notNull(),
  senderName: text("sender_name").notNull(),
  senderAccount: text("sender_account").notNull(),
  /** Identifiant de transaction déclaré (jamais exposé côté public). */
  transactionRef: text("transaction_ref").notNull(),
  note: text("note"),
  /** pending | approved | rejected — seul approved autorise la livraison. */
  status: text("status").notNull().default("pending"),
  /**
   * Empreinte canonique de la preuve (`<rail>:<référence normalisée>`) :
   * clé anti-rejeu. Un même identifiant de transaction ne peut déclarer
   * qu'UNE commande — un index unique partiel l'impose en base. Les doublons
   * historiques (arnaque pré-migration) portent le suffixe
   * `#legacy-dup-<id>` : ils restent lisibles mais ne peuvent plus être
   * acceptés.
   */
  txFingerprint: text("tx_fingerprint"),
  /**
   * Montant réellement constaté par l'administrateur lors de l'acceptation
   * (dans `payCurrency`). Écrit uniquement par `reviewManualPayment` — il
   * prouve qu'un humain a comparé le relevé au devis.
   */
  verifiedAmount: text("verified_amount"),
  /** IP de l'administrateur qui a accepté/refusé (audit des revues). */
  reviewedByIp: text("reviewed_by_ip"),
  /**
   * Résultat de la vérification on-chain automatique (méthodes USDT) :
   * verdict, montant lu sur la chaîne, explorateur, date du contrôle.
   * `null` = méthode hors chaîne ou contrôle indisponible.
   */
  onchainCheck: jsonb("onchain_check").$type<ManualPaymentOnchainCheck>(),
  /**
   * Abonnement concerné, le cas échéant. Renseigné uniquement quand la preuve
   * porte sur une souscription (aucune commande `orders` dans ce cas) :
   * l'approbation admin active alors l'abonnement.
   */
  subscriptionId: integer("subscription_id"),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  reviewNote: text("review_note"),
});

export type ManualPayment = typeof manualPayments.$inferSelect;
export type NewManualPayment = typeof manualPayments.$inferInsert;

/**
 * Sessions de paiement par Carte Bancaire → USDC Polygon (PayGate.to).
 *
 * Chaque commande réglée par carte reçoit une adresse temporaire Polygon unique
 * (`polygon_address_in`) et une URL de callback signée (`callback_url`). On les
 * conserve ici pour vérifier cryptographiquement (RSA-SHA256 + HMAC) que le
 * callback reçu provient bien de PayGate.to et correspond exactement à cette
 * commande et à notre portefeuille marchand (`merchant_wallet`).
 */
export const paygatePayments = pgTable("paygate_payments", {
  id: serial("id").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  orderRef: text("order_ref")
    .notNull()
    .unique()
    .references(() => orders.ref, { onDelete: "cascade" }),
  merchantWallet: text("merchant_wallet").notNull(),
  addressIn: text("address_in").notNull(),
  polygonAddressIn: text("polygon_address_in").notNull(),
  ipnToken: text("ipn_token").notNull(),
  callbackUrl: text("callback_url").notNull(),
  checkoutUrl: text("checkout_url").notNull(),
  baseAmountUsd: text("base_amount_usd").notNull(),
  feePercent: text("fee_percent").notNull().default("0"),
  billedAmountUsd: text("billed_amount_usd").notNull(),
  minAcceptableUsd: text("min_acceptable_usd").notNull(),
  provider: text("provider"),
  /** pending | paid | underpaid | failed */
  status: text("status").notNull().default("pending"),
  valueCoin: text("value_coin"),
  valueForwardedCoin: text("value_forwarded_coin"),
  coin: text("coin"),
  txidIn: text("txid_in"),
  txidOut: text("txid_out"),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  lastDetail: text("last_detail"),
});

export type PayGatePayment = typeof paygatePayments.$inferSelect;
export type NewPayGatePayment = typeof paygatePayments.$inferInsert;

// Plans d'abonnement (mensuel / annuel), synchronisés avec NOWPayments.
export const subscriptionPlans = pgTable("subscription_plans", {
  /** Identifiant local stable, ex. `vitrine-monthly`. */
  id: text("id").primaryKey(),
  /** Identifiant du plan chez NOWPayments (renseigné après création). */
  nowpaymentsPlanId: text("nowpayments_plan_id").unique(),
  tier: text("tier").notNull(),
  cycle: text("cycle").notNull(),
  title: text("title").notNull(),
  /** Montant par cycle en USD (texte pour éviter les arrondis). */
  priceUsd: text("price_usd").notNull(),
  intervalDay: integer("interval_day").notNull(),
  graceDays: integer("grace_days").notNull(),
  syncedAt: timestamp("synced_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// Abonnés. Le statut est dérivé des événements NOWPayments (IPN).
export const subscriptions = pgTable("subscriptions", {
  id: serial("id").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  /** Référence lisible, ex. ABO-…. */
  ref: text("ref").notNull().unique(),
  /** SHA-256 du jeton de l'espace abonné (jamais le jeton en clair). */
  trackingTokenHash: text("tracking_token_hash"),
  planId: text("plan_id").notNull().references(() => subscriptionPlans.id),
  email: text("email").notNull(),
  clientName: text("client_name"),
  phone: text("phone"),
  nowpaymentsSubscriptionId: text("nowpayments_subscription_id").unique(),
  /**
   * Identifiant de la première facture (iid NOWPayments) rattachée à
   * l'abonnement. Les IPN d'abonnement ne portent aucun identifiant
   * d'abonnement : c'est cet iid (ou une réconciliation d'API) qui permet
   * de rattacher le paiement à l'abonné.
   */
  firstInvoiceId: text("first_invoice_id"),
  /** inactive (facture en attente) | active — grace/expired dérivés de la date. */
  status: text("status").notNull().default("inactive"),
  currentPeriodStart: timestamp("current_period_start", { withTimezone: true }),
  currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
  lastPaymentId: text("last_payment_id"),
  /** Renouvellement annulé par le client (accès jusqu'à la fin de période). */
  canceledAt: timestamp("canceled_at", { withTimezone: true }),
  /** Échéance pour laquelle chaque relance a déjà été envoyée (anti-doublon). */
  reminderFor: timestamp("reminder_for", { withTimezone: true }),
  overdueNoticeFor: timestamp("overdue_notice_for", { withTimezone: true }),
  expiredNoticeFor: timestamp("expired_notice_for", { withTimezone: true }),
});

export type SubscriptionPlanRow = typeof subscriptionPlans.$inferSelect;
export type Subscription = typeof subscriptions.$inferSelect;

/* ---------- Catalogue digital (codes logiciels & cartes cadeaux) ---------- */

// Fiches produits du catalogue digital : codes d'activation, cartes cadeaux
// gaming, recharges de monnaie de jeu, codes d'abonnement.
// La fiche porte son contenu bilingue ; les « dénominations » (le prix
// concret de chaque code) vivent dans la table `digital_denominations`,
// une ligne par montant et par région.

export const digitalProducts = pgTable("digital_products", {
  /** Identifiant stable (ex. « steam-wallet »). */
  id: text("id").primaryKey(),
  /** Slug d'URL — `/codes/<slug>`. */
  slug: text("slug").notNull().unique(),
  /** software_key | gift_card | game_topup | subscription_code. */
  kind: text("kind").notNull(),
  /** draft | coming_soon | available | archived. */
  status: text("status").notNull().default("coming_soon"),
  /** Plateforme / marque (« Steam », « PlayStation », « Roblox »…). */
  platform: text("platform").notNull().default(""),
  /** Couleur de la carte (hex). */
  color: text("color").notNull().default("#C6A664"),
  titleAr: text("title_ar").notNull(),
  titleEn: text("title_en").notNull(),
  descriptionAr: text("description_ar").notNull().default(""),
  descriptionEn: text("description_en").notNull().default(""),
  /** Visuel de la carte (URL absolue ou chemin `/...`). */
  image: text("image").notNull().default(""),
  /** Régions couvertes (jsonb : ["global","US"]…). */
  regions: jsonb("regions").notNull().default([]),
  featuresAr: jsonb("features_ar").notNull().default([]),
  featuresEn: jsonb("features_en").notNull().default([]),
  deliveryNoteAr: text("delivery_note_ar").notNull().default(""),
  deliveryNoteEn: text("delivery_note_en").notNull().default(""),
  sortOrder: integer("sort_order").notNull().default(0),

  /* ---------- Livraison à la commande (fournisseur Reloadly) ---------- */

  /**
   * Mode de livraison :
   *  - `manual`   : le client paie, l'agence achète le code à la main dans
   *    le tableau Reloadly puis le transmet (aucun débit automatique) ;
   *  - `auto`     : le serveur achète et livre le code dès le paiement
   *    confirmé (le produit Reloadly doit être renseigné ci-dessous).
   */
  fulfillment: text("fulfillment").notNull().default("manual"),
  /** Identifiant du produit chez Reloadly (ex. 1234). */
  reloadlyProductId: integer("reloadly_product_id"),
  /** Pays du produit Reloadly (ISO 2 lettres, ex. « US »). */
  reloadlyCountryCode: text("reloadly_country_code").notNull().default(""),
  /**
   * Marge NETTE visée sur cette fiche, en % du prix payé (texte décimal,
   * vide = prix saisis à la main). Sert à recalculer les prix de vente à
   * partir du coût réel chez Reloadly.
   */
  marginPercent: text("margin_percent"),
  /**
   * Frais (`senderFeePercentage`) et remise (`discountPercentage`) publiés par
   * Reloadly pour ce produit, mémorisés au moment de la révision. Sans eux, un
   * prix inférieur à la valeur faciale pouvait être pris à tort pour une perte
   * alors qu'une remise le rend rentable.
   */
  supplierFeePercent: text("supplier_fee_percent"),
  supplierDiscountPercent: text("supplier_discount_percent"),

  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const digitalDenominations = pgTable("digital_denominations", {
  id: serial("id").primaryKey(),
  /** Fiche parente. */
  productId: text("product_id")
    .notNull()
    .references(() => digitalProducts.id, { onDelete: "cascade" }),
  /** Libellé affiché (« $10 », « 500 Robux »). */
  label: text("label").notNull(),
  /** Valeur faciale (« 10 USD »). */
  faceValue: text("face_value").notNull().default(""),
  /** Région de validité du code (« global », « US »…). */
  region: text("region").notNull().default("global"),
  /** Prix de vente en USD (texte pour éviter les arrondis). */
  priceUsd: text("price_usd").notNull(),
  noteAr: text("note_ar"),
  noteEn: text("note_en"),
  /** Disponible à la vente. */
  available: integer("available").notNull().default(1),
  sortOrder: integer("sort_order").notNull().default(0),
  /**
   * Valeur faciale à transmettre à Reloadly (`unitPrice`) : par exemple
   * 50 pour une carte « 50 USD ». Vide = déduite de `faceValue`.
   */
  reloadlyUnitPrice: text("reloadly_unit_price"),
  /**
   * Devise de la valeur faciale (« USD », « TRY », « EGP »…). Vide = USD.
   * Une face en livres turques n'est pas un montant en dollars.
   */
  faceCurrency: text("face_currency"),
  /**
   * Coût réel en USD lu chez Reloadly pour ce montant (texte). C'est la
   * seule base de calcul fiable quand la face n'est pas en dollars.
   */
  supplierCostUsd: text("supplier_cost_usd"),
  /**
   * Quantité minimale d'achat pour atteindre le seuil de commande minimale
   * (1,50 USDT) : le plus petit entier `q` tel que `q × prix ≥ 1,50`.
   * Calculée au seed/mapping = plafond(1,50 / prix unitaire), bornée par la
   * quantité maximale. Défaut 1 = pas de minimum imposé.
   */
  minQuantity: integer("min_quantity").notNull().default(1),
});

export type DigitalProductRow = typeof digitalProducts.$inferSelect;
export type DigitalDenominationRow = typeof digitalDenominations.$inferSelect;

/* ------------------- Commandes digitales (livrées à la commande) ------------------- */

/**
 * Une commande de code / carte cadeau.
 *
 * Cycle : `pending` (facture crypto émise) → `paid` (paiement confirmé,
 * livraison à faire) → `delivered` (code transmis au client).
 * `manual` = paiement reçu mais livraison humaine requise (Reloadly non
 * configuré, plafond dépassé, produit non relié, échec fournisseur) ;
 * `failed` = achat refusé définitivement.
 *
 * Les codes eux-mêmes ne sont JAMAIS stockés en clair : `codes_cipher`
 * contient un JSON chiffré (AES-256-GCM) déchiffrable uniquement côté
 * serveur, avec la clé dérivée de `DIGITAL_CODES_SECRET`/`SESSION_SECRET`.
 */
export const digitalOrders = pgTable("digital_orders", {
  id: serial("id").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  /** Référence publique (ex. DGC-…), identique au `ref` de la table orders. */
  ref: text("ref").notNull().unique(),
  /** SHA-256 du jeton de suivi (jamais le jeton en clair). */
  trackingTokenHash: text("tracking_token_hash"),

  productId: text("product_id").notNull(),
  productSlug: text("product_slug").notNull().default(""),
  /** Instantané du libellé (le catalogue peut changer après la vente). */
  productTitle: text("product_title").notNull(),
  kind: text("kind").notNull().default("gift_card"),
  platform: text("platform").notNull().default(""),
  denominationId: text("denomination_id").notNull().default(""),
  denominationLabel: text("denomination_label").notNull().default(""),
  region: text("region").notNull().default("global"),
  faceValue: text("face_value").notNull().default(""),
  quantity: integer("quantity").notNull().default(1),

  unitPriceUsd: text("unit_price_usd").notNull(),
  totalUsd: text("total_usd").notNull(),

  recipientEmail: text("recipient_email").notNull().default(""),
  recipientName: text("recipient_name"),
  recipientPhone: text("recipient_phone"),
  locale: text("locale").notNull().default("ar"),
  /** Identité Telegram du client (commandes créées depuis le bot). */
  telegramChatId: text("telegram_chat_id"),
  telegramUsername: text("telegram_username"),

  /** pending | paid | manual | delivered | failed */
  status: text("status").notNull().default("pending"),
  /** manual | auto */
  fulfillment: text("fulfillment").notNull().default("manual"),

  reloadlyProductId: integer("reloadly_product_id"),
  reloadlyUnitPrice: text("reloadly_unit_price"),
  reloadlyCountryCode: text("reloadly_country_code").notNull().default(""),
  reloadlyTransactionId: text("reloadly_transaction_id").unique(),
  reloadlyStatus: text("reloadly_status"),
  /** Réponse normalisée du fournisseur (jamais de code carte). */
  reloadlyResponse: jsonb("reloadly_response"),

  /** JSON chiffré des codes livrés ([{cardNumber,pinCode,redemptionUrl}]). */
  codesCipher: text("codes_cipher"),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  emailSentAt: timestamp("email_sent_at", { withTimezone: true }),
  /** Identifiant du message chez le fournisseur (Resend / SMTP). */
  emailProviderId: text("email_provider_id"),
  /** Motif du dernier échec d'envoi des codes (diagnostic admin). */
  emailLastError: text("email_last_error"),
  /**
   * Livraison effectuée HORS du système (WhatsApp, téléphone, e-mail direct) :
   * canal utilisé + note libre. Non nul = la commande a été livrée sans que le
   * code soit stocké ici ; l'admin doit alors savoir où le code a été remis.
   */
  deliveryChannel: text("delivery_channel"),
  deliveryNote: text("delivery_note"),

  attempts: integer("attempts").notNull().default(0),
  lastError: text("last_error"),

  /**
   * Statut granulaire de fulfillment (file de livraison) :
   * `pending_payment` | `paid_fulfilling` | `delivered` | `manual_review`.
   *
   * Vue granulaire de `status` (voir `fulfillmentStatusFromLegacy` dans
   * `delivery-queue-core.ts`) : les deux colonnes sont écrites ensemble.
   * `paid_fulfilling` couvre l'achat fournisseur ET les retries programmés ;
   * `manual_review` = retries épuisés ou échec permanent (humain requis).
   */
  fulfillmentStatus: text("fulfillment_status")
    .notNull()
    .default("pending_payment"),
  /** Fournisseur qui livre (`fazercards` | `reloadly`) — dénormalisé pour la file. */
  supplier: text("supplier").notNull().default("fazercards"),
  /**
   * Clé d'idempotence stricte de la commande (= `ref`, ex. `DGC-…`).
   * UNIQUE : un double IPN / cron / clic admin ne peut jamais produire
   * deux achats chez le fournisseur.
   */
  idempotencyKey: text("idempotency_key"),
  /** Prochaine tentative automatique (file de livraison). */
  nextRetryAt: timestamp("next_retry_at", { withTimezone: true }),
  /**
   * Dernière alerte Telegram d'échec de livraison envoyée (anti-spam :
   * la même erreur répétée ne renvoie pas d'alerte).
   */
  telegramAlertedAt: timestamp("telegram_alerted_at", { withTimezone: true }),
});

export type DigitalOrder = typeof digitalOrders.$inferSelect;
export type NewDigitalOrder = typeof digitalOrders.$inferInsert;

/**
 * Livraison d'un projet web : le « procès-verbal de remise » remis au client.
 *
 * Une ligne = un projet livré. Le client ouvre `/livraison/<ref>?t=<jeton>`,
 * consulte le récapitulatif (liens, éléments livrés, garantie) et valide la
 * recette d'un clic. La validation est horodatée : elle met fin à la
 * discussion sur ce qui était attendu et ouvre la période de garantie.
 *
 * Aucune donnée sensible ici : les mots de passe ne passent jamais par cette
 * table (voir docs/livraison-site-apres-paiement-2026-11-04.md §6).
 */
export const siteDeliveries = pgTable("site_deliveries", {
  id: serial("id").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  /** Référence lisible (LIV-…) — seul identifiant public du dossier. */
  ref: text("ref").notNull().unique(),
  /** SHA-256 du jeton de validation ; le jeton en clair n'est jamais stocké. */
  trackingTokenHash: text("tracking_token_hash").notNull(),
  /**
   * Jeton chiffré (AES-256-GCM) — uniquement pour renvoyer le lien au client.
   * `null` si aucun secret d'environnement n'est configuré.
   */
  trackingTokenCipher: text("tracking_token_cipher"),
  clientName: text("client_name").notNull(),
  email: text("email"),
  phone: text("phone"),
  /** Intitulé du projet, tel qu'il figure au devis. */
  projectTitle: text("project_title").notNull(),
  /** Montant encaissé (total ou solde), en USD — texte : pas d'arrondi flottant. */
  amountUsd: text("amount_usd").notNull().default(""),
  /** Liens remis : [{ label, url }] — site, admin, dépôt, dossier, vidéo… */
  links: jsonb("links").notNull().default([]),
  /** Éléments livrés, repris du devis : [{ label }]. */
  checklist: jsonb("checklist").notNull().default([]),
  /** Jours de garantie annoncés au client (défaut : 30). */
  warrantyDays: integer("warranty_days").notNull().default(30),
  /** « delivered » = remis, en attente de validation ; « accepted » = validé. */
  status: text("status").notNull().default("delivered"),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  /** Nom de la personne qui valide (tracé, affiché sur le reçu). */
  acceptedByName: text("accepted_by_name"),
  locale: text("locale"),
  /** Notes internes (jamais affichées au client). */
  notes: text("notes"),
});

export type SiteDelivery = typeof siteDeliveries.$inferSelect;
export type NewSiteDelivery = typeof siteDeliveries.$inferInsert;

/**
 * Solde dû à un client (trop-perçu d'une carte de recharge, geste commercial…).
 *
 * Un client règle 30,00 LYD avec une carte alors que le devis accepté est de
 * 17,96 LYD : les 12,04 LYD restants lui appartiennent. On garde donc un
 * **solde** par personne, alimenté par des mouvements (trop-perçu, utilisation,
 * remboursement, ajustement) — jamais un simple champ « note ».
 *
 * `clientKey` = `email:…` ou `phone:…` (voir `normalizeClientKey`), pour
 * rapprocher les commandes successives d'un même client.
 */
export const clientCredits = pgTable("client_credits", {
  id: serial("id").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  clientKey: text("client_key").notNull().unique(),
  clientName: text("client_name"),
  clientEmail: text("client_email"),
  clientPhone: text("client_phone"),
  /** Solde courant en LYD (texte : pas d'arrondi flottant sur de l'argent). */
  balanceLyd: text("balance_lyd").notNull().default("0.00"),
  note: text("note"),
});

export type ClientCredit = typeof clientCredits.$inferSelect;
export type NewClientCredit = typeof clientCredits.$inferInsert;

/**
 * Mouvement de solde — la seule source de vérité. `balance_lyd` n'en est que
 * la somme, recalculée à chaque écriture.
 *
 * `amount_lyd` est signé : + pour un trop-perçu ou un ajustement positif,
 * − pour une utilisation ou un remboursement.
 */
export const clientCreditMovements = pgTable("client_credit_movements", {
  id: serial("id").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  creditId: integer("credit_id")
    .notNull()
    .references(() => clientCredits.id, { onDelete: "cascade" }),
  /** overpayment | use | refund | adjustment */
  kind: text("kind").notNull(),
  amountLyd: text("amount_lyd").notNull(),
  /** Commande concernée (trop-perçu ou utilisation), si applicable. */
  orderRef: text("order_ref"),
  balanceAfterLyd: text("balance_after_lyd").notNull().default("0.00"),
  note: text("note"),
});

export type ClientCreditMovement = typeof clientCreditMovements.$inferSelect;
export type NewClientCreditMovement = typeof clientCreditMovements.$inferInsert;

/**
 * Demande d'utilisation d'un solde par le CLIENT lui-même.
 *
 * Le client voit son solde sur le suivi de sa commande (lien privé) et
 * demande à l'utiliser. **L'argent ne bouge pas à ce moment-là** : la
 * demande attend la validation de l'admin (`approved` → mouvement `use`).
 * C'est la protection contre l'usurpation : il n'y a pas de compte client,
 * donc seule l'équipe décide du débit.
 *
 * L'index unique `(order_ref, status)` empêche deux demandes en attente sur
 * la même commande (et une double validation).
 */
export const clientCreditRequests = pgTable("client_credit_requests", {
  id: serial("id").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  creditId: integer("credit_id")
    .notNull()
    .references(() => clientCredits.id, { onDelete: "cascade" }),
  orderRef: text("order_ref").notNull(),
  /** Montant demandé (le solde disponible au moment de la demande). */
  amountLyd: text("amount_lyd").notNull(),
  /** pending | approved | rejected */
  status: text("status").notNull().default("pending"),
  clientNote: text("client_note"),
  adminNote: text("admin_note"),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
});

export type ClientCreditRequest = typeof clientCreditRequests.$inferSelect;
export type NewClientCreditRequest = typeof clientCreditRequests.$inferInsert;

/**
 * Abonnés du bot Telegram.
 *
 * Une ligne = un chat privé qui a démarré le bot (`/start`). Le consentement
 * marketing est explicite (`marketing_opt_in`) : démarrer le bot n'abonne à
 * aucune campagne. `status = "blocked"` est posé automatiquement quand
 * Telegram répond « bot was blocked by the user » — on cesse alors de lui
 * écrire, sans supprimer la ligne (historique conservé).
 */
export const telegramSubscribers = pgTable("telegram_subscribers", {
  id: serial("id").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  /** Identifiant du chat privé (toujours positif pour un utilisateur). */
  chatId: text("chat_id").notNull().unique(),
  username: text("username"),
  firstName: text("first_name"),
  /** ar | en | fr — langue choisie dans le bot. */
  language: text("language").notNull().default("ar"),
  /** Origine du premier /start (paramètre du lien t.me/…?start=…). */
  source: text("source"),
  /** active | blocked */
  status: text("status").notNull().default("active"),
  /** Consentement explicite aux offres marketing. */
  marketingOptIn: boolean("marketing_opt_in").notNull().default(false),
  optedInAt: timestamp("opted_in_at", { withTimezone: true }),
  /** Dernier message reçu du client (support), pour l'admin. */
  lastMessage: text("last_message"),
  /**
   * Dernier e-mail utilisé à la caisse du bot : proposé en préremplissage
   * (le code part toujours sur un e-mail réel, jamais une adresse inventée).
   */
  checkoutEmail: text("checkout_email"),
  /**
   * État éphémère de navigation dans la boutique inline (produits de la
   * page courante, montant choisi, caisse en attente d'e-mail). jsonb :
   * les callback Telegram n'ont que 64 octets, les slugs complets restent
   * donc côté serveur.
   */
  shopState: jsonb("shop_state"),
});

/** Demandes de support adressées explicitement à l'équipe depuis le bot. */
export const telegramSupportRequests = pgTable("telegram_support_requests", {
  id: serial("id").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  chatId: text("chat_id").notNull(),
  messageId: integer("message_id").notNull(),
  username: text("username"),
  firstName: text("first_name"),
  language: text("language").notNull(),
  message: text("message").notNull(),
  reply: text("reply"),
  repliedAt: timestamp("replied_at", { withTimezone: true }),
}, (table) => [uniqueIndex("telegram_support_message_unique").on(table.chatId, table.messageId)]);

export type TelegramSubscriber = typeof telegramSubscribers.$inferSelect;
export type NewTelegramSubscriber = typeof telegramSubscribers.$inferInsert;

/**
 * Commandes qu'un client suit depuis son chat Telegram.
 *
 * Une ligne = « ce chat veut être prévenu quand CETTE commande est livrée ».
 * Le consentement est EXPLICITE et par commande (bouton « recevoir sur
 * Telegram » depuis la page de suivi, ou `/prevenir DGC-…` dans le chat) :
 * démarrer le bot ne suffit pas.
 *
 * `notified_at` rend l'envoi idempotent : une relance de livraison, un
 * second IPN ou un redémarrage ne renvoient jamais deux fois le message.
 */
export const telegramOrderWatches = pgTable(
  "telegram_order_watches",
  {
    id: serial("id").primaryKey(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** Référence publique de la commande (DGC-…). */
    orderRef: text("order_ref").notNull(),
    /** Chat privé qui a demandé à être prévenu. */
    chatId: text("chat_id").notNull(),
    /** Langue au moment de l'abonnement (message de livraison). */
    language: text("language").notNull().default("ar"),
    /** Renseigné dès qu'une notification de livraison est partie. */
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
  },
  (table) => [
    // Un chat ne s'abonne qu'une fois à une commande ; l'insertion utilise
    // ON CONFLICT DO NOTHING.
    uniqueIndex("telegram_order_watches_ref_chat_idx").on(table.orderRef, table.chatId),
  ],
);

export type TelegramOrderWatch = typeof telegramOrderWatches.$inferSelect;

/** Journal des campagnes marketing envoyées depuis /admin/telegram. */
export const telegramCampaigns = pgTable("telegram_campaigns", {
  id: serial("id").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  /** Nombre de destinataires ciblés / servis / refusés. */
  audience: integer("audience").notNull().default(0),
  sent: integer("sent").notNull().default(0),
  failed: integer("failed").notNull().default(0),
  blocked: integer("blocked").notNull().default(0),
  /** sent | partial | failed */
  status: text("status").notNull().default("sent"),
});

export type TelegramCampaign = typeof telegramCampaigns.$inferSelect;

/* ----------------- File de livraison & idempotence webhooks ----------------- */

/**
 * File de livraison (file d'attente en base, sans service externe).
 *
 * Une ligne = une commande payée dont l'achat fournisseur doit être tenté.
 * Le worker (`delivery-queue.ts`, déclenché par l'IPN, le suivi client et
 * le cron) réclame les jobs dus avec un bail (`claimed_at` + `claim_token`),
 * puis appelle la livraison habituelle. En cas d'échec transitoire, le job
 * est reprogrammé (`next_retry_at` + backoff) ; après `max_attempts`
 * échecs ou un échec permanent, il passe en `dead_letter` et la commande
 * en `manual_review` (alerte Telegram immédiate).
 *
 * `order_ref` et `idempotency_key` sont UNIQUES : mettre la commande en
 * file deux fois (double IPN, double cron) ne crée jamais deux jobs.
 */
export const deliveryJobs = pgTable("delivery_jobs", {
  id: serial("id").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  /** Référence publique de la commande (`DGC-…`). */
  orderRef: text("order_ref").notNull().unique(),
  digitalOrderId: integer("digital_order_id"),
  /** fazercards | reloadly */
  supplier: text("supplier").notNull().default("fazercards"),
  /** Clé d'idempotence stricte (= `order_ref`), UNIQUE. */
  idempotencyKey: text("idempotency_key").notNull().unique(),
  /** queued | processing | done | failed | dead_letter */
  status: text("status").notNull().default("queued"),
  attempts: integer("attempts").notNull().default(0),
  maxAttempts: integer("max_attempts").notNull().default(6),
  nextRetryAt: timestamp("next_retry_at", { withTimezone: true }),
  lastError: text("last_error"),
  claimedAt: timestamp("claimed_at", { withTimezone: true }),
  claimToken: text("claim_token"),
  completedAt: timestamp("completed_at", { withTimezone: true }),
});

export type DeliveryJob = typeof deliveryJobs.$inferSelect;
export type NewDeliveryJob = typeof deliveryJobs.$inferInsert;

/**
 * Journal d'idempotence des webhooks entrants.
 *
 * Une ligne = un événement déjà reçu (`event_key` UNIQUE, ex.
 * `nowpayments:pay_123:finished`). L'IPN insère la ligne AVANT de traiter :
 * si l'insertion échoue en conflit, l'événement est un doublon et la
 * route répond `200` sans rien retraiter (pas de double achat, pas de
 * double e-mail). `payload_hash` (SHA-256) permet de détecter un même
 * identifiant avec un corps différent (anomalie à investiguer).
 */
export const webhookEvents = pgTable("webhook_events", {
  id: serial("id").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  /** nowpayments | fazercards | reloadly … */
  provider: text("provider").notNull(),
  /** Clé d'idempotence de l'événement, UNIQUE. */
  eventKey: text("event_key").notNull().unique(),
  /** SHA-256 du corps brut reçu (jamais le corps lui-même). */
  payloadHash: text("payload_hash"),
  /** Statut brut porté par l'événement (finished, waiting…). */
  eventStatus: text("event_status"),
  /** received | processed | ignored | failed */
  outcome: text("outcome").notNull().default("received"),
  processedAt: timestamp("processed_at", { withTimezone: true }),
});

export type WebhookEvent = typeof webhookEvents.$inferSelect;
export type NewWebhookEvent = typeof webhookEvents.$inferInsert;

/**
 * Correspondance pilote G2G ↔ FazerCards (phase 1 : mapping + diagnostic,
 * AUCUN achat automatique). Une ligne = une offre G2G et le SKU exact à
 * acheter chez le fournisseur si la livraison automatique est activée.
 *
 * `enabled = false` par défaut : une offre non validée par l'administrateur
 * ne peut jamais déclencher d'achat. `sale_currency` est gardé en clair car
 * le garde-fou de marge refuse toute devise autre que USD (pas de conversion
 * implicite : une offre MYR/EUR passe en traitement manuel).
 */
export const g2gOfferMappings = pgTable("g2g_offer_mappings", {
  id: serial("id").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  /** Identifiant de l'offre G2G, ex. G1793906316865GE. */
  offerId: text("offer_id").notNull().unique(),
  /** Libellé mémorisé (affichage admin uniquement). */
  title: text("title").notNull().default(""),
  /** gift_card (card_id) | game_key (key_id). Jamais de top-up par ID joueur. */
  supplierKind: text("supplier_kind").notNull().default("gift_card"),
  /** category_id (cartes) ou game_id (clés) chez FazerCards. */
  categoryId: text("category_id").notNull().default(""),
  /** card_id ou key_id exact chez FazerCards. */
  supplierSkuId: text("supplier_sku_id").notNull().default(""),
  /**
   * Nom canonique résolu chez FazerCards au dernier enregistrement.
   * Sert de preuve lisible : « iTunes Turkey 100 TRY » plutôt qu'un UUID nu.
   */
  supplierSkuName: text("supplier_sku_name"),
  /** Prix fournisseur (USD) relevé lors de cette résolution. */
  supplierPriceUsd: text("supplier_price_usd"),
  /** Devise de vente affichée sur l'offre G2G (USD, EUR, GBP, TRY…). */
  saleCurrency: text("sale_currency").notNull().default("USD"),
  /** Taux de conversion : 1 unité de saleCurrency = X USD. Ex. "1.08" pour EUR. */
  conversionRateUsd: text("conversion_rate_usd").notNull().default("1"),
  /** Coût de conversion forfaitaire en USD par transaction. Ex. "0.50". */
  conversionCostUsd: text("conversion_cost_usd").notNull().default("0"),
  /** Marge nette minimale exigée après commission G2G (%). */
  minMarginPercent: integer("min_margin_percent").notNull().default(12),
  /** Plafond d'achat automatique par livraison (USD). */
  maxCostUsd: text("max_cost_usd").notNull().default("25"),
  enabled: boolean("enabled").notNull().default(false),
  note: text("note"),
  lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
});

export type G2gOfferMapping = typeof g2gOfferMappings.$inferSelect;
export type NewG2gOfferMapping = typeof g2gOfferMappings.$inferInsert;

/**
 * Journal des livraisons G2G (phase 2).
 *
 * Une ligne par `delivery_id` : la clé d'idempotence est celle de G2G, donc
 * un événement rejoué ne peut jamais produire un second achat. On y consigne
 * la DÉCISION et son résultat — jamais de code produit, jamais de secret.
 *
 * Le cycle de vie est volontairement explicite : `planned` (décision prise)
 * → `purchased` (fournisseur payé) → `delivered` (code transmis à G2G) ou
 * `failed` / `skipped`. C'est ce qui permet de reprendre une livraison
 * interrompue sans jamais racheter deux fois.
 */
export const g2gDeliveries = pgTable("g2g_deliveries", {
  id: serial("id").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  /** `delivery_id` G2G : clé d'idempotence, unique. */
  deliveryId: text("delivery_id").notNull().unique(),
  orderId: text("order_id").notNull().default(""),
  offerId: text("offer_id").notNull().default(""),
  requestedQty: integer("requested_qty").notNull().default(1),
  /** Verdict de `planG2gFulfilment()` — la raison exacte d'un non-achat. */
  decision: text("decision").notNull().default(""),
  /** planned | purchased | delivered | failed | skipped */
  status: text("status").notNull().default("planned"),
  unitPriceUsd: text("unit_price_usd"),
  supplierCostUsd: text("supplier_cost_usd"),
  netMarginPercent: text("net_margin_percent"),
  /** Référence de commande fournisseur (jamais le code lui-même). */
  supplierOrderRef: text("supplier_order_ref"),
  /** Intention d'achat immuable, écrite avant tout POST fournisseur. */
  supplierIdempotencyKey: text("supplier_idempotency_key"),
  supplierPurchasePayload: text("supplier_purchase_payload"),
  supplierPurchaseStartedAt: timestamp("supplier_purchase_started_at", { withTimezone: true }),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
  /** Message lisible, sans code ni secret. */
  detail: text("detail"),
  /** Nombre de tentatives de livraison (distinct des tentatives d'achat). */
  deliveryAttempts: integer("delivery_attempts").notNull().default(0),
  /** Bail de reprise : une livraison `delivery_processing` dont ce bail est
   * expiré peut être réclamée à nouveau par le cron. */
  deliveryClaimedAt: timestamp("delivery_claimed_at", { withTimezone: true }),
  /** Échéance G2G issue de `order.api_delivery` (`expired_at`). */
  expiresAt: timestamp("expires_at", { withTimezone: true }),
});

export type G2gDelivery = typeof g2gDeliveries.$inferSelect;
export type NewG2gDelivery = typeof g2gDeliveries.$inferInsert;

/**
 * Compteur DURABLE d'échecs de paiement consécutifs par identité
 * (e-mail ou IP) : au seuil (5 par défaut), toute nouvelle création de
 * paiement est refusée avec un message « contacter le support ou WhatsApp ».
 *
 * Deux lignes par tentative (une par type d'identité) ; un paiement réussi
 * remet `consecutive_failures` à zéro et lève le blocage. Les totaux sont
 * conservés pour l'audit. La logique pure vit dans `payment-block-core.ts`,
 * la couche base dans `payment-block.ts`.
 */
export const paymentFailureBlocks = pgTable(
  "payment_failure_blocks",
  {
    id: serial("id").primaryKey(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** « email » | « ip » — une ligne par type d'identité. */
    identityType: text("identity_type").notNull(),
    /** E-mail normalisé (minuscules) ou IP normalisée. */
    identityKey: text("identity_key").notNull(),
    /** Rappel lisible de l'identité (null pour l'autre type). */
    email: text("email"),
    ip: text("ip"),
    /** Échecs depuis le dernier paiement réussi / déblocage. */
    consecutiveFailures: integer("consecutive_failures").notNull().default(0),
    totalFailures: integer("total_failures").notNull().default(0),
    totalSuccesses: integer("total_successes").notNull().default(0),
    /** Blocage actif (durée réglable, voir `PAYMENT_BLOCK_DURATION_HOURS`). */
    blocked: boolean("blocked").notNull().default(false),
    blockedAt: timestamp("blocked_at", { withTimezone: true }),
    lastFailureAt: timestamp("last_failure_at", { withTimezone: true }),
    lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("payment_failure_blocks_identity_unique").on(
      table.identityType,
      table.identityKey,
    ),
  ],
);

export type PaymentFailureBlock = typeof paymentFailureBlocks.$inferSelect;
export type NewPaymentFailureBlock = typeof paymentFailureBlocks.$inferInsert;

/**
 * Journal d'audit de sécurité de l'espace `/admin` :
 *  - tentatives de connexion échouées (avec IP + empreinte d'agent) ;
 *  - connexions réussies ;
 *  - débranchements de limitation (rate-limit persistant en base) ;
 *  - révocations de sessions (`admin:sessions_revoked_before_ms`).
 *
 * Contrairement au rate-limit en mémoire (`src/lib/rate-limit.ts`), ce
 * journal et le compteur associé traversent les redéploiements serverless :
 * une attaque par force brute répartie sur plusieurs instances reste visible
 * et bornée. Écritures « best-effort » : une panne de journalisation ne doit
 * jamais empêcher une connexion légitime.
 */
export const adminSecurityEvents = pgTable(
  "admin_security_events",
  {
    id: serial("id").primaryKey(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** admin_login_failed | admin_login_success | admin_login_rate_limited | admin_sessions_revoked */
    kind: text("kind").notNull(),
    /** IP du client telle que vue derrière le proxy (x-forwarded-for). */
    ip: text("ip"),
    /** Empreinte courte du User-Agent (pas la valeur brute). */
    userAgentHash: text("user_agent_hash"),
    /** Détail libre lisible (jamais de secret, jamais le mot de passe). */
    detail: text("detail"),
  },
  (table) => [
    index("admin_security_events_kind_created_idx").on(table.kind, table.createdAt),
  ],
);

export type AdminSecurityEvent = typeof adminSecurityEvents.$inferSelect;
export type NewAdminSecurityEvent = typeof adminSecurityEvents.$inferInsert;
