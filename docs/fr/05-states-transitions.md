---
title: États et transitions
lang: fr
---

# États et transitions

## Principes

- On n’utilise pas un seul champ de statut pour tout représenter : le lot a un statut général, chaque opération a son propre statut, et un historique des transitions est conservé (`batch_status_history`).
- La machine à états est définie dans `packages/domain/batch-machine` sous forme de fonctions pures, entièrement testées.
- Chaque transition est vérifiée côté serveur : condition (guard) + permission + écriture dans le journal d’audit.
- Les noms d’états sont en anglais dans le code ; l’interface les affiche traduits.

## Lot de production

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> planned
  draft --> cancelled
  planned --> in_production
  planned --> cancelled
  in_production --> growing
  in_production --> cancelled
  growing --> cancelled
  quality_review --> cancelled
  ready --> cancelled
  growing --> quality_review
  quality_review --> growing
  quality_review --> ready
  ready --> closed
  closed --> [*]
  cancelled --> [*]
```

| État | Signification |
|---|---|
| `draft` brouillon | Les données du plan sont modifiables |
| `planned` planifié | Quantités, recette et matières nécessaires validées |
| `in_production` en production | Première opération réelle démarrée (criblage, mélange, remplissage, semis) |
| `growing` en croissance | Semis terminé, le lot passe à l’entretien |
| `quality_review` contrôle qualité | Contrôle des plants en cours, acceptés et rejetés déterminés |
| `ready` prêt | Plants valides disponibles à la réservation et à la vente (pas forcément vendus) |
| `closed` clôturé | Lot terminé, quantités et coûts soldés |
| `cancelled` annulé | Annulé en conservant l’historique |

**Sous-lots :** une division crée des lots enfants portant `parent_batch_id`, et le coût cumulé est réparti au prorata du nombre de sachets.

## Opérations

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> in_progress
  pending --> cancelled
  in_progress --> completed
  in_progress --> blocked
  blocked --> in_progress
  in_progress --> cancelled
  completed --> [*]
  cancelled --> [*]
```

- S’applique au criblage, au mélange, au remplissage, au semis, à l’entretien et au tri.
- **Terminer une opération** enregistre les mouvements de stock et les saisies de travail dans une seule transaction.
- Impossible de terminer sans les données obligatoires, et le stock n’est jamais sorti deux fois si la demande est renvoyée (clé d’idempotence).
- L’annulation d’une opération terminée crée des mouvements inverses ; les mouvements d’origine ne sont pas supprimés.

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
| Lot | draft → planned | Essence, type de sachet, version de recette, quantité prévue renseignés ; disponibilité des matières vérifiée | `batch.approve` |
| Lot | planned → in_production | Démarrage de la première opération | `batch.create` |
| Lot | in_production → growing | Validation de l’opération de semis | `batch.approve` |
| Lot | growing → quality_review | Demande de contrôle | `quality.approve` |
| Lot | quality_review → growing | Besoin de suivre la croissance ou de recontrôler | `quality.approve` |
| Lot | quality_review → ready | Contrôle validé avec plants sains > 0 ; la quantité entre dans `nursery_stock` | `quality.approve` |
| Lot | ready → closed | Plus de stock restant, ou clôture manuelle avec note de régularisation | `batch.approve` |
| Lot | draft/planned → cancelled | Aucune | `batch.create` |
| Lot | in_production/growing/quality_review/ready → cancelled | Retour ou mise au rebut documentée des matières et plants restants, avec motif ; le coût cumulé est passé en perte | `batch.approve` + `stock.adjust` |
| Opération | in_progress → completed | Données obligatoires complètes ; soldes suffisants | Selon le type d’opération |
| Commande | draft → confirmed | Quantité ≤ disponible après réservations | `sales.create` |
| Livraison | prepared → dispatched | Quantité ≤ reste de la commande confirmée | `delivery.approve` |
