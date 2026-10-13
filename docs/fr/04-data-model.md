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
- **Pas de suppression (append-only) :** les mouvements de stock et écritures financières validés ne sont ni modifiés ni supprimés ; la table `stock_movements` est strictement append-only (accès restreint à `INSERT` et `SELECT` pour `app_user`, doublé d'un déclencheur PostgreSQL rejetant `UPDATE` et `DELETE`). Toute correction passe par un mouvement d'inversion (`reversal`).
- **Numérotation :** la table `tenant_counters` génère les numéros de lots, de commandes d’achat, de vente et de livraison selon le format de chaque pépinière.

## Diagramme des relations

```mermaid
erDiagram
  TENANTS ||--o{ TENANT_POLICIES : configures
  TENANTS ||--o{ Q_RESPONSES : answers
  QUESTIONNAIRE_TEMPLATES ||--o{ Q_SECTIONS : contains
  Q_SECTIONS ||--o{ Q_QUESTIONS : contains
  Q_QUESTIONS ||--o{ Q_RESPONSES : answered_by

  SUPPLIERS ||--o{ PURCHASES : receives
  PURCHASES ||--o{ PURCHASE_ITEMS : contains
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
  SACHET_TYPES ||--o{ PRODUCTION_BATCHES : packs
  TREE_SPECIES ||--o{ PRODUCTION_BATCHES : grows
  SOIL_RECIPES ||--o{ PRODUCTION_BATCHES : feeds
  PRODUCTION_BATCHES ||--o{ PRODUCTION_BATCHES : splits_into

  PRODUCTION_BATCHES ||--o{ OPERATIONS : has
  OPERATIONS ||--o{ OPERATION_MATERIALS : consumes
  OPERATION_MATERIALS ||--|| STOCK_MOVEMENTS : posts
  OPERATIONS ||--o{ LABOR_ENTRIES : staffed_by
  EMPLOYEES ||--o{ LABOR_ENTRIES : performs
  WAGE_RULES ||--o{ LABOR_ENTRIES : priced_by
  PRODUCTION_BATCHES ||--o{ SOWING_RECORDS : sown_in
  MATERIAL_LOTS ||--o{ SOWING_RECORDS : seeds_from

  CARE_PROGRAMS ||--o{ CARE_SCHEDULES : generates
  PRODUCTION_BATCHES ||--o{ CARE_SCHEDULES : scheduled_for
  CARE_SCHEDULES ||--o{ CARE_RECORDS : executed_as
  PRODUCTION_BATCHES ||--o{ QUALITY_CHECKS : inspected_by

  PRODUCTION_BATCHES ||--o{ NURSERY_STOCK : yields
  STOCK_LOCATIONS ||--o{ NURSERY_STOCK : holds
  CUSTOMERS ||--o{ SALES_ORDERS : places
  SALES_ORDERS ||--o{ SALES_ITEMS : contains
  NURSERY_STOCK ||--o{ SALES_ITEMS : reserved_by
  SALES_ORDERS ||--o{ DELIVERIES : fulfilled_by
  DELIVERIES ||--o{ DELIVERY_ITEMS : contains
  SALES_ITEMS ||--o{ DELIVERY_ITEMS : delivered_as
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

**Politiques :** `tenant_policies(key, value jsonb)` avec des valeurs par défaut typées dans le code.

## Tables opérationnelles

| Domaine | Table | Champs principaux |
|---|---|---|
| Achats | `suppliers` | name, phone, address |
| | `purchases` | supplier_id, reference, status (draft → ordered → partially_received → received), date |
| | `purchase_items` | purchase_id, material_id, quantity, unit_cost, transport_cost |
| Stock | `material_lots` | material_id, lot_code (unique par locataire et matière, insensible à la casse), is_auto (booléen masqué pour matières sans suivi), supplier_id (nullable, clé étrangère en phase 2b), expiry_date (nullable, obligatoire si tracks_expiry), germination_pct (0–100 pour semences), unit_cost (coût unitaire de réception en centimes/unité base), received_at |
| | `stock_movements` | Journal append-only (permissions SELECT+INSERT pour app_user, trigger interdisant UPDATE/DELETE). group_id (uuid liant les écritures multi-lignes, transferts et divisions FIFO), type (opening, receipt, issue, transfer_out, transfer_in, adjustment, scrap, reversal), material_id, lot_id, location_id, qty (signée, ≠ 0, numeric(14,3)), unit_cost (figé au mouvement, numeric(18,6)), value (signée, bigint centimes), reason (damaged/expired/other pour rebut, texte obligatoire pour ajustement/annulation), ref_type, ref_id (count, purchase_receipt), reverses_id (unique : un mouvement est annulé au plus une fois), idempotency_key (unique par locataire), posted_at |
| | `stock_balances` | material_id, lot_id, location_id (clé unique par locataire), on_hand (numeric(14,3)). Maintenu exclusivement dans la transaction de mouvement avec verrou FOR UPDATE ; toujours égal à la somme des mouvements |
| | `material_valuation` | material_id (unique par locataire), total_qty (numeric(14,3) tous emplacements confondus), avg_unit_cost (numeric(18,6) centimes/unité base, coût unitaire moyen pondéré mis à jour à chaque entrée/sortie/annulation) |
| | `stock_counts` + lignes | `stock_counts` : label, location_id (nullable = tous emplacements), status (draft → posted / cancelled), started_at, posted_at, posting_group_id. `stock_count_lines` : count_id, material_id, lot_id, location_id (clé unique), system_qty (instantané au démarrage), counted_qty. La validation génère des mouvements d'ajustement pour les écarts (counted - system) |
| Production | `production_batches` | batch_code, species_id, sachet_type_id, recipe_version_id, planned_sachets, status, location_id, parent_batch_id, expected_ready_date |
| | `operations` | batch_id, type (sieving/mixing/filling/sowing/care/sorting), status, started_at, completed_at, data (jsonb) |
| | `operation_materials` | operation_id, stock_movement_id |
| | `sieving_runs` | operation_id, input_g, usable_g, waste_g |
| | `mix_runs` | operation_id, recipe_version_id, input_g, output_g, loss_g |
| | `sowing_records` | batch_id, seed_lot_id, sachets_sown, seeds_used, is_resowing |
| Main-d’œuvre | `employees` | name, phone, type (permanent/seasonal), is_active |
| | `labor_entries` | operation_id, employee_id ou team_id, qty_produced, qty_accepted, wage_rule_snapshot, amount_due, status |
| | `wage_payments`, `advances` | employee_id, amount, paid_at |
| Entretien et qualité | `care_schedules` | batch_id, program_step_id, due_at, status |
| | `care_records` | schedule_id, batch_id, performed_at, employee_id, notes |
| | `quality_checks` | batch_id, method (full/sample), inspected, germinated, healthy, weak, rejected, reasons, checked_by |
| Commerce | `customers` | name, segment, phone, address |
| | `nursery_stock` | batch_id, location_id, on_hand, reserved |
| | `sales_orders` + `sales_items` | customer_id, status, batch_id, quantity, unit_price, unit_cost_snapshot |
| | `deliveries` + `delivery_items` | sales_order_id, status, sales_item_id, quantity |
| | `payments` | sales_order_id, amount, method, paid_at |
| Transverse | `batch_status_history` | batch_id, from, to, by, at, note |

## Règles d’intégrité

- Chaque consommation référence un mouvement de stock, et à travers lui une opération et un lot.
- `unit_cost` est figé lors du mouvement de stock : une variation ultérieure des prix d’achat ne modifie pas le coût des anciens mouvements ou lots.
- Corrections du stock uniquement par contre-passation (mouvement inverse `reversal`) : aucune modification ni suppression directe n'est permise sur `stock_movements`.
- Un mouvement de stock est annulé au plus une fois (`reverses_id` est unique et non nul pour les annulations).
- Invariant fondamental de stock : pour chaque triplet (matière, lot, emplacement), le solde `stock_balances.on_hand` est rigoureusement égal à la somme algébrique des quantités des mouvements correspondants (`stock_movements.qty`), et `material_valuation.total_qty` égale la somme des soldes en stock.
- Les écritures concurrentes sont sérialisées par un verrouillage de lignes dans un ordre strict : d'abord `material_valuation` par `material_id`, puis `stock_balances` par `(material_id, lot_id, location_id)`.
- Les recettes validées sont figées ; toute modification crée une nouvelle version.
- Le semis est rattaché au lot de semences (`seed_lot_id`), pas seulement à l’essence.
- Les quantités livrées sont rattachées aux lignes de la commande d’origine et ne dépassent pas la quantité confirmée restante.
- La clé d’idempotence unique (`idempotency_key`) et le verrouillage des soldes empêchent toute double déduction ou double soumission.
- Aucun calcul entre unités de dimensions différentes (masse/volume/comptage) sans facteur de conversion validé.
