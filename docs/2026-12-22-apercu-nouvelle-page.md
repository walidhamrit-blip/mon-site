# Aperçu de la nouvelle page `/services` — pourquoi la visionneuse montrait l'ancienne version

Date : 2026-12-22. Concerne l'aperçu dans Arena et la production. Aucun changement de code du site.

## Les trois causes, vérifiées

1. **Le site interdit d'être affiché dans un cadre venu d'ailleurs.** La préversion n'étant pas déclarée,
   `next.config.ts` envoie `Content-Security-Policy: frame-ancestors 'self'` et `src/proxy.ts` ajoute
   `X-Frame-Options: SAMEORIGIN`. L'aperçu d'Arena ouvre la page dans une *iframe* d'une autre origine :
   le navigateur refuse la page, le cadre reste sur une erreur ou sur l'image précédente.
   Reproduit avec `tools/viewer.mjs` (`frame-ancestors 'self'` dans la console).
2. **La production est déployée depuis `main` uniquement.** `main` pointe sur `f4dadad` (21/12 à 13:09)
   et Railway a déployé ce commit à 13:10 (`success`). `https://nokhba.net.ly/services` est donc
   l'ancienne page, et le restera jusqu'au merge. Aucun déploiement Railway pour `a41110f` (0 sur l'API
   GitHub) : ce travail n'est publié nulle part.
3. **`/` est l'accueil.** Ce travail n'a pas touché l'accueil ; la nouvelle page est `/services`.
   Un aperçu ouvert sur `/` montre donc, à juste titre, une page inchangée.

## Ce qui a été changé pour l'aperçu (outils, hors dépôt Git)

- `tools/preview.mjs` : relais public `0.0.0.0:3100` vers le serveur Next livré.
  - il retire `X-Frame-Options` et ouvre `frame-ancestors` à `https: http:` **pour l'aperçu seulement** ;
    le code du site est intact et garde ses protections en production ;
  - une arrivée de l'extérieur sur `/` ouvre `/services` ; depuis la page, le logo mène toujours à
    l'accueil, et l'accueil ne renvoie plus vers `/services` dans ce cas.
- `tools/next-socket.cjs` : le serveur Next écoute sur une socket locale (`/tmp/apercu-next.sock`),
  l'aperçu n'expose donc plus qu'un seul port (3100). Un second port aurait pu faire ouvrir la
  visionneuse sur un serveur sans page.
- `tools/serve-loop.sh` et `tools/rebuild.sh` adaptés (le serveur redémarre après chaque build).

## Vérifications

| Contrôle | Résultat |
| --- | --- |
| `viewer.mjs` sur `/` en 1280×820 | `/services`, titre et H1 arabes, console vide |
| `viewer.mjs` sur `/` en 620×820 | idem, mise en page mobile correcte |
| `viewer.mjs` sur `/?lang=en` | `/services?lang=en`, titre et H1 anglais |
| `viewer-nav.mjs` dans le cadre | langue (`?lang=en`, `lang="en"`), thème (`.dark`), logo → `/?lang=en`, fiche `/services/restyle` : tout passe, aucune erreur console |
| `links.mjs`, arabe et anglais, menu mobile ouvert | 45 liens internes par langue : 200 partout, ancres présentes, langue conservée (sauf le lien « عربي », c'est son rôle) ; `target="_blank"` tous avec `rel="noopener"` |

Captures : `shots/viewer/apres.png`, `apres-etroit.png`, `apres-en.png`, `apres-sombre-en.png`.

Adresse de l'aperçu : `https://3100-idfv4ac44uudfg0djwumf.e2b.app/services` (bac à sable de cette session).

## Précisions sur le rapport final

- **Les 19 autres routes** : `regress.mjs` accepte **moins de 0,15 % de pixels différents** *et* un texte
  identique. Ce ne sont donc pas des pages « identiques au pixel ».
- **Le nom de la marque** se change bien dans `/admin` → Réglages → « Marque, Coordonnées &
  Réseaux sociaux », champs « Nom de la marque (latin) » et « (arabe) »
  (`src/app/admin/(panel)/settings/settings-form.tsx`). Par défaut : `src/lib/config.ts` (`Nukhba`).
- **`$2,000+/mo` en arabe** vient de `src/lib/comparisons.ts` (`themPriceLabel`), affiché tel quel sur les
  pages `/compare`, que ce travail ne modifie pas. Ce n'est pas une régression de `/services`.
- **Les liens de `/services`** sont désormais contrôlés (`links.mjs`), comme la mission le demandait.

## Toujours ouvert

- Bouton « Copy » : contenu 8 px plus large que sa boîte (`sweep.mjs` l'ignore).
- À 390 px, l'avatar et le bouton WhatsApp recouvrent une partie des puces de service
  (`shots/vues/vague-ar-390-light-scroll.png`).
- Sans JavaScript, seule l'écran de chargement du site apparaît.
- Non regardés : les deux puces pâles de `shots/interact/quote.png`, le diff complet relu ligne à ligne
  (seule une recherche `TODO`/`console.log`/`debugger`/secrets a été faite).

## Regardé maintenant, sans défaut trouvé

Thème sombre à 1440 px en arabe (tout), thème sombre à 390 px en anglais (tout), mobile arabe clair
(contact, FAQ, processus, pied de page), mobile anglais clair (mêmes sections). Débordements : 0 sur les
quatre configurations (`walk.mjs`), console : 0 erreur, 0 avertissement.
