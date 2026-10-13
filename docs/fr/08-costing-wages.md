---
title: Coûts et salaires
lang: fr
---

# Coûts et salaires

> **Attention :** tous les chiffres des exemples sont **illustratifs**, uniquement pour expliquer les formules ; ce ne sont pas les données de la pépinière. Les vraies valeurs viennent des paramètres et des réponses au questionnaire.

## Composantes du coût

| # | Composante | Détail |
|---|---|---|
| 1 | Matières premières | Terre + sable + engrais et amendements + sachets + semences + produits de traitement |
| 2 | Main-d’œuvre directe | Salaires de criblage, mélange, remplissage, semis, arrosage, traitement et tri |
| 3 | Entretien agronomique | Matières et travail consommés par les programmes d’entretien |
| 4 | Frais d’exploitation | Eau, énergie, carburant, entretien du matériel, selon la politique `costing.overhead_allocation` |
| 5 | Effet des pertes | Répartition du coût du lot sur la quantité valide finale, avec les causes des pertes |

**Règle fondamentale :** le système calcule le coût à partir des **mouvements réels validés** et des instantanés de coût (`unit_cost_snapshot`), pas des prix actuels. Le coût **se cumule** d’une étape à l’autre sans recalculer ce qui a déjà été enregistré.

## Formules de coût

```
Coût matières        = Σ (quantité consommée × coût unitaire au moment de la consommation)
Coût main-d’œuvre    = Σ montants des saisies de travail validées
Coût total           = matières + main-d’œuvre + entretien + frais répartis
Coût par sachet      = coût total ÷ nombre de sachets semés
Coût du plant sain   = coût total ÷ nombre de plants sains validés
Marge                = chiffre d’affaires − (quantité vendue × coût du plant sain à la vente)
```

**Exemple illustratif :** un lot dont le coût cumulé est de 180 000 DZD (matières 110 000 + main-d’œuvre 52 000 + entretien 18 000) donne 9 000 plants sains :
coût du plant sain = 180 000 ÷ 9 000 = **20 DZD**.

**Étapes de calcul :** le coût peut être affiché après le mélange, après remplissage et semis, pendant la croissance et à la clôture.

**Valorisation du stock :** selon la politique `costing.valuation` :
- `weighted_average` (par défaut) : coût unitaire = valeur du stock ÷ quantité en stock, recalculé à chaque réception.
- `fifo` : la consommation prend d’abord le coût du lot de matière disponible le plus ancien.

**Sous-lots :** lors d’une division, le coût cumulé est réparti au prorata du nombre de sachets transférés.

## Calcul des salaires

```
Salaire dû = quantité (selon la base, produite ou acceptée) × tarif
           + prime de dépassement d’objectif (le cas échéant)
Salaire journalier final = max(salaire calculé, minimum journalier) le cas échéant
```

| Tâche | Base de paiement possible (`wage_rules.basis`) |
|---|---|
| Criblage de la terre | `per_ton` |
| Mélange du substrat | `per_ton` ou `per_hour` |
| Remplissage des sachets | `per_bag` |
| Semis | `per_bag` ou `per_task` |
| Arrosage | `per_hour` ou `per_task` |
| Traitement | `per_task` ou `per_hour` |
| Désherbage | `per_hour` ou `per_day` |
| Tri | `per_seedling` |
| Travaux divers | `per_day` ou `per_hour` |

**Exemples illustratifs :**
- Criblage de 12 t × 400 DZD/t = **4 800 DZD**.
- Remplissage : 1 250 sachets produits, 1 200 acceptés, tarif 2 DZD, `pay_on = accepted` → 1 200 × 2 = **2 400 DZD**.
- Une équipe de 3 ouvriers arrose 4 heures à 150 DZD/heure par ouvrier → 3 × 4 × 150 = **1 800 DZD**, répartis à parts égales ou selon la quantité.

La règle de rémunération est figée (`wage_rule_snapshot`) dans chaque saisie : un ancien salaire ne change pas si le tarif est modifié.

## Prévision de production

```
Graines attendues          = poids des semences (kg) × graines par kg
Sachets semables           = graines ÷ graines par sachet
Graines germées attendues  = graines semées × taux de germination
Sachets productifs (démariage à 1 plant) = sachets × (1 − (1 − taux de germination)^graines par sachet)
Plants prêts attendus      = sachets productifs × (1 − taux de perte historique)
Sachets par tonne de substrat = 1 000 000 g ÷ poids de remplissage (g) × (1 − taux de perte au remplissage)
```

**Exemple illustratif :** 2 kg de semences × 15 000 graines/kg = 30 000 graines ; deux graines par sachet → 15 000 sachets. Germination 70 % : sachets productifs = 15 000 × (1 − 0,3²) = 13 650. Perte historique 10 % → **12 285 plants prêts attendus**.

**Exemple illustratif :** remplissage de 1 200 g, perte 5 % → 1 000 000 ÷ 1 200 × 0,95 ≈ **791 sachets par tonne**.

Les taux de perte historiques sont calculés comme la moyenne des lots clôturés de la même essence (sans intelligence artificielle).

## Distinctions comptables

| Notion | Définition |
|---|---|
| Coût de production | Coûts directs et indirects imputés au lot |
| Montants payés | Sommes réellement versées aux fournisseurs et aux ouvriers |
| Montants dus | Engagements non encore payés |
| Marge | Différence entre le chiffre d’affaires et le coût des plants vendus |

## Politiques qui influencent le calcul

| Politique | Effet |
|---|---|
| `costing.valuation` | Méthode de valorisation du stock (moyenne pondérée / FIFO) |
| `costing.include_transport_in_material` | Intégration du transport dans le coût de la matière |
| `costing.overhead_allocation` | Répartition des frais généraux (par sachet / selon la durée du lot / aucune) |
| `production.base_unit_of_output` | Unité de référence de la production dans les rapports |
| `wages.pay_period` | Périodicité du paiement des salaires |
| `wages.require_supervisor_approval` | Validation du superviseur avant calcul du salaire |
