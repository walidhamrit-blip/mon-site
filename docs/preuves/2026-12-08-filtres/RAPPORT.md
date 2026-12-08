# Audit et correction des deux filtres — 08/12/2026

Branche : `fix/catalog-region-search` (depuis `bc5682d`)
Aucune fusion dans `main`, aucun déploiement, aucune donnée de production touchée.

---

## 1. Filtre régional de la boutique `/codes`

### Les trois causes identifiées

**Cause A — `GLOBAL` n'était jamais inclus dans une région.**
Le prédicat faisait `zones.includes(region)`. Un produit dont les coupures sont
`GLOBAL` n'était donc retenu pour *aucune* région pays. Or le dépôt déclare
explicitement le contraire :

> `src/lib/catalog-labels.ts` → `REGION_NOTES.GLOBAL` :
> « worldwide — works in any country, no regional restriction »

Conséquence : les 5 produits réellement mondiaux du catalogue (Roblox, Spotify,
Xbox, NVIDIA, Steam) étaient invisibles dans « Égypte », « Arabie saoudite »,
etc. — alors qu'ils y sont vendables.

**Cause B — la métadonnée `regions` primait sur la vendabilité réelle.**
C'est la cause du symptôme signalé. La fiche `playstation-store` déclare :

```ts
// src/lib/digital-seed.ts:73
regions: ["US", "SA", "AE", "EG", "global"],
```

mais ses **seules coupures sont `US` et `SA`** :

```ts
{ id: "ps-10-us", region: "US", ... },
{ id: "ps-25-us", region: "US", ... },
{ id: "ps-50-us", region: "US", ... },
{ id: "ps-...-sa", region: "SA", ... },
```

Filtrer sur « Égypte » listait donc cette fiche, dont **chaque montant — et donc
le badge de carte — affichait « الولايات المتحدة »**. Idem pour
`google-play-gift` et `amazon-gift-card`. C'est exactement ce que le
propriétaire a constaté.

Le dépôt lui-même désigne la région de la coupure comme la vérité commerciale
(`src/lib/fazercards-catalog.ts:262`) :

> « La région est portée par le NOM de la catégorie. Elle était forcée à
> `GLOBAL` : une carte PlayStation US s'affichait donc comme mondiale, alors
> qu'elle ne s'active que dans son pays — **premier motif de litige**. »

**Cause C — compteur et résultats ne parlaient pas du même ensemble.**
La facette comptait les fiches *déclarant* la région (« مصر 4 ») ; le filtre en
affichait 8. Le compteur mentait sur ce qu'un clic allait produire.

### La règle appliquée

Source unique : `src/lib/catalog-region.ts`.

1. **Zones de vente** = régions des coupures réellement vendables
   (`available === true` **et** `priceUsd > 0`).
2. **Repli** : si la fiche n'a aucune coupure vendable (fiche `coming_soon`,
   fiche admin sans montant), on retient ses `regions` déclarées. Une fiche
   annoncée ne disparaît pas du catalogue.
3. **Un produit est retenu pour une région** si une de ses zones de vente vaut
   cette région, **ou** si une de ses zones vaut `GLOBAL` — règle commerciale
   **existante**, pas une tolérance ajoutée.
4. **Zones agrégées (`MENA`, `EU`, `CIS`, `LATAM`…)** : **pas de dépliage en
   pays**. Le dépôt ne contient aucune table pays→zone ; l'inventer ferait
   entrer des produits sans base commerciale. Limite assumée et documentée
   dans le module.
5. **Compteurs** : calculés avec `matchableZones(product, facetRegions(...))`,
   c'est-à-dire avec le **même prédicat** que le filtre. Un compteur annonce
   exactement le nombre de fiches que le clic affiche.

### Résultat mesuré sur les vraies données

| Région | Compteur affiché | Fiches réellement listées |
|---|---|---|
| كل المنتجات | 9 | 9 |
| عالمية | 5 | 5 |
| السعودية | 6 | 6 |
| الإمارات | 5 | 5 |
| مصر | **5** | **5** |
| تركيا | 5 | 5 |
| الولايات المتحدة | 8 | 8 |
| أوروبا | 5 | 5 |
| روسيا والدول المستقلة | 6 | 6 |

Sous « مصر », les 5 fiches restantes portent toutes le badge « عالمية ». Les
3 fiches dont aucun montant n'est vendable en Égypte (PlayStation, Google Play,
Amazon) ne figurent plus. **Aucun produit n'a été supprimé du catalogue** :
« كل المنتجات » les liste toujours les 9.

---

## 2. Recherche de la page d'accueil

### Cause identifiée

`src/app/(site)/search/page.tsx` (version d'origine) rendait chaque produit
comme une **simple ligne de texte** :

```tsx
groups = [{ title: "المنتجات الرقمية", items: products.map((item) => ({
  href: `/codes/${item.slug}`, title: productDisplayName(item, locale) })) }]
```

Aucune image, aucun prix, aucune disponibilité. C'est « la page essentiellement
textuelle » décrite. Le formulaire d'accueil, lui, était correct (`GET /search`,
`name="q"`) : le défaut était entièrement dans la page de destination.

### Correction

- `src/components/search-product-card.tsx` (**créé**) — carte produit
  **Server Component** : visuel, nom, plateforme, prix le plus bas, région,
  disponibilité **écrite** (« متوفر » / « قريباً » / « غير متاح »), accès à la
  fiche par le visuel, le titre et un bouton. Aucun JavaScript ajouté au
  bundle : pas de `"use client"`, pas d'état, pas d'animation.
- `src/app/(site)/search/page.tsx` (**réécrite**) — vraies cartes en grille
  2/3/4 colonnes, tri par demande, plafond de 24 résultats avec lien vers
  `/codes?q=…`, **état vide** explicite, et lecture du catalogue protégée par
  `try/catch` (une panne de base affiche un message, jamais une erreur 500).
  Les gardes de sécurité de l'ancienne page sont conservées : un instantané
  `degraded` n'alimente jamais la liste de résultats.

---

## 3. Fichiers modifiés

| Fichier | Nature |
|---|---|
| `src/lib/catalog-region.ts` | **créé** — règle région↔produit (source unique) |
| `src/components/search-product-card.tsx` | **créé** — carte produit serveur |
| `scripts/catalog-region.test.mjs` | **créé** — 16 tests |
| `src/components/digital-catalog.tsx` | modifié — filtre et facettes via la règle |
| `src/app/(site)/search/page.tsx` | réécrite — vraies cartes + états |
| `src/lib/catalog-filters.ts` | modifié — validation des régions alignée |
| `package.json` | modifié — nouveau test dans `test:digital` |

Aucune donnée de production modifiée : ni produit, ni prix, ni stock, ni
commande, ni paiement. Aucune migration, aucun script de données.

---

## 4. Vérifications

### Automatisées

- `node --test scripts/*.test.mjs` → **1498/1498**
- `scripts/catalog-region.test.mjs` → **16/16**
- `npx tsc --noEmit` → **0 erreur**
- `npm run lint` → **0 erreur** (1 avertissement préexistant, sans rapport)
- `npm run build` → **succès**

### Navigateur, sur build de production (`next start`)

46 vérifications vertes, 0 échec (détail : `resultats-navigateur.txt`) :

- 9 facettes régionales : compteur **égal** au nombre de fiches affichées ;
- 14 combinaisons région × catégorie × plateforme × prix × tri × recherche ;
- 8 requêtes réelles × desktop/mobile : cartes avec image, prix, disponibilité ;
- saisie réelle depuis le formulaire d'accueil (desktop et mobile) ;
- état vide, page sans requête ;
- sous « مصر » : **0 badge « الولايات المتحدة »**.

### Captures avant / après

Dans `docs/preuves/2026-12-08-filtres/` :

| Fichier | Contenu |
|---|---|
| `01-avant-region-EG-desktop.png` | Cartes Amazon/Google Play/PlayStation avec badge « الولايات المتحدة » sous filtre Égypte |
| `02-apres-region-EG-desktop.png` | Mêmes filtres : uniquement des cartes « عالمية » |
| `03-apres-region-EG-mobile.png` | Idem en mobile |
| `04-avant-recherche-steam-desktop.png` | Deux lignes de texte sans image ni prix |
| `05-apres-recherche-steam-desktop.png` | Deux vraies cartes |
| `06-apres-recherche-steam-mobile.png` | Idem en mobile |
| `07-avant-recherche-vide-desktop.png` / `08-apres-…` | État sans résultat |

---

## 5. Limites assumées

- **Zones agrégées non dépliées** : `MENA`, `EU`, `CIS`… ne sont pas traduites
  en pays. Le dépôt n'a aucune table pays→zone ; en inventer une ferait entrer
  des produits sans base commerciale. Un client qui filtre « Égypte » ne voit
  donc pas un produit uniquement étiqueté `MENA`.
- **Catalogue local** : les 9 fiches servies en local sont les fiches
  historiques `coming_soon` (FazerCards n'est pas configuré dans cet
  environnement). Le comportement du filtre est identique sur un catalogue
  fournisseur, la règle ne dépendant que des coupures.
