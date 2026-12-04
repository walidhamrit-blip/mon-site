#!/usr/bin/env python3
"""
Audit rentabilité boutique produits numériques — Nukhba
Génère un classeur Excel détaillé (.xlsx) + export JSON pour Google Sheets.

Sources (traçabilité) :
- src/lib/digital-seed.ts (prix actuels seed, 33 montants, 8 fiches)
- src/lib/digital-own-products.ts (Steam Account Top-Up, 5 montants)
- src/lib/fazercards-pricing.ts (barème maison : tranches + plancher)
- src/lib/competitor-pricing.ts + src/lib/config.ts (alignement marché :
  commission 1,4 %, frais fixes 1,00 $ AMORTIS via retraits > 20 $
  → 0,20 $ pondéré par commande, profit mini 0,50 $, décote 1,5 %,
  repli 1,5 % net, plancher 1,50 $)
- src/lib/competitor-prices.ts (benchmarks Eneba/G2A/officiel, 03/11/2026)
- docs/audit-prix-concurrence-2026-11-04.md §4 (coûts grossiste FazerCards
  relevés 03-04/11/2026, région US — 22 références chiffrées)
- docs/alignement-marche-2026-11-04.md (simulation alignement, repli 1,5 %)

Méthode : marge nette = prix - coût - (prix*1,4 % + 0,20 $).
Le 1,00 $ fixe réseau/retrait n'est plus facturé sur chaque commande :
il est amorti via les retraits supérieurs à 20 $ — hypothèse pondérée
conservatrice de 0,20 $ par commande (coût résiduel moyen).
Verdict : Perte (<0) / Limite (<0,50 $) / Faible (<5 %) / Rentable.
"""
import math, json
from pathlib import Path
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.formatting.rule import CellIsRule, FormulaRule
from openpyxl.utils import get_column_letter

OUT_XLSX = Path("docs/audit-rentabilite-boutique-2026-12-04.xlsx")
OUT_JSON = Path("docs/audit-rentabilite-boutique-2026-12-04.json")

FEE_PCT = 1.4
FIXED_FEE = 0.20   # amorti via retraits > 20 $ (pondéré)
FIXED_FEE_FULL = 1.00  # scénario prudent non amorti (S4)
MIN_PROFIT = 0.50
MIN_RETAIL = 1.50
UNDERCUT = 1.5
BLOCKED_MARGIN = 1.5
TARGET_MARGIN = 1.0   # condition : produits à perte repriceés à 1 % net

# ---------------- Barème maison (fazercards-pricing.ts) ----------------
def retail_price(cost):
    if cost is None or cost <= 0:
        return None, None, None, None
    if cost < 5:
        m, floor = 20, 0.45
    elif cost < 20:
        m, floor = 15, 1.00
    elif cost < 60:
        m, floor = 12, 2.50
    else:
        m, floor = 10, 0.0
    by_pct = cost / (1 - m/100)
    by_floor = cost + floor
    floor_applied = by_floor > by_pct
    price = math.ceil(max(by_pct, by_floor, MIN_RETAIL)*100 - 1e-9)/100
    return price, m, floor, floor_applied

def floor_price(cost):
    if cost is None or cost <= 0:
        return None
    return round(max((cost + FIXED_FEE + MIN_PROFIT)/(1-FEE_PCT/100), MIN_RETAIL), 2)

def selling_costs(price):
    return round(price*FEE_PCT/100 + FIXED_FEE, 2)

def selling_costs_full(price):
    return round(price*FEE_PCT/100 + FIXED_FEE_FULL, 2)

def net_margin(price, cost):
    if price is None or cost is None:
        return None
    return round(price - cost - selling_costs(price), 2)

def align_price(current, cost, bench_usd, confidence):
    """Miroir de competitor-pricing.ts alignPrice (simplifié, sans maxStep)."""
    if bench_usd is None:
        return None, "no_benchmark", None
    if cost is None or cost <= 0:
        return None, "no_cost", None
    fl = floor_price(cost)
    is_reseller = (confidence == "reseller")
    target = round(bench_usd*(1-UNDERCUT/100), 2) if is_reseller else round(bench_usd, 2)
    if target < fl:
        net_share = 1 - FEE_PCT/100 - BLOCKED_MARGIN/100
        fallback = round(max((cost+FIXED_FEE)/max(net_share, 0.05), MIN_RETAIL), 2)
        if abs(fallback-current) <= 0.004:
            return None, "aligned", fl
        return fallback, "cost_margin", fl
    rec = max(target, fl) if is_reseller else min(current, target)
    if abs(rec-current) <= 0.004:
        return None, "aligned", fl
    return rec, ("lowered" if rec < current else "raised"), fl

def target_price(cost):
    """Prix donnant une marge nette de TARGET_MARGIN % (condition reprice).
    Marge nette = prix - coût - (prix*1,4 % + 0,20 $) = TARGET_MARGIN% * prix
    → prix = (coût + 0,20 $) / (1 - 1,4 % - 1 %)"""
    if cost is None or cost <= 0:
        return None
    return round(max((cost+FIXED_FEE)/max(1-FEE_PCT/100-TARGET_MARGIN/100, 0.05), MIN_RETAIL), 2)

# ---------------- Données ----------------
# (famille, slug, label, face_texte, region, prix_actuel, cout, bench, canal, confiance, source_cout)
ROWS = [
    # Steam Wallet (seed)
    ("Steam", "steam-wallet", "$5", "5 USD", "global", 5.40, 4.92, 5.17, "Eneba", "reseller", "FazerCards US 03/11/2026"),
    ("Steam", "steam-wallet", "$10", "10 USD", "global", 10.60, 10.01, 10.75, "Eneba", "reseller", "FazerCards US 03/11/2026"),
    ("Steam", "steam-wallet", "$25", "25 USD", "global", 25.90, 25.43, 27.86, "Eneba", "reseller", "FazerCards US 03/11/2026"),
    ("Steam", "steam-wallet", "$50", "50 USD", "global", 50.50, 49.25, 51.39, "G2A", "reseller", "FazerCards US 03/11/2026"),
    ("Steam", "steam-wallet", "$100", "100 USD", "global", 100.40, 98.98, 100.00, "Valeur faciale", "official", "FazerCards US 03/11/2026"),
    # PlayStation US
    ("PlayStation", "playstation-store", "$10 · US", "10 USD", "US", 10.80, 8.62, 10.00, "Valeur faciale", "official", "FazerCards US 03/11/2026"),
    ("PlayStation", "playstation-store", "$25 · US", "25 USD", "US", 25.90, 21.81, 23.29, "Eneba", "reseller", "FazerCards US 03/11/2026"),
    ("PlayStation", "playstation-store", "$50 · US", "50 USD", "US", 50.50, 42.63, 45.93, "G2A", "reseller", "FazerCards US 03/11/2026"),
    # PlayStation SA (coût inconnu)
    ("PlayStation", "playstation-store", "SAR 70", "70 SAR", "SA", 19.10, None, None, "—", "—", "Non relevé (région SA)"),
    ("PlayStation", "playstation-store", "SAR 100", "100 SAR", "SA", 27.20, None, None, "—", "—", "Non relevé (région SA)"),
    # Xbox
    ("Xbox", "xbox-gift-card", "$10", "10 USD", "global", 10.80, 8.72, 10.00, "Valeur faciale", "official", "FazerCards US 03/11/2026"),
    ("Xbox", "xbox-gift-card", "$25", "25 USD", "global", 25.90, 21.01, 25.00, "Valeur faciale", "official", "FazerCards US 03/11/2026"),
    ("Xbox", "xbox-gift-card", "$50", "50 USD", "global", 50.50, 41.65, 50.00, "Valeur faciale", "official", "FazerCards US 03/11/2026"),
    ("Xbox", "xbox-gift-card", "$100", "100 USD", "global", 100.40, 84.05, 100.00, "Valeur faciale", "official", "FazerCards US 03/11/2026"),
    # Roblox
    ("Roblox", "robux-roblox", "80 Robux", "80 Robux", "global", 1.20, None, None, "—", "—", "Non relevé (pack < MIN_RETAIL)"),
    ("Roblox", "robux-roblox", "400 Robux", "400 Robux", "global", 4.90, 4.75, 4.99, "Prix officiel Roblox", "official", "FazerCards 03/11/2026"),
    ("Roblox", "robux-roblox", "800 Robux", "800 Robux", "global", 9.80, 8.15, 9.99, "Prix officiel Roblox", "official", "FazerCards 03/11/2026"),
    ("Roblox", "robux-roblox", "1 700 Robux", "1700 Robux", "global", 19.90, 17.15, 19.99, "Prix officiel Roblox", "official", "FazerCards 03/11/2026"),
    ("Roblox", "robux-roblox", "4 500 Robux", "4500 Robux", "global", 49.90, 41.35, 49.99, "Prix officiel Roblox", "official", "FazerCards 03/11/2026"),
    # Google Play
    ("Google Play", "google-play-gift", "$10", "10 USD", "US", 10.70, 9.63, 10.00, "Valeur faciale", "official", "FazerCards US 03/11/2026"),
    ("Google Play", "google-play-gift", "$25", "25 USD", "US", 25.80, None, 25.00, "Valeur faciale", "official", "Non relevé (interpolé absent)"),
    ("Google Play", "google-play-gift", "$50", "50 USD", "US", 50.50, 48.18, 50.00, "Valeur faciale", "official", "FazerCards US 03/11/2026"),
    ("Google Play", "google-play-gift", "$100", "100 USD", "US", 100.40, 96.35, 100.00, "Valeur faciale", "official", "FazerCards US 03/11/2026"),
    # Amazon
    ("Amazon", "amazon-gift-card", "$10", "10 USD", "US", 10.60, 9.80, 10.00, "Valeur faciale", "official", "FazerCards US 03/11/2026"),
    ("Amazon", "amazon-gift-card", "$25", "25 USD", "US", 25.70, None, 25.00, "Valeur faciale", "official", "Non relevé (interpolé absent)"),
    ("Amazon", "amazon-gift-card", "$50", "50 USD", "US", 50.40, 49.00, 50.00, "Valeur faciale", "official", "FazerCards US 03/11/2026"),
    ("Amazon", "amazon-gift-card", "$100", "100 USD", "US", 100.40, 97.99, 100.00, "Valeur faciale", "official", "FazerCards US 03/11/2026"),
    # Spotify (coût inconnu, alerte sourcing)
    ("Spotify", "spotify-premium", "3 mois", "3 months", "global", 17.90, None, None, "—", "—", "Non relevé — vérifier sourcing"),
    ("Spotify", "spotify-premium", "6 mois", "6 months", "global", 32.90, None, None, "—", "—", "Non relevé — vérifier sourcing"),
    ("Spotify", "spotify-premium", "12 mois", "12 months", "global", 59.90, None, None, "—", "—", "Non relevé — 155,88 $ officiel US"),
    # NVIDIA (coût inconnu)
    ("NVIDIA", "nvidia-redeem", "$25", "25 USD", "global", 25.90, None, 25.00, "Valeur faciale", "official", "Non relevé"),
    ("NVIDIA", "nvidia-redeem", "$50", "50 USD", "global", 50.60, None, 50.00, "Valeur faciale", "official", "Non relevé"),
    ("NVIDIA", "nvidia-redeem", "$100", "100 USD", "global", 100.60, None, 100.00, "Valeur faciale", "official", "Non relevé"),
]

# Steam Account Top-Up (own product, remise Bronze 2,5 %)
for face in [5, 10, 20, 50, 100]:
    cost = round(face*0.975, 2)
    price, _, _, _ = retail_price(cost)
    ROWS.append(("Steam Top-Up", "steam-account-topup", f"{face} USDT", f"{face} USD", "CIS",
                 price, cost, float(face), "Valeur portefeuille", "official",
                 "FazerCards Steam by login, remise Bronze 2,5 %"))

def verdict(nm, nmp):
    if nm is None:
        return "⚪ Coût inconnu — à vérifier"
    if nm < 0:
        return "🔴 PERTE"
    if nm < 0.50:
        return "🟠 Limite (<0,50 $)"
    if nmp is not None and nmp < 5:
        return "🟡 Faible (<5 %)"
    return "🟢 Rentable"

def recommandation(r):
    fam, slug, label, face, region, price, cost, bench, canal, conf, src = r
    if cost is None:
        if fam == "Spotify":
            return "Vérifier coût grossiste + région d'activation avant toute vente (prix −62 % vs officiel US)."
        if fam == "Roblox" and label == "80 Robux":
            return "Retirer ou bundler : prix 1,20 $ < plancher 1,50 $ et < minimum facture crypto."
        if fam == "PlayStation" and region == "SA":
            return "Relever coût SA avant vente ; ne pas comparer SAR à USD."
        return "Relever coût fournisseur puis appliquer barème + alignement."
    nm = net_margin(price, cost)
    tp = target_price(cost)
    if nm < 0:
        # CONDITION : reprice à 1 % net
        if tp is not None:
            return f"Condition reprice 1 % net : relever à {tp:.2f} $ (+{round((tp-price)/price*100,1)} %) pour atteindre 1 % de marge nette."
        return "Repricer au plancher ou délistage."
    if nm < 0.50:
        if fam == "Steam":
            return "Basculer sur Steam Top-Up (région CIS) ou repricer au plancher (coût+0,70 $)/0,986."
        return "Repricer au plancher (coût+0,70 $)/0,986 ou bundler (panier ≥15 $)."
    if bench is not None and price > bench*1.02:
        return "Baisser vers le marché (alignement) : marge disponible non captée."
    return "Conserver (alignement marché déjà appliqué en live FazerCards)."

# Enrichissement
ENRICHED = []
for r in ROWS:
    fam, slug, label, face, region, price, cost, bench, canal, conf, src = r
    bp, tier_m, tier_floor, floor_applied = retail_price(cost)
    fl = floor_price(cost)
    nm = net_margin(price, cost)
    # CONDITION : produits à perte → reprice à TARGET_MARGIN (1 %) net
    if cost is not None and nm is not None and nm < 0:
        rec = target_price(cost)
        status = "reprice_1pct"
    else:
        rec, status, _ = align_price(price, cost, bench, conf)
    # prix recommandé effectif (si None -> prix actuel conservé)
    rec_eff = rec if rec is not None else price
    nmp = round(nm/price*100, 1) if (nm is not None and price) else None
    gb = round(price-cost, 2) if cost is not None else None
    gbp = round(gb/price*100, 1) if (gb is not None and price) else None
    fees = selling_costs(price) if price else None
    nm_rec = net_margin(rec_eff, cost)
    ecart = round((price-bench)/bench*100, 1) if bench else None
    ENRICHED.append({
        "famille": fam, "slug": slug, "label": label, "face": face, "region": region,
        "prix": price, "cout": cost, "marge_brute": gb, "marge_brute_pct": gbp,
        "frais": fees, "marge_nette": nm, "marge_nette_pct": nmp,
        "prix_bareme": bp, "tranche": tier_m, "plancher_gain": tier_floor,
        "plancher_prix": fl, "bench": bench, "canal": canal, "confiance": conf,
        "prix_reco": rec_eff, "statut_align": status, "marge_nette_reco": nm_rec,
        "ecart_marche_pct": ecart, "verdict": verdict(nm, nmp),
        "reco": recommandation(r), "source": src,
    })

# ---------------- Stats ----------------
known = [e for e in ENRICHED if e["cout"] is not None]
losses = [e for e in known if e["marge_nette"] < 0]
limites = [e for e in known if 0 <= e["marge_nette"] < 0.50]
unknown = [e for e in ENRICHED if e["cout"] is None]
total_loss_expo = round(sum(e["marge_nette"] for e in losses), 2)
avg_nm = round(sum(e["marge_nette"] for e in known)/len(known), 2) if known else None
avg_nmp = round(sum(e["marge_nette_pct"] for e in known)/len(known), 1) if known else None

FAMILIES = ["Steam", "PlayStation", "Xbox", "Roblox", "Google Play", "Amazon", "Spotify", "NVIDIA", "Steam Top-Up"]
fam_stats = {}
for f in FAMILIES:
    items = [e for e in ENRICHED if e["famille"] == f]
    k = [e for e in items if e["cout"] is not None]
    fam_stats[f] = {
        "nb": len(items), "nb_connus": len(k),
        "nb_pertes": sum(1 for e in k if e["marge_nette"] < 0),
        "marge_moy": round(sum(e["marge_nette"] for e in k)/len(k), 2) if k else None,
        "marge_pct_moy": round(sum(e["marge_nette_pct"] for e in k)/len(k), 1) if k else None,
        "somme_nette_1vente_chacun": round(sum(e["marge_nette"] for e in k), 2) if k else None,
    }

print(f"Total montants: {len(ENRICHED)} | connus: {len(known)} | pertes: {len(losses)} | limites: {len(limites)} | inconnus: {len(unknown)}")
print(f"Marge nette moy: {avg_nm} $ ({avg_nmp} %) | Exposition perte (1 vente/montant): {total_loss_expo} $")
for f, s in fam_stats.items():
    print(f, s)

# ---------------- Scénarios ----------------
def somme_nette(prix_fn, fixed_fee=None):
    global FIXED_FEE
    saved = FIXED_FEE
    if fixed_fee is not None:
        FIXED_FEE = fixed_fee
    tot, nb_loss, prix_sum = 0, 0, 0
    for e in known:
        p = prix_fn(e)
        if p is None:
            continue
        nm = net_margin(p, e["cout"])
        tot += nm; prix_sum += p
        if nm < 0:
            nb_loss += 1
    FIXED_FEE = saved
    return round(tot, 2), round(tot/len(known), 2) if known else None, nb_loss, round(prix_sum/len(known), 2) if known else None

s0 = somme_nette(lambda e: e["prix"])
s1 = somme_nette(lambda e: e["prix_bareme"])
s2 = somme_nette(lambda e: e["prix_reco"])
# S3 : Gold 3,55 % sur les top-ups
tot3, loss3 = 0, 0
for e in known:
    cost = round(float(e["face"].split()[0])*0.9645, 2) if e["famille"] == "Steam Top-Up" else e["cout"]
    nm = net_margin(e["prix_reco"], cost)
    tot3 += nm
    if nm < 0:
        loss3 += 1
s3 = (round(tot3, 2), round(tot3/len(known), 2), loss3, round(sum(e["prix_reco"] for e in known)/len(known), 2))
# S4 : S2 avec frais fixes 1,00 $ non amortis (scénario prudent)
s4 = somme_nette(lambda e: e["prix_reco"], fixed_fee=FIXED_FEE_FULL)

# ---------------- Excel ----------------
wb = Workbook()
NAVY = "1B2838"; GOLD = "C6A664"; GOLD_D = "8A6D3B"
HDR_FILL = PatternFill("solid", fgColor=NAVY)
HDR_FONT = Font(name="Calibri", bold=True, color="FFFFFF", size=10)
TITLE_FONT = Font(name="Calibri", bold=True, size=16, color=NAVY)
SUB_FONT = Font(name="Calibri", size=10, color="555555")
BOLD = Font(name="Calibri", bold=True, size=10)
NORM = Font(name="Calibri", size=10)
SMALL = Font(name="Calibri", size=9, color="555555")
INPUT_FILL = PatternFill("solid", fgColor="FFF3CD")  # jaune = saisie
CALC_FILL = PatternFill("solid", fgColor="EAF2F8")   # bleu = calculé
thin = Side(style="thin", color="D5D8DC")
BORDER = Border(left=thin, right=thin, top=thin, bottom=thin)
USD = '#,##0.00" $"'; PCT = '0.0" %"'

def style_header(ws, row, ncols):
    for c in range(1, ncols+1):
        cell = ws.cell(row=row, column=c)
        cell.fill = HDR_FILL; cell.font = HDR_FONT
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = BORDER

def autofit(ws, widths):
    for i, w in enumerate(widths, 1):
        ws.column_dimensions[get_column_letter(i)].width = w

# ---- 0 Couverture ----
ws = wb.active; ws.title = "0_Couverture"; ws.sheet_properties.tabColor = GOLD
ws.merge_cells("A1:H1"); ws["A1"] = "AUDIT DE RENTABILITÉ — BOUTIQUE PRODUITS NUMÉRIQUES (Nukhba)"; ws["A1"].font = TITLE_FONT
ws.merge_cells("A2:H2"); ws["A2"] = "Date : 4 décembre 2026  •  Périmètre : boutique /codes (cartes cadeaux, top-ups, clés, abonnements)  •  Devise : USD / USDT (1:1)"; ws["A2"].font = SUB_FONT
ws.merge_cells("A3:H3"); ws["A3"] = "Lecture : les cellules JAUNES sont des données d'entrée modifiables ; les cellules BLEUES sont calculées par formules. Changez un coût ou un prix et toute la marge se recalcule."; ws["A3"].font = Font(name="Calibri", italic=True, size=10, color="555555")
couv = [
    ("1. Périmètre", "33 montants du catalogue seed (8 fiches : Steam, PlayStation, Xbox, Roblox, Google Play, Amazon, Spotify, NVIDIA) + 5 montants Steam Account Top-Up (fiche maison). Total : 38 lignes auditées. Le catalogue live FazerCards (fzr-…, ~1 200 catégories) applique déjà le barème + l'alignement : cet audit évalue la rentabilité intrinsèque des familles et des prix seed, qui restent la référence publique des fiches historiques."),
    ("2. Formule de marge nette", "Marge nette ($) = Prix de vente − Coût fournisseur − Frais de paiement. Frais = Prix × 1,4 % (NOWPayments multi-devises, e-mail 18/10/2026) + 0,20 $ amortis. Le 1,00 $ fixe réseau/retrait n'est facturé sur chaque commande : il est amorti via les retraits supérieurs à 20 $, avec un montant pondéré conservateur de 0,20 $ par commande (coût résiduel moyen après amortissement). Marge nette (%) = Marge nette ($) / Prix."),
    ("3. Barème maison", "src/lib/fazercards-pricing.ts — prix = max(coût/(1−marge), coût+plancher, 1,50 $) arrondi au centime supérieur. Tranches : coût <5 $ → 20 % + 0,45 $ ; 5–20 $ → 15 % + 1,00 $ ; 20–60 $ → 12 % + 2,50 $ ; ≥60 $ → 10 % + 0."),
    ("4. Plancher de rentabilité", "(coût + 0,20 $ + 0,50 $) / (1 − 1,4 %) — src/lib/competitor-pricing.ts floorPriceUsd. En dessous, chaque vente perd de l'argent après frais."),
    ("5. Alignement marché", "src/lib/competitor-pricing.ts — cible = référence revendeur × (1−1,5 %) ; référence officielle = plafond. Si cible < plancher → repli « coût + 1,5 % net » : prix = (coût+0,20 $)/0,971. Références : src/lib/competitor-prices.ts (Eneba/G2A 03/11/2026)."),
    ("6. Coûts fournisseur", "Grille grossiste FazerCards relevée 03–04/11/2026 (docs/audit-prix-concurrence-2026-11-04.md §4.1–4.2, région US). 22 références chiffrées. Les montants sans coût relevé sont marqués « Coût inconnu » — aucun coût n'est inventé."),
    ("7. Verdicts", "🔴 PERTE : marge nette < 0 $  •  🟠 Limite : 0 ≤ marge < 0,50 $  •  🟡 Faible : marge ≥ 0,50 $ mais < 5 %  •  🟢 Rentable : marge ≥ 0,50 $ et ≥ 5 %  •  ⚪ Coût inconnu : impossible de juger (risque)."),
    ("8. Limites", "Pas de base de données accessible dans cet environnement (DATABASE_URL absent) : les prix audités sont ceux du code (seed + own-products), pas les surcharges admin éventuelles. Pas de volumes de vente réels : les totaux sont « 1 vente par montant » ou par 100 ventes à mix constant. Tarifs grossiste « from » indicatifs (plan, stock). Taux LYD non utilisé (site en USDT)."),
    ("9. Fichiers sources", "src/lib/digital-seed.ts • src/lib/digital-own-products.ts • src/lib/fazercards-pricing.ts • src/lib/competitor-pricing.ts • src/lib/competitor-prices.ts • src/lib/config.ts (pricingAlignment) • docs/audit-prix-concurrence-2026-11-04.md • docs/alignement-marche-2026-11-04.md"),
]
r = 5
for t, txt in couv:
    ws.merge_cells(f"A{r}:H{r}"); ws[f"A{r}"] = t; ws[f"A{r}"].font = BOLD; r += 1
    ws.merge_cells(f"A{r}:H{r}"); c = ws[f"A{r}"]; c.value = txt; c.font = NORM; c.alignment = Alignment(wrap_text=True, vertical="top"); ws.row_dimensions[r].height = 48; r += 1
autofit(ws, [22,22,22,22,22,22,22,22])
ws.sheet_properties.pageSetUpPr.fitToPage = True

# ---- 2 Détail (créé avant synthèse pour formules) ----
ws2 = wb.create_sheet("2_Detail_montants"); ws2.sheet_properties.tabColor = "107C10"
headers = ["#", "Famille", "Fiche (slug)", "Montant", "Région", "Valeur faciale",
           "Prix vente actuel ($)", "Coût fournisseur ($)", "Marge brute ($)", "Marge brute (%)",
           "Frais paiement ($)", "Marge nette ($)", "Marge nette (%)",
           "Prix barème ($)", "Prix plancher ($)", "Benchmark marché ($)", "Canal benchmark",
           "Prix recommandé ($)", "Statut alignement", "Marge nette au reco ($)",
           "Écart vs marché (%)", "Verdict", "Recommandation", "Source coût"]
ws2.append(headers); style_header(ws2, 1, len(headers)); ws2.freeze_panes = "A2"; ws2.auto_filter.ref = f"A1:X{len(ENRICHED)+1}"
for i, e in enumerate(ENRICHED, 1):
    row = i + 1
    ws2.cell(row=row, column=1, value=i)
    ws2.cell(row=row, column=2, value=e["famille"])
    ws2.cell(row=row, column=3, value=e["slug"])
    ws2.cell(row=row, column=4, value=e["label"])
    ws2.cell(row=row, column=5, value=e["region"])
    ws2.cell(row=row, column=6, value=e["face"])
    ws2.cell(row=row, column=7, value=e["prix"])
    ws2.cell(row=row, column=8, value=e["cout"])
    # formules calculées (bleu)
    ws2.cell(row=row, column=9, value=f"=IF(H{row}=\"\",\"\",G{row}-H{row})")
    ws2.cell(row=row, column=10, value=f"=IF(I{row}=\"\",\"\",I{row}/G{row}*100)")
    ws2.cell(row=row, column=11, value=f"=ROUND(G{row}*1.4/100+0.2,2)")
    ws2.cell(row=row, column=12, value=f"=IF(H{row}=\"\",\"\",G{row}-H{row}-K{row})")
    ws2.cell(row=row, column=13, value=f"=IF(L{row}=\"\",\"\",L{row}/G{row}*100)")
    ws2.cell(row=row, column=14, value=e["prix_bareme"])
    ws2.cell(row=row, column=15, value=e["plancher_prix"])
    ws2.cell(row=row, column=16, value=e["bench"])
    ws2.cell(row=row, column=17, value=e["canal"])
    ws2.cell(row=row, column=18, value=e["prix_reco"])
    ws2.cell(row=row, column=19, value=e["statut_align"])
    ws2.cell(row=row, column=20, value=f"=IF(H{row}=\"\",\"\",R{row}-H{row}-ROUND(R{row}*1.4/100+0.2,2))")
    ws2.cell(row=row, column=21, value=f"=IF(P{row}=\"\",\"\",(G{row}-P{row})/P{row}*100)")
    ws2.cell(row=row, column=22, value=f"=IF(H{row}=\"\",\"⚪ Coût inconnu — à vérifier\",IF(L{row}<0,\"🔴 PERTE\",IF(L{row}<0.5,\"🟠 Limite (<0,50 $)\",IF(M{row}<5,\"🟡 Faible (<5 %)\",\"🟢 Rentable\"))))")
    ws2.cell(row=row, column=23, value=e["reco"])
    ws2.cell(row=row, column=24, value=e["source"])
    for c in range(1, 25):
        cell = ws2.cell(row=row, column=c)
        cell.font = NORM; cell.border = BORDER
        cell.alignment = Alignment(vertical="center", wrap_text=(c in (17, 19, 22, 23, 24)))
        if c in (7, 8, 16):
            cell.fill = INPUT_FILL
        if c in (9, 10, 11, 12, 13, 20, 21, 22):
            cell.fill = CALC_FILL
    for c in (7, 8, 9, 11, 12, 14, 15, 16, 18, 20):
        ws2.cell(row=row, column=c).number_format = USD
    for c in (10, 13, 21):
        ws2.cell(row=row, column=c).number_format = PCT
    ws2.row_dimensions[row].height = 30
autofit(ws2, [5, 14, 20, 13, 8, 13, 13, 13, 12, 11, 12, 12, 11, 12, 12, 13, 16, 13, 13, 13, 12, 24, 52, 30])
# conditionnels verdict + marge
ws2.conditional_formatting.add(f"L2:L{len(ENRICHED)+1}", CellIsRule(operator="lessThan", formula=["0"], fill=PatternFill("solid", fgColor="FADBD8"), font=Font(color="922B21", bold=True)))
ws2.conditional_formatting.add(f"L2:L{len(ENRICHED)+1}", CellIsRule(operator="between", formula=["0", "0.5"], fill=PatternFill("solid", fgColor="FDEBD0")))
ws2.conditional_formatting.add(f"L2:L{len(ENRICHED)+1}", CellIsRule(operator="greaterThan", formula=["0.5"], fill=PatternFill("solid", fgColor="D5F5E3")))
ws2.conditional_formatting.add(f"V2:V{len(ENRICHED)+1}", FormulaRule(formula=['ISNUMBER(SEARCH("PERTE",V2))'], fill=PatternFill("solid", fgColor="FADBD8"), font=Font(bold=True, color="922B21")))
ws2.conditional_formatting.add(f"V2:V{len(ENRICHED)+1}", FormulaRule(formula=['ISNUMBER(SEARCH("Rentable",V2))'], fill=PatternFill("solid", fgColor="D5F5E3"), font=Font(bold=True, color="145A32")))
ws2.sheet_properties.pageSetUpPr.fitToPage = True
ws2.page_setup.orientation = "landscape"; ws2.page_setup.fitToWidth = 1

# ---- 1 Synthèse ----
ws1 = wb.create_sheet("1_Synthese", 1); ws1.sheet_properties.tabColor = GOLD
ws1.merge_cells("A1:F1"); ws1["A1"] = "SYNTHÈSE — RENTABILITÉ DE LA BOUTIQUE"; ws1["A1"].font = TITLE_FONT
ws1.merge_cells("A2:F2"); ws1["A2"] = "38 montants audités (33 seed + 5 Steam Top-Up)  •  Frais : 1,4 % + 0,20 $ amortis par vente (1,00 $ fixe amorti via retraits > 20 $)  •  Toutes les valeurs ci-dessous sont des formules liées à l'onglet 2_Detail_montants."; ws1["A2"].font = SUB_FONT
n = len(ENRICHED)
kpi = [
    ("Montants audités", f"='2_Detail_montants'!A{n+1}", "38 (33 seed + 5 top-up)"),
    ("Montants avec coût connu", f"=COUNT('2_Detail_montants'!H2:H{n+1})", "22 références grossiste chiffrées + 5 top-up"),
    ("🔴 À perte (marge nette < 0 $)", f"=COUNTIF('2_Detail_montants'!L2:L{n+1},\"<0\")", "Steam 25/100 $ (coût ≥ face) + Robux 400 (marge brute trop faible)"),
    ("🟠 Limite (0 à 0,50 $)", f"=COUNTIFS('2_Detail_montants'!L2:L{n+1},\">=0\",'2_Detail_montants'!L2:L{n+1},\"<0.5\")", "Steam 5/10/50 $ + Amazon 10/50 $ : petits paniers faibles"),
    ("⚪ Coût inconnu (risque)", f"=COUNTBLANK('2_Detail_montants'!H2:H{n+1})", "Spotify, NVIDIA, PS SA, Robux 80, GP/Amazon 25 $"),
    ("Marge nette moyenne (coûts connus)", f"=ROUND(AVERAGE('2_Detail_montants'!L2:L{n+1}),2)", "Par vente unitaire"),
    ("Marge nette moyenne (%)", f"=ROUND(AVERAGE('2_Detail_montants'!M2:M{n+1}),1)", "Par vente unitaire"),
    ("Exposition perte (1 vente / montant à perte)", f"=ROUND(SUMIF('2_Detail_montants'!L2:L{n+1},\"<0\"),2)", "Somme des marges négatives : -0,40 $"),
    ("Somme nette (1 vente / montant connu)", f"=ROUND(SUM('2_Detail_montants'!L2:L{n+1}),2)", "Si chaque montant connu vend 1×"),
]
r = 4
ws1.cell(row=r, column=1, value="Indicateur").font = HDR_FONT; ws1.cell(row=r, column=1).fill = HDR_FILL
ws1.cell(row=r, column=2, value="Valeur").font = HDR_FONT; ws1.cell(row=r, column=2).fill = HDR_FILL
ws1.cell(row=r, column=3, value="Lecture").font = HDR_FONT; ws1.cell(row=r, column=3).fill = HDR_FILL
for c in range(1, 4):
    ws1.cell(row=r, column=c).border = BORDER; ws1.cell(row=r, column=c).alignment = Alignment(horizontal="center")
r += 1
for label, formula, lecture in kpi:
    ws1.cell(row=r, column=1, value=label).font = BOLD
    c2 = ws1.cell(row=r, column=2, value=formula); c2.font = BOLD; c2.fill = CALC_FILL
    ws1.cell(row=r, column=3, value=lecture).font = NORM
    for c in range(1, 4):
        ws1.cell(row=r, column=c).border = BORDER; ws1.cell(row=r, column=c).alignment = Alignment(wrap_text=True, vertical="center")
    ws1.row_dimensions[r].height = 28; r += 1
r += 1
ws1.merge_cells(f"A{r}:F{r}"); ws1[f"A{r}"] = "VERDICT GLOBAL"; ws1[f"A{r}"].font = Font(name="Calibri", bold=True, size=12, color=NAVY); r += 1
verdicts = [
    "Avec le 1,00 $ de frais fixes amorti sur les retraits supérieurs à 20 $ (0,20 $ pondéré/commande), la boutique passe d'une marge nette moyenne de 2,13 $ (3,7 %) à 2,93 $ (8,4 %) : l'amortissement du dollar fixe est le levier numéro 1, surtout sur les petits paniers. Seules 3 références sur 27 à coût connu restent à perte (Steam 25/100 $ et Robux 400), pour une exposition totale de −0,40 $.",
    "Steam reste le problème structurel : le coût grossiste est ≥ face (10 $ → 10,01 $). Les cartes 5/10/50 $ passent à « limite » (+0,20 à +0,34 $) grâce à l'amortissement, mais la seule ligne Steam vraiment rentable reste Steam Account Top-Up (+0,93 à +9,12 $/vente, remise 2,5 %). Basculer le trafic Steam vers le Top-Up est la priorité absolue.",
    "Xbox (+14,7 à 16,7 % net) et PlayStation US (+13,6 à 16,9 % net) deviennent très rentables : leurs prix seed sont au-dessus du marché (PSN 50 $ à 50,50 $ vs G2A 45,93 $). Baisser vers le marché convertit cette marge en volume sans perdre d'argent.",
    "Robux 400 $ reste à perte (marge brute 0,15 $ < frais 0,27 $) : repricer au plancher ou délister. Robux ≥800 est rentable (+11 à +15 % net). Robux 80 (1,20 $) reste invendable : sous le plancher 1,50 $ et le minimum de facture crypto — retirer ou bundler.",
    "Amazon devient limite (10/50 $) ou faible (100 $) : la marge brute (−2 % grossiste) reste trop mince. Google Play 10 $ devient rentable (+6,7 %), 50/100 $ faibles (+2,4 à 2,8 %). Les 11 montants à coût inconnu (Spotify, NVIDIA, PS SA, GP/Amazon 25 $) doivent être relevés avant toute vente : Spotify 12 mois à 59,90 $ contre 155,88 $ officiel US reste le risque n°1.",
]
for v in verdicts:
    ws1.merge_cells(f"A{r}:F{r}"); c = ws1[f"A{r}"]; c.value = "•  " + v; c.font = NORM; c.alignment = Alignment(wrap_text=True, vertical="top"); ws1.row_dimensions[r].height = 56; r += 1
autofit(ws1, [42, 18, 70, 18, 18, 18])

# ---- 3 Par famille ----
ws3 = wb.create_sheet("3_Par_famille"); ws3.sheet_properties.tabColor = GOLD
ws3.append(["Famille", "Nb montants", "Nb coûts connus", "Nb à perte", "Marge nette moy ($)", "Marge nette moy (%)", "Somme nette (1 vente/montant) ($)", "Lecture"])
style_header(ws3, 1, 8); ws3.freeze_panes = "A2"
lectures = {
    "Steam": "Carte Steam : coût ≥ face. 2 à perte (25/100 $), 3 limites. Basculer sur Top-Up.",
    "PlayStation": "Meilleure marge du catalogue (US) : +13,6 à 16,9 % net. SA : coût inconnu.",
    "Xbox": "Très rentable : +14,7 à 16,7 % net. Prix seed au-dessus du barème : baisser = volume.",
    "Roblox": "Rentable dès 800 Robux (+11 à 15 %). 400 à perte, 80 invendable (<1,50 $).",
    "Google Play": "10 $ rentable (+6,7 %). 50/100 $ faibles (+2,4–2,8 %).",
    "Amazon": "Limites (10/50 $) ou faible (100 $) : marge brute trop mince (−2 % grossiste).",
    "Spotify": "Coût inconnu + prix −62 % vs officiel : risque sourcing, à vérifier en priorité.",
    "NVIDIA": "Coût inconnu : aucun jugement possible, relever le coût avant vente.",
    "Steam Top-Up": "Seule ligne Steam rentable : +0,93 à +9,12 $/vente (remise 2,5 %).",
}
for i, f in enumerate(FAMILIES, 2):
    ws3.cell(row=i, column=1, value=f).font = BOLD
    ws3.cell(row=i, column=2, value=f"=COUNTIF('2_Detail_montants'!B2:B{n+1},A{i})")
    ws3.cell(row=i, column=3, value=f"=COUNTIFS('2_Detail_montants'!B2:B{n+1},A{i},'2_Detail_montants'!H2:H{n+1},\"<>\")")
    ws3.cell(row=i, column=4, value=f"=COUNTIFS('2_Detail_montants'!B2:B{n+1},A{i},'2_Detail_montants'!L2:L{n+1},\"<0\")")
    ws3.cell(row=i, column=5, value=f"=IFERROR(ROUND(AVERAGEIF('2_Detail_montants'!B2:B{n+1},A{i},'2_Detail_montants'!L2:L{n+1}),2),\"\")")
    ws3.cell(row=i, column=6, value=f"=IFERROR(ROUND(AVERAGEIF('2_Detail_montants'!B2:B{n+1},A{i},'2_Detail_montants'!M2:M{n+1}),1),\"\")")
    ws3.cell(row=i, column=7, value=f"=ROUND(SUMIF('2_Detail_montants'!B2:B{n+1},A{i},'2_Detail_montants'!L2:L{n+1}),2)")
    ws3.cell(row=i, column=8, value=lectures[f])
    for c in range(1, 9):
        cell = ws3.cell(row=i, column=c); cell.border = BORDER; cell.font = NORM if c != 1 else BOLD
        cell.alignment = Alignment(wrap_text=True, vertical="center")
        if c in (2, 3, 4, 5, 6, 7):
            cell.fill = CALC_FILL
    ws3.cell(row=i, column=5).number_format = USD; ws3.cell(row=i, column=7).number_format = USD
    ws3.cell(row=i, column=6).number_format = PCT
    ws3.row_dimensions[i].height = 36
autofit(ws3, [16, 12, 14, 11, 16, 15, 20, 62])

# ---- 4 Marché ----
ws4 = wb.create_sheet("4_Marche_vs_Nukhba"); ws4.sheet_properties.tabColor = GOLD
ws4.append(["Famille", "Montant", "Nukhba (prix seed $)", "Marché ($)", "Canal", "Écart Nukhba vs marché (%)", "Position", "Lecture"])
style_header(ws4, 1, 8); ws4.freeze_panes = "A2"
for i, e in enumerate(ENRICHED, 2):
    if e["bench"] is None:
        continue
    ws4.cell(row=i, column=1, value=e["famille"])
    ws4.cell(row=i, column=2, value=e["label"])
    ws4.cell(row=i, column=3, value=e["prix"])
    ws4.cell(row=i, column=4, value=e["bench"])
    ws4.cell(row=i, column=5, value=e["canal"])
    ws4.cell(row=i, column=6, value=f"=IF(D{i}=\"\",\"\",(C{i}-D{i})/D{i}*100)")
    ws4.cell(row=i, column=7, value=f"=IF(F{i}=\"\",\"\",IF(F{i}<-2,\"Moins cher\",IF(F{i}>2,\"Plus cher\",\"À parité\"))))")
    if e["famille"] == "Steam" and e["confiance"] == "reseller":
        lec = "Moins cher que le marché sur la famille structurellement à perte : trafic qui ne couvre pas le coût."
    elif e["famille"] in ("PlayStation", "Xbox") and e["ecart_marche_pct"] and e["ecart_marche_pct"] > 2:
        lec = "Plus cher que le marché sur la famille rentable : marge disponible non convertie en volume."
    elif e["confiance"] == "official":
        lec = "Référence officielle = plafond : ne jamais dépasser, ne pas chercher à casser."
    else:
        lec = "À parité : positionnement sain."
    ws4.cell(row=i, column=8, value=lec)
    for c in range(1, 9):
        cell = ws4.cell(row=i, column=c); cell.border = BORDER; cell.font = NORM
        cell.alignment = Alignment(wrap_text=True, vertical="center")
    ws4.cell(row=i, column=3).number_format = USD; ws4.cell(row=i, column=4).number_format = USD
    ws4.cell(row=i, column=6).number_format = PCT
    ws4.row_dimensions[i].height = 30
autofit(ws4, [16, 14, 16, 13, 18, 16, 13, 62])

# ---- 5 Scénarios ----
ws5 = wb.create_sheet("5_Scenarios"); ws5.sheet_properties.tabColor = GOLD
ws5.merge_cells("A1:G1"); ws5["A1"] = "SCÉNARIOS — IMPACT DES REPRICINGS (1 vente par montant à coût connu, 27 montants)"; ws5["A1"].font = TITLE_FONT
ws5.append([]); ws5.append(["Scénario", "Hypothèse", "Somme nette ($)", "Moyenne / vente ($)", "Nb à perte", "Prix moyen ($)", "Lecture"])
style_header(ws5, 3, 7)
scen = [
    ("S0 — Prix seed actuels", "Prix de digital-seed.ts, frais 1,4 % + 0,20 $ amortis", None, "Référence : 3 pertes, exposition −0,40 $."),
    ("S1 — Barème maison seul", "retailPriceForCost(coût) sans alignement", None, "Garantit plancher + marge %, mais prix Steam invendables (> face)."),
    ("S2 — Barème + alignement marché", "alignPrice (décote 1,5 %, repli 1,5 % net)", None, "Zéro perte, prix au niveau du marché quand possible."),
    ("S3 — S2 + plan Gold FazerCards", "Coût Steam Top-Up −3,55 % au lieu de −2,5 % (Gold)", None, "Gain ~0,05–1,05 $/vente top-up ; à confirmer pour les cartes."),
    ("S4 — S2 + frais fixes 1,00 $ non amortis", "Hypothèse haute : 1,00 $/commande (pas d'amortissement)", None, "Sensibilité : montre le coût réel du dollar fixe non amorti."),
]
vals = [s0, s1, s2, s3, s4]
for i, (name, hyp, _, lec) in enumerate(scen):
    r = 4 + i
    ws5.cell(row=r, column=1, value=name).font = BOLD
    ws5.cell(row=r, column=2, value=hyp).font = NORM
    ws5.cell(row=r, column=3, value=vals[i][0]).number_format = USD
    ws5.cell(row=r, column=4, value=vals[i][1]).number_format = USD
    ws5.cell(row=r, column=5, value=vals[i][2])
    ws5.cell(row=r, column=6, value=vals[i][3]).number_format = USD
    ws5.cell(row=r, column=7, value=lec).font = NORM
    for c in range(1, 8):
        cell = ws5.cell(row=r, column=c); cell.border = BORDER; cell.alignment = Alignment(wrap_text=True, vertical="center")
    ws5.row_dimensions[r].height = 40
r = 10
ws5.merge_cells(f"A{r}:G{r}"); ws5[f"A{r}"] = "Lecture : S2 (barème + alignement) est le seul scénario sans perte à prix facial inchangé pour les familles rentables. L'amortissement du frais fixe (S0 vs S4) est le levier le plus puissant : passer de 1,00 $ à 0,20 $/commande ajoute 0,80 $/vente à la marge, rendant la quasi-totalité du catalogue rentable."; ws5[f"A{r}"].font = NORM; ws5[f"A{r}"].alignment = Alignment(wrap_text=True); ws5.row_dimensions[r].height = 60
autofit(ws5, [34, 46, 15, 16, 11, 13, 62])

# ---- 6 Plan action ----
ws6 = wb.create_sheet("6_Plan_action"); ws6.sheet_properties.tabColor = "C0392B"
ws6.append(["Priorité", "Action", "Montants concernés", "Impact estimé", "Effort", "Délai", "Fichier / écran"])
style_header(ws6, 1, 7); ws6.freeze_panes = "A2"
actions = [
    ("P0 — Urgent", "Basculer le trafic Steam des cartes vers Steam Account Top-Up (remise 2,5 %) : délister Steam 25/100 $ (à perte) et repricer 5/10/50 $ au plancher", "Steam 5/10/25/50/100 $ (2 à perte, 3 limites)", "Top-Up dégage +0,93 à +9,12 $/vente vs +0,20–0,34 $ en carte ; supprime −0,09 et −0,19 $/vente", "Faible (statut fiche)", "Immédiat", "digital-seed.ts / /admin/digital"),
    ("P0 — Urgent", "Vérifier le sourcing Spotify (coût + région d'activation) avant toute vente", "Spotify 3/6/12 mois", "Évite une perte inconnue ou un risque de compte (prix −62 % vs officiel)", "Moyen (relevé fournisseur)", "48 h", "FazerCards / /admin/digital"),
    ("P0 — Urgent", "Retirer Robux 80 (1,20 $) : sous le plancher 1,50 $ et sous le minimum de facture crypto", "Robux 80", "Supprime une vente structurellement invendable", "Faible", "Immédiat", "digital-seed.ts"),
    ("P1 — Important", "Repricer Robux 400 au plancher (coût+0,70 $)/0,986 ou délister", "Robux 400", "+0,15 à +0,40 $/vente vs perte actuelle", "Faible (barème déjà codé)", "1 j", "fazercards-pricing.ts / alignement"),
    ("P1 — Important", "Baisser PSN/Xbox/Robux vers le marché (alignement) pour convertir la marge en volume", "PSN 50 $, Xbox 50/100 $, Robux 4 500", "−2 à −7 $/prix mais volume ↑ ; marge nette reste +1 à +7 $", "Faible (alignement actif)", "1 j", "/admin/digital/alignment"),
    ("P1 — Important", "Relever les coûts manquants (PS SA, GP/Amazon 25 $, NVIDIA) et activer l'audit admin", "11 montants à coût inconnu", "Passe de ⚪ à 🟢/🔴 : plus aucune vente à l'aveugle", "Moyen", "1 sem.", "/admin/digital (audit & recalcul)"),
    ("P2 — Recommandé", "Confirmer l'amortissement du frais fixe sur les retraits > 20 $ et suivre le coût résiduel (0,20 $/vente)", "Toutes les ventes", "Marge moy 2,93 $ (8,4 %) au lieu de 2,13 $ (3,7 %) : +0,80 $/vente", "Faible (suivi)", "Immédiat", "config.ts pricingAlignment"),
    ("P2 — Recommandé", "Mettre un panier minimum 15 $ ou proposer des bundles (2×5 $, 2×10 $) pour capter la marge des limites", "Steam 5/10/50 $, Amazon 10/50 $", "+0,30 à +0,60 $/vente sur les petits paniers", "Moyen (checkout)", "2 sem.", "digital-order-core.ts (MAX_DIGITAL_ORDER_USD)"),
    ("P2 — Recommandé", "Négocier / confirmer le plan Gold FazerCards (3,55 % top-ups) et son extension aux cartes", "Steam Top-Up + top-ups", "+0,05 à +1,05 $/vente top-up", "Moyen (négociation)", "1 mois", "FazerCards dashboard"),
    ("P2 — Recommandé", "Facturer directement en USDT pour passer de 1,4 % à 0,9 % (mono-devise)", "Toutes les ventes", "+0,5 % du prix/vente (0,25 $ sur 50 $)", "Moyen (NOWPayments)", "1 mois", "config.ts pricingAlignment.feePercent"),
]
for i, a in enumerate(actions, 2):
    for c, v in enumerate(a, 1):
        cell = ws6.cell(row=i, column=c, value=v); cell.font = NORM; cell.border = BORDER; cell.alignment = Alignment(wrap_text=True, vertical="center")
    ws6.row_dimensions[i].height = 50
autofit(ws6, [16, 56, 30, 40, 16, 12, 30])

# ---- 7 Sources ----
ws7 = wb.create_sheet("7_Sources"); ws7.sheet_properties.tabColor = "555555"
ws7.append(["Paramètre", "Valeur", "Source exacte", "Date"])
style_header(ws7, 1, 4)
sources = [
    ("Commission NOWPayments", "1,4 % multi-devises (0,9 % mono-devise)", "src/lib/config.ts pricingAlignment.feePercent + e-mail NOWPayments", "18/10/2026"),
    ("Frais fixes / commande", "1,00 $ (réseau + retrait) amorti via retraits > 20 $ → 0,20 $ pondéré par commande", "src/lib/config.ts pricingAlignment.fixedFeeUsd + décision d'amortissement", "04/12/2026"),
    ("Profit minimal / vente", "0,50 $", "src/lib/config.ts pricingAlignment.minProfitUsd", "04/11/2026"),
    ("Plancher prix public", "1,50 $ (MIN_RETAIL_USD = MIN_CRYPTO_INVOICE_USD)", "src/lib/fazercards-pricing.ts", "—"),
    ("Plafond commande", "110 $ (MAX_DIGITAL_ORDER_USD)", "src/lib/digital-sales-policy.ts", "04/11/2026"),
    ("Barème maison", "20 %/15 %/12 %/10 % + planchers 0,45/1,00/2,50/0 $", "src/lib/fazercards-pricing.ts MARGIN_TIERS", "—"),
    ("Décote alignement", "1,5 % sous référence revendeur", "src/lib/config.ts pricingAlignment.undercutPercent", "04/11/2026"),
    ("Repli marché sous plancher", "1,5 % net garanti : (coût+0,20)/0,971", "src/lib/config.ts blockedMarginPercent", "05/11/2026"),
    ("Benchmarks marché", "Eneba/G2A/officiel (11 références)", "src/lib/competitor-prices.ts MARKET_BENCHMARKS", "03/11/2026"),
    ("Coûts grossiste", "22 références FazerCards région US", "docs/audit-prix-concurrence-2026-11-04.md §4.1–4.2", "03–04/11/2026"),
    ("Remise Steam Top-Up", "Bronze 2,5 % (Silver 3 %, Gold 3,55 %)", "src/lib/digital-own-products.ts STEAM_TOPUP_DISCOUNT_PERCENT", "04/11/2026"),
    ("Prix seed audités", "33 montants, 8 fiches coming_soon", "src/lib/digital-seed.ts defaultDigitalProducts", "—"),
]
for i, s in enumerate(sources, 2):
    for c, v in enumerate(s, 1):
        cell = ws7.cell(row=i, column=c, value=v); cell.font = NORM; cell.border = BORDER; cell.alignment = Alignment(wrap_text=True, vertical="center")
    ws7.row_dimensions[i].height = 32
autofit(ws7, [26, 50, 58, 16])

# ---- Impression / freeze ----
for ws in wb.worksheets:
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.fitToWidth = 1; ws.page_setup.fitToHeight = 0
wb.active = wb["1_Synthese"]
wb.save(OUT_XLSX)
print(f"Excel écrit : {OUT_XLSX} ({len(ENRICHED)} lignes détail)")

# ---- Export JSON pour Google Sheets ----
export = {
    "meta": {"date": "2026-12-04", "nb_montants": len(ENRICHED), "nb_connus": len(known),
             "nb_pertes": len(losses), "nb_limites": len(limites), "nb_inconnus": len(unknown),
             "marge_moy": avg_nm, "marge_moy_pct": avg_nmp, "exposition_perte": total_loss_expo,
             "frais_fixes": FIXED_FEE, "frais_fixes_brut": FIXED_FEE_FULL},
    "fam_stats": fam_stats,
    "detail": ENRICHED,
    "scenarios": {"S0": s0, "S1": s1, "S2": s2, "S3": s3, "S4": s4},
}
OUT_JSON.write_text(json.dumps(export, ensure_ascii=False, indent=1), encoding="utf-8")
print(f"JSON écrit : {OUT_JSON}")
