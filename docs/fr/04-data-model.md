---
title: Modèle de données
lang: fr
---

# Modèle de données

## Conventions de stockage

- **Base de données :** PostgreSQL, schéma défini dans `packages/db` avec Drizzle.
- **Multi-locataire :** chaque table métier porte `tenant_id uuid not null` et est protégée par une politique RLS (`tenant_isolation`). Chaque table porte aussi `created_at` et `created_by`.
- **Quantités :** `numeric(14,3)` en unités de base : masse en grammes (g), volume en millilitres (ml), comptage en pièces (unit). La terre est saisie en kg ou en tonnes et stockée en grammes (2 500 kg = 2 500 000 g = 2,5 t), ce qui évite les imprécisions décimales.
- **Coûts unitaires :** `numeric(18,6)` en centimes de dinar algérien par unité de base. Cette échelle est indispensable pour les matières pondéreuses à faible coût unitaire : par exemple, 5 000 DZD/t équivaut à 500 000 centimes / 1 000 000 g = 0,5 centime/g (soit `0.500000`). Une granularité au centime entier détruirait la précision lors de petites consommations.
- **Valeurs et montants :** `bigint` en centimes de dinar algérien (1 DZD = 100 centimes). La valeur d'un mouvement est calculée par `roundHalfAwayFromZero(quantite_milli × cout_micro / 10^9)`.
- **Pas de suppression (append-only) :** les mouvements de stock et écritures financières validés ne sont ni modifiés ni supprimés ; la table `stock_movements` est strictement append-only (accès restreint à `INSERT` et `SELECT` pour `app_user`, doublé d'un déclencheur PostgreSQL rejetant `UPDATE` et `DELETE`). Toute correction passe par un mouvement d'inversion (`reversal`). De même, les réceptions d'achat (`purchase_receipts`), les campagnes de production (`production_runs`) et les opérations de lot (`batch_operations`) ne sont jamais supprimées mais contre-passées. Il en va de même pour les avances et paiements des ouvriers (`wage_payments`), strictement append-only (sécurisés par RLS `SELECT` et `INSERT`), dont toute correction passe par une ligne d'inversion (`reverses_id`). Les contrats à la tâche (`wage_contracts`) et les saisies de travail (`labor_entries`) suivent des transitions d'états contrôlées sans suppression physique une fois liés à des paiements ou des opérations de production. De même, le journal des mouvements de plants prêts (`nursery_stock_movements`) est strictement append-only (sécurisé par droits SELECT et INSERT et déclencheur PostgreSQL interdisant UPDATE et DELETE), toute correction ou annulation s'opérant par inversion (`reversal`, avec clé unique `reverses_id`). De même, le journal des charges et frais (`expenses`) est strictement append-only (accès réservé à SELECT et INSERT pour `app_user` et déclencheur PostgreSQL rejetant UPDATE et DELETE), toute correction s'opérant par création d'une ligne d'inversion (`reverses_id` unique avec motif obligatoire de 1 à 200 caractères).
- **Numérotation séquentielle :** la table `tenant_counters (tenant_id, key, year, next_value)` génère les séquences annuelles avec verrouillage atomique de ligne `FOR UPDATE` :
  - Commandes d'achat : clé `purchase`, formaté selon `numbering.purchase_format` (ex. `ACH-{YYYY}-{#####}`).
  - Lots de production : clé `batch`, formaté selon `numbering.batch_format` (défaut `NUR-{YYYY}-{#####}`).
  - Campagnes de production (criblage et mélange) : clé `run`, format annuel fixe `RUN-{YYYY}-{#####}`.
  Le numéro est attribué dès la création (y compris en brouillon), tolérant des discontinuités en cas d'annulation.
- **Types de mouvements de stock :** le journal `stock_movements` gère les types standards (`opening`, `receipt`, `issue`, `transfer_out`, `transfer_in`, `adjustment`, `scrap`, `reversal`) ainsi que deux types internes dédiés à la production :
  - `production_out` : sortie de matières premières ou consommables, consommés soit par une campagne (`ref_type = 'production_run'`), soit par une opération de lot (`ref_type = 'batch_operation'`), soit par un registre d'entretien agronomique (`ref_type = 'care_record'`).
  - `production_in` : entrée en stock de produit fini issu d'une campagne de criblage ou de mélange (`ref_type = 'production_run'`), valorisée au coût de revient réel calculé.
  Ces deux types sont protégés : ils exigent la permission `batch.create` ou `care.record`, ne sont pas exposés sur le formulaire public de stock, et ne peuvent jamais être contre-passés depuis le journal général des stocks (`errors.stock.reverseFromSource`), mais uniquement depuis leur document source.

## Diagramme des relations

```mermaid
erDiagram
  TENANTS ||--o{ TENANT_POLICIES : configures
  TENANTS ||--o{ TENANT_COUNTERS : sequences
  TENANTS ||--o{ Q_RESPONSES : answers
  QUESTIONNAIRE_TEMPLATES ||--o{ Q_SECTIONS : contains
  Q_SECTIONS ||--o{ Q_QUESTIONS : contains
  Q_QUESTIONS ||--o{ Q_RESPONSES : answered_by

  SUPPLIERS ||--o{ PURCHASES : receives
  PURCHASES ||--o{ PURCHASE_ITEMS : contains
  PURCHASES ||--o{ PURCHASE_RECEIPTS : receives
  PURCHASE_RECEIPTS ||--o{ PURCHASE_RECEIPT_LINES : contains
  PURCHASE_ITEMS ||--o{ PURCHASE_RECEIPT_LINES : fulfilled_by
  PURCHASE_RECEIPT_LINES ||--|| STOCK_MOVEMENTS : posts
  PURCHASE_RECEIPT_LINES ||--|| MATERIAL_LOTS : lands_in

  MATERIALS ||--o{ PURCHASE_ITEMS : purchased_as
  MATERIALS ||--o{ MATERIAL_LOTS : tracked_in
  SUPPLIERS ||--o{ MATERIAL_LOTS : supplies
  MATERIAL_LOTS ||--o{ STOCK_MOVEMENTS : moves
  MATERIALS ||--o{ STOCK_MOVEMENTS : moves
  STOCK_LOCATIONS ||--o{ STOCK_MOVEMENTS : stores
  STOCK_MOVEMENTS ||--o| STOCK_MOVEMENTS : reverses
  MATERIALS ||--o{ STOCK_BALANCES : tracks
  MATERIAL_LOTS ||--o{ STOCK_BALANCES : holds
  STOCK_LOCATIONS ||--o{ STOCK_BALANCES : locates
  MATERIALS ||--|| MATERIAL_VALUATION : values
  STOCK_LOCATIONS ||--o{ STOCK_COUNTS : counts
  STOCK_COUNTS ||--o{ STOCK_COUNT_LINES : contains
  MATERIALS ||--o{ STOCK_COUNT_LINES : audits
  MATERIAL_LOTS ||--o{ STOCK_COUNT_LINES : audits
  STOCK_LOCATIONS ||--o{ STOCK_COUNT_LINES : audits

  SOIL_RECIPES ||--o{ RECIPE_ITEMS : contains
  MATERIALS ||--o{ RECIPE_ITEMS : used_in
  TREE_SPECIES ||--o{ SEED_PROFILES : described_by
  TREE_SPECIES ||--o{ QUALITY_CRITERIA : judged_by

  PRODUCTION_RUNS ||--o{ PRODUCTION_RUN_INPUTS : consumes
  SOIL_RECIPES ||--o{ PRODUCTION_RUNS : guides
  MATERIALS ||--o{ PRODUCTION_RUNS : yields
  STOCK_LOCATIONS ||--o{ PRODUCTION_RUNS : receives
  MATERIAL_LOTS ||--o{ PRODUCTION_RUNS : lands_in
  MATERIALS ||--o{ PRODUCTION_RUN_INPUTS : takes
  STOCK_LOCATIONS ||--o{ PRODUCTION_RUN_INPUTS : takes_from
  MATERIAL_LOTS ||--o{ PRODUCTION_RUN_INPUTS : chooses_lot
  PRODUCTION_RUNS ||--o{ STOCK_MOVEMENTS : posts

  TREE_SPECIES ||--o{ PRODUCTION_BATCHES : grows
  SACHET_TYPES ||--o{ PRODUCTION_BATCHES : packs
  SOIL_RECIPES ||--o{ PRODUCTION_BATCHES : references
  STOCK_LOCATIONS ||--o{ PRODUCTION_BATCHES : placed_in
  PRODUCTION_BATCHES ||--o{ BATCH_OPERATIONS : undergoes
  BATCH_OPERATIONS ||--o{ STOCK_MOVEMENTS : posts
  MATERIALS ||--o{ BATCH_OPERATIONS : consumes_bags
  MATERIALS ||--o{ BATCH_OPERATIONS : consumes_substrate
  MATERIAL_LOTS ||--o{ BATCH_OPERATIONS : seeds_from

  CARE_PROGRAMS ||--o{ CARE_SCHEDULES : generates
  PRODUCTION_BATCHES ||--o{ CARE_SCHEDULES : scheduled_for
  CARE_RECORDS ||--o{ CARE_SCHEDULES : marks_done
  CARE_RECORDS ||--o{ CARE_RECORD_BATCHES : allocates
  PRODUCTION_BATCHES ||--o{ CARE_RECORD_BATCHES : allocated_in
  CARE_RECORDS ||--o{ STOCK_MOVEMENTS : posts
  CARE_RECORDS ||--o{ LABOR_ENTRIES : logs_labor
  PRODUCTION_BATCHES ||--o{ GERMINATION_COUNTS : counts
  PRODUCTION_BATCHES ||--o{ QUALITY_CHECKS : inspected_by
  QUALITY_CHECKS ||--o{ QUALITY_CHECK_LOSSES : details

  PRODUCTION_BATCHES ||--o{ NURSERY_STOCK : yields
  STOCK_LOCATIONS ||--o{ NURSERY_STOCK : holds
  PRODUCTION_BATCHES ||--o{ NURSERY_STOCK_MOVEMENTS : tracks
  STOCK_LOCATIONS ||--o{ NURSERY_STOCK_MOVEMENTS : locates
  NURSERY_STOCK_MOVEMENTS ||--o| NURSERY_STOCK_MOVEMENTS : reverses
  CUSTOMERS ||--o{ SALES_ORDERS : places
  SALES_ORDERS ||--o{ SALES_ITEMS : contains
  NURSERY_STOCK ||--o{ SALES_ITEMS : reserved_by
  SALES_ORDERS ||--o{ DELIVERIES : fulfilled_by
  DELIVERIES ||--o{ DELIVERY_ITEMS : contains
  SALES_ITEMS ||--o{ DELIVERY_ITEMS : delivered_as

  EMPLOYEES ||--o{ EMPLOYEE_PAY_TERMS : has_terms
  EMPLOYEES ||--o{ ATTENDANCE : logs
  EMPLOYEES ||--o{ PAYROLL_MONTHS : closes
  EMPLOYEES ||--o{ WAGE_PAYMENTS : receives
  WAGE_PAYMENTS ||--o| WAGE_PAYMENTS : reverses
  EMPLOYEES ||--o{ WAGE_CONTRACTS : signs
  PRODUCTION_RUNS ||--o{ WAGE_CONTRACTS : links_to
  PRODUCTION_BATCHES ||--o{ WAGE_CONTRACTS : links_to
  EMPLOYEES ||--o{ LABOR_ENTRIES : performs
  PRODUCTION_RUNS ||--o{ LABOR_ENTRIES : logs_labor
  BATCH_OPERATIONS ||--o{ LABOR_ENTRIES : logs_labor

  TENANTS ||--o{ EXPENSES : records
  EXPENSES ||--o| EXPENSES : reverses
  TENANTS ||--o{ OVERHEAD_MONTHS : tracks
  OVERHEAD_MONTHS ||--o{ OVERHEAD_ALLOCATION_LINES : allocates
  PRODUCTION_BATCHES ||--o{ OVERHEAD_ALLOCATION_LINES : receives
```

## Tables de la plateforme et du questionnaire

| Table | Champs principaux | Rôle |
|---|---|---|
| `tenants` (organizations) | id, name, slug, plan, locale | La pépinière (locataire) |
| `members` | user_id, tenant_id, role | Appartenance d’un utilisateur à une pépinière et son rôle |
| `roles` | tenant_id, name, permissions[] | Rôles modifiables par pépinière |
| `plans`, `subscriptions` | name, limits, status | Offres SaaS et abonnements |
| `questionnaire_templates` | version, status (draft/published), title_ar, title_fr | Modèles de questionnaire versionnés |
| `q_sections` | template_id, order, title_ar, title_fr | Sections du questionnaire |
| `q_questions` | section_id, key, type, label_ar, label_fr, help_ar/fr, options, unit, required, order, binding | Questions et leur liaison aux paramètres |
| `q_responses` | tenant_id, template_version, question_id, answer (jsonb), applied_to | Réponses de la pépinière et où elles ont été appliquées |
| `audit_logs` | user_id, action, entity_type, entity_id, before, after | Journal d’audit |
| `attachments` | entity_type, entity_id, file, kind | Photos et pièces jointes |

## Tables de paramétrage

**Catalogues** (détails dans [10-saas-settings](10-saas-settings.md)) :

| Table | Rôle |
|---|---|
| `sachet_types` | Tailles de sachets : dimensions, épaisseur, poids de remplissage, prix |
| `materials` | Définition des matières, catégorie, unité, stock minimum |
| `soil_recipes` + `recipe_items` | Recettes de mélange (versionnées, figées après validation) |
| `tree_species` | Essences (nom arabe/français, nom scientifique) |
| `seed_profiles` | Données semences par essence : graines/kg, taux de germination, graines par sachet |
| `treatment_protocols` | Doses validées des traitements et engrais |
| `wage_rules` | Règle de rémunération par tâche |
| `care_programs` + `care_program_steps` | Programmes d’arrosage, de fertilisation et de traitement |
| `quality_criteria` | Critères de disponibilité par essence |
| `stock_locations` | Magasins, tas, planches et serres |
| `price_lists` + `price_list_items` | Prix de vente par segment client et par essence |

> [!NOTE]
> Le catalogue des fournisseurs (`suppliers`) est géré directement dans le menu **Stock** sous la permission `stock.receive` et ne fait pas partie des catalogues d'administration de la configuration.

**Politiques :** `tenant_policies(key, value jsonb)` avec des valeurs par défaut typées dans le code.

## Tables opérationnelles

| Domaine | Table | Champs principaux |
|---|---|---|
| Achats | `suppliers` | Catalogue fournisseurs géré dans Stock (`writePermission: "stock.receive"`). id, tenant_id, name (unique insensible à la casse par locataire), phone, address, notes, active |
| | `tenant_counters` | tenant_id, key ("purchase", "batch", "run"), year, next_value (clé unique tenant_id, key, year). Compteur annuel incrémenté atomiquement sous verrou FOR UPDATE |
| | `purchases` | id, tenant_id, number (attribué à la création selon `numbering.purchase_format`, ex. ACH-2026-00001, unique par locataire), supplier_id (FK `suppliers`), ordered_at, supplier_invoice_ref (réf. facture externe ≤ 60 car.), transport_cost (bigint centimes DZD, défaut 0), status (draft → ordered → partially_received → received / cancelled), closed_short (booléen pour clôture anticipée sans reliquat), notes (≤ 500 car.), created_at, created_by |
| | `purchase_items` | id, tenant_id, purchase_id (FK `purchases` cascade), position (ordre d'affichage), material_id (FK `materials`), qty (quantité commandée numeric(14,3) en unité de base g/ml/unit, > 0), entry_unit (unité de saisie kg, t, l, etc.), unit_price (bigint centimes DZD par unité de saisie telle que saisie), unit_cost (numeric(18,6) micro-centimes DZD par unité de base dérivé), transport_cost_micro (numeric(18,6) micro-centimes DZD par unité de base, quote-part de transport allouée et figée à la commande), received_qty (numeric(14,3) en unité de base, cumul des réceptions) |
| | `purchase_receipts` | id, tenant_id, purchase_id (FK `purchases`), received_at (timestamp), notes, idempotency_key (texte unique par locataire), movement_group_id (uuid du groupe de mouvements dans `stock_movements`), reversed_at (timestamp d'annulation), reversal_group_id (uuid du groupe d'inversion), reversal_reason (motif textuel obligatoire ≤ 200 car.), created_at, created_by |
| | `purchase_receipt_lines` | id, tenant_id, receipt_id (FK `purchase_receipts` cascade), purchase_item_id (FK `purchase_items`), qty (numeric(14,3) en unité de base), location_id (FK `stock_locations`), lot_id (FK `material_lots`), movement_id (FK `stock_movements`) |
| Stock | `material_lots` | material_id, lot_code (unique par locataire et matière, insensible à la casse), is_auto (booléen masqué pour matières sans suivi), supplier_id (FK nullable vers `suppliers`, renseigné lors des réceptions d'achat), expiry_date (nullable, obligatoire si tracks_expiry), germination_pct (0–100 pour semences), unit_cost (coût unitaire de réception en centimes/unité base incluant le transport si configuré), received_at |
| | `stock_movements` | Journal append-only (permissions SELECT+INSERT pour app_user, trigger interdisant UPDATE/DELETE). group_id (uuid liant les écritures multi-lignes, transferts et divisions FIFO), type (opening, receipt, issue, transfer_out, transfer_in, adjustment, scrap, reversal, production_out, production_in), material_id, lot_id, location_id, qty (signée, ≠ 0, numeric(14,3)), unit_cost (figé au mouvement, numeric(18,6)), value (signée, bigint centimes), reason (damaged/expired/other pour rebut, texte obligatoire pour ajustement/annulation), ref_type (count, purchase_receipt, production_run, batch_operation, care_record), ref_id, reverses_id (unique : un mouvement est annulé au plus une fois), idempotency_key (unique par locataire), posted_at |
| | `stock_balances` | material_id, lot_id, location_id (clé unique par locataire), on_hand (numeric(14,3)). Maintenu exclusivement dans la transaction de mouvement avec verrou FOR UPDATE ; toujours égal à la somme des mouvements |
| | `material_valuation` | material_id (unique par locataire), total_qty (numeric(14,3) tous emplacements confondus), avg_unit_cost (numeric(18,6) centimes/unité base, coût unitaire moyen pondéré mis à jour à chaque entrée/sortie/annulation) |
| | `stock_counts` + lignes | `stock_counts` : label, location_id (nullable = tous emplacements), status (draft → posted / cancelled), started_at, posted_at, posting_group_id. `stock_count_lines` : count_id, material_id, lot_id, location_id (clé unique), system_qty (instantané au démarrage), counted_qty. La validation génère des mouvements d'ajustement pour les écarts (counted - system) |
| Production | `production_runs` | Campagnes en vrac de criblage et mélange (stock vers stock). id, tenant_id, number (format fixe RUN-{YYYY}-{#####}, clé run dans tenant_counters, unique par locataire), type (sieving, mixing), run_date, status (pending_approval, posted, cancelled), recipe_id (FK nullable soil_recipes, requis pour mixing), output_material_id (FK materials), output_location_id (FK stock_locations), output_qty (numeric(14,3)), waste_qty (numeric(14,3), défaut 0), output_lot_id (FK nullable material_lots), out_group_id (uuid groupe production_out), in_group_id (uuid groupe production_in), over_consumption (booléen, défaut false), approved_by, approved_at, cancelled_at, cancel_reason, notes, created_at, created_by |
| | `production_run_inputs` | Lignes de matières consommées par les campagnes. id, tenant_id, run_id (FK production_runs cascade), position (ordre d'affichage), material_id (FK materials), location_id (FK stock_locations), lot_id (FK nullable material_lots, null = allocation FIFO), qty (quantité réelle numeric(14,3)), expected_qty (quantité théorique calculée au prorata de la gâchée pour mixing), created_at, created_by |
| | `production_batches` | Lots de production de plants. id, tenant_id, number (format numbering.batch_format, défaut NUR-{YYYY}-{#####}, clé batch dans tenant_counters, unique par locataire), species_id (FK tree_species), sachet_type_id (FK sachet_types), recipe_id (FK nullable soil_recipes, indicatif), planned_sachets (integer > 0), location_id (FK nullable stock_locations, planche/serre), status (draft, planned, in_production, growing, cancelled), expected_ready_date (date), cancelled_at, cancel_reason, notes, created_at, created_by |
| | `batch_operations` | Opérations d'un lot (remplissage et semis). id, tenant_id, batch_id (FK production_batches cascade), type (filling, sowing), op_date, status (posted, cancelled), movement_group_id (uuid groupe production_out), reversal_group_id (uuid groupe d'inversion), cancel_reason, cancelled_at; remplissage: good_sachets, damaged_sachets, bag_material_id (FK materials), substrate_material_id (FK materials), substrate_qty (numeric(14,3)); semis: seed_lot_id (FK material_lots), sachets_sown, seeds_per_sachet, seeds_used, seed_qty (numeric(14,3)), resowing (booléen, défaut false); notes, created_at, created_by |
| Main-d’œuvre (Phase 3b) | `employees` | Répertoire des ouvriers. id, tenant_id, name (unique insensible à la casse par locataire, max 120 car.), phone (max 40 car.), notes (max 500 car.), active (booléen, défaut true), created_at, created_by |
| | `employee_pay_terms` | Historique des conditions de rémunération. id, tenant_id, employee_id (FK `employees`), pay_type (check : monthly, contract, piece), monthly_salary (bigint centimes DZD, obligatoire > 0 si monthly, null sinon), effective_from (date de prise d'effet, clé unique employee_id + effective_from), created_at, created_by |
| | `attendance` | Pointage quotidien des présences (ouvriers mensualisés). id, tenant_id, employee_id (FK `employees`), date, status (check : present, absent, half_absent), clé unique employee_id + date, created_at, created_by |
| | `payroll_months` | Clôture mensuelle des salaires. id, tenant_id, employee_id (FK `employees`), month (format ISO YYYY-MM), absent_half_days (entier, défaut 0), monthly_salary (bigint centimes DZD), gross (bigint centimes DZD), advances (bigint centimes DZD, défaut 0), net (bigint centimes DZD), status (check : closed, reopened), closed_by, closed_at, clé unique employee_id + month, created_at, created_by |
| | `wage_payments` | Journal financier des avances et paiements (append-only). id, tenant_id, employee_id (FK `employees`), pay_date (date), kind (check : advance, payment), amount (bigint centimes DZD, check > 0), method (check : cash, bank, other), target_type (check : month, contract, piece), target_ref (texte : mois YYYY-MM pour month, id de contrat pour contract, vide pour piece), note (max 200 car.), reverses_id (FK unique nullable vers `wage_payments`, corrections par inversion), created_at, created_by |
| | `wage_contracts` | Contrats de travail à la tâche (Phase 3b-2). id, tenant_id, employee_id (FK `employees`), description (texte 1..200 car.), agreed_amount (bigint centimes DZD, check > 0), start_date (date), deadline (date, check >= start_date), run_id (FK nullable `production_runs`), batch_id (FK nullable `production_batches`, check run_id is null or batch_id is null), status (check : open, completed, settled, cancelled; défaut open), completed_at (timestamp), settled_at (timestamp), cancelled_at (timestamp), cancel_reason (texte), notes (texte), index (tenant_id, employee_id), created_at, created_by |
| | `labor_entries` | Saisies de travail et main-d'œuvre au rendement (Phase 3b-2). id, tenant_id, employee_id (FK `employees`), work_date (date), task (check : sieving, mixing, filling, sowing, irrigation, treatment, weeding, sorting, misc), source_type (check : run, operation, manual, care), source_id (uuid), qty_produced (numeric(14,3)), qty_accepted (numeric(14,3), nullable), basis (check : per_ton, per_bag, per_hour, per_day, per_task, per_seedling), rate (bigint centimes DZD), pay_on (check : produced, accepted), daily_target (numeric(14,3)), min_daily (bigint centimes DZD), amount (bigint centimes DZD, défaut 0), bonus (bigint centimes DZD, défaut 0), paid (booléen, défaut true; false pour participation d'ouvriers non rémunérés au rendement), status (check : draft, approved, cancelled; défaut draft), approved_by, approved_at, cancel_reason, notes, index (tenant_id, employee_id, work_date), index (tenant_id, source_type, source_id), created_at, created_by |
| Entretien agronomique (Phase 4a) | `care_schedules` | id, tenant_id, batch_id (FK `production_batches`), program_id (FK `care_programs`), step_id (FK `care_program_steps`), type (check : irrigation, fertilization, treatment, weeding, root_pruning), due_date (date), status (check : due, done, skipped, postponed, cancelled; défaut due), postponed_to (date nullable), skip_reason (texte nullable), care_record_id (FK nullable `care_records`), resowing (booléen, défaut false), clé unique (tenant_id, batch_id, step_id, due_date), index (tenant_id, status, due_date), created_at, created_by |
| | `care_records` | id, tenant_id, record_date (date), type (check : irrigation, fertilization, treatment, weeding, root_pruning), water_litres (numeric(14,3) nullable, check ≥ 0), movement_group_id (uuid nullable groupe production_out dans `stock_movements`), status (check : posted, cancelled; défaut posted), cancel_reason (texte nullable), notes (texte nullable, max 500 car.), idempotency_key (texte unique par locataire), created_at, created_by |
| | `care_record_batches` | id, tenant_id, care_record_id (FK `care_records` cascade), batch_id (FK `production_batches`), sachets (integer, check sachets >= 0), share_micro (bigint micro-parts sur 1 000 000 n, check between 0 and 1000000, répartition au plus fort reste), clé unique (care_record_id, batch_id), index (tenant_id, batch_id) |
| Qualité et plants prêts (Phase 4b) | `germination_counts` | id, tenant_id, batch_id (FK `production_batches`), count_date (date), method (check : full, sample), sample_pct (integer 1..100 nullable), inspected (integer > 0), germinated (integer 0..inspected), estimated_germinated (integer ≥ 0), germination_rate (numeric(5,4) ou ratio germinated/inspected), status (check : draft, approved; défaut draft), approved_by, approved_at, cancel_reason (texte nullable renseigné lors de l'annulation), notes (texte nullable ≤ 500 car.), index (tenant_id, batch_id, count_date), created_at, created_by. Le dernier comptage approuvé constitue le chiffre officiel de germination du lot. |
| | `quality_checks` | id, tenant_id, batch_id (FK `production_batches`), check_date (date), method (check : full, sample), sample_pct (integer 1..100 nullable), inspected (integer > 0), healthy (integer ≥ 0), weak (integer ≥ 0), rejected (integer ≥ 0, check : healthy + weak + rejected = inspected), estimated_healthy (integer ≥ 0), criteria_snapshot (jsonb des critères de l'essence au moment du contrôle), criteria_checklist (jsonb des critères validés), status (check : draft, approved, cancelled; défaut draft), approved_by, approved_at, cancelled_at, cancel_reason (texte nullable), notes (texte nullable ≤ 500 car.), index (tenant_id, batch_id, check_date), created_at, created_by |
| | `quality_check_losses` | id, tenant_id, check_id (FK `quality_checks` cascade), cause (check : disease, drought, pests, damage, other), count (integer ≥ 0), check : sum(count) <= rejected sur le contrôle, index (tenant_id, check_id), created_at, created_by |
| | `nursery_stock` | Soldes des plants prêts en pépinière. id, tenant_id, batch_id (FK `production_batches`), location_id (FK `stock_locations`), on_hand (integer ≥ 0, stock physique disponible), reserved (integer ≥ 0, défaut 0, réservé aux ventes en phase 5), clé unique (tenant_id, batch_id, location_id), updated_at, created_at, created_by. Maintenu sous verrou atomique FOR UPDATE |
| | `nursery_stock_movements` | Journal append-only des mouvements de plants prêts (permissions SELECT+INSERT pour app_user, trigger interdisant UPDATE/DELETE). id, tenant_id, batch_id (FK `production_batches`), location_id (FK `stock_locations`), to_location_id (FK nullable `stock_locations` pour transferts, check to_location_id <> location_id), type (check : ready_in, transfer_out, transfer_in, loss, adjustment, reversal), qty (integer signé ≠ 0, check > 0 pour transferts et pertes), reason (cause de perte : disease, drought, pests, damage, closing, other ; motif texte obligatoire ≤ 500 car. pour ajustements), ref_type (check : quality_check, batch_close, manual), ref_id (uuid nullable), reverses_id (FK unique nullable vers `nursery_stock_movements`), idempotency_key (texte unique par locataire), posted_at, created_at, created_by |
| Coûts (Phase 5a) | `expenses` | Journal des charges d'exploitation (append-only, trigger interdisant UPDATE/DELETE). id, tenant_id, month (format ISO YYYY-MM, check `^[0-9]{4}-(0[1-9]|1[0-2])$`), category (check : water, energy, fuel, equipment, rent, permanent_staff, transport, other), amount (bigint centimes DZD, check > 0), label (texte 1..120 car.), notes (texte nullable ≤ 500 car.), source (check : manual, payroll; défaut manual), reason (texte nullable 1..200 car., check reverses_id is null or (reason is not null and length(reason) between 1 and 200)), reverses_id (FK unique nullable vers `expenses`), request_id (uuid unique nullable par locataire), created_at, created_by. Index (tenant_id, month), clé unique (reverses_id) si non nul, clé unique (tenant_id, request_id) si non nul |
| | `overhead_months` | Périodes mensuelles de frais généraux. id, tenant_id, month (format ISO YYYY-MM), status (check : open, allocated; défaut open), method (check nullable : per_sachet, per_batch_days), pool (bigint centimes DZD nullable, check status <> 'allocated' or (method is not null and pool is not null)), allocated_at, allocated_by, reopened_at, reopened_by, reopen_reason (texte nullable 1..200 car.), created_at, created_by. Clé unique (tenant_id, month). Verrouillé atomiquement `FOR UPDATE` lors de toute écriture de charge ou d'allocation |
| | `overhead_allocation_lines` | Lignes de répartition des frais généraux sur les lots. id, tenant_id, month_id (FK `overhead_months` cascade), batch_id (FK `production_batches`), weight (bigint, check > 0), share_micro (bigint, check between 0 and 1000000), amount (bigint centimes DZD, check ≥ 0, défaut 0). Clé unique (month_id, batch_id), index (tenant_id, batch_id) |
| Commerce (Phase 5) | `customers` | name, segment, phone, address |
| | `sales_orders` + `sales_items` | customer_id, status, batch_id, quantity, unit_price |
| | `deliveries` + `delivery_items` | sales_order_id, status, sales_item_id, quantity, unit_cost_snapshot (bigint centimes DZD, gelé lors de l'expédition `dispatched` ; l'instantané de coût unitaire se trouve sur les lignes de livraison `delivery_items` et non sur `sales_items` car une ligne peut être livrée en plusieurs expéditions successives à des coûts différents) |
| | `payments` | sales_order_id, amount, method, paid_at |

## Règles de sécurité

- **Contrôle d'accès strict au niveau du serveur :** l'ensemble des écritures sur les achats, le stock, la production, la main-d'œuvre, l'entretien agronomique et les charges/coûts est validé par les fonctions de domaine et les permissions du locataire (`stock.receive`, `stock.issue`, `stock.adjust`, `batch.create`, `batch.approve`, `wages.record`, `care.schedule`, `care.record`, `pricing.manage`).
- **Verrouillage pessimiste atomique :** chaque transition d'état ou modification (sur les achats, les campagnes, les lots de production, les réceptions, la clôture mensuelle des salaires, l'annulation de registres d'entretien ou l'allocation/réouverture des frais généraux via `overhead_months`) verrouille la ligne concernée via `SELECT ... FOR UPDATE` au début de la transaction, empêchant toute concurrence ou état incohérent.
- **Réversibilité par document source et immutabilité :** les mouvements de stock rattachés aux achats (`purchase_receipt`), à la production (`production_run`, `batch_operation`) ou aux registres d'entretien (`care_record`) sont protégés contre toute inversion directe dans le journal des stocks ; leur annulation doit obligatoirement émaner du document source d'origine. Les écritures financières de salaires (`wage_payments`) et de charges (`expenses`) sont strictement append-only (accès restreint à `SELECT` et `INSERT`) et ne sont jamais supprimées, toute correction s'opérant par contre-passation (`reverses_id`).
- **Confidentialité des montants financiers et des coûts :** les salaires contractuels, montants d'avances, de paiements, montants bruts/nets de clôture et soldes dus aux ouvriers sont conditionnés à la permission `wages.view`. La consultation des coûts de revient de lots, des charges mensuelles et des allocations de frais généraux exige `canViewCosts` (`stock.receive` ou `reports.view.finance`) ; sans ces clés, ces données sont strictement masquées et expurgées des réponses serveur (`PermissionDeniedError`).
- **Isolation des locataires :** garantie physiquement au niveau de PostgreSQL par les politiques de sécurité au niveau des lignes (RLS) sur chaque table avec `tenant_id`.
