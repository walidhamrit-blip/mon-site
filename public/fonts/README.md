# Polices auto-hébergées

Aucune requête vers `fonts.googleapis.com` / `fonts.gstatic.com` : les fichiers
sont servis directement par le site (`/fonts/…`), mis en cache par le CDN et
préchargés dans `src/app/layout.tsx`.

| Fichier | Famille | Usage |
| --- | --- | --- |
| `cairo-arabic-var.woff2`, `cairo-latin-var.woff2` | Cairo (variable 200→1000) | police principale (corps de texte, titres) |
| `plex-ar-400/500/600/700.woff2` | IBM Plex Sans Arabic | option du studio d'identité |
| `tajawal-400/500/700.woff2` | Tajawal | option du studio d'identité |
| `noto-kufi-arabic-700/900.woff2` | Noto Kufi Arabic | `/services`, titres arabes (900 : grand mot en trame) |
| `noto-naskh-arabic-600.woff2` | Noto Naskh Arabic | `/services`, mots surlignés en arabe |
| `plex-ar-400/500-core.woff2` | IBM Plex Sans Arabic, sous-ensemble courant | `/services`, texte arabe |
| `inter-tight-latin-var.woff2` | Inter Tight (variable 400→900) | `/services`, texte et titres latins, chiffres |
| `instrument-serif-latin-400-italic.woff2` | Instrument Serif italique | `/services`, mots surlignés en anglais |
| `jetbrains-mono-latin-500.woff2` | JetBrains Mono | `/services`, étiquettes en anglais |

Les polices de `/services` sont déclarées dans `src/app/services-experience.css`,
chargé par cette seule page. Les autres `@font-face` sont en haut de `src/app/globals.css`
(avec `font-display: swap` et `unicode-range` pour que seuls les sous-ensembles
utiles soient téléchargés).

Sources : packages `@fontsource-variable/cairo`, `@fontsource/ibm-plex-sans-arabic`
et `@fontsource/tajawal` (miroir de Google Fonts). Licence SIL Open Font License
1.1 — voir `OFL-*.txt` dans ce dossier. Pour mettre à jour une police, réinstaller
le package, recopier les `.woff2` ici, puis désinstaller le package : le site ne
dépend d'aucun paquet de polices au build.

## Polices de `/services` : sous-ensembles

Elles sont réduites aux graisses et aux caractères utiles avec
[fonttools](https://github.com/fonttools/fonttools) (`pip install fonttools brotli`),
hors du dépôt. Sources : `@fontsource-variable/{inter-tight,jetbrains-mono,noto-kufi-arabic,noto-naskh-arabic}`,
`@fontsource/instrument-serif`, et `plex-ar-400/500.woff2` ci-dessus. Exemple :

```bash
fonttools varLib.instancer noto-kufi-arabic-arabic-wght-normal.woff2 wght=700 -o kufi-700.ttf
pyftsubset kufi-700.ttf --flavor=woff2 --no-hinting --output-file=noto-kufi-arabic-700.woff2 \
  --layout-features=ccmp,locl,init,medi,fina,isol,rlig,calt,liga,kern,mark,mkmk \
  --unicodes=U+20-21,U+28-29,U+2C,U+2E-2F,U+3A,U+A0,U+AB,U+B7,U+BB,U+600-603,U+60C,U+61B,U+61F,U+621-63A,U+640-655,U+660-66D,U+670-671,U+67E,U+686,U+698,U+6A4-6A5,U+6A8-6A9,U+6AD,U+6AF,U+6BE,U+6C1,U+6CC,U+6D2,U+6F0-6F9,U+200C-200D,U+2013-2014
```

Un caractère absent d'un sous-ensemble s'affiche dans la police suivante de la pile.
