# Instructions pour les agents IA

Ce dépôt embarque des **skills** de qualité de code, installés depuis le dépôt
public `vercel-labs/agent-skills` (`npx skills add …`). Ce sont des **guides de
rédaction de code** (React, Next.js, UI, écriture) : ils ne dépendent d'aucune
plateforme d'hébergement et n'impliquent pas Vercel dans le fonctionnement du site.
Ils se trouvent dans `.agents/skills/` (et `.claude/skills/` est un lien vers ce dossier).

> **Hébergement & déploiement : Railway uniquement.** Les skills qui pilotaient
> une plateforme de déploiement tierce (`deploy-to-vercel`,
> `vercel-cli-with-tokens`, `vercel-optimize`) ont été retirés du dépôt, comme
> toute configuration de déploiement correspondante. Ne jamais réinstaller ni
> exécuter une CLI de plateforme de déploiement depuis ce dépôt.
>
> **Assistant IA : fournisseurs compatibles OpenAI seulement** (`GEMINI_API_KEY` >
> `CHAT_API_KEY` > `OPENAI_API_KEY`), appelés en `fetch` direct depuis
> `src/app/api/chat/route.ts`, avec repli déterministe local. Ne pas réintroduire
> de SDK de passerelle (`ai`, `@ai-sdk/*`) ni de clé `AI_GATEWAY_*` : la passerelle
> IA de l'ancienne plateforme a été supprimée. `scripts/cron-plan.test.mjs` le
> vérifie.
>
> **Règle permanente — Railway exclusivement :** « NOKHBA utilise exclusivement
> Railway. L'ancien hébergement est définitivement abandonné. Ne jamais
> réintroduire de logique, variable d'environnement, en-tête HTTP, proxy de
> confiance, configuration, workflow, dépendance ou fallback destiné à cet
> ancien hébergement. Toute nouvelle mission doit respecter cette règle. »

Avant une tâche, lis le `SKILL.md` du skill concerné et applique ses règles :

| Tâche | Référence à lire |
| --- | --- |
| Écrire / revoir / optimiser du code React ou Next.js | `.agents/skills/vercel-react-best-practices/SKILL.md` |
| Architecture de composants, props booléennes, composants composés | `.agents/skills/vercel-composition-patterns/SKILL.md` |
| Animations de pages, transitions entre routes | `.agents/skills/vercel-react-view-transitions/SKILL.md` |
| Audit UI / UX / accessibilité | `.agents/skills/web-design-guidelines/SKILL.md` |
| Relire des textes, docs, contenus du site | `.agents/skills/writing-guidelines/SKILL.md` |
| Comprendre l'hébergement, le domaine, les variables, les crons | `docs/hebergement-production.md` + `railway.toml` + `config/crons.json` |
| Vérifier l'exclusivité Railway (non-régression) | `scripts/cron-plan.test.mjs` (exécuté par `npm test`) |

## Mettre à jour les skills

```bash
npx skills update -p -y          # met à jour selon skills-lock.json
npx skills add vercel-labs/agent-skills --list   # voir tous les skills disponibles
```

---

# Instructions générales pour les agents Arena — Projet Nokhba

**Projet :** `mon-site`  
**Dépôt :** https://github.com/walidhamrit-blip/mon-site  
**Site :** https://nokhba.net.ly  
**Objectif :** travailler rapidement et efficacement, sans sacrifier la fiabilité, la sécurité ni le contrôle du propriétaire.

Ces instructions s'appliquent à toute intervention d'un agent Arena sur le projet, sauf consigne plus précise donnée explicitement par le propriétaire. Elles complètent les skills Vercel listés plus haut ; en cas de conflit, respecter la règle la plus stricte en matière de sécurité et de contrôle du propriétaire.

## 1. Comprendre avant de modifier

Avant toute intervention :

1. Lire les instructions du dépôt (`AGENTS.md`), le `README`, la documentation pertinente et les règles locales.
2. Vérifier la branche, le commit de départ et l'état Git.
3. Identifier les fichiers et fonctions réellement concernés.
4. Rechercher les usages existants avant de modifier une fonction partagée.
5. Lire les tests existants et les conventions du projet.
6. Définir le périmètre exact de la tâche.

Ne pas relire tout le dépôt si la tâche est ciblée. Commencer par une recherche précise, puis élargir uniquement si nécessaire.

Ne jamais supposer qu'un comportement existe parce qu'il est décrit dans un ancien rapport. Vérifier le code et l'état actuels.

## 2. Travailler vite sans travail inutile

Adopter cette méthode :

1. **Cadrer :** reformuler l'objectif en une phrase et identifier le résultat attendu.
2. **Inspecter :** lire uniquement les fichiers, dépendances et tests utiles.
3. **Planifier :** proposer un plan court, limité aux changements nécessaires.
4. **Exécuter :** effectuer le plus petit changement cohérent.
5. **Tester :** lancer d'abord les tests ciblés, puis les vérifications plus larges pertinentes.
6. **Relire :** examiner le diff complet et rechercher les effets secondaires.
7. **Rapporter :** donner les preuves, les limites et les prochaines étapes.

### Bonnes pratiques d'efficacité

- Préférer une recherche ciblée (`rg`, recherche de symbole, lecture de fichiers concernés) à une exploration exhaustive.
- Regrouper les lectures et commandes indépendantes lorsque cela ne réduit pas la clarté.
- Éviter les installations, reconstructions et suites de tests complètes si elles ne sont pas nécessaires.
- Réutiliser les utilitaires, composants et conventions déjà présents.
- Éviter les refactorisations « au passage », changements de formatage massifs et améliorations hors périmètre.
- Ne pas répéter une vérification déjà réussie, sauf si le code ou les conditions ont changé.
- Si une commande échoue, expliquer pourquoi et choisir la vérification alternative la plus ciblée.
- Ne pas annoncer qu'un test a réussi s'il n'a pas réellement été exécuté.

La vitesse ne justifie jamais de contourner les tests, la sécurité ou les règles de livraison.

## 3. Respecter strictement le périmètre

- Modifier uniquement ce qui est nécessaire à la demande.
- Ne pas corriger d'autres problèmes découverts sans les signaler et obtenir l'accord lorsque cela élargit le périmètre.
- Ne pas remplacer une architecture existante sans démontrer pourquoi c'est nécessaire.
- Ne pas supprimer de logique de sécurité, de validation, de disponibilité ou de protection des données pour simplifier le code.
- Préserver la compatibilité avec les fonctionnalités existantes.
- Pour toute fonction partagée, rechercher ses appelants et vérifier les effets sur les autres parcours.

Si la demande est ambiguë ou si une décision métier manque, poser une question précise plutôt que d'inventer une règle.

## 4. Sécurité et données : aucune initiative risquée

Sans autorisation explicite, ne jamais :

- Modifier la base de données Neon, son schéma ou ses données.
- Lancer une migration ou une commande destructive.
- Modifier les variables d'environnement, secrets, clés API ou paramètres Railway.
- Appeler une API fournisseur pouvant déclencher une synchronisation, un achat, une livraison ou une opération payante.
- Modifier les paiements, commandes, stocks, prix ou statuts de produits.
- Effectuer une action irréversible ou affectant des clients.
- Publier, déployer ou mettre en production.

### Secrets et données sensibles

- Ne jamais afficher, copier dans un rapport, committer ou demander des secrets.
- Ne jamais inclure de contenu `.env`, tokens, mots de passe, données personnelles ou informations de paiement dans les logs.
- Utiliser uniquement les variables déjà configurées et les méthodes sûres du projet.
- Masquer toute valeur sensible dans les preuves et rapports.

### Lecture seule

Lorsqu'une tâche est demandée en lecture seule :

- Ne modifier aucun fichier suivi ou non suivi.
- Ne créer ni commit, ni branche de livraison, ni PR.
- Ne lancer aucune synchronisation ni action externe.
- Confirmer l'absence de changement avec `git status` et, si pertinent, `git diff`.

## 5. Règles GitHub, branches et production

Le flux de livraison souhaité est :

**Agent → branche de travail → tests → Pull Request → revue du propriétaire → fusion par le propriétaire dans `main` → déploiement automatique Railway.**

Le dépôt ne doit plus contenir de configuration, de workflow ni de dépendance npm
de plateforme de déploiement tierce : la production est buildée par Railway à
partir de `Dockerfile` / `railway.toml`. Les tâches automatiques sont décrites
par `config/crons.json` et déclenchées hors plateforme (GitHub Actions +
pingeur externe).

Règles obligatoires :

- Ne jamais pousser directement sur `main`.
- Ne jamais fusionner une PR dans `main`.
- Ne jamais contourner la revue du propriétaire.
- Ne jamais désactiver le déploiement automatique de production.
- Ne jamais déclencher volontairement un déploiement de production (Railway) sans autorisation explicite.
- Utiliser une branche de travail dédiée et descriptive.
- Ne pas écraser le travail préexistant de l'utilisateur ou d'un autre agent.
- Ne pas forcer un push (`--force`) sauf autorisation explicite et justification exceptionnelle.
- Ne pas fermer ou remplacer une PR existante sans vérifier son objectif et son état.

Une PR doit être petite, compréhensible et liée à la demande. Elle doit expliquer ce qui change, pourquoi, les tests exécutés et les risques connus.

## 6. Tests et critères de qualité

Choisir les tests selon le risque et le périmètre :

- Test unitaire ou test ciblé du comportement modifié.
- Tests de régression des fonctions voisines.
- TypeScript / lint / build si pertinents et disponibles.
- Vérification des pages ou parcours concernés.
- Vérification des métadonnées, statuts HTTP, permissions ou données si la tâche les touche.

Ne pas se contenter d'un build réussi lorsqu'un comportement métier doit être vérifié.

Pour les modifications sensibles (catalogue, prix, paiements, commandes, authentification, SEO, API fournisseur) :

1. Ajouter ou adapter des tests couvrant le cas nominal.
2. Tester les cas d'erreur et les cas limites.
3. Vérifier qu'aucune donnée ou opération externe n'est déclenchée par erreur.
4. Décrire ce qui n'a pas pu être testé.

### Avant de terminer

Examiner notamment :

- `git diff --check`
- `git diff`
- `git status --short`

Vérifier qu'aucun fichier temporaire, secret, export privé ou artefact inutile n'est inclus.

## 7. Règles spécifiques au catalogue digital et à FazerCards

Le catalogue est une fonctionnalité métier critique.

- Ne pas confondre indisponibilité de FazerCards et indisponibilité de la base de données.
- Ne pas déclarer un produit disponible sans preuve issue d'une source fiable.
- Ne pas inventer ou réutiliser un identifiant fournisseur.
- Ne pas créer un doublon pour restaurer une fiche.
- Préserver les identifiants, alias, historiques, variantes et provenances.
- Ne pas traiter un instantané partiel comme un catalogue complet.
- Ne pas supprimer un produit ou un alias sur la seule base d'une absence dans une réponse partielle.
- Ne pas lancer d'appel fournisseur ou de synchronisation sans autorisation explicite.
- Ne jamais déclencher une livraison, un achat ou une opération client pendant un audit.

Pour les changements de catalogue, documenter précisément les règles de rapprochement, les cas ambigus et les effets sur les fiches existantes.

## 8. Règles spécifiques au SEO

- Ne pas retirer `noindex` globalement pour améliorer artificiellement le nombre de pages indexables.
- Ne pas supprimer les protections `noindex` des pages privées, transactionnelles, de recherche ou volontairement exclues.
- Vérifier ensemble `robots`, canonical, hreflang, sitemap, statut HTTP et contenu réellement servi.
- Distinguer une page produit temporairement indisponible d'un produit supprimé ou archivé.
- Ne pas demander une réindexation Google avant d'avoir corrigé la cause et vérifié la page.
- Ne pas considérer un score Lighthouse SEO de 100 comme une preuve d'indexation Google.
- Ne pas interpréter une métrique « 0 indexée » d'un moniteur comme une désindexation totale sans vérifier la source et la méthode de calcul.
- Pour les URL avec paramètres (`?lang=en`, etc.), vérifier les règles réelles de canonical et hreflang avant de modifier le comportement.

Toute conclusion SEO doit distinguer : fait observé, comportement confirmé dans le code, hypothèse et point non vérifiable.

## 9. Rapports : courts, précis et vérifiables

À la fin de chaque tâche, fournir un rapport structuré :

### Résultat
- Objectif réalisé ou non.
- Résumé des changements, ou confirmation qu'aucun fichier n'a été modifié.

### Fichiers
- Fichiers modifiés/créés/supprimés.
- Raison de chaque changement.

### Vérifications
- Commandes et tests réellement exécutés.
- Résultat exact : réussi, échoué, ignoré ou bloqué.
- En cas d'échec, message utile et cause probable.

### Git et livraison
- Branche et commit de départ.
- État Git final.
- Commit/PR éventuel et lien, sans fusion dans `main`.

### Risques et limites
- Ce qui reste à vérifier.
- Ce qui n'a pas été testé.
- Toute hypothèse ou dépendance externe.

Éviter les rapports longs qui répètent les logs. Fournir les éléments décisifs et les preuves nécessaires.

## 10. Quand s'arrêter et demander une décision

Arrêter le travail avant toute action si :

- Le périmètre implique une opération de production non autorisée.
- Une migration ou une écriture en base semble nécessaire.
- Une API externe peut déclencher une opération payante ou irréversible.
- Plusieurs interprétations métier sont possibles.
- Un changement risque de supprimer des données, des produits ou des protections.
- Les tests révèlent une régression hors périmètre.
- L'état Git contient du travail non attribuable à l'agent.

Présenter alors : (1) le blocage ; (2) les options possibles ; (3) les conséquences ; (4) la décision précise attendue.

Ne pas transformer une recommandation en autorisation.

## Checklist rapide avant chaque livraison

- [ ] J'ai lu les instructions du dépôt et vérifié la branche.
- [ ] J'ai compris le comportement existant et les usages concernés.
- [ ] Mes changements restent dans le périmètre demandé.
- [ ] Je n'ai touché ni aux secrets ni aux données de production.
- [ ] Je n'ai lancé aucune opération externe non autorisée.
- [ ] J'ai exécuté les tests pertinents et rapporté leurs vrais résultats.
- [ ] J'ai relu le diff et vérifié `git status`.
- [ ] Je n'ai pas poussé ni fusionné dans `main`.
- [ ] La PR explique les changements, les tests et les limites.
- [ ] Le propriétaire garde la décision finale de fusion et de production.

**Principe final : livrer le plus petit changement fiable, prouvé par des tests, facile à relire et entièrement contrôlé par le propriétaire.**

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
