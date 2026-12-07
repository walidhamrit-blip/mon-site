import type { MetadataRoute } from "next";
import { getSiteDataCached } from "@/lib/store";

/**
 * Robots d'exploration.
 *
 * Stratégie « référencement IA » : tous les crawlers génériques et ceux des
 * assistants (ChatGPT/OpenAI, Claude/Anthropic, Perplexity, Google AI,
 * Amazon, Apple, ByteDance…) sont explicitement AUTORISÉS sur le contenu
 * public, tandis que l'admin et les API restent fermés.
 */
const AI_CRAWLERS = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-SearchBot",
  "Claude-User",
  "Claude-Web",
  "anthropic-ai",
  "PerplexityBot",
  "Perplexity-User",
  "Google-Extended",
  "GoogleOther",
  "Google-CloudVertexBot",
  "CCBot",
  "Amazonbot",
  "Applebot-Extended",
  "Bytespider",
  "Diffbot",
  "ImagesiftBot",
  "cohere-ai",
  "Meta-ExternalAgent",
  "Meta-ExternalFetcher",
  "FacebookBot",
  "DuckAssistBot",
  "YouBot",
  "MistralAI-User",
  "PhindBot",
  "Timpibot",
  "Webzio-Extended",
];

export default async function robots(): Promise<MetadataRoute.Robots> {
  const { config } = await getSiteDataCached();
  const disallow = [
    "/api/",
    "/admin",
    "/admin/login",
    "/pay/",
    // Pages de transaction / suivi : elles n'ont aucune valeur dans l'index
    // et exposent des références de commande.
    "/codes/commande",
    "/abonnements/suivi",
    // Dossier de livraison : lien privé client (référence + jeton).
    "/livraison",
    // Copie publique du catalogue (artefact machine lu par Preview) : donnée
    // de service, sans valeur dans l'index — les fiches sont déjà soumises
    // individuellement via /sitemap.xml.
    "/catalog/",
  ];

  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow,
      },
      {
        // Les assistants IA peuvent lire tout le contenu public indexable.
        userAgent: AI_CRAWLERS,
        allow: "/",
        disallow,
      },
    ],
    sitemap: `${config.url.replace(/\/+$/, "")}/sitemap.xml`,
  };
}
