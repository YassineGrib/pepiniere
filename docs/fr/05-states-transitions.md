---
title: États et transitions
lang: fr
---

# États et transitions

## Principes

- Chaque entité possède son propre cycle de vie : les campagnes de production en vrac (`production_runs`), les lots de production (`production_batches`) et les opérations de lot (`batch_operations`) disposent de machines à états dédiées et découplées.
- Les machines à états sont définies dans `packages/domain/src/production/` sous forme de fonctions pures (`canBatchTransition`, règles de normalisation et de garde), entièrement testées avec des calculs réels.
- Chaque transition est verrouillée au niveau du serveur : verrouillage pessimiste de la ligne (`SELECT ... FOR UPDATE`), vérification de la condition (guard), contrôle strict des permissions du locataire (`batch.create` ou `batch.approve`), et journalisation dans le journal d'audit (`writeAudit`).
- Les noms d’états sont en anglais dans le code ; l’interface les affiche traduits dans la langue de l'utilisateur.

## Campagnes de production (Runs)

```mermaid
stateDiagram-v2
  [*] --> posted : création normale ou surconsommation autorisée (allow)
  [*] --> pending_approval : surconsommation (politique needs_approval)
  pending_approval --> posted : approbation (batch.approve)
  pending_approval --> cancelled : rejet avec motif (batch.approve)
  posted --> cancelled : annulation par contre-passation (batch.create)
  cancelled --> [*]
```

| État | Signification |
|---|---|
| `pending_approval` en attente | Campagne de mélange enregistrée sans mouvement de stock lorsqu'un ingrédient dépasse la recette sous la politique `needs_approval`. Requiert une décision managériale. |
| `posted` validé | Campagne enregistrée avec mouvements de stock appliqués : débit des intrants (`production_out`) et crédit du produit fini (`production_in`) dans un lot auto valorisé au coût de revient réel. |
| `cancelled` annulé | Campagne annulée avec motif textuel. Si elle était `pending_approval`, marquée annulée sans impacter le stock ; si elle était `posted`, les mouvements de stock sont contre-passés (l'entrée en premier, puis les sorties). L'annulation est refusée si le produit fini a déjà été consommé en aval. |

## Lot de production

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> planned : planification (vérification des disponibilités)
  draft --> in_production : premier remplissage direct
  draft --> cancelled : annulation (batch.create)
  planned --> in_production : premier remplissage (batch.create)
  planned --> cancelled : annulation (batch.create)
  in_production --> growing : fin de production après semis (batch.create)
  in_production --> cancelled : annulation avec contre-passation (batch.approve)
  growing --> cancelled : annulation avec contre-passation (batch.approve)
  cancelled --> [*]
```

> [!NOTE]
> En phase 3a, le cycle s'étend de `draft` jusqu'à `growing`. Les transitions ultérieures (`growing` → `quality_review` → `ready` → `closed`) seront introduites lors de la phase 4 avec les contrôles qualité et les programmes d'entretien.

| État | Signification |
|---|---|
| `draft` brouillon | Paramètres du lot librement modifiables (essence, type de sachet, recette indicative, sachets prévus, emplacement, date cible). |
| `planned` planifié | Vérification de la disponibilité des matières exécutée (substrat, sachets, semences nécessaires vs stock disponible en pépinière ; les ruptures constituent des avertissements visuels non bloquants). Toujours modifiable. |
| `in_production` en production | Première opération réelle de remplissage validée. Les paramètres d'en-tête sont figés ; le lot reçoit des opérations de remplissage et de semis au fil des jours. |
| `growing` en croissance | Action « Terminer la production » déclenchée après enregistrement d'au moins une opération de semis. Le lot quitte la phase d'atelier pour entrer dans le suivi de pépinière. |
| `cancelled` annulé | Lot annulé avec motif obligatoire. Si le lot est `draft` ou `planned`, annulation simple. Si le lot est `in_production` ou `growing`, requiert `batch.approve` et contre-passe atomiquement toutes les opérations de remplissage et de semis enregistrées. |

## Opérations de lot

```mermaid
stateDiagram-v2
  [*] --> posted : saisie et validation immédiate
  posted --> cancelled : annulation par contre-passation (batch.create)
  cancelled --> [*]
```

| État | Signification |
|---|---|
| `posted` validé | Opération de remplissage ou de semis immédiatement validée lors de la saisie, avec émission du groupe de mouvements de stock `production_out` (consommation des sachets et substrat, ou graines). |
| `cancelled` annulé | Opération contre-passée avec motif textuel obligatoire (`cancel_reason`). Génère un groupe de mouvements d'inversion (`reversal_group_id`) et réajuste immédiatement les compteurs du lot (`filledGood`, `filledDamaged`, `sown`, `resown`). Refusé si le stock est indisponible. |

## Commande de vente

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> confirmed
  draft --> cancelled
  confirmed --> partially_delivered
  confirmed --> delivered
  confirmed --> cancelled
  partially_delivered --> delivered
  delivered --> [*]
  cancelled --> [*]
```

- À la confirmation, les quantités sont réservées selon la politique `sales.reserve_on`.
- Il faut distinguer : quantité commandée, réservée, réellement livrée et restante.
- Une commande ne devient pas « livrée » si seule une partie a été livrée.

## Livraison

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> prepared
  draft --> cancelled
  prepared --> dispatched
  prepared --> cancelled
  dispatched --> delivered
  delivered --> [*]
  cancelled --> [*]
```

- L’annulation n’est possible qu’avant l’expédition (`dispatched`).
- À `dispatched`, la quantité est déduite de `nursery_stock` et la réservation correspondante est libérée.

## Tableau des transitions, conditions et permissions

| Entité | Transition | Condition | Permission |
|---|---|---|---|
| Campagne | création → posted | Matières valides, sortie distincte des entrées, sortie utile ≤ total intrants, recette approuvée, pas de dépassement ou surconsommation sous politique `allow` | `batch.create` |
| Campagne | création → pending_approval | Dépassement d'ingrédient sous la politique `needs_approval` ; aucun mouvement de stock généré | `batch.create` |
| Campagne | pending_approval → posted | Approbation du dépassement ; applique les débits de stock et l'entrée valorisée au stock courant | `batch.approve` |
| Campagne | pending_approval → cancelled | Rejet du dépassement avec motif textuel ; aucun mouvement de stock à contre-passer | `batch.approve` |
| Campagne | posted → cancelled | Motif textuel obligatoire ; produit fini en sortie non consommé en aval ; inverse l'entrée puis les sorties | `batch.create` |
| Lot | draft → planned | Contrôle informatif de disponibilité des ressources (substrat, sachets, semences) | `batch.create` |
| Lot | draft/planned → in_production | Premier remplissage validé avec au moins un sachet bon ou abîmé > 0 | `batch.create` |
| Lot | in_production → growing | Action « Terminer la production » ; exige au moins une opération de semis validée sur le lot | `batch.create` |
| Lot | draft/planned → cancelled | Annulation d'un lot avant démarrage | `batch.create` |
| Lot | in_production/growing → cancelled | Motif obligatoire ; contre-passe atomiquement toutes les opérations de remplissage et de semis | `batch.approve` |
| Opération | création → posted | Remplissage : bons ou abîmés > 0, stock disponible. Semis : sachets semés ≤ remplis disponibles (exempté si ressemis), lot de graines valide | `batch.create` |
| Opération | posted → cancelled | Motif obligatoire ; contre-passe le groupe de mouvements de stock ; recalcule les totaux du lot | `batch.create` |
| Commande | draft → confirmed | Quantité ≤ disponible après réservations | `sales.create` |
| Livraison | prepared → dispatched | Quantité ≤ reste de la commande confirmée | `delivery.approve` |
