---
title: Paramètres SaaS
lang: fr
---

# Paramètres SaaS

## Les trois couches

Exigence principale : **tout ce que demande le questionnaire est modifiable dans les Paramètres**, et aucune valeur propre à une pépinière ne figure dans le code. Pour cela, les paramètres sont organisés en trois couches :

| Couche | Forme | Qui la modifie | Usage |
|---|---|---|---|
| 1. Catalogues | Tables typées par pépinière | La pépinière (`settings.manage`) | Pilotent directement la production et les coûts |
| 2. Politiques | `tenant_policies(key, value)` avec valeurs par défaut | La pépinière (`settings.manage`) | Règles métier et « questions philosophiques » |
| 3. Moteur de questionnaire | Modèles versionnés avec sections, questions et liaisons | Le propriétaire de la plateforme | Questionnaire de démarrage, qui remplit les couches 1 et 2 |

## Catalogues

| Catalogue | Champs principaux | Section du questionnaire |
|---|---|---|
| `sachet_types` | code, name, length_cm, width_cm, thickness_micron, fill_weight_g, empty_weight_g, drain_holes, reusable, unit_price, default_species, active | 2 |
| `materials` | name, category (soil, sand, fertilizer, amendment, insecticide, fungicide, herbicide, bag, consumable, other), base_unit, min_stock, tracks_lots, tracks_expiry | 3, 5 |
| `soil_recipes` + `recipe_items` | name, version, status (draft/approved/archived), batch_size_kg, items (matière, kg ou %), expected_loss_pct, fertilizer_stage (during/after), species | 3 |
| `tree_species` | name (arabe/français), scientific_name, category, default_sachet_type, default_recipe | 1, 4 |
| `seed_profiles` | species, seeds_per_kg, expected_germination_pct, seeds_per_sachet, pretreatment (none/soak/scarify/stratify), pretreatment_cost, germination_days, thinning_rule (keep_one/keep_all) | 4 |
| `treatment_protocols` | material, dose, dilution, allowed_species, growth_stage, approved_by | 5 |
| `wage_rules` | task, basis (per_ton, per_bag, per_hour, per_day, per_task, per_seedling), rate, pay_on (produced/accepted), daily_target, bonus_rule, min_daily | 6 |
| `care_programs` + `care_program_steps` | species/stage, type (irrigation, fertilization, treatment, weeding, root_pruning), recurrence, method (manual/sprinkler/drip) | 7 |
| `quality_criteria` | species, min_age_days, min_height_cm, min_stem_mm, root_criteria, hardening_days | 8 |
| `stock_locations` | name, type (warehouse, raw_soil_pile, sieved_soil_pile, seed_store, chemical_store, bed, zone, greenhouse, quarantine) | 11 |
| `price_lists` + `price_list_items` | segment (individual, contractor, administration…), species, sachet_type/age, unit_price | 12 |

> [!NOTE]
> Le catalogue des fournisseurs (`suppliers`) est géré directement dans le menu opérationnel **Stock** (Stock → Fournisseurs) sous la permission `stock.receive`, et non dans les Paramètres SaaS. Cela sépare les tiers d'approvisionnement des paramètres de configuration structurelle de la pépinière.

Chaque catalogue est géré avec le même modèle que le template : tableau + barre d’outils + formulaire Sheet + boîte de suppression. La suppression réelle est interdite pour un élément utilisé dans des mouvements ou des lots ; il est désactivé à la place (`active = false`).

## Politiques

| Clé | Valeurs possibles (la première est la valeur par défaut) | Signification |
|---|---|---|
| `costing.valuation` | `weighted_average` \| `fifo` | Méthode de valorisation du stock |
| `costing.include_transport_in_material` | `true` \| `false` | Intégrer le transport au coût de la matière |
| `costing.overhead_allocation` | `per_sachet` \| `per_batch_days` \| `none` | Répartition des frais généraux |
| `stock.allow_negative` | `false` \| `with_permission` | Autoriser un stock négatif |
| `production.over_consumption` | `needs_approval` \| `allow` \| `block` | Dépassement de la recette |
| `production.base_unit_of_output` | `healthy_seedling` \| `sown_sachet` \| `ready_seedling` | Unité de référence de la production |
| `wages.pay_period` | `weekly` \| `daily` \| `monthly` | Périodicité des salaires |
| `wages.require_supervisor_approval` | `true` \| `false` | Validation du superviseur avant calcul du salaire |
| `wages.daily_rate_divisor` | `fixed_30` \| `calendar_days` | Diviseur de calcul du taux journalier pour les salaires mensuels (30 jours fixes par défaut, ou jours calendaires réels du mois) |
| `quality.count_method` | `full` \| `sample` (+ taux d’échantillon) | Méthode de comptage germination/qualité |
| `sales.reserve_on` | `confirmation` \| `manual` | Moment de la réservation des plants prêts (à la confirmation de commande ou manuellement) |
| `sales.returns_go_to` | `quality_review` \| `stock` | Circuit d'affectation des plants retournés (quarantaine de contrôle qualité ou retour direct au stock) |
| `numbering.batch_format` | `NUR-{YYYY}-{#####}` | Format du numéro de lot de production |
| `numbering.purchase_format` | `ACH-{YYYY}-{#####}` | Format du numéro de bon de commande d'achat |
| `numbering.order_format` | `CMD-{YYYY}-{#####}` | Format du numéro de commande de vente (ex. `CMD-2026-00001` ou `VTE-{YYYY}-{###}`) |
| `numbering.delivery_format` | `BL-{YYYY}-{#####}` | Format du numéro de bon de livraison (ex. `BL-2026-00001` ou `EXP-{YYYY}-{###}`) |
| `numbering.invoice_format` | `FAC-{YYYY}-{#####}` | Format du numéro de facture de vente (ex. `FAC-2026-00001` ou `FC-{YYYY}-{###}`) |
| `sales.tva_rate_bp` | `0` (points de base, 0 = 0 % exonéré) | Taux standard de TVA appliqué aux factures de vente (0 à 10 000 bp ; ex. `900` pour 9 %, `1900` pour 19 %) |
| `sales.stamp_duty` | `{ enabled: false, rateBp: 100, minCentimes: 500, maxCentimes: 1_000_000 }` | Paramètres du droit de timbre fiscal algérien sur les règlements en espèces (actif/inactif, taux en points de base = 1 %, plancher 5,00 DA, plafond 10 000,00 DA) |
| `sales.invoice_header` | `""` (chaîne vide jusqu'à 500 caractères) | Mentions légales obligatoires imprimées en en-tête des factures de vente (NIF, NIS, RC, article d'imposition, coordonnées bancaires) |
| `locale.default_language` | `ar` \| `fr` | Langue par défaut de la pépinière |
| `display.weight_unit` | `ton` \| `kg` | Unité d’affichage des grands poids |

Les valeurs par défaut sont définies dans le code avec des types stricts ; une ligne de `tenant_policies` n’est créée que lorsque la valeur change.

## Moteur de questionnaire

**Structure :** `questionnaire_templates` → `q_sections` → `q_questions`.

**Types de questions :** `text`, `number` (avec unité), `choice`, `multi_choice`, `boolean`, `table` (répétiteur : une ligne par élément, ex. fiche sachet), `file` (photos, carnets).

**Champs d’une question :** `key`, `type`, `label_ar`, `label_fr`, `help_ar`, `help_fr`, `options`, `unit`, `required`, `order`, `binding`.

**La liaison (`binding`)** indique où va la réponse :

```json
{ "target": "policy", "key": "costing.valuation" }
{ "target": "catalog", "catalog": "sachet_types", "mode": "rows", "fieldMap": { "length": "length_cm", "width": "width_cm" } }
{ "target": "tenant", "field": "name" }
```

Une question sans liaison est conservée comme **note**, visible dans Paramètres → Questionnaire.

Dans le document [11-questionnaire](11-questionnaire.md), chaque question porte une étiquette de liaison abrégée : `→ catalog:<table>.<champ>`, `→ catalog:<table>` (ligne complète via `fieldMap`), `→ policy:<clé>`, `→ tenant:<champ>` ou `→ note`.

**Versions :** la publication crée une version figée. Chaque pépinière conserve la version à laquelle elle a répondu, et la plateforme peut l’inviter à répondre uniquement aux nouvelles questions (AC-17).

## Parcours de démarrage et d’application

```mermaid
flowchart TD
  A[Inscription d’une nouvelle pépinière] --> B[Assistant questionnaire : sections + progression + reprise]
  B --> C[q_responses]
  D{Appliquer}
  C --> D
  D -->|questions liées| E[upsert des catalogues et politiques en une transaction]
  D -->|questions non liées| F[Notes]
  E --> G[Application prête avec les paramètres de la pépinière]
  G --> H[Les paramètres font foi ensuite]
  H -->|nouvelle réponse| I[Aperçu des différences puis réapplication]
  I --> E
```

- La fonction `domain/questionnaire.apply()` transforme les réponses en opérations upsert et enregistre `applied_to` pour chaque réponse.
- Après le démarrage, **les paramètres sont la source de vérité** ; modifier un paramètre ne change pas la réponse d’origine (conservée dans l’historique).
- Répondre à nouveau affiche les différences avec les paramètres actuels avant application.

## Interface des paramètres

| Groupe | Sections | Couche |
|---|---|---|
| Compte | Profil, sécurité, apparence, langue | Utilisateur |
| Pépinière | Général, membres et rôles, facturation | Locataire |
| Production | Sachets, matières, recettes, essences et semences, traitements, programmes d’entretien, critères qualité | Catalogues |
| Main-d’œuvre | Règles de rémunération | Catalogues |
| Commerce | Listes de prix, emplacements | Catalogues |
| Règles | Politiques, unités, numérotation (formats des lots, achats, commandes, livraisons, factures) | Politiques |
| Questionnaire | Réponses, notes, réapplication | Moteur de questionnaire |

## Administrateur de la plateforme

Les adresses e-mail des administrateurs de la plateforme sont définies dans la variable d'environnement `PLATFORM_ADMIN_EMAILS` (séparées par des virgules). En production, l'adresse e-mail du compte doit être vérifiée (`email_verified = true`). En attendant que la vérification des e-mails soit automatisée, validez manuellement le compte administrateur en exécutant la commande SQL :

```sql
UPDATE "user" SET email_verified = true WHERE email = '<admin email>';
```
