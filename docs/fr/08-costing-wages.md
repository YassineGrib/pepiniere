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
2. **Contrat à la tâche (`contract`) :** montant convenu pour une mission ou tâche délimitée, assorti d'une date de début, d'une date limite, d'un constat d'achèvement et d'un règlement net d'avances.
3. **Rémunération au rendement ou à la pièce (`piece`) :** rémunération liée aux quantités produites ou acceptées selon les règles tarifaires configurées (`wage_rules`), avec instantané figé, minimum journalier garanti et décomptes périodiques.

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

### 3. Avances, paiements et contre-passation (`wage_payments`)

- **Avances (`advance`) :** versées avant ou pendant la période de travail, rattachées à un mois ouvert pour les mensualisés (`targetType = 'month'`), à un contrat ouvert ou achevé pour les contractuels (`targetType = 'contract'`), ou au rendement (`targetType = 'piece'`). Les avances sont déduites lors du règlement de la période ou du contrat.
- **Paiements (`payment`) :** règlements intervenant pour solder le net dû : après clôture pour le salaire mensuel, après achèvement pour un contrat, ou contre le solde positif pour les ouvriers au rendement.
- **Solde dû à l'ouvrier :** le calcul du solde dépend du mode de rémunération (nets des mois clôturés pour les mensualisés, solde net des contrats achevés pour les contractuels, solde cumulé des gains et compléments pour les ouvriers au rendement, diminué des paiements non contre-passés).
- **Immutabilité et contre-passation (`reversal`) :** les écritures financières de `wage_payments` ne sont jamais modifiées ni supprimées physiquement. Toute correction s'effectue par l'émission d'une écriture d'inversion (`reverses_id` unique pointant sur l'écriture initiale, montant identique et motif obligatoire). Une avance contre-passée cesse immédiatement d'être déduite ; un paiement contre-passé rétablit immédiatement le solde dû.

### 4. Contrats de travail à la tâche (`wage_contracts`)

Les contrats à la tâche encadrent les missions forfaitaires confiées aux ouvriers dont le type de rémunération est `contract` à la date de début :

- **Éléments du contrat :** chaque contrat enregistre l'ouvrier, une description précise de la mission (1 à 200 caractères), le montant convenu (`agreed_amount > 0` en DZD), la date de début (`start_date`), la date limite (`deadline ≥ start_date`), et un lien optionnel vers une campagne de transformation (`run_id`) ou un lot de production (`batch_id`) (au maximum un seul lien).
- **Cycle de vie et statuts :** `open` (ouvert) → `completed` (achevé) → `settled` (soldé), ou `cancelled` (annulé).
- **Modification du montant convenu :** le montant convenu est librement modifiable tant que le contrat est à l'état `open`. Toute modification du montant exige obligatoirement la saisie d'une note explicative dans le contrat.
- **Indicateur de dépassement d'échéance (`overdue`) :** un contrat à l'état `open` dont la date limite est strictement antérieure à la date du jour en Algérie (`deadline < aujourd'hui`) est marqué comme en retard (`overdue`). Cet indicateur est calculé dynamiquement et n'est pas stocké en base de données.
- **Règlement net d'avances (`settlement`) :**
  ```
  Montant net exigible = montant convenu − Σ avances non contre-passées ciblées sur le contrat
  Reliquat restant dû = net − Σ paiements non contre-passés
  ```
- **Règles strictes de paiement et clôture automatique :**
  - Des avances peuvent être enregistrées tant que le contrat est `open` ou `completed`.
  - Les paiements de solde ne sont autorisés **qu'après l'achèvement** effectif du contrat (`status = 'completed'`). Tout paiement sur un contrat encore ouvert est rejeté (`errors.wages.contractNotCompleted`).
  - Le montant payé ne peut jamais excéder le reliquat net restant dû (`errors.wages.overpayment`).
  - Le contrat passe automatiquement à l'état soldé (`settled`) dès que le total payé égale le net exigible (`reliquat = 0`). Si le net est nul ou négatif lors de l'achèvement (avances ≥ montant convenu), le contrat passe immédiatement à `settled` dès sa validation.
- **Annulation :** permise depuis l'état `open` ou `completed` avec motif obligatoire, à la condition expresse qu'aucun paiement non contre-passé n'ait été émis sur le contrat (`errors.wages.contractHasPayments`).

### 5. Rémunération au rendement ou à la pièce (`labor_entries`)

Pour les ouvriers dont le statut est `piece` à la date du travail, la rémunération dépend directement des quantités enregistrées et des règles tarifaires en vigueur :

- **Saisie de travail (`labor_entries`) :** chaque ligne enregistre la date (`work_date`), la tâche effectuée (`task`), la source (`run` pour campagne, `operation` pour remplissage/semis, ou `manual`), la quantité produite (`qty_produced`), la quantité acceptée (`qty_accepted`, optionnelle), et une prime manuelle (`bonus ≥ 0`, défaut 0).
- **Instantané figé de la règle (`wage_rule_snapshot`) :** à la création de la saisie, les paramètres de la règle active (`wage_rules`) pour la tâche sont figés dans l'enregistrement :
  - Base de calcul (`basis` : `per_ton`, `per_bag`, `per_hour`, `per_day`, `per_task`, `per_seedling`).
  - Tarif unitaire en centimes (`rate`).
  - Base d'application (`pay_on` : `produced` ou `accepted`).
  - Objectif journalier (`daily_target`) et minimum journalier garanti (`min_daily`).
  Cet instantané garantit qu'une révision tarifaire ultérieure ne modifiera jamais le montant des saisies passées.
- **Règle obligatoire pour les ouvriers au rendement :** si aucune règle de rémunération n'est configurée pour la tâche, la saisie est strictement refusée (`errors.wages.noRule`, paramètre `task`).
- **Formule de calcul du montant :**
  ```
  Quantité rémunérée = si pay_on = 'accepted' alors (qty_accepted ?? qty_produced) sinon qty_produced
  Montant de base   = pour per_ton : roundHalfAwayFromZero(quantité_milli × tarif ÷ 1 000 000)
                      pour autres bases : roundHalfAwayFromZero(quantité_milli × tarif ÷ 1 000)
  Montant total     = montant de base + prime manuelle (bonus)
  ```
- **Approbation managériale (`wages.require_supervisor_approval`) :**
  - Si active (`true`), les saisies sont créées au statut `draft` et doivent être validées (`approved`) par un responsable (`wages.record`).
  - Si inactive (`false`), les saisies sont validées directement à l'état `approved`.
  - Seules les saisies à l'état `draft` sont modifiables (`errors.wages.notDraft`).
- **Complément au minimum journalier (`daily top-up`) :**
  - Par ouvrier et par date travaillée (`work_date`), si la somme des montants des saisies approuvées est inférieure au minimum journalier le plus élevé parmi les règles appliquées ce jour-là, un complément est automatiquement calculé :
    `complément = max(0, max(min_daily des saisies approuvées) − Σ montants approuvés du jour)`.
  - Les saisies `draft` ou `cancelled` sont ignorées dans ce calcul.
- **Solde cumulé et relevés périodiques :**
  - Le solde courant de l'ouvrier au rendement s'établit par :
    `solde = Σ montants approuvés + Σ compléments journaliers − Σ avances pièce − Σ paiements pièce`.
  - Tout paiement au rendement est plafonné au solde disponible (`errors.wages.overpayment`).
  - Les relevés périodiques selon `wages.pay_period` (`weekly` du lundi au dimanche, `daily`, ou `monthly`) présentent les gains approuvés, les compléments au minimum journalier, les avances, les paiements et le solde reporté.

### 6. Main-d’œuvre sur les opérations de production

Les campagnes en vrac (criblage, mélange) et les opérations de lot (remplissage, semis) intègrent une section de saisie de la main-d’œuvre :

- **Enregistrement universel mais paiement ciblé :** tout ouvrier actif (`piece`, `monthly`, `contract`) peut être consigné dans une opération pour attester de sa participation. Cependant, **seuls les ouvriers au rendement (`piece`) sont rémunérés** (`paid = true`, montant calculé selon la règle). Pour les mensualisés et contractuels, la ligne est enregistrée à montant zéro avec `paid = false` (aucun blocage en cas d'absence de règle tarifaire).
- **Modes de saisie d'équipe :**
  - **Mode équipe (`team`) :** sélection de 1 à 30 ouvriers et saisie d'une quantité collective. La quantité est partagée également entre les ouvriers avec attribution du surplus aux premiers selon la méthode du plus fort reste aux millièmes (`splitTeam`).
  - **Mode individuel (`per_worker`) :** saisie par ouvrier des quantités produites et acceptées, et d'une prime individuelle éventuelle.
- **Quantités par défaut automatiques :**
  - Criblage : somme des kg d'intrants bruts (`Σ input kg`).
  - Mélange : kg de substrat utilisable produit en sortie (`output kg`).
  - Remplissage : produit = bons + abîmés (`good + damaged`), accepté = bons (`good`).
  - Semis : nombre de sachets semés (`sachets sown`).
- **Contrôles et intégrité :**
  - La saisie d'une section de main-d'œuvre non vide requiert la permission `wages.record` en plus de `batch.create`.
  - Sur une campagne de mélange en attente d'approbation (`pending_approval` pour surconsommation), la saisie de main-d'œuvre est bloquée jusqu'à l'approbation managériale de la campagne.
  - L'annulation d'une campagne ou d'une opération de lot annule automatiquement toutes ses saisies de travail rattachées dans la même transaction, réajustant immédiatement le solde dû des ouvriers au rendement.

### 7. Exemples chiffrés récapitulatifs

- **Exemple 1 — Criblage au rendement (12 t × 400 DZD/t) :**
  Un ouvrier au rendement crible 12 t de terre brute à 400 DZD/t :
  `salaire = 12 t × 400 DZD = 4 800 DZD`.
- **Exemple 2 — Remplissage payé sur la quantité acceptée (1 200 × 2 DZD) :**
  Un ouvrier remplit 1 250 sachets, dont 1 200 sont acceptés sans défaut (50 abîmés). Le tarif est de 2 DZD par sachet avec `pay_on = accepted` :
  `salaire = 1 200 × 2 DZD = 2 400 DZD`.
- **Exemple 3 — Travail en équipe (arrosage, 600 DZD chacun) :**
  Une équipe de 3 ouvriers effectue 4 heures d'arrosage. Le tarif est de 150 DZD/h par ouvrier :
  Chaque ouvrier accomplit 4 heures × 150 DZD/h = **600 DZD par ouvrier** (soit 1 800 DZD au total pour les 3 ouvriers).
- **Exemple 4 — Complément au minimum journalier (top-up de 400 DZD) :**
  L'ouvrier de l'exemple 3 n'a réalisé que cette tâche d'arrosage dans la journée (gain approuvé de **600 DZD**). La règle prévoit un minimum journalier garanti de **1 000 DZD** :
  `complément = 1 000 DZD − 600 DZD = 400 DZD`.
  Le décompte de l'ouvrier pour cette journée enregistre 600 DZD de gain + **400 DZD** de complément = **1 000 DZD**.
  *(Si l'ouvrier avait gagné 1 200 DZD, le minimum étant dépassé, le complément aurait été de 0 DZD).*
- **Exemple 5 — Règlement d'un contrat à la tâche net d'avance (4 800 − 2 000 = 2 800 DZD) :**
  Un ouvrier signe un contrat forfaitaire convenu de **4 800 DZD**.
  Pendant l'exécution, il perçoit une avance ciblée de **2 000 DZD**.
  À l'achèvement des travaux (`completed`), le solde net exigible s'établit à :
  `net = 4 800 DZD − 2 000 DZD = 2 800 DZD`.
  Le paiement de **2 800 DZD** solde intégralement le contrat et passe son statut à `settled`. Un versement de 2 801 DZD serait refusé pour dépassement.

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
