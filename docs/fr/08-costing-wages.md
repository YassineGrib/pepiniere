---
title: Coûts et salaires
lang: fr
---

# Coûts et salaires

> **Attention :** tous les chiffres des exemples sont **illustratifs**, uniquement pour expliquer les formules ; ce ne sont pas les données de la pépinière. Les vraies valeurs viennent des paramètres et des réponses au questionnaire.

## Composantes du coût

Toutes les composantes de coût d'un lot de production sont calculées à la lecture à partir des données réelles validées (mouvements de stock, saisies de travail approuvées, contrats et allocations de frais). Aucune écriture antérieure des phases 2 à 4 n'est réécrite.

| # | Composante (`key`) | Source de données | Règle de calcul et valorisation |
|---|---|---|---|
| 1 | Matières premières (`materials`) | Mouvements `stock_movements` avec `ref_type = 'batch_operation'` et `ref_id` parmi les opérations du lot (remplissage : sachets vides et substrat ; semis : semences) | `−Σ value`. Les mouvements de sortie portent une valeur négative ; les contre-passations portent le même `ref_type`/`ref_id` avec la valeur opposée, de sorte qu'une opération annulée s'annule strictement à 0. |
| 2 | Matières d'entretien (`care_materials`) | Mouvements `stock_movements` avec `ref_type = 'care_record'` pour chaque registre d'entretien couvrant le lot | Par registre : `total = −Σ value`, ventilé sur les lots du registre selon `care_record_batches.share_micro` par la méthode du plus fort reste (Hare-Niemeyer) ; le lot prend sa part exacte au centime près. |
| 3 | Main-d’œuvre directe (`labour`) | Saisies `labor_entries` avec `status = 'approved'`, `source_type = 'operation'` et `source_id` dans les opérations du lot ; plus `wage_contracts` liés au lot avec statut `completed` ou `settled` | `Σ (amount + bonus)` + `Σ agreed_amount`. Les ouvriers mensualisés ou contractuels consignés sur les opérations à 0 / `paid = false` n'ajoutent rien (leur rémunération passe par le journal des charges, catégorie `permanent_staff`). |
| 4 | Main-d’œuvre d'entretien (`care_labour`) | Saisies `labor_entries` approuvées avec `source_type = 'care'` et `source_id` = registre d'entretien | Par registre : `Σ (amount + bonus)` ventilé selon `share_micro` par la méthode du plus fort reste, de la même manière que la composante 2. |
| 5 | Main-d’œuvre amont (`upstream_labour`) | Saisies `labor_entries` approuvées avec `source_type = 'run'` (criblage, mélange) et `wage_contracts` liés à une campagne, portées par les lots de substrat consommés | Reporté à la lecture à travers le graphe de transformation des lots (jusqu'à 3 niveaux de dérivation, voir formule ci-dessous). |
| 6 | Frais généraux répartis (`overhead`) | Lignes d'allocation `overhead_allocation_lines` rattachées à des mois de frais au statut `allocated` | `Σ amount` des quotes-parts allouées au lot pour les mois clôturés et répartis. |

**Règles de délimitation et exclusions :**
- **Main-d'œuvre en attente (`pendingLabour`) :** les saisies de travail encore à l'état brouillon (`draft`) ne sont jamais incluses dans le total du lot ; elles sont signalées séparément dans l'interface sous forme d'avertissement informatif (nombre d'entrées et montant estimé).
- **Compléments au minimum journalier (`daily top-ups`) :** les compléments garantis versés aux ouvriers au rendement ne sont pas rattachés à un lot spécifique et sont exclus du coût de revient des lots (ils demeurent visibles dans les décomptes d'ouvriers ; une pépinière qui souhaite les intégrer aux coûts les enregistre dans le journal des charges).
- **Effet des pertes (`lossEffect`) :** ce n'est pas un montant monétaire distinct mais l'incidence de la mortalité sur le coût unitaire : le total des coûts est réparti sur les seuls plants sains reconnus. L'effet de perte par plant sain s'établit par : `coût par plant sain − coût par sachet semé`.

## Formules de coût

```
Total des coûts du lot    = Σ composantes (materials + care_materials + labour + care_labour + upstream_labour + overhead)
Coût par sachet semé      = roundHalfAwayFromZero(total ÷ Σ sachets semés initiaux validés)      [null si 0]
Coût par plant sain       = roundHalfAwayFromZero(total ÷ Σ plants sains estimés des contrôles approuvés) [null si 0]
Effet de perte par plant  = coût par plant sain − coût par sachet semé                           [null si l'un est null]
```

### 1. Main-d’œuvre amont (criblage et mélange)

Le coût des matières d'une campagne de préparation de substrat est déjà incorporé dans le coût unitaire de son lot de sortie (`unit_cost`). En revanche, la main-d'œuvre directe de la campagne n'y figure pas ; elle est donc reportée dynamiquement à travers les lots lors de la consultation :

```
labourPerUnitMicro(run) = round( ownLabour(run) × 10^9 ÷ outputMilli(run) )
                        + Σ [ round( inputMilli × labourPerUnitMicro(sourceRun) ÷ outputMilli(run) ) ]
batch upstream_labour   = Σ [ movementValue(−qtyMilli, labourPerUnitMicro(run)) ]
```

- `ownLabour(run)` : somme des saisies de travail approuvées (`amount + bonus`) plus les contrats achevés ou soldés rattachés à la campagne. L'unité est en micro-centimes par unité de base (identique à `stock_movements.unit_cost`).
- La chaîne de transformation est bornée (au maximum criblage → mélange → lot), avec mémoïsation et protection contre les dépendances cycliques.

**Exemple chiffré de référence (campagnes et lot A) :**
- **Terre brute :** stock initial de 12 000 kg à 1,00 DA/kg.
- **Campagne de criblage S :** 12 000 kg de terre brute consommés → 8 000 kg de terre criblée produite (coût matières 12 000,00 DA → 1,50 DA/kg). Main-d'œuvre : 4 800,00 DA (ouvrier W1 rémunéré pour 12 t à 400,00 DA/t).
  `labourPerUnitMicro(S) = 480 000 × 10^9 ÷ 8 000 000 000 = 60 000` (soit 0,60 DA/kg).
- **Campagne de mélange M :** 6 000 kg de terre criblée issue de S (9 000,00 DA) + 4 000 kg de tourbe à 7,75 DA/kg (31 000,00 DA) → 10 000 kg de mélange terreau à 4,00 DA/kg. Main-d'œuvre : 8 000,00 DA (équipe de deux ouvriers W2 et W3 sur 10 t à 800,00 DA/t, soit 4 000,00 DA chacun).
  `labourPerUnitMicro(M) = (800 000 × 10^9 ÷ 10^10) + (6 × 10^9 × 60 000 ÷ 10^10) = 80 000 + 36 000 = 116 000` (soit 1,16 DA/kg).
- **Remplissage du lot A :** le lot consomme 3 000 kg de mélange M :
  `upstream_labour = 3 × 10^9 × 116 000 ÷ 10^9 = 348 000 centimes` = **3 480,00 DA**.

### 2. Journal des charges d'exploitation (`expenses`)

Le journal des charges capture les frais généraux d'exploitation de la pépinière par mois civil.

- **Immutabilité stricte (append-only) :** la table `expenses` n'autorise que les opérations `SELECT` et `INSERT`. Toute modification ou suppression physique est interdite par un déclencheur en base de données.
- **Correction par contre-passation :** une écriture erronée est corrigée par l'émission d'une ligne d'inversion portant la référence unique `reverses_id`, recopiant le mois, la catégorie et le montant d'origine, avec saisie obligatoire d'un motif textuel (1 à 200 caractères). Une charge ne peut être contre-passée qu'une seule fois, et une inversion ne peut elle-même être contre-passée.
- **Plafond calendaire :** le mois ciblé (`YYYY-MM`) ne peut être postérieur au mois civil courant en Algérie (`Africa/Algiers`).
- **Catégories standardisées :** `water` (eau), `energy` (énergie Sonelgaz), `fuel` (carburant), `equipment` (entretien du matériel), `rent` (loyer du terrain), `permanent_staff` (salaires du personnel permanent), `transport` (transport non affecté aux achats), `other` (autres charges).
- **Importation des salaires permanents :** l'action « Importer les salaires du mois » totalise la somme des salaires bruts (`payroll_months.gross`) des ouvriers mensualisés dont le mois de paie est clôturé (`status = 'closed'`). Elle crée une écriture sous la catégorie `permanent_staff` avec le libellé `"Salaires mensuels YYYY-MM"` et la source `payroll`. L'importation est refusée s'il n'existe aucun mois de paie clôturé ou si un import non contre-passé existe déjà pour ce mois. Comme les ouvriers mensualisés sont enregistrés à montant nul sur les opérations d'atelier, ce mécanisme évite tout double comptage.
- **Masse commune nette du mois (Pool) :** égale à la somme des montants des écritures dont `reverses_id` est nul et qui n'ont pas fait l'objet d'une contre-passation ultérieure.

### 3. Répartition mensuelle des frais généraux (`overhead_months` et `overhead_allocation_lines`)

À la fin de chaque mois, la masse des charges nettes est répartie sur les lots actifs selon la politique configurée (`costing.overhead_allocation`) :

- **Politiques d'allocation :**
  - `per_sachet` (par défaut) : répartition proportionnelle au nombre de sachets semés initiaux (`resowing = false`).
  - `per_batch_days` : répartition proportionnelle aux « sachets-jours », calculée par `sachets_semés × jours_actifs_dans_le_mois`. Les jours actifs correspondent au nombre de jours inclus entre le début du mois (ou la première date de semis si ultérieure) et la fin du mois (ou la date de clôture du lot si antérieure).
  - `none` : répartition désactivée. Les charges demeurent des coûts de période visibles dans les rapports comptables mais ne sont jamais imputées aux lots.
- **Conditions d'éligibilité d'un lot pour le mois M :**
  - Statut de lot différent de `draft`, `planned` et `cancelled`.
  - Au moins une opération de semis initial validée (`type = 'sowing'`, `status = 'posted'`, `resowing = false`) datée au plus tard du dernier jour du mois M, avec un nombre de sachets semés > 0.
  - Date de clôture (`closed_at`) nulle ou dont la date calendaire en Algérie est supérieure ou égale au premier jour du mois M.
- **Méthode du plus fort reste (Hare-Niemeyer) :** les montants d'allocation en centimes et les quotes-parts en millionnièmes (`share_micro` sur 1 000 000) sont répartis avec attribution des centimes résiduels selon les plus forts restes, les égalités étant départagées par l'ordre croissant du numéro de lot (`number`). La somme des lignes allouées est rigoureusement égale au montant total du pool au centime près.
- **Gel et réouverture :** une fois le mois alloué (`status = 'allocated'`), la création ou la contre-passation de toute charge sur ce mois est strictement bloquée (`errors.costs.monthAllocated`). En cas d'omission (ex. facture tardive), un utilisateur autorisé (`pricing.manage`) peut rouvrir le mois (`reopenOverheadMonth`) avec motif obligatoire : les lignes d'allocation sont supprimées (leur instantané est archivé dans le journal d'audit) et le mois repasse à l'état `open`. La prochaine allocation recalculera l'intégralité du mois.

**Exemple chiffré de répartition (Novembre 2026, 30 jours) :**
Charges enregistrées : eau 1 200,00 DA + énergie 1 800,00 DA + carburant 500,00 DA (contre-passé pour montant erroné) + carburant 600,00 DA + salaires permanents 8 500,00 DA → Pool net = **12 100,00 DA** (soit 1 210 000 centimes).

Lots actifs éligibles :
- Lot A (NUR-2026-00012) : 6 000 sachets semés le 2026-10-06 (30 jours actifs en novembre).
- Lot B (NUR-2026-00013) : 4 000 sachets semés le 2026-11-16 (15 jours actifs du 16 au 30 novembre inclus).
- Lot C (NUR-2026-00011) : 2 000 sachets semés le 2026-09-01, clôturé le 2026-11-10 (10 jours actifs du 1er au 10 novembre inclus).

| Lot | Poids `per_sachet` | Part `per_sachet` | Montant `per_sachet` | Poids `per_batch_days` | Part `per_batch_days` | Montant `per_batch_days` |
|---|---|---|---|---|---|---|
| A | 6 000 | 500 000 | 605 000 centimes → **6 050,00 DA** | 6 000 × 30 = 180 000 | 692 308 | 837 692 centimes → **8 376,92 DA** |
| B | 4 000 | 333 333 | 403 333 centimes → **4 033,33 DA** | 4 000 × 15 = 60 000 | 230 769 | 279 231 centimes → **2 792,31 DA** |
| C | 2 000 | 166 667 | 201 667 centimes → **2 016,67 DA** | 2 000 × 10 = 20 000 | 76 923 | 93 077 centimes → **930,77 DA** |
| **Total** | **12 000** | **1 000 000** | **1 210 000 centimes = 12 100,00 DA** | **260 000** | **1 000 000** | **1 210 000 centimes = 12 100,00 DA** |

*(Sous `per_sachet`, les restes de B et C attribuent le centime résiduel à C. Sous `per_batch_days`, les restes attribuent les deux centimes résiduels à C et B).*

### 4. Réconciliation complète du coût de revient : Exemple du Lot A

Soit le lot A (NUR-2026-00012, essence Pin d'Alep) suivi sur l'ensemble de son cycle de production :

| Poste de coût | Détail des consommations | Montant (DZD) |
|---|---|---|
| Remplissage (2026-10-05) | 6 100 sachets consommés à 1,50 DA (6 000 bons + 100 abîmés) | 9 150,00 DA |
| Remplissage | 3 000 kg de mélange M à 4,00 DA/kg | 12 000,00 DA |
| Semis initial (2026-10-06) | 0,8 kg de semences de Pin d'Alep à 15 000,00 DA/kg (6 000 sachets) | 12 000,00 DA |
| **Sous-total matières premières (`materials`)** | **Somme des mouvements des opérations** | **33 150,00 DA** |
| Main-d’œuvre remplissage | Ouvrier W1 : 6 000 saches acceptés × 2,00 DA | 12 000,00 DA |
| Main-d’œuvre semis | Ouvrier W1 : 6 000 sachets semés × 1,00 DA | 6 000,00 DA |
| **Sous-total main-d’œuvre directe (`labour`)** | **Saisies approuvées rattachées aux opérations** | **18 000,00 DA** |
| Matières d'entretien (`care_materials`) | Registre 2026-10-20 (fertilisation A + B) : 25 kg engrais à 300,00 DA = 7 500,00 DA → part lot A (60 %) | **4 500,00 DA** |
| Main-d’œuvre d'entretien (`care_labour`) | Même registre : 2 ouvriers à 1 250,00 DA = 2 500,00 DA → part lot A (60 %) | **1 500,00 DA** |
| Main-d’œuvre amont (`upstream_labour`) | Quote-part de travail sur les 3 000 kg de mélange M (1,16 DA/kg) | **3 480,00 DA** |
| Frais généraux (`overhead`) | Allocation du mois de novembre sous méthode `per_sachet` | **6 050,00 DA** |
| **Coût total de revient du lot** | **Somme des 6 composantes de coût** | **66 680,00 DA** |

**Ventilation par étape de culture :**
Les coûts sont structurés en 5 étapes ordonnées avec total cumulé progressif :
1. **Substrat (`substrate`) :** main-d'œuvre amont de criblage et mélange = 3 480,00 DA (cumul : **3 480,00 DA**).
2. **Remplissage (`filling`) :** sachets, terreau et main-d'œuvre de remplissage = 33 150,00 DA (cumul : **36 630,00 DA**).
3. **Semis (`sowing`) :** semences, main-d'œuvre de semis et contrats éventuels = 18 000,00 DA (cumul : **54 630,00 DA**).
4. **Entretien (`care`) :** matières et main-d'œuvre d'entretien agronomique = 6 000,00 DA (cumul : **60 630,00 DA**).
5. **Frais généraux (`overhead`) :** quotes-parts des frais généraux mensuels alloués = 6 050,00 DA (cumul : **66 680,00 DA**).
*(La dernière ligne affiche « Coût à date » tant que le lot est en culture, et « Coût final » dès que le lot passe à l'état `closed`).*

**Indicateurs et coûts unitaires :**
- Sachets semés initiaux : **6 000 sachets**.
- Contrôles qualité approuvés : 3 200 + 2 000 = **5 200 plants sains estimés**.
- **Coût unitaire par sachet semé :** 66 680,00 DA ÷ 6 000 = 1 111,33 centimes → **11,11 DA**.
- **Coût unitaire par plant sain :** 66 680,00 DA ÷ 5 200 = 1 282,31 centimes → **12,82 DA**.
- **Effet de perte par plant sain :** 12,82 DA − 11,11 DA = **1,71 DA** par plant.

### 5. Calcul des marges commerciales et exemple chiffré de bout en bout (Phase 5b)

#### Formules des marges commerciales et du solde client

Les marges commerciales sont calculées dynamiquement sur les livraisons expédiées (`dispatched` ou `delivered`) à partir des prix de vente facturés et des coûts unitaires figés dans l'instantané de livraison :

```
Chiffre d'affaires HT (CA)   = Σ [ delivered_qty × unit_price_ht − discount ]
Coût des ventes (COGS)       = Σ [ delivered_qty × unit_cost_snapshot ]
Marge brute commerciale      = Chiffre d'affaires HT − Coût des ventes
Taux de marge brute          = Marge brute commerciale ÷ Chiffre d'affaires HT     [null si CA = 0]
Solde client exigible (dû)   = Σ factures_émises_non_annulées − Σ encaissements_actifs − Σ avoirs_retours
```

- **Instantané immuable (`unit_cost_snapshot`) :** la fonction pure `getBatchUnitCost(batch_id)` capture la valeur en direct du coût unitaire par plant sain au moment précis de l'expédition physique. Cette valeur est consignée dans `delivery_items.unit_cost_snapshot` et verrouillée par déclencheur SQL (`delivery_items_snapshot_frozen()`). Même si des travaux d'entretien ultérieurs ou des frais généraux viennent modifier le coût unitaire du lot parent, les instantanés des expéditions passées restent strictement inaltérables.

#### Exemple chiffré complet de bout en bout (Spécification §5.4)

Soit le lot A (NUR-2026-00012, Pin d'Alep) qualifié et prêt pour la vente, suivi au fil de ses opérations commerciales :

1. **État initial du lot A en pépinière :**
   - Stock prêt disponible : **5 200 plants** répartis sur deux planches : 3 000 plants sur la Planche A et 2 200 plants sur la Planche B.
   - Coût unitaire initial calculé : **12,82 DA** par plant sain (issu de la réconciliation ci-dessus : 66 680,00 DA ÷ 5 200 plants).
2. **Client et tarification :**
   - Client : *Conservation des forêts de Blida* (type `administration`).
   - Liste de prix applicable : tarif administration pour Pin d'Alep = **45,00 DA HT** par plant.
3. **Commande CMD-2026-00001 :**
   - Commande de 4 000 plants confirmée (`confirmed`).
   - Réservation de stock : 3 000 plants réservés sur la Planche A (solde disponible Planche A = 0) et 1 000 plants réservés sur la Planche B (solde disponible Planche B = 1 200).
   - Stock total disponible restant du lot A : 5 200 − 4 000 = **1 200 plants**.
   - *(Une seconde commande concurrente de 1 500 plants sur ce lot est immédiatement bloquée pour stock insuffisant car disponible = 1 200 < 1 500).*
4. **Première livraison BL-2026-00001 (partielle) :**
   - Expédition de 2 500 plants prélevés sur la Planche A le 2026-12-01.
   - À l'expédition (`dispatched`) :
     - Stock physique Planche A : 3 000 − 2 500 = **500 plants** en stock (dont 500 réservés, disponible = 0).
     - Réservation résiduelle de la commande : 500 plants sur Planche A + 1 000 plants sur Planche B = 1 500 plants réservés.
     - Coût unitaire figé dans le snapshot de la livraison : `unit_cost_snapshot =` **12,82 DA**.
     - Statut de la commande : passe à `partially_delivered` (2 500 / 4 000 plants).
     - Facture émise automatiquement : `FAC-2026-00001`.
5. **Entretien intermédiaire sur le lot A :**
   - Un registre d'entretien ultérieur apporte des soins au lot A pour un montant de **520,00 DA**.
   - Le coût total du lot A passe de 66 680,00 DA à 67 200,00 DA.
   - Le coût unitaire actuel du lot A passe à : 67 200,00 DA ÷ 5 200 = **12,92 DA**.
   - *Effet de cloisonnement :* le snapshot de la première livraison BL-2026-00001 reste immuable à **12,82 DA**.
6. **Deuxième livraison BL-2026-00002 (solde) :**
   - Expédition du solde de 1 500 plants : 500 plants de la Planche A + 1 000 plants de la Planche B.
   - À l'expédition (`dispatched`) :
     - Stock physique Planche A : 500 − 500 = **0 plant**.
     - Stock physique Planche B : 2 200 − 1 000 = **1 200 plants** (entièrement disponibles, réservations = 0).
     - Coût unitaire figé dans le snapshot de cette seconde livraison : `unit_cost_snapshot =` **12,92 DA**.
     - Statut de la commande : passe à `delivered` (4 000 / 4 000 plants honorés).
     - Facture émise automatiquement : `FAC-2026-00002`.
7. **Bilan de rentabilité et marges sur la commande :**
   - Chiffre d'affaires HT total : 4 000 plants × 45,00 DA = **180 000,00 DA**.
   - Coût des ventes (COGS) :
     - BL 1 : 2 500 plants × 12,82 DA = 32 050,00 DA.
     - BL 2 : 1 500 plants × 12,92 DA = 19 380,00 DA.
     - Total Coût des ventes = 32 050,00 + 19 380,00 = **51 430,00 DA**.
   - **Marge brute commerciale :** 180 000,00 DA − 51 430,00 DA = **128 570,00 DA** (taux de marge = 71,43 %).
8. **Facturation fiscale et encaissement :**
   - Facture `FAC-2026-00001` (sur BL 1, 2 500 plants × 45,00 DA = 112 500,00 DA HT) :
     - Mode de paiement convenu : espèces (`cash`).
     - Taux de TVA : 0 % (exonération marchés publics d'administration forestière).
     - Droit de timbre fiscal (1 % en espèces) : 112 500,00 DA × 1 % = **1 125,00 DA**.
     - Total TTC exigible : 112 500,00 + 1 125,00 = **113 625,00 DA**.
     - *(Si la TVA normale de 9 % avait été appliquée : TVA = 10 125,00 DA, base TTC = 122 625,00 DA, timbre fiscal 1 % = 1 226,25 DA, total TTC = 123 851,25 DA).*
   - Encaissement partiel : le client règle un acompte de **60 000,00 DA** par virement bancaire :
     - Imputation FIFO automatique : 60 000,00 DA affectés à `FAC-2026-00001`.
     - Statut de la facture : `partially_paid`.
     - Solde exigible du compte client : 113 625,00 DA − 60 000,00 DA = **53 625,00 DA**.
9. **Retour client et réconciliation :**
   - Le client émet une réclamation et retourne **100 plants** sains excédentaires de la première livraison.
   - Routage choisi : `stock` (réintégration directe en pépinière sur la Planche A).
   - Validation du retour (`sales_returns`) :
     - Stock Planche A réintégré : `on_hand = 0 + 100 =` **100 plants** (mouvement `return`).
     - Avoir commercial émis : 100 plants × 45,00 DA = **4 500,00 DA**.
     - **Nouveau solde client débiteur :** 53 625,00 DA − 4 500,00 DA = **49 125,00 DA**.
     - **Mise à jour des marges nettes réelles :**
       - CA net révisé : 180 000,00 − 4 500,00 = **175 500,00 DA** (3 900 plants conservés).
       - Coût des ventes ajusté : 51 430,00 − (100 × 12,82 DA) = 51 430,00 − 1 282,00 = **50 148,00 DA**.
       - **Marge brute finale réconciliée :** 175 500,00 DA − 50 148,00 DA = **125 352,00 DA** (taux de marge = 71,43 %).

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
| Coût de production | Coûts directs (matières, semences, main-d'œuvre) et quote-part de frais généraux imputés au lot de plants |
| Coût des ventes (COGS) | Somme des quantités livrées valorisées à leur coût unitaire figé au moment de l'expédition (`delivery_items.unit_cost_snapshot`) |
| Chiffre d'affaires HT | Montant total facturé des ventes de plants hors taxes après déduction des remises commerciales accordées |
| Marge brute commerciale | Différence entre le chiffre d’affaires HT et le coût des ventes des plants expédiés (`CA − COGS`) |
| Montants encaissés | Sommes financières réellement perçues auprès des clients (espèces, chèques ou virements bancaires actifs) |
| Solde client exigible | Créance nette restant due par le client (`Factures émises − Encaissements actifs − Avoirs retours`) |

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
| `sales.tva_rate_bp` | Taux de TVA appliqué par défaut sur les factures de vente (en points de base, ex. 0, 900 pour 9 %, 1900 pour 19 %) |
| `sales.stamp_duty` | Application du droit de timbre fiscal de 1 % sur les règlements en espèces (plafonné à 10 000,00 DA) |
| `sales.reserve_on` | Déclencheur de réservation du stock disponible (`confirmed` à la confirmation ou `delivery_draft` au bon de livraison) |
| `sales.returns_go_to` | Destination par défaut des retours clients (`stock`, `quality_review` ou `discard`) |

