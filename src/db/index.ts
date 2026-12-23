import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

const databaseUrl = process.env.DATABASE_URL;

// Connexion POOLÉE Neon (pgbouncer) — OPTIONNELLE. À renseigner via
// DATABASE_POOLED_URL pour les requêtes runtime serverless. Sur Vercel,
// chaque exécution de fonction peut ouvrir ses propres connexions ; le
// pooler transactionnel Neon les multiplexe et limite la pression sur le
// nombre de connexions. Il ne réduit pas le travail SQL lui-même : mesurer
// l'effet sur le compute après déploiement.
// Si DATABASE_POOLED_URL est absent, on repli sur la connexion directe
// (comportement d'origine, strictement identique).
const pooledUrl = process.env.DATABASE_POOLED_URL ?? databaseUrl;
const usingPooler =
  !!process.env.DATABASE_POOLED_URL &&
  process.env.DATABASE_POOLED_URL !== databaseUrl;

const globalForDb = globalThis as typeof globalThis & {
  __arenaNextJsPostgresqlPool?: Pool;
  __arenaNextJsPostgresqlQueryPool?: Pool;
};

// Connexion DIRECTE : réservée au DDL (ensureSchema) et aux migrations
// drizzle-kit. Le pooler Neon en mode transaction ne gère pas bien le DDL ni
// les prepared statements, d'où une connexion distincte pour le schéma.
export const pool =
  globalForDb.__arenaNextJsPostgresqlPool ??
  new Pool({
    connectionString: databaseUrl || "postgresql://localhost:5432/postgres",
  });

// Connexion RUNTIME : poolée si DATABASE_POOLED_URL est configurée, sinon
// identique à `pool`. C'est elle que `db` utilise pour les requêtes.
export const queryPool =
  globalForDb.__arenaNextJsPostgresqlQueryPool ??
  new Pool({
    connectionString: pooledUrl || "postgresql://localhost:5432/postgres",
    ...(usingPooler
      ? { max: 5, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 10_000 }
      : {}),
  });

if (process.env.NODE_ENV !== "production") {
  globalForDb.__arenaNextJsPostgresqlPool = pool;
  globalForDb.__arenaNextJsPostgresqlQueryPool = queryPool;
}

// Crée automatiquement les tables du panneau d'administration au premier
// accès (sur Vercel comme en local) — aucun `drizzle-kit push` nécessaire.
// Si vous modifiez src/db/schema.ts, tenez ce DDL à jour en conséquence.
let schemaReady: Promise<void> | null = null;

export function ensureSchema(): Promise<void> {
  if (!databaseUrl) {
    return Promise.reject(new Error("DATABASE_URL is required"));
  }
  if (!schemaReady) {
    schemaReady = (async () => {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS leads (
          id serial PRIMARY KEY,
          created_at timestamptz NOT NULL DEFAULT now(),
          name text NOT NULL,
          business text NOT NULL,
          phone text NOT NULL,
          email text,
          sector text NOT NULL,
          need text NOT NULL,
          budget text NOT NULL,
          deadline text NOT NULL,
          message text,
          utm text,
          locale text,
          status text NOT NULL DEFAULT 'new',
          notes text
        )
      `);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS settings (
          key text PRIMARY KEY,
          value jsonb NOT NULL,
          updated_at timestamptz NOT NULL DEFAULT now()
        )
      `);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS media_assets (
          id text PRIMARY KEY,
          mime_type text NOT NULL,
          data text NOT NULL,
          size_bytes integer NOT NULL,
          original_name text,
          created_at timestamptz NOT NULL DEFAULT now()
        )
      `);
      await pool.query(
        "CREATE INDEX IF NOT EXISTS leads_created_at_idx ON leads (created_at DESC)",
      );
      await pool.query(
        "CREATE INDEX IF NOT EXISTS leads_status_idx ON leads (status)",
      );
      await pool.query(`
        CREATE TABLE IF NOT EXISTS orders (
          id serial PRIMARY KEY,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now(),
          ref text NOT NULL UNIQUE,
          tracking_token_hash text,
          kind text NOT NULL DEFAULT 'plan',
          demo_slug text,
          plan_id text NOT NULL,
          plan_name text NOT NULL,
          amount_lyd text NOT NULL,
          amount_usd text NOT NULL,
          currency text NOT NULL DEFAULT 'usd',
          installments integer NOT NULL DEFAULT 1,
          installment_index integer NOT NULL DEFAULT 1,
          group_ref text,
          client_name text,
          email text,
          phone text,
          payment_id text UNIQUE,
          pay_address text,
          pay_currency text,
          pay_amount text,
          payment_url text,
          status text NOT NULL DEFAULT 'pending',
          ipn_status text,
          utm text,
          locale text
        )
      `);
      await pool.query(
        "CREATE INDEX IF NOT EXISTS orders_created_at_idx ON orders (created_at DESC)",
      );
      await pool.query(
        "CREATE INDEX IF NOT EXISTS orders_status_idx ON orders (status)",
      );
      // Colonnes ajoutées pour le paiement en tranches — ALTER ... IF NOT
      // EXISTS met à niveau les bases créées par une version antérieure.
      await pool.query(
        "ALTER TABLE orders ADD COLUMN IF NOT EXISTS installments integer NOT NULL DEFAULT 1",
      );
      await pool.query(
        "ALTER TABLE orders ADD COLUMN IF NOT EXISTS installment_index integer NOT NULL DEFAULT 1",
      );
      await pool.query(
        "ALTER TABLE orders ADD COLUMN IF NOT EXISTS group_ref text",
      );
      await pool.query(
        "CREATE INDEX IF NOT EXISTS orders_group_ref_idx ON orders (group_ref)",
      );
      // Réservations prioritaires (acompte) : nature de la commande et
      // site du portfolio concerné.
      await pool.query(
        "ALTER TABLE orders ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'plan'",
      );
      await pool.query(
        "ALTER TABLE orders ADD COLUMN IF NOT EXISTS demo_slug text",
      );
      await pool.query(
        "CREATE INDEX IF NOT EXISTS orders_kind_idx ON orders (kind)",
      );
      // Jeton de suivi public : seule l'empreinte SHA-256 est stockée.
      await pool.query(
        "ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking_token_hash text",
      );
      // Throttle durable des interrogations sortantes vers NOWPayments depuis
      // les pages de suivi (voir provider-budget-core.ts) : la mémoire d'une
      // instance Vercel ne survit pas entre deux requêtes, un compteur en
      // mémoire ne suffit donc pas à protéger un quota partagé.
      await pool.query(
        "ALTER TABLE orders ADD COLUMN IF NOT EXISTS last_provider_sync_at timestamptz",
      );
      await pool.query("ALTER TABLE orders ADD COLUMN IF NOT EXISTS pending_alert_claimed_at timestamptz");
      await pool.query("ALTER TABLE orders ADD COLUMN IF NOT EXISTS pending_alert_sent_at timestamptz");
      // Instantané NOWPayments : montant reçu du client, distinct du versement net.
      await pool.query("ALTER TABLE orders ADD COLUMN IF NOT EXISTS actual_paid text");
      await pool.query("ALTER TABLE orders ADD COLUMN IF NOT EXISTS actual_paid_expected text");
      await pool.query("ALTER TABLE orders ADD COLUMN IF NOT EXISTS actual_paid_currency text");
      // IP du client capturée à la création de la commande (clé normalisée
      // /64) : compteur d'échecs fiable même quand seul l'IPN observe
      // l'échec, et plafond de commandes impayées par IP.
      await pool.query("ALTER TABLE orders ADD COLUMN IF NOT EXISTS checkout_ip text");
      await pool.query(
        "CREATE INDEX IF NOT EXISTS orders_checkout_ip_idx ON orders (checkout_ip)",
      );
      // Abonnements (mensuel / annuel) : plans synchronisés avec NOWPayments
      // et abonnés. Un paiement d'abonnement reste une ligne `orders`,
      // rattachée à son abonné par `subscription_id`.
      await pool.query(`
        CREATE TABLE IF NOT EXISTS subscription_plans (
          id text PRIMARY KEY,
          nowpayments_plan_id text UNIQUE,
          tier text NOT NULL,
          cycle text NOT NULL,
          title text NOT NULL,
          price_usd text NOT NULL,
          interval_day integer NOT NULL,
          grace_days integer NOT NULL,
          synced_at timestamptz,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
      `);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS subscriptions (
          id serial PRIMARY KEY,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now(),
          ref text NOT NULL UNIQUE,
          tracking_token_hash text,
          plan_id text NOT NULL REFERENCES subscription_plans(id),
          email text NOT NULL,
          client_name text,
          phone text,
          nowpayments_subscription_id text UNIQUE,
          status text NOT NULL DEFAULT 'inactive',
          current_period_start timestamptz,
          current_period_end timestamptz,
          last_payment_id text,
          canceled_at timestamptz,
          reminder_for timestamptz,
          overdue_notice_for timestamptz,
          expired_notice_for timestamptz
        )
      `);
      await pool.query(
        "CREATE INDEX IF NOT EXISTS subscriptions_status_idx ON subscriptions (status)",
      );
      // Colonnes ajoutées après la création initiale de la table : une base
      // déjà créée (par exemple le Preview) doit les recevoir aussi.
      await pool.query(`
        ALTER TABLE subscriptions
          ADD COLUMN IF NOT EXISTS canceled_at timestamptz,
          ADD COLUMN IF NOT EXISTS reminder_for timestamptz,
          ADD COLUMN IF NOT EXISTS overdue_notice_for timestamptz,
          ADD COLUMN IF NOT EXISTS expired_notice_for timestamptz
      `);
      await pool.query(
        "ALTER TABLE orders ADD COLUMN IF NOT EXISTS subscription_id integer REFERENCES subscriptions(id)",
      );
      await pool.query(
        "CREATE INDEX IF NOT EXISTS orders_subscription_id_idx ON orders (subscription_id)",
      );
      // Les IPN d'abonnement NOWPayments n'exposent pas d'identifiant
      // d'abonnement, seulement l'iid de la facture : on le mémorise dès la
      // création pour rattacher les paiements sans appel d'API supplémentaire.
      await pool.query(
        "ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS first_invoice_id text",
      );
      await pool.query(
        "CREATE INDEX IF NOT EXISTS subscriptions_first_invoice_id_idx ON subscriptions (first_invoice_id)",
      );

      // Catalogue digital : fiches produits (codes logiciels, cartes cadeaux
      // gaming, recharges) + une ligne par dénomination (montant/région).
      await pool.query(`
        CREATE TABLE IF NOT EXISTS digital_products (
          id text PRIMARY KEY,
          slug text NOT NULL UNIQUE,
          kind text NOT NULL,
          status text NOT NULL DEFAULT 'coming_soon',
          platform text NOT NULL DEFAULT '',
          color text NOT NULL DEFAULT '#C6A664',
          title_ar text NOT NULL,
          title_en text NOT NULL,
          description_ar text NOT NULL DEFAULT '',
          description_en text NOT NULL DEFAULT '',
          image text NOT NULL DEFAULT '',
          regions jsonb NOT NULL DEFAULT '[]'::jsonb,
          features_ar jsonb NOT NULL DEFAULT '[]'::jsonb,
          features_en jsonb NOT NULL DEFAULT '[]'::jsonb,
          delivery_note_ar text NOT NULL DEFAULT '',
          delivery_note_en text NOT NULL DEFAULT '',
          sort_order integer NOT NULL DEFAULT 0,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
      `);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS digital_denominations (
          id serial PRIMARY KEY,
          product_id text NOT NULL REFERENCES digital_products(id) ON DELETE CASCADE,
          label text NOT NULL,
          face_value text NOT NULL DEFAULT '',
          region text NOT NULL DEFAULT 'global',
          price_usd text NOT NULL,
          note_ar text,
          note_en text,
          available integer NOT NULL DEFAULT 1,
          sort_order integer NOT NULL DEFAULT 0,
          min_quantity integer NOT NULL DEFAULT 1
        )
      `);
      await pool.query(
        "CREATE INDEX IF NOT EXISTS digital_products_status_idx ON digital_products (status, sort_order)",
      );
      await pool.query(
        "CREATE INDEX IF NOT EXISTS digital_denominations_product_idx ON digital_denominations (product_id)",
      );

      // Livraison à la commande : colonnes de mappage vers le fournisseur
      // Reloadly (produit, pays) et mode de livraison de la fiche.
      await pool.query(
        "ALTER TABLE digital_products ADD COLUMN IF NOT EXISTS fulfillment text NOT NULL DEFAULT 'manual'",
      );
      await pool.query(
        "ALTER TABLE digital_products ADD COLUMN IF NOT EXISTS reloadly_product_id integer",
      );
      await pool.query(
        "ALTER TABLE digital_products ADD COLUMN IF NOT EXISTS reloadly_country_code text NOT NULL DEFAULT ''",
      );
      await pool.query(
        "ALTER TABLE digital_denominations ADD COLUMN IF NOT EXISTS reloadly_unit_price text",
      );

      // Commandes digitales : le client paie d'abord, le serveur achète le
      // code chez Reloadly ensuite. Les codes livrés sont chiffrés.
      await pool.query(`
        CREATE TABLE IF NOT EXISTS digital_orders (
          id serial PRIMARY KEY,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now(),
          ref text NOT NULL UNIQUE,
          tracking_token_hash text,
          product_id text NOT NULL,
          product_slug text NOT NULL DEFAULT '',
          product_title text NOT NULL,
          kind text NOT NULL DEFAULT 'gift_card',
          platform text NOT NULL DEFAULT '',
          denomination_id text NOT NULL DEFAULT '',
          denomination_label text NOT NULL DEFAULT '',
          region text NOT NULL DEFAULT 'global',
          face_value text NOT NULL DEFAULT '',
          quantity integer NOT NULL DEFAULT 1,
          unit_price_usd text NOT NULL,
          total_usd text NOT NULL,
          recipient_email text NOT NULL DEFAULT '',
          recipient_name text,
          recipient_phone text,
          locale text NOT NULL DEFAULT 'ar',
          status text NOT NULL DEFAULT 'pending',
          fulfillment text NOT NULL DEFAULT 'manual',
          reloadly_product_id integer,
          reloadly_unit_price text,
          reloadly_country_code text NOT NULL DEFAULT '',
          reloadly_transaction_id text UNIQUE,
          reloadly_status text,
          reloadly_response jsonb,
          codes_cipher text,
          delivered_at timestamptz,
          email_sent_at timestamptz,
          attempts integer NOT NULL DEFAULT 0,
          last_error text
        )
      `);
      await pool.query(
        "CREATE INDEX IF NOT EXISTS digital_orders_status_idx ON digital_orders (status, created_at DESC)",
      );
      await pool.query(
        "CREATE INDEX IF NOT EXISTS digital_orders_recipient_idx ON digital_orders (recipient_email)",
      );
      await pool.query(
        "ALTER TABLE orders ADD COLUMN IF NOT EXISTS digital_order_id integer",
      );
      // Diagnostic d'envoi des codes : identifiant du message chez le
      // fournisseur (à retrouver dans Resend/SMTP) et motif d'échec.
      await pool.query(
        "ALTER TABLE digital_orders ADD COLUMN IF NOT EXISTS email_provider_id text",
      );
      // Marge nette visée par fiche : permet de recalculer les prix de vente
      // depuis le coût réel (valeurs faciales + frais Reloadly).
      await pool.query(
        "ALTER TABLE digital_products ADD COLUMN IF NOT EXISTS margin_percent text",
      );
      // Frais et remise du fournisseur, mémorisés sur la fiche : sans eux, une
      // remise Reloadly rendait une vente rentable impossible à distinguer
      // d'une perte (faux positif constaté sur Spotify 60 USD à 59,50 $).
      await pool.query(
        "ALTER TABLE digital_products ADD COLUMN IF NOT EXISTS supplier_fee_percent text",
      );
      await pool.query(
        "ALTER TABLE digital_products ADD COLUMN IF NOT EXISTS supplier_discount_percent text",
      );
      // Faces non-USD (500 TRY, 250 EGP…) : sans devise ni coût réel, un prix
      // serait calculé sur un nombre qui n'est pas de l'argent américain.
      await pool.query(
        "ALTER TABLE digital_denominations ADD COLUMN IF NOT EXISTS face_currency text",
      );
      await pool.query(
        "ALTER TABLE digital_denominations ADD COLUMN IF NOT EXISTS supplier_cost_usd text",
      );
      // Quantité minimale d'achat (seuil de commande 1,50 USDT) : la valeur
      // par défaut 1 préserve le comportement historique ; un backfill
      // (voir drizzle/0000_add_min_quantity.sql) calcule la valeur réelle
      // pour les montants dont le prix unitaire est < 1,50 USDT.
      await pool.query(
        "ALTER TABLE digital_denominations ADD COLUMN IF NOT EXISTS min_quantity integer NOT NULL DEFAULT 1",
      );
      await pool.query(
        "ALTER TABLE digital_orders ADD COLUMN IF NOT EXISTS email_last_error text",
      );
      // Soldes dus aux clients (trop-perçu d'une carte de recharge).
      // Le solde est dérivé des mouvements ; l'index unique (order_ref, kind)
      // rend le crédit d'un trop-perçu idempotent : réaccepter une carte ne
      // crédite jamais deux fois le même client.
      await pool.query(`
        CREATE TABLE IF NOT EXISTS client_credits (
          id serial PRIMARY KEY,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now(),
          client_key text NOT NULL UNIQUE,
          client_name text,
          client_email text,
          client_phone text,
          balance_lyd text NOT NULL DEFAULT '0.00',
          note text
        )
      `);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS client_credit_movements (
          id serial PRIMARY KEY,
          created_at timestamptz NOT NULL DEFAULT now(),
          credit_id integer NOT NULL REFERENCES client_credits (id) ON DELETE CASCADE,
          kind text NOT NULL,
          amount_lyd text NOT NULL,
          order_ref text,
          balance_after_lyd text NOT NULL DEFAULT '0.00',
          note text
        )
      `);
      await pool.query(
        "CREATE INDEX IF NOT EXISTS client_credit_movements_credit_idx ON client_credit_movements (credit_id, created_at DESC)",
      );
      // Index UNIQUE simple : en Postgres, plusieurs NULL sont autorisés, donc
      // les ajustements manuels (sans commande) restent possibles alors qu'un
      // même trop-perçu ne peut être crédité qu'une fois par commande.
      await pool.query(
        "CREATE UNIQUE INDEX IF NOT EXISTS client_credit_movements_order_kind_idx ON client_credit_movements (order_ref, kind)",
      );

      // Demandes d'utilisation d'un solde par le client : l'argent ne bouge
      // qu'après validation admin. Unique (order_ref, status) : pas deux
      // demandes en attente sur la même commande, pas de double validation.
      await pool.query(`
        CREATE TABLE IF NOT EXISTS client_credit_requests (
          id serial PRIMARY KEY,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now(),
          credit_id integer NOT NULL REFERENCES client_credits (id) ON DELETE CASCADE,
          order_ref text NOT NULL,
          amount_lyd text NOT NULL,
          status text NOT NULL DEFAULT 'pending',
          client_note text,
          admin_note text,
          reviewed_at timestamptz
        )
      `);
      await pool.query(
        "CREATE INDEX IF NOT EXISTS client_credit_requests_status_idx ON client_credit_requests (status, created_at DESC)",
      );
      await pool.query(
        "CREATE UNIQUE INDEX IF NOT EXISTS client_credit_requests_order_status_idx ON client_credit_requests (order_ref, status)",
      );

      // Livraison hors système (WhatsApp, téléphone…) : le code n'est pas
      // stocké, il faut donc savoir par quel canal il a été remis.
      await pool.query(
        "ALTER TABLE digital_orders ADD COLUMN IF NOT EXISTS delivery_channel text",
      );
      await pool.query(
        "ALTER TABLE digital_orders ADD COLUMN IF NOT EXISTS delivery_note text",
      );
      await pool.query(
        "CREATE INDEX IF NOT EXISTS orders_digital_order_id_idx ON orders (digital_order_id)",
      );
      await pool.query(
        "ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_method text NOT NULL DEFAULT 'nowpayments'",
      );

      // Cartes de recharge téléphonique : code chiffré + empreinte HMAC
      // unique contre la réutilisation. La validation reste humaine.
      await pool.query(`
        CREATE TABLE IF NOT EXISTS phone_card_payments (
          id serial PRIMARY KEY,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now(),
          order_ref text NOT NULL UNIQUE REFERENCES orders(ref) ON DELETE CASCADE,
          operator text NOT NULL,
          card_value_lyd text NOT NULL,
          quote_amount_usdt text,
          quote_rate_lyd text,
          quote_total_lyd text,
          quote_markup_percent integer,
          quote_source text,
          quote_rate_updated_at timestamptz,
          quote_fetched_at timestamptz,
          quote_references jsonb,
          code_cipher text NOT NULL,
          code_fingerprint text NOT NULL UNIQUE,
          code_hint text NOT NULL,
          status text NOT NULL DEFAULT 'pending',
          subscription_id integer,
          reviewed_at timestamptz,
          review_note text
        )
      `);
      await pool.query(`
        ALTER TABLE phone_card_payments
          ADD COLUMN IF NOT EXISTS quote_amount_usdt text,
          ADD COLUMN IF NOT EXISTS quote_rate_lyd text,
          ADD COLUMN IF NOT EXISTS quote_total_lyd text,
          ADD COLUMN IF NOT EXISTS quote_markup_percent integer,
          ADD COLUMN IF NOT EXISTS quote_source text,
          ADD COLUMN IF NOT EXISTS quote_rate_updated_at timestamptz,
          ADD COLUMN IF NOT EXISTS quote_fetched_at timestamptz,
          ADD COLUMN IF NOT EXISTS quote_references jsonb,
          ADD COLUMN IF NOT EXISTS subscription_id integer
      `);
      await pool.query(
        "CREATE INDEX IF NOT EXISTS phone_card_payments_status_idx ON phone_card_payments (status, created_at DESC)",
      );

      // Paiements manuels sans passerelle (Skrill / Neteller / Airtm / D17 / Volet / WebMoney / Kashy / IZI Zitouna).
      // Même logique de revue que les cartes téléphoniques, sans secret à
      // chiffrer : on ne stocke qu'une preuve de transfert déclarée.
      await pool.query(`
        CREATE TABLE IF NOT EXISTS manual_payments (
          id serial PRIMARY KEY,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now(),
          order_ref text NOT NULL UNIQUE REFERENCES orders(ref) ON DELETE CASCADE,
          method text NOT NULL,
          target_account text NOT NULL,
          target_beneficiary text,
          amount_usd text NOT NULL,
          pay_currency text NOT NULL,
          pay_rate text NOT NULL,
          fee_percent text NOT NULL,
          pay_amount text NOT NULL,
          sender_name text NOT NULL,
          sender_account text NOT NULL,
          transaction_ref text NOT NULL,
          tx_fingerprint text,
          note text,
          status text NOT NULL DEFAULT 'pending',
          reviewed_at timestamptz,
          review_note text
        )
      `);
      await pool.query(
        "ALTER TABLE manual_payments ADD COLUMN IF NOT EXISTS subscription_id integer",
      );
      // RIB bancaire alternatif (virement entrant, ex. IZI Zitouna) figé au
      // moment de la commande, comme le compte principal.
      await pool.query(
        "ALTER TABLE manual_payments ADD COLUMN IF NOT EXISTS target_bank_rib text",
      );
      // Preuve de contrôle admin : montant réellement reçu, suffixe confirmé
      // et IP normalisée de l'administrateur ayant validé/refusé.
      await pool.query(`
        ALTER TABLE manual_payments
          ADD COLUMN IF NOT EXISTS verified_amount text,
          ADD COLUMN IF NOT EXISTS verified_ref_suffix text,
          ADD COLUMN IF NOT EXISTS reviewed_by_ip text
      `);
      // Anti-rejeu des preuves : normalisation historique idempotente avant
      // l'index unique. Les doublons existants sont conservés et balisés ;
      // ils ne bloquent donc pas le déploiement ni l'examen admin.
      await pool.query("ALTER TABLE manual_payments ADD COLUMN IF NOT EXISTS tx_fingerprint text");
      await pool.query(`
        WITH normalized AS (
          SELECT id,
            CASE WHEN left(method, 5) = 'usdt_' THEN 'onchain' ELSE lower(method) END AS rail,
            upper(regexp_replace(normalize(btrim(transaction_ref), NFKC), '[[:space:]-]+', '', 'g')) AS reference,
            row_number() OVER (
              PARTITION BY
                CASE WHEN left(method, 5) = 'usdt_' THEN 'onchain' ELSE lower(method) END,
                upper(regexp_replace(normalize(btrim(transaction_ref), NFKC), '[[:space:]-]+', '', 'g'))
              ORDER BY created_at, id
            ) AS duplicate_number
          FROM manual_payments
          WHERE tx_fingerprint IS NULL OR tx_fingerprint = ''
        )
        UPDATE manual_payments AS payment
        SET tx_fingerprint = normalized.rail || ':' || normalized.reference ||
          CASE WHEN normalized.duplicate_number = 1 THEN ''
               ELSE '#legacy-dup-' || payment.id::text END
        FROM normalized
        WHERE payment.id = normalized.id
      `);
      await pool.query(
        "CREATE UNIQUE INDEX IF NOT EXISTS manual_payments_tx_fingerprint_unique ON manual_payments (tx_fingerprint) WHERE tx_fingerprint IS NOT NULL",
      );
      await pool.query(
        "CREATE INDEX IF NOT EXISTS manual_payments_status_idx ON manual_payments (status, created_at DESC)",
      );

      // Passerelle Carte Bancaire → USDC Polygon (PayGate.to) : journal des
      // sessions d'encaissement non-custodial et preuves de callback RSA-SHA256.
      await pool.query(`
        CREATE TABLE IF NOT EXISTS paygate_payments (
          id serial PRIMARY KEY,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now(),
          order_ref text NOT NULL UNIQUE REFERENCES orders(ref) ON DELETE CASCADE,
          merchant_wallet text NOT NULL,
          address_in text NOT NULL,
          polygon_address_in text NOT NULL,
          ipn_token text NOT NULL,
          callback_url text NOT NULL,
          checkout_url text NOT NULL,
          base_amount_usd text NOT NULL,
          fee_percent text NOT NULL DEFAULT '0',
          billed_amount_usd text NOT NULL,
          min_acceptable_usd text NOT NULL,
          provider text,
          status text NOT NULL DEFAULT 'pending',
          value_coin text,
          value_forwarded_coin text,
          coin text,
          txid_in text,
          txid_out text,
          paid_at timestamptz,
          last_detail text
        )
      `);
      await pool.query(
        "CREATE INDEX IF NOT EXISTS paygate_payments_status_idx ON paygate_payments (status, created_at DESC)",
      );

      // Livraison des projets web : récapitulatif remis au client + validation
      // de recette horodatée (page publique /livraison/<ref>?t=<jeton>).
      await pool.query(`
        CREATE TABLE IF NOT EXISTS site_deliveries (
          id serial PRIMARY KEY,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now(),
          ref text NOT NULL UNIQUE,
          tracking_token_hash text NOT NULL,
          client_name text NOT NULL,
          email text,
          phone text,
          project_title text NOT NULL,
          amount_usd text NOT NULL DEFAULT '',
          links jsonb NOT NULL DEFAULT '[]'::jsonb,
          checklist jsonb NOT NULL DEFAULT '[]'::jsonb,
          warranty_days integer NOT NULL DEFAULT 30,
          status text NOT NULL DEFAULT 'delivered',
          accepted_at timestamptz,
          accepted_by_name text,
          locale text,
          notes text
        )
      `);
      await pool.query(
        "CREATE INDEX IF NOT EXISTS site_deliveries_status_idx ON site_deliveries (status, created_at DESC)",
      );
      // Jeton chiffré : permet à l'admin de renvoyer le lien de validation
      // sans jamais le stocker en clair.
      await pool.query(
        "ALTER TABLE site_deliveries ADD COLUMN IF NOT EXISTS tracking_token_cipher text",
      );

      // Bot Telegram : abonnés (marketing) + journal des campagnes.
      await pool.query(`
        CREATE TABLE IF NOT EXISTS telegram_subscribers (
          id serial PRIMARY KEY,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now(),
          last_seen_at timestamptz NOT NULL DEFAULT now(),
          chat_id text NOT NULL UNIQUE,
          username text,
          first_name text,
          language text NOT NULL DEFAULT 'ar',
          source text,
          status text NOT NULL DEFAULT 'active',
          marketing_opt_in boolean NOT NULL DEFAULT false,
          opted_in_at timestamptz,
          last_message text
        )
      `);
      await pool.query(
        "CREATE INDEX IF NOT EXISTS telegram_subscribers_optin_idx \n          ON telegram_subscribers (marketing_opt_in, status)",
      );
      // Boutique inline du bot : e-mail de caisse mémorisé + état de
      // navigation (callback Telegram limités à 64 octets).
      await pool.query(
        "ALTER TABLE telegram_subscribers ADD COLUMN IF NOT EXISTS checkout_email text",
      );
      await pool.query(
        "ALTER TABLE telegram_subscribers ADD COLUMN IF NOT EXISTS shop_state jsonb",
      );
      // Identité Telegram portée par les commandes créées depuis le bot
      // (suivi + livraison) — les deux tables sont écrites ensemble à la
      // caisse (voir createDigitalCheckout).
      await pool.query(
        "ALTER TABLE orders ADD COLUMN IF NOT EXISTS telegram_chat_id text",
      );
      await pool.query(
        "ALTER TABLE orders ADD COLUMN IF NOT EXISTS telegram_username text",
      );
      await pool.query(
        "ALTER TABLE digital_orders ADD COLUMN IF NOT EXISTS telegram_chat_id text",
      );
      await pool.query(
        "ALTER TABLE digital_orders ADD COLUMN IF NOT EXISTS telegram_username text",
      );
      // Suivi de commande depuis le chat Telegram (consentement explicite,
      // notification de livraison idempotente). Voir src/lib/telegram-delivery.ts.
      await pool.query(`
        CREATE TABLE IF NOT EXISTS telegram_support_requests (
          id serial PRIMARY KEY,
          created_at timestamptz NOT NULL DEFAULT now(),
          chat_id text NOT NULL,
          message_id integer NOT NULL,
          username text,
          first_name text,
          language text NOT NULL,
          message text NOT NULL,
          reply text,
          replied_at timestamptz
        )
      `);
      await pool.query("CREATE UNIQUE INDEX IF NOT EXISTS telegram_support_message_unique ON telegram_support_requests (chat_id, message_id)");
      await pool.query(`
        CREATE TABLE IF NOT EXISTS telegram_order_watches (
          id serial PRIMARY KEY,
          created_at timestamptz NOT NULL DEFAULT now(),
          order_ref text NOT NULL,
          chat_id text NOT NULL,
          language text NOT NULL DEFAULT 'ar',
          notified_at timestamptz,
          UNIQUE (order_ref, chat_id)
        )
      `);
      await pool.query(
        "CREATE INDEX IF NOT EXISTS telegram_order_watches_pending_idx \n          ON telegram_order_watches (notified_at, order_ref)",
      );
      // Audit sécurité 2026-12 : un abonnement n'est notifié que s'il a été
      // autorisé (jeton signé ou chat propriétaire). Les lignes antérieures
      // restent en base mais ne reçoivent plus jamais de code.
      await pool.query(
        "ALTER TABLE telegram_order_watches ADD COLUMN IF NOT EXISTS verified boolean NOT NULL DEFAULT false",
      );
      await pool.query(`
        CREATE TABLE IF NOT EXISTS telegram_campaigns (
          id serial PRIMARY KEY,
          created_at timestamptz NOT NULL DEFAULT now(),
          title text NOT NULL,
          body text NOT NULL,
          audience integer NOT NULL DEFAULT 0,
          sent integer NOT NULL DEFAULT 0,
          failed integer NOT NULL DEFAULT 0,
          blocked integer NOT NULL DEFAULT 0,
          status text NOT NULL DEFAULT 'sent'
        )
      `);

      // File de livraison (webhooks NOWPayments → fournisseurs) : statuts
      // granulaires, retries programmés, idempotence stricte. Voir
      // src/lib/delivery-queue-core.ts et docs/webhooks-resilience.md.
      await pool.query(
        "ALTER TABLE digital_orders ADD COLUMN IF NOT EXISTS fulfillment_status text NOT NULL DEFAULT 'pending_payment'",
      );
      await pool.query(
        "ALTER TABLE digital_orders ADD COLUMN IF NOT EXISTS supplier text NOT NULL DEFAULT 'fazercards'",
      );
      await pool.query(
        "ALTER TABLE digital_orders ADD COLUMN IF NOT EXISTS idempotency_key text",
      );
      await pool.query(
        "ALTER TABLE digital_orders ADD COLUMN IF NOT EXISTS next_retry_at timestamptz",
      );
      await pool.query(
        "ALTER TABLE digital_orders ADD COLUMN IF NOT EXISTS telegram_alerted_at timestamptz",
      );
      await pool.query(
        "CREATE UNIQUE INDEX IF NOT EXISTS digital_orders_idempotency_key_idx ON digital_orders (idempotency_key)",
      );
      await pool.query(
        "CREATE INDEX IF NOT EXISTS digital_orders_fulfillment_idx ON digital_orders (fulfillment_status, next_retry_at)",
      );
      // Rétro-remplissage des commandes existantes (idempotent).
      await pool.query(
        "UPDATE digital_orders SET idempotency_key = ref WHERE idempotency_key IS NULL",
      );
      await pool.query(
        "UPDATE digital_orders SET fulfillment_status = CASE status WHEN 'pending' THEN 'pending_payment' WHEN 'paid' THEN 'paid_fulfilling' WHEN 'delivered' THEN 'delivered' WHEN 'manual' THEN 'manual_review' WHEN 'failed' THEN 'manual_review' ELSE 'pending_payment' END WHERE fulfillment_status = 'pending_payment' AND status <> 'pending'",
      );
      await pool.query(`
        CREATE TABLE IF NOT EXISTS delivery_jobs (
          id serial PRIMARY KEY,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now(),
          order_ref text NOT NULL UNIQUE,
          digital_order_id integer,
          supplier text NOT NULL DEFAULT 'fazercards',
          idempotency_key text NOT NULL UNIQUE,
          status text NOT NULL DEFAULT 'queued',
          attempts integer NOT NULL DEFAULT 0,
          max_attempts integer NOT NULL DEFAULT 6,
          next_retry_at timestamptz,
          last_error text,
          claimed_at timestamptz,
          claim_token text,
          completed_at timestamptz
        )
      `);
      await pool.query(
        "CREATE INDEX IF NOT EXISTS delivery_jobs_due_idx ON delivery_jobs (status, next_retry_at, created_at)",
      );
      await pool.query(`
        CREATE TABLE IF NOT EXISTS webhook_events (
          id serial PRIMARY KEY,
          created_at timestamptz NOT NULL DEFAULT now(),
          provider text NOT NULL,
          event_key text NOT NULL UNIQUE,
          payload_hash text,
          event_status text,
          outcome text NOT NULL DEFAULT 'received',
          processed_at timestamptz
        )
      `);
      await pool.query(
        "CREATE INDEX IF NOT EXISTS webhook_events_created_idx ON webhook_events (created_at DESC)",
      );
      // Pilote G2G : mapping offre G2G ↔ SKU FazerCards. `enabled` reste à
      // false tant que l'administrateur n'a pas validé région, format du
      // code et marge. Voir docs/g2g-pilot.md.
      await pool.query(`
        CREATE TABLE IF NOT EXISTS g2g_offer_mappings (
          id serial PRIMARY KEY,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now(),
          offer_id text NOT NULL UNIQUE,
          title text NOT NULL DEFAULT '',
          supplier_kind text NOT NULL DEFAULT 'gift_card',
          category_id text NOT NULL DEFAULT '',
          supplier_sku_id text NOT NULL DEFAULT '',
          sale_currency text NOT NULL DEFAULT 'USD',
          min_margin_percent integer NOT NULL DEFAULT 12,
          max_cost_usd text NOT NULL DEFAULT '25',
          enabled boolean NOT NULL DEFAULT false,
          note text,
          last_checked_at timestamptz
        )
      `);
      await pool.query(
        "CREATE INDEX IF NOT EXISTS g2g_offer_mappings_enabled_idx ON g2g_offer_mappings (enabled)",
      );
      // Preuve de résolution du SKU : sans ces colonnes, un `card_id` erroné
      // ne serait détectable qu'au moment de livrer un client réel.
      await pool.query(
        "ALTER TABLE g2g_offer_mappings ADD COLUMN IF NOT EXISTS supplier_sku_name text",
      );
      await pool.query(
        "ALTER TABLE g2g_offer_mappings ADD COLUMN IF NOT EXISTS supplier_price_usd text",
      );
      // Support multi-devises : taux de conversion et coût forfaitaire.
      await pool.query(
        "ALTER TABLE g2g_offer_mappings ADD COLUMN IF NOT EXISTS conversion_rate_usd text DEFAULT '1'",
      );
      await pool.query(
        "ALTER TABLE g2g_offer_mappings ADD COLUMN IF NOT EXISTS conversion_cost_usd text DEFAULT '0'",
      );

      // Journal des livraisons : sans lui, une commande rejouée après un
      // incident provoquerait un SECOND achat du même code.
      await pool.query(`
        CREATE TABLE IF NOT EXISTS g2g_deliveries (
          id serial PRIMARY KEY,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now(),
          delivery_id text NOT NULL UNIQUE,
          order_id text NOT NULL DEFAULT '',
          offer_id text NOT NULL DEFAULT '',
          requested_qty integer NOT NULL DEFAULT 1,
          decision text NOT NULL DEFAULT '',
          status text NOT NULL DEFAULT 'planned',
          unit_price_usd text,
          supplier_cost_usd text,
          net_margin_percent text,
          supplier_order_ref text,
          attempts integer NOT NULL DEFAULT 0,
          next_attempt_at timestamptz,
          detail text
        )
      `);
      await pool.query(
        "CREATE INDEX IF NOT EXISTS g2g_deliveries_status_idx ON g2g_deliveries (status)",
      );
      await pool.query(
        "CREATE INDEX IF NOT EXISTS g2g_deliveries_next_attempt_idx ON g2g_deliveries (next_attempt_at)",
      );
      // Achat G2G : les anciennes lignes restent NULL et ne sont jamais
      // considérées comme couvertes rétroactivement par une clé fournisseur.
      await pool.query("ALTER TABLE g2g_deliveries ADD COLUMN IF NOT EXISTS supplier_idempotency_key text");
      await pool.query("ALTER TABLE g2g_deliveries ADD COLUMN IF NOT EXISTS supplier_purchase_payload text");
      await pool.query("ALTER TABLE g2g_deliveries ADD COLUMN IF NOT EXISTS supplier_purchase_started_at timestamptz");
      // Colonnes de la file de livraison (brique 2) : tentatives de livraison
      // distinctes des tentatives d'achat, et bail de reprise pour le cron.
      await pool.query(
        "ALTER TABLE g2g_deliveries ADD COLUMN IF NOT EXISTS delivery_attempts integer NOT NULL DEFAULT 0",
      );
      await pool.query(
        "ALTER TABLE g2g_deliveries ADD COLUMN IF NOT EXISTS delivery_claimed_at timestamptz",
      );
      await pool.query(
        "ALTER TABLE g2g_deliveries ADD COLUMN IF NOT EXISTS expires_at timestamptz",
      );
      // Intention d'envoi unique et permanente G2G (étape 5 pilote) :
      // empêche tout double POST même après expiration du bail de 5 minutes.
      // Aucun code cadeau ni secret n'y est jamais stocké.
      await pool.query(`
        CREATE TABLE IF NOT EXISTS g2g_dispatch_intents (
          order_id text NOT NULL CHECK (length(btrim(order_id)) BETWEEN 1 AND 128),
          delivery_id text NOT NULL UNIQUE CHECK (length(btrim(delivery_id)) BETWEEN 1 AND 128),
          offer_id text NOT NULL CHECK (
            length(btrim(offer_id)) BETWEEN 1 AND 64
            AND upper(btrim(offer_id)) <> 'G1795076410074VF'
          ),
          supplier_order_id text NOT NULL CHECK (length(btrim(supplier_order_id)) BETWEEN 1 AND 128),
          quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 100),
          reference_id text NOT NULL UNIQUE CHECK (length(btrim(reference_id)) BETWEEN 16 AND 128),
          expires_at timestamptz NOT NULL,
          state text NOT NULL
            CHECK (state IN ('dispatching', 'acknowledged', 'unknown', 'confirmed', 'aborted', 'manual_review')),
          reserved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
          acknowledged_at timestamptz,
          confirmed_at timestamptz,
          updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
          last_detail text CHECK (last_detail IS NULL OR length(last_detail) <= 500),
          PRIMARY KEY (order_id, delivery_id)
        )
      `);
      await pool.query(
        "CREATE INDEX IF NOT EXISTS g2g_dispatch_intents_state_idx ON g2g_dispatch_intents (state, updated_at DESC)",
      );
      await pool.query("ALTER TABLE g2g_dispatch_intents ENABLE ROW LEVEL SECURITY");
      await pool.query(`
        DO $$
        BEGIN
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
            REVOKE ALL ON TABLE g2g_dispatch_intents FROM anon;
          END IF;
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
            REVOKE ALL ON TABLE g2g_dispatch_intents FROM authenticated;
          END IF;
        END $$
      `);

      // Compteur durable d'échecs de paiement consécutifs par identité
      // (e-mail / IP) — blocage automatique au seuil, voir
      // `src/lib/payment-block.ts` et `src/db/schema.ts`.
      await pool.query(`
        CREATE TABLE IF NOT EXISTS payment_failure_blocks (
          id serial PRIMARY KEY,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now(),
          identity_type text NOT NULL,
          identity_key text NOT NULL,
          email text,
          ip text,
          consecutive_failures integer NOT NULL DEFAULT 0,
          total_failures integer NOT NULL DEFAULT 0,
          total_successes integer NOT NULL DEFAULT 0,
          blocked boolean NOT NULL DEFAULT false,
          block_reason text,
          block_note text,
          blocked_by_admin boolean NOT NULL DEFAULT false,
          blocked_at timestamptz,
          last_failure_at timestamptz,
          last_success_at timestamptz
        )
      `);
      await pool.query("ALTER TABLE payment_failure_blocks ADD COLUMN IF NOT EXISTS block_reason text");
      await pool.query("ALTER TABLE payment_failure_blocks ADD COLUMN IF NOT EXISTS block_note text");
      await pool.query("ALTER TABLE payment_failure_blocks ADD COLUMN IF NOT EXISTS blocked_by_admin boolean NOT NULL DEFAULT false");
      await pool.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS payment_failure_blocks_identity_unique
        ON payment_failure_blocks (identity_type, identity_key)
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS payment_failure_blocks_blocked_idx
        ON payment_failure_blocks (blocked, updated_at DESC)
      `);

      // Audit persistant de l'administration et date de révocation globale.
      await pool.query(`
        CREATE TABLE IF NOT EXISTS admin_security_events (
          id serial PRIMARY KEY,
          created_at timestamptz NOT NULL DEFAULT now(),
          event_type text NOT NULL,
          ip text,
          fingerprint text,
          details text
        )
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS admin_security_events_created_idx
        ON admin_security_events (created_at DESC)
      `);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS admin_security_state (
          id integer PRIMARY KEY,
          sessions_revoked_at timestamptz
        )
      `);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS delivery_watchdog_alerts (
          ref text PRIMARY KEY,
          first_seen_at timestamptz NOT NULL DEFAULT now(),
          last_alerted_at timestamptz NOT NULL DEFAULT now(),
          alert_count integer NOT NULL DEFAULT 1,
          last_reason text NOT NULL DEFAULT ''
        )
      `);
      await pool.query(`
        INSERT INTO admin_security_state (id, sessions_revoked_at)
        VALUES (1, NULL) ON CONFLICT (id) DO NOTHING
      `);
    })().catch((error) => {
      schemaReady = null; // permet de réessayer au prochain accès
      throw error;
    });
  }
  return schemaReady;
}

export const db = drizzle(queryPool);
