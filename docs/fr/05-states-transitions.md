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
  growing --> quality_review : premier contrôle qualité initié (care.record / quality.approve)
  quality_review --> ready : approbation avec plants sains > 0 (quality.approve)
  quality_review --> growing : approbation avec 0 plant sain (quality.approve)
  ready --> ready : contrôle qualité complémentaire (care.record / quality.approve)
  ready --> closed : solde stock prêt nul ou clôture forcée avec motif (batch.approve)
  closed --> [*]
  cancelled --> [*]
```

| État | Signification |
|---|---|
| `draft` brouillon | Paramètres du lot librement modifiables (essence, type de sachet, recette indicative, sachets prévus, emplacement, date cible). |
| `planned` planifié | Vérification de la disponibilité des matières exécutée (substrat, sachets, semences nécessaires vs stock disponible en pépinière ; les ruptures constituent des avertissements visuels non bloquants). Toujours modifiable. |
| `in_production` en production | Première opération réelle de remplissage validée. Les paramètres d'en-tête sont figés ; le lot reçoit des opérations de remplissage et de semis au fil des jours. |
| `growing` en croissance | Action « Terminer la production » déclenchée après enregistrement d'au moins une opération de semis. Le lot quitte la phase d'atelier pour entrer dans le suivi de pépinière (soins et entretien). |
| `quality_review` en contrôle qualité | Un contrôle qualité a été initié sur le lot. Les critères de l'essence sont évalués. Si le contrôle est approuvé avec au moins un plant sain (`healthy > 0`), le lot passe à `ready` ; si aucun plant sain n'est validé (`healthy = 0`), le lot ne retourne à `growing` que si aucun autre contrôle qualité en brouillon (`draft`) n'existe sur le lot (s'il reste d'autres brouillons, il demeure en `quality_review`). Sur un lot déjà à l'état `ready`, l'approbation d'un contrôle avec 0 plant sain le maintient à l'état `ready`. |
| `ready` prêt | Au moins un contrôle qualité a été approuvé avec des plants sains (`healthy > 0`), versés dans le stock de plants prêts (`nursery_stock`). Le lot peut recevoir d'autres contrôles qualité successifs (readiness progressive) tout en restant à l'état `ready` (un nouveau contrôle le maintient prêt). |
| `closed` clôturé | Le lot a épuisé la totalité de son stock de plants prêts (`Σ on_hand = 0` et aucune réservation en cours), ou a fait l'objet d'une clôture manuelle forcée (`batch.approve`) avec note de réconciliation apurant le reliquat en perte (`loss` pour cause `"closing"`). L'état `closed` est strictement terminal (aucune réouverture ni transition ultérieure). La clôture d'un lot annule automatiquement ses tâches d'entretien ouvertes (`due`, `postponed`) ainsi que tous ses contrôles qualité et comptages de germination encore en brouillon (`draft`). |
| `cancelled` annulé | Lot annulé avec motif obligatoire. L'annulation est strictement refusée tant qu'il subsiste du stock prêt (`Σ on_hand > 0`). Si le lot est `draft` ou `planned`, annulation simple. Si le lot est `in_production` ou `growing`, requiert `batch.approve` et contre-passe atomiquement toutes les opérations de remplissage et de semis enregistrées. L'annulation du lot annule automatiquement toutes ses tâches d'entretien en attente ainsi que tous ses contrôles qualité et comptages de germination en brouillon (`draft`). |

## Opérations de lot

```mermaid
stateDiagram-v2
  [*] --> posted : saisie et validation immédiate
  posted --> cancelled : annulation par contre-passation (batch.create)
  cancelled --> [*]
```

| État | Signification |
|---|---|
| `posted` validé | Opération de remplissage ou de semis immédiatement validée lors de la saisie, avec émission du groupe de mouvements de stock `production_out` (consommation des sachets et substrat, ou graines). Les opérations de remplissage et de semis initial sont autorisées uniquement sur les lots à l'état `draft`, `planned` ou `in_production`. Le ressemis est autorisé uniquement sur un lot à l'état `in_production` ou `growing`. |
| `cancelled` annulé | Opération contre-passée avec motif textuel obligatoire (`cancel_reason`). Génère un groupe de mouvements d'inversion (`reversal_group_id`) et réajuste immédiatement les compteurs du lot (`filledGood`, `filledDamaged`, `sown`, `resown`). L'annulation d'une opération est strictement refusée dès que le lot parent a atteint l'état `quality_review`, `ready`, `closed` ou `cancelled`. Refusé également si le stock est indisponible. |

## Clôture mensuelle et paiements des salaires

### 1. Cycle de vie du mois de paie (Payroll Month)

Chaque mois civil possède son propre cycle de paie pour les ouvriers mensualisés (`monthly`). Avant la clôture, le mois est implicitement ouvert : les pointages de présence quotidienne sont enregistrés et les avances peuvent être saisies en ciblant ce mois. La clôture fige les montants dans `payroll_months`.

```mermaid
stateDiagram-v2
  [*] --> open : Début du mois (pointage présences et saisie avances)
  open --> closed : Clôture du mois (wages.record)
  closed --> reopened : Réouverture avec motif (wages.record)
  reopened --> closed : Re-clôture après corrections (wages.record)
```

| État | Signification |
|---|---|
| `open` ouvert | État opérationnel normal avant clôture. La feuille de présence quotidienne est modifiable et des avances peuvent être enregistrées en ciblant ce mois. Aucun enregistrement dans `payroll_months` (ou statut `reopened`). |
| `closed` clôturé | Le mois est clôturé (`closeMonth`) avec calcul atomique : brut = salaire mensuel − absences (en demi-journées), avances = somme des avances ciblées non contre-passées, net = brut − avances. L'enregistrement `payroll_months` est créé ou mis à jour au statut `closed`. La feuille de présence et les avances du mois sont gelées (lecture seule). Les paiements du solde net sont autorisés. |
| `reopened` rouvert | Le mois a été déverrouillé (`reopenMonth`) par un utilisateur habilité avec saisie d'un motif obligatoire tracé en audit. Les présences et avances redeviennent modifiables pour rectification. Le mois doit être re-clôturé pour figer les nouveaux montants. |

### 2. Cycle des avances, paiements et contre-passations (Wage Payments)

Les écritures financières de salaires (`wage_payments`) sont strictement append-only et ne font l'objet d'aucune suppression directe :

```mermaid
stateDiagram-v2
  [*] --> active : Enregistrement avance ou paiement (wages.record)
  active --> reversed : Contre-passation avec motif (wages.record)
  reversed --> [*]
```

| État | Signification |
|---|---|
| `active` actif | Écriture financière créée et prise en compte dans les calculs : une avance diminue le net du mois ouvert lors de la clôture ; un paiement diminue le solde dû sur un mois clôturé. |
| `reversed` contre-passé | L'écriture a fait l'objet d'une contre-passation (`reversePayment`) créant une ligne d'inversion référençant `reverses_id` avec motif obligatoire. L'écriture d'origine n'est plus prise en compte dans les calculs de net ou de solde. Une écriture ne peut être contre-passée qu'une seule fois. |

## Contrats de travail à la tâche (Wage Contracts)

Les contrats à la tâche (`wage_contracts`) encadrent les travaux confiés aux ouvriers sous contrat (`contract`) :

```mermaid
stateDiagram-v2
  [*] --> open : Création du contrat (wages.record)
  open --> completed : Achèvement constaté des travaux (wages.record)
  completed --> settled : Règlement intégral du net dû (wages.record)
  open --> cancelled : Annulation sans paiement (wages.record)
  completed --> cancelled : Annulation sans paiement (wages.record)
  settled --> [*]
  cancelled --> [*]
```

| État | Signification |
|---|---|
| `open` ouvert | Contrat actif en cours d'exécution. Le montant convenu est modifiable (avec saisie obligatoire d'une note). Des avances ciblées sur le contrat peuvent être versées. Si la date limite est dépassée (`deadline < aujourd'hui`), le contrat affiche le badge dynamique `overdue` (en retard). |
| `completed` achevé | Les travaux sont terminés et constatés. Les avances ciblées restent permises. Les paiements de solde net sont désormais autorisés. Le contrat ne peut plus être modifié. |
| `settled` soldé | Le contrat est intégralement payé (`paiements = montant convenu − avances`). Cet état est atteint automatiquement dès que le reliquat restant dû est nul, ou immédiatement lors de l'achèvement si les avances couvrent déjà le montant convenu (`net ≤ 0`). |
| `cancelled` annulé | Contrat annulé avec motif obligatoire (`cancel_reason`). Possible depuis `open` ou `completed` uniquement tant qu'aucun paiement non contre-passé ne lui est rattaché (`errors.wages.contractHasPayments`). |

## Saisies de travail au rendement (Labor Entries)

Les saisies de travail (`labor_entries`) tracent les prestations des ouvriers au rendement (`piece`) ou la participation des autres ouvriers :

```mermaid
stateDiagram-v2
  [*] --> draft : Création sous politique avec approbation (needs_approval)
  [*] --> approved : Création sans approbation requise (politique inactive)
  draft --> approved : Approbation par le superviseur (wages.record)
  draft --> cancelled : Annulation avec motif (wages.record)
  approved --> cancelled : Annulation avec motif ou annulation de la source (wages.record / batch.create)
  cancelled --> [*]
```

| État | Signification |
|---|---|
| `draft` brouillon | Saisie enregistrée en attente de validation lorsque la politique `wages.require_supervisor_approval` est active. La saisie est modifiable. Elle n'est pas prise en compte dans le solde dû de l'ouvrier ni dans le calcul du complément au minimum journalier. |
| `approved` validé | Saisie approuvée par un responsable. Le montant calculé (avec prime éventuelle) est intégré au solde dû de l'ouvrier et pris en compte dans le calcul du complément au minimum journalier (`daily top-up`). |
| `cancelled` annulé | Saisie annulée avec motif textuel obligatoire (`cancel_reason`). Le montant est déduit du solde dû. L'annulation d'une campagne de production ou d'une opération de lot annule automatiquement toutes ses saisies associées dans la même transaction. |

## Tâches d'entretien (Care Schedules)

```mermaid
stateDiagram-v2
  [*] --> due : génération automatique (fin de production ou ressemis)
  due --> done : exécution via registre d'entretien (care.record)
  due --> postponed : report à une date ultérieure (care.schedule)
  due --> skipped : omission avec motif obligatoire (care.schedule)
  postponed --> done : exécution via registre d'entretien (care.record)
  postponed --> postponed : nouveau report d'échéance (care.schedule)
  postponed --> skipped : omission avec motif obligatoire (care.schedule)
  due --> cancelled : annulation ou clôture du lot parent (batch.approve)
  postponed --> cancelled : annulation ou clôture du lot parent (batch.approve)
  done --> due : annulation du registre d'entretien lié (care.record)
  done --> [*]
  skipped --> [*]
  cancelled --> [*]
```

| État | Signification |
|---|---|
| `due` due | Tâche d'entretien générée en attente d'exécution. Si sa date d'échéance est passée (`due_date < aujourd'hui` en Algérie), elle s'affiche comme en retard (`late`). |
| `done` exécutée | Tâche réalisée et clôturée lors de la validation d'un registre d'entretien (`care_records`). Consigne l'identifiant du registre (`care_record_id`). |
| `skipped` ignorée | Tâche omise par un responsable avec saisie obligatoire d'un motif (`skip_reason`, ex. sol déjà humide ou intempéries). |
| `postponed` reportée | Tâche décalée à une date ultérieure (`postponed_to`). La date d'échéance active `due_date` prend la valeur de report. Peut faire l'objet de reports successifs. |
| `cancelled` annulée | Tâche annulée automatiquement lors de l'annulation ou de la clôture du lot de production parent. |

## Registres d'entretien (Care Records)

```mermaid
stateDiagram-v2
  [*] --> posted : saisie et validation immédiate (care.record)
  posted --> cancelled : annulation avec motif obligatoire (care.record)
  cancelled --> [*]
```

| État | Signification |
|---|---|
| `posted` validé | Registre d'entretien validé couvrant 1 à 200 lots (autorisé sur les lots aux états `growing`, `quality_review` et `ready`), marquant les tâches associées à `done`, déduisant les matières consommées via `production_out` (`ref_type = 'care_record'`) et créant les écritures de main-d'œuvre (`labor_entries`). |
| `cancelled` annulé | Registre contre-passé avec motif obligatoire (`cancel_reason`). Inverse le groupe de mouvements de stock, annule les écritures de main-d'œuvre et réinitialise toutes les tâches liées de `done` à `due`. |

## Contrôles de germination et de qualité

### 1. Cycle de vie des comptages de germination (Germination Counts)

```mermaid
stateDiagram-v2
  [*] --> draft : saisie du comptage (care.record / quality.approve)
  draft --> approved : approbation par l'agronome (quality.approve)
  approved --> [*]
```

| État | Signification |
|---|---|
| `draft` brouillon | Comptage de germination saisi, modifiable (sachets inspectés et germés). Non pris en compte comme chiffre officiel du lot. |
| `approved` validé | Comptage approuvé par un agronome (`quality.approve`). L'approbation exige impérativement que le lot associé soit ouvert et dans l'un des états suivants : `growing`, `quality_review` ou `ready`. Le dernier comptage approuvé constitue le chiffre officiel de germination du lot (`estimated_germinated` et `germination_rate`). |

### 2. Cycle de vie des contrôles qualité (Quality Checks)

```mermaid
stateDiagram-v2
  [*] --> draft : création du contrôle (care.record / quality.approve)
  draft --> approved : approbation avec répartition en stock prêt (quality.approve)
  draft --> cancelled : annulation avec motif (quality.approve)
  approved --> [*]
  cancelled --> [*]
```

| État | Signification |
|---|---|
| `draft` brouillon | Contrôle qualité initié (fait passer le lot à `quality_review`). Critères de l'essence, décomptes (sains, faibles, rejetés) et causes de perte modifiables. |
| `approved` validé | Contrôle validé par l'agronome (`quality.approve`). L'approbation exige impérativement que le lot de production associé soit ouvert et à l'état `quality_review` ou `ready`. Si `healthy > 0`, les plants sains estimés sont versés dans `nursery_stock` (`ready_in`) selon la répartition d'emplacements saisie et le lot devient ou reste `ready`. Si `healthy = 0`, aucun mouvement de stock n'est généré : sur un lot en `quality_review`, il ne retourne à l'état `growing` que si aucun autre contrôle qualité en brouillon (`draft`) n'existe sur le lot (s'il reste d'autres brouillons, il demeure en `quality_review`) ; sur un lot déjà à l'état `ready`, le lot reste à l'état `ready`. |
| `cancelled` annulé | Contrôle rejeté ou abandonné avec motif textuel obligatoire. Si le lot était en `quality_review` et qu'aucun autre contrôle brouillon n'existe, il redevient `growing`. |

### 3. Mouvements de stock de pépinière et clôture

- Le stock de plants prêts (`nursery_stock`) enregistre des mouvements append-only : entrées de plants prêts (`ready_in`), transferts entre emplacements distincts (`transfer_out` / `transfer_in`), pertes déclarées avec motif (`loss`) et ajustements quantitatifs (`adjustment`).
- Un lot à l'état `ready` peut être clôturé automatiquement lorsque son stock physique disponible est épuisé (`Σ on_hand = 0` et aucune réservation active), ou manuellement par un responsable (`batch.approve`) avec une note explicative apurant le solde restant en perte (`loss` avec le motif `"closing"`).
- La clôture (`closeBatch`) d'un lot annule automatiquement ses tâches d'entretien ouvertes (`due`, `postponed`) ainsi que tous ses contrôles qualité et comptages de germination encore à l'état brouillon (`draft`). L'annulation (`cancelBatch`) d'un lot est strictement refusée tant qu'il subsiste du stock prêt en pépinière (`Σ on_hand > 0`). L'état `closed` est strictement terminal : aucune réouverture ni transition ultérieure n'est autorisée.

## Commande de vente

```mermaid
stateDiagram-v2
  [*] --> draft : Création devis / commande (sales.create)
  draft --> confirmed : Confirmation avec réservation stock (sales.create)
  draft --> cancelled : Annulation devis (sales.create)
  confirmed --> partially_delivered : Première expédition partielle (delivery.approve)
  confirmed --> delivered : Expédition intégrale (delivery.approve)
  confirmed --> cancelled : Annulation commande (sales.cancel)
  partially_delivered --> delivered : Reliquat expédié ou clôture au réel (delivery.approve / sales.cancel)
  delivered --> [*]
  cancelled --> [*]
```

- **Devis initial (`draft as quote`)** : à l'état `draft`, la commande fait office de devis chiffré, imprimable avec mentions légales et date de validité (`valid_until`). Les lignes d'articles et les remises sont librement modifiables. Aucun stock n'est réservé.
- **Confirmation et réservations** : le passage à `confirmed` valide la commande et applique les réservations de plants selon la politique `sales.reserve_on` (`confirmed` ou `delivery_draft`). La confirmation contrôle la disponibilité stricte : `disponible = stock physique - réservations existantes >= quantité commandée`.
- **Distinction des quantités** : le système gère pour chaque ligne quatre grandeurs distinctes : quantité commandée (`ordered_qty`), réservée (`reserved_qty`), livrée (`delivered_qty`) et restante (`remaining_qty = ordered_qty - delivered_qty`).
- **Livraisons partielles et clôture au réel (`close short`)** : la commande passe à `partially_delivered` dès l'expédition d'un premier bon de livraison partiel. Si le client renonce au solde ou en cas d'accord mutuel, un utilisateur habilité (`sales.cancel`) peut clôturer la commande au réel (« solde court ») : la commande passe à `delivered`, et les réservations associées au reliquat non livré sont immédiatement libérées.
- **Annulation** : autorisée depuis `draft` ou `confirmed` (`sales.cancel`) avec motif obligatoire, libérant intégralement les réservations de plants.

## Livraison

```mermaid
stateDiagram-v2
  [*] --> draft : Création du bon de livraison (sales.create)
  draft --> prepared : Préparation des plants en pépinière (sales.create)
  draft --> cancelled : Annulation avant expédition (sales.create)
  prepared --> dispatched : Sortie pépinière & gel du coût unitaire (delivery.approve)
  prepared --> cancelled : Annulation avant expédition (sales.create)
  dispatched --> delivered : Confirmation de réception client (sales.create)
  delivered --> [*]
  cancelled --> [*]
```

- **Préparation en pépinière** : à l'état `draft` et `prepared`, les lots, emplacements et contenants sont sélectionnés et vérifiés. Les quantités restent modifiables dans la limite du reste à livrer de la commande liée.
- **Expédition (`dispatched`)** : étape charnière irréversible. L'expédition requiert `delivery.approve` et exécute atomiquement :
  1. La déduction physique du stock de plants prêts (`nursery_stock`) par un mouvement `sale` (`quantity < 0`, `ref_type = 'delivery'`).
  2. La libération de la réservation correspondante dans `sales_reservations`.
  3. Le gel définitif du coût de revient unitaire dans `delivery_items.unit_cost_snapshot` via `getBatchUnitCost(batch_id)`. Un trigger de base de données `delivery_items_snapshot_frozen()` interdit toute modification ultérieure.
  4. La génération automatique de la facture correspondante (`FAC-YYYY-NNNNN`) à l'état `issued`.
  5. La mise à jour de l'état de la commande parente (`partially_delivered` ou `delivered`).
- **Réception client (`delivered`)** : atteste de la remise effective des plants au destinataire avec signature du bon de livraison ou émargement du transporteur.
- **Règle stricte d'annulation** : l'annulation d'un bon de livraison est strictement refusée dès que le statut `dispatched` est atteint. Les écarts constatés après expédition doivent obligatoirement être traités par un bon de retour client.

## Factures et encaissements

### 1. Cycle de vie des factures (`invoices`)

Chaque livraison expédiée donne lieu à l'émission d'une facture client unitaire. La facture est strictement append-only et son intégrité est garantie par le déclencheur `invoices_frozen()` :

```mermaid
stateDiagram-v2
  [*] --> issued : Génération automatique à l'expédition (delivery.approve)
  issued --> cancelled : Annulation avec motif obligatoire (reports.view.finance)
  cancelled --> [*]
```

- **Statuts financiers dérivés de paiement** : le cycle opérationnel de la facture (`issued` → `cancelled`) est complété par un statut de règlement calculé dynamiquement :
  - `unpaid` (impayée) : aucun encaissement imputé (`paid_cents = 0`).
  - `partially_paid` (partiellement payée) : `0 < paid_cents < total_cents`.
  - `paid` (soldée) : `paid_cents >= total_cents`.
  - `overdue` (en retard) : `paid_cents < total_cents` et `due_date < aujourd'hui`.
  - `cancelled` (annulée) : facture annulée, exclue du solde et des relances.
- **Annulation de facture** : réservée au rôle financier (`reports.view.finance`). Exige un motif obligatoire (1 à 200 caractères) consigné en audit, annule les imputations de paiement associées et réajuste le solde du compte client.

### 2. Cycle de vie des encaissements (`customer_payments`)

Les paiements clients sont strictement append-only. Aucune écriture financière ne peut être supprimée :

```mermaid
stateDiagram-v2
  [*] --> active : Enregistrement de l'encaissement (reports.view.finance)
  active --> reversed : Contre-passation avec motif obligatoire (reports.view.finance)
  reversed --> [*]
```

- **Imputation des paiements (`payment_allocations`)** : lors de l'enregistrement d'un encaissement, les montants sont affectés aux factures ouvertes du client (par défaut selon la méthode FIFO, de la facture la plus ancienne à la plus récente, ou par ventilation manuelle).
- **Contre-passation (`reversePayment`)** : en cas d'erreur de saisie ou d'impayé bancaire, l'écriture d'origine est contre-passée par la création d'une ligne symétrique référençant `reverses_id` avec motif explicite. Les imputations sur les factures sont atomiquement restituées.

## Retours clients

Les retours de plants livrés (`sales_returns`) permettent de tracer les réclamations et non-conformités constatées après expédition :

```mermaid
stateDiagram-v2
  [*] --> draft : Saisie du bon de retour (sales.create)
  draft --> received : Réception physique et routage des plants (sales.create / quality.approve)
  received --> [*]
```

- **Routage des plants retournés (`return_routing`)** :
  - `stock` (réintégration directe) : les plants sains et conformes sont réintégrés immédiatement dans le stock disponible de pépinière (`nursery_stock`, mouvement `return`, `quantity > 0`, `ref_type = 'sales_return'`). Strictement refusé si le lot de production d'origine est clôturé (`closed`).
  - `quality_review` (quarantaine agronomique) : les plants présentant un doute phytosanitaire sont placés en lot de quarantaine. Un agronome habilité (`quality.approve`) examine les plants et procède à la libération de quarantaine via un arbitrage : réintégration en plants sains (`transfer_out` / `transfer_in`) ou déclassement en perte (`loss` avec le motif préfixé `return:<cause>`).
  - `discard` (rebut immédiat) : plants détruits, desséchés ou invendables. Aucun mouvement de stock prêt n'est généré (les plants sont comptabilisés en perte de rebut). Le choix `discard` est obligatoire si le lot parent est clôturé.
- **Conséquence financière** : la validation du retour génère un avoir ou crédite le solde du compte client à hauteur de la valeur convenue.

## Coûts et frais généraux (Phase 5a)

### 1. Cycle de vie des mois de frais généraux (`overhead_months`)

Chaque mois civil possède un enregistrement de gestion des frais généraux par locataire. Le mois est initialement ouvert (`open`) pour l'enregistrement des charges. La répartition des frais fige les montants et verrouille le mois au statut `allocated`.

```mermaid
stateDiagram-v2
  [*] --> open : Début du mois (saisie des charges)
  open --> allocated : Répartition mensuelle (pricing.manage)
  allocated --> open : Réouverture avec motif (pricing.manage)
```

| État | Signification |
|---|---|
| `open` ouvert | État opérationnel normal. Les charges de ce mois peuvent être saisies ou contre-passées. Le pool net est recalculé dynamiquement. Aucune ligne d'allocation n'est active. |
| `allocated` alloué | La répartition mensuelle a été exécutée (`allocateOverhead`). La quote-part de chaque lot actif éligible est figée dans `overhead_allocation_lines`. Le mois est verrouillé : toute création ou contre-passation de charge sur ce mois est strictement bloquée (`errors.costs.monthAllocated`). |

### 2. Cycle de vie des charges et frais (`expenses`)

Le journal des charges d'exploitation (`expenses`) est strictement append-only :

```mermaid
stateDiagram-v2
  [*] --> active : Saisie de la charge ou import des salaires (pricing.manage)
  active --> reversed : Contre-passation avec motif obligatoire (pricing.manage)
  reversed --> [*]
```

| État | Signification |
|---|---|
| `active` actif | Charge créée et prise en compte dans le pool net du mois. |
| `reversed` contre-passé | La charge a fait l'objet d'une contre-passation (`reverseExpense`) créant une ligne d'inversion portant `reverses_id` avec motif obligatoire (1 à 200 caractères). Le montant n'est plus comptabilisé dans le pool net du mois. Une charge ne peut être contre-passée qu'une seule fois, et une inversion ne peut elle-même être contre-passée. |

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
| Lot | growing → quality_review | Lancement d'un contrôle qualité sur un lot en croissance | `care.record` ou `quality.approve` |
| Lot | quality_review → ready | Approbation d'un contrôle qualité avec plants sains estimés > 0 et répartition valide | `quality.approve` |
| Lot | quality_review → growing | Approbation d'un contrôle qualité avec 0 plant sain, uniquement si aucun autre contrôle brouillon n'existe sur le lot | `quality.approve` |
| Lot | ready → ready | Lancement ou approbation d'un contrôle qualité complémentaire sur un lot déjà prêt (le lot reste prêt) | `care.record` ou `quality.approve` |
| Lot | ready → closed | Stock physique épuisé (`Σ on_hand = 0` et réservations = 0) ou clôture forcée avec note apurant le reliquat en perte ; annule automatiquement les tâches d'entretien ouvertes ainsi que les contrôles et comptages brouillons ; état terminal | `batch.approve` |
| Lot | draft/planned → cancelled | Annulation d'un lot avant démarrage | `batch.create` |
| Lot | in_production/growing → cancelled | Motif obligatoire ; refusé s'il subsiste du stock prêt (`Σ on_hand > 0`) ; contre-passe atomiquement toutes les opérations de remplissage et de semis ; annule automatiquement les contrôles et comptages brouillons | `batch.approve` |
| Opération | création → posted | Remplissage et semis initial autorisés sur draft/planned/in_production (bons/abîmés > 0, stock disponible). Ressemis autorisé sur in_production/growing | `batch.create` |
| Opération | posted → cancelled | Motif obligatoire ; refusé si le lot parent est à l'état quality_review, ready, closed ou cancelled ; contre-passe le groupe de mouvements de stock ; recalcule les totaux du lot | `batch.create` |
| Comptage germination | création → draft | Saisie des sachets inspectés et germés sur un lot de production | `care.record` ou `quality.approve` |
| Comptage germination | draft → approved | Lot ouvert à l'état growing, quality_review ou ready ; fige le taux et le chiffre officiel de germination du lot | `quality.approve` |
| Contrôle qualité | création → draft | Saisie des effectifs sains, faibles, rejetés et causes de perte (passe le lot à `quality_review`) | `care.record` ou `quality.approve` |
| Contrôle qualité | draft → approved | Lot ouvert à l'état quality_review ou ready ; si sains > 0, répartition sur 1 à 10 emplacements et ready_in (lot devient ou reste ready) ; si 0 sain, retour à growing uniquement si aucun autre brouillon n'existe sur le lot (maintien en ready si le lot était déjà prêt) | `quality.approve` |
| Contrôle qualité | draft → cancelled | Motif textuel obligatoire ; rétablit le lot à `growing` si en quality_review et en l'absence d'autre contrôle brouillon | `quality.approve` |
| Stock de plants prêts | mouvement → posted | Transfert (emplacement distinct), perte (motif obligatoire) ou ajustement physique (quantité ≤ solde) | `batch.approve` |
| Mois de paie | open → closed | Fin de période ; calcul du brut depuis les présences, déduction des avances ciblées et gel dans `payroll_months` | `wages.record` |
| Mois de paie | closed → reopened | Motif textuel obligatoire consigné dans le journal d'audit ; déverrouille présences et avances pour rectification | `wages.record` |
| Mois de paie | reopened → closed | Recalcul complet de la paie après corrections et nouveau gel | `wages.record` |
| Avance / Paiement | création → active | Ouvrier actif ; montant DZD > 0 ; avance sur mois ouvert, paiement sur mois clôturé | `wages.record` |
| Avance / Paiement | active → reversed | Écriture non encore inversée ; motif obligatoire ; crée la ligne opposée liée à `reverses_id` | `wages.record` |
| Contrat | création → open | Ouvrier au statut contractuel (`pay_type = 'contract'`), montant convenu > 0, échéance ≥ début | `wages.record` |
| Contrat | open → completed | Travaux achevés et constatés ; fige le montant convenu et autorise les paiements de solde | `wages.record` |
| Contrat | completed → settled | Total des paiements = net exigible (automatique dès paiement complet ou achèvement si net ≤ 0) | `wages.record` |
| Contrat | open/completed → cancelled | Motif obligatoire ; refusé si des paiements non contre-passés existent sur le contrat | `wages.record` |
| Saisie travail | création → draft | Politique `wages.require_supervisor_approval` active ; tâche avec règle active pour ouvrier au rendement | `wages.record` (ou `batch.create` + `wages.record`) |
| Saisie travail | création → approved | Politique d'approbation inactive ; montant calculé selon la règle figée et intégré au solde | `wages.record` (ou `batch.create` + `wages.record`) |
| Saisie travail | draft → approved | Validation par le superviseur (`approveLaborEntries`) ; intègre le montant au solde dû | `wages.record` |
| Saisie travail | draft/approved → cancelled | Motif obligatoire ou annulation de la source de production ; déduit le montant du solde | `wages.record` ou `batch.create` |
| Tâche d'entretien | due / postponed → done | Registre d'entretien validé couvrant le lot et la tâche | `care.record` |
| Tâche d'entretien | due / postponed → postponed | Date de report valide (`postponed_to`) ; met à jour `due_date` | `care.schedule` |
| Tâche d'entretien | due / postponed → skipped | Motif textuel obligatoire (`skip_reason`) | `care.schedule` |
| Tâche d'entretien | due / postponed → cancelled | Annulation ou clôture du lot de production parent | `batch.approve` |
| Tâche d'entretien | done → due | Annulation du registre d'entretien lié ayant clôturé la tâche | `care.record` |
| Registre d'entretien | création → posted | 1 à 200 lots éligibles (`growing`, `quality_review`, `ready`), stock disponible, ouvriers valides, clé d'idempotence | `care.record` |
| Registre d'entretien | posted → cancelled | Motif textuel obligatoire ; contre-passe le stock, annule la main-d'œuvre et réouvre les tâches à `due` | `care.record` |
| Mois de frais généraux | open → allocated | Pool net > 0, au moins un lot actif éligible, politique `costing.overhead_allocation` active (`per_sachet` ou `per_batch_days`), mois non alloué ; verrouille le mois | `pricing.manage` et `canViewCosts` |
| Mois de frais généraux | allocated → open | Motif textuel obligatoire (1..200 car.) consigné en audit ; supprime les lignes d'allocation et déverrouille le mois | `pricing.manage` et `canViewCosts` |
| Charge d'exploitation | création → active | Mois YYYY-MM ≤ mois civil courant en Algérie, mois non alloué, catégorie valide, montant centimes > 0, libellé 1..120 car. | `pricing.manage` et `canViewCosts` |
| Charge d'exploitation | active → reversed | Mois non alloué, charge non encore contre-passée, charge non issue d'une contre-passation, motif obligatoire (1..200 car.) | `pricing.manage` et `canViewCosts` |
| Commande | création → draft | Client actif, date de commande valide, au moins une ligne d'article | `sales.create` |
| Commande | draft → confirmed | Quantité commandée ≤ stock disponible après réservations (`on_hand - reserved`) ; réserve le stock | `sales.create` |
| Commande | draft → cancelled | Annulation du devis avant confirmation | `sales.create` |
| Commande | confirmed → cancelled | Motif obligatoire ; libère l'intégralité des réservations de plants | `sales.cancel` |
| Commande | confirmed → partially_delivered | Premier bon de livraison expédié (`dispatched`) avec quantité livrée partielle | `delivery.approve` |
| Commande | confirmed / partially_delivered → delivered | Solde intégral expédié ou clôture au réel (`close short`) avec libération du reliquat réservé | `delivery.approve` ou `sales.cancel` |
| Livraison | création → draft | Commande confirmée, articles valides, quantité ≤ restant à livrer | `sales.create` |
| Livraison | draft → prepared | Sélection des emplacements et lots sources de pépinière | `sales.create` |
| Livraison | draft / prepared → cancelled | Annulation avant expédition ; déverrouille la préparation | `sales.create` |
| Livraison | prepared → dispatched | Sortie pépinière, déduction physique `nursery_stock` (`sale`), gel du coût unitaire snapshot, émission facture automatique | `delivery.approve` |
| Livraison | dispatched → delivered | Confirmation de réception par le client | `sales.create` |
| Facture | génération → issued | Émission automatique lors de l'expédition d'un bon de livraison (`dispatched`) ; ligne figée par trigger | `delivery.approve` |
| Facture | issued → cancelled | Motif textuel obligatoire (1..200 car.) consigné en audit ; réajuste le solde client et libère les imputations | `reports.view.finance` |
| Encaissement client | création → active | Client actif, montant centimes > 0, mode de règlement valide ; imputation FIFO ou manuelle sur factures ouvertes | `reports.view.finance` |
| Encaissement client | active → reversed | Encaissement non encore inversé, motif obligatoire (1..200 car.) ; contre-passe et restitue les imputations | `reports.view.finance` |
| Retour client | création → draft | Commande et livraison expédiée référencées, quantité retournée ≤ quantité livrée | `sales.create` |
| Retour client | draft → received | Définition du routage (`stock`, `quality_review`, `discard`) ; réintégration stock ou quarantaine | `sales.create` ou `quality.approve` |
| Retour quarantaine | quality_review → release | Examen agronomique ; arbitrage entre réintégration en stock sain et perte pour avarie | `quality.approve` |

