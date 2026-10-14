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

Le système gère **trois types de rémunération** adaptés à l’organisation du travail en pépinière :
1. **Salaire mensuel fixe (`monthly`) :** salaire mensuel convenu, suivi de la présence quotidienne (`attendance`), et déduction des absences au prorata lors de la clôture mensuelle.
2. **Contrat à la tâche (`contract`, livré en phase 3b-2) :** montant forfaitaire convenu pour une tâche précise, assorti d'une date de début, d'une date limite et d'un constat d'achèvement.
3. **Rémunération au rendement ou à la pièce (`piece`, livré en phase 3b-2) :** rémunération à l'unité produite ou acceptée selon les règles de rémunération configurées (`wage_rules`).

Pour tous les types d’ouvriers, le système prend en charge les **avances** (déduites lors du règlement), les **paiements**, le suivi du **solde dû**, et applique le principe d'immutabilité avec **contre-passation** (`reversal`) au lieu de la suppression physique.

### 1. Salaire mensuel et gestion des absences

Le salaire mensuel est calculé lors de la clôture mensuelle à partir des absences constatées sur la feuille de présence quotidienne :

```
Taux journalier          = salaire_mensuel ÷ diviseur
Déduction pour absences  = roundHalfAwayFromZero(salaire_mensuel × demi_journées_absence ÷ (2 × diviseur))
Salaire brut mensuel     = max(0, salaire_mensuel − Déduction pour absences)
Net à payer (règlement)  = brut − Σ avances non contre-passées ciblées sur le mois
```

- **Décompte des absences en demi-journées :** chaque journée de pointage sur la feuille de présence enregistre un statut : `present` (0 demi-journée d'absence), `half_absent` (1 demi-journée d'absence), ou `absent` (2 demi-journées d'absence).
- **Diviseur journalier (`wages.daily_rate_divisor`) :**
  - `fixed_30` (valeur par défaut) : diviseur fixe de 30 jours, quelle que soit la durée réelle du mois (norme habituelle de paie).
  - `calendar_days` : diviseur correspondant au nombre réel de jours calendaires du mois (ex. 28 ou 29 jours en février, 30 jours en avril, 31 jours en octobre).
- **Conditions applicables au dernier jour du mois :** le salaire mensuel appliqué est celui défini par les conditions de rémunération (`employee_pay_terms`) en vigueur au **dernier jour calendaire du mois** (date la plus récente `effective_from ≤ dernier_jour`). Une augmentation accordée en milieu de mois (ex. le 15) s'applique ainsi à l'ensemble du mois. Seuls les ouvriers dont le statut est `monthly` au dernier jour du mois figurent sur la feuille de présence et entrent dans la clôture mensuelle.

**Exemple illustratif mensuel :**
- Un ouvrier mensualisé avec un salaire contractuel de **30 000 DZD/mois** :
  - En cas de 2 jours d'absence (soit 4 demi-journées) sous politique `fixed_30` :
    - Déduction = 30 000 × 4 ÷ (2 × 30) = 2 000 DZD.
    - Salaire brut = 30 000 − 2 000 = **28 000 DZD**.
  - Avances perçues au cours du mois : 2 000 DZD + 3 000 DZD = 5 000 DZD.
  - Montant net restant à payer lors du règlement = 28 000 − 5 000 = **23 000 DZD**.
  - Si l'ouvrier n'a qu'une seule demi-journée d'absence (1 demi-journée = 0,5 jour) : déduction = 30 000 × 1 ÷ 60 = 500 DZD → brut = **29 500 DZD**.
  - Sous politique `calendar_days` en février 2027 (28 jours) pour un salaire de 28 000 DZD et 1 jour d'absence (2 demi-journées) :
    - Déduction = 28 000 × 2 ÷ (2 × 28) = 1 000 DZD → brut = **27 000 DZD**.

### 2. Clôture et réouverture du mois (`payroll_months`)

- **Clôture mensuelle (`closeMonth`) :** pour chaque ouvrier mensualisé, la clôture capture les absences, le salaire de base, le brut, les avances ciblées et le net à payer dans la table `payroll_months` avec le statut `closed`. Une fois le mois clôturé, la feuille de présence et les avances ciblant ce mois deviennent strictement en lecture seule (gelées). Les paiements de salaire ciblant ce mois sont alors autorisés.
- **Réouverture (`reopenMonth`) :** en cas d'erreur ou d'omission, un mois clôturé peut être rouvert par un utilisateur disposant de la permission `wages.record`, avec saisie obligatoire d'un motif textuel consigné dans le journal d'audit. Le statut passe à `reopened`. Les corrections de présence ou d'avances peuvent être apportées, et la clôture suivante recalculera intégralement les montants.

### 3. Avances, paiements et contre-passation

- **Avances (`advance`) :** versées avant ou pendant la période de travail, rattachées à un mois ouvert pour les mensualisés, et déduites lors de la clôture du mois.
- **Paiements (`payment`) :** règlements intervenant après clôture pour solder le net dû du mois.
- **Solde dû à l'ouvrier :** `solde = Σ nets des mois clôturés − Σ paiements non contre-passés`.
- **Immutabilité et contre-passation (`reversal`) :** les écritures financières de `wage_payments` ne sont jamais modifiées ni supprimées physiquement. Toute correction s'effectue par l'émission d'une écriture d'inversion (`reverses_id` unique pointant sur l'écriture initiale, montant identique et motif obligatoire). Une avance contre-passée cesse immédiatement d'être déduite du net du mois ; un paiement contre-passé rétablit immédiatement le solde dû.

### 4. Rémunération au rendement ou à la pièce (Phase 3b-2)

Pour les ouvriers rémunérés au rendement, le calcul s'appuie sur les saisies de travail validées selon les règles de rémunération configurées :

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
| `wages.daily_rate_divisor` | Diviseur de calcul du taux journalier pour les salaires mensuels (`fixed_30` ou `calendar_days`) |
