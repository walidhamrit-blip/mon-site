# Prévisualisation — jaquettes générées

Jaquettes **générées** (2:3, 600×900) pour des fiches du catalogue digital qui
n'avaient **aucune image** (FazerCards ne fournit aucune image). Elles sont
produites côté serveur par `src/lib/cover-art.ts` + la route
`/api/covers/[slug]` (SVG → JPEG via sharp, cache en base).

Chaque jaquette est déterministe et calibrée « key art » pour ressembler au
plus près à une vraie couverture : dégradé cinématique + halo, **emblème
logo** (cercle + monogramme), **titre gras** avec ombre portée, plateforme en
haut, grain subtil et vignettage. Les jaquettes réelles locales et les images
admin gardent la priorité.

Ces images sont des **échantillons de démonstration** (temporaires) pour
validation visuelle.
