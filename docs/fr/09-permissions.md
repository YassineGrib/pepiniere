---
title: Permissions
lang: fr
---

# Permissions

## Rôles

Les rôles sont **modifiables pour chaque pépinière** (Paramètres → Pépinière → Membres et rôles). Le tableau suivant est la configuration par défaut à la création d’une pépinière. Un même utilisateur peut cumuler plusieurs rôles dans une petite pépinière ; toutes les opérations sensibles sont tracées dans le journal d’audit.

| Rôle (identifiant) | Responsabilité |
|---|---|
| Propriétaire / Administrateur (`owner`) | Utilisateurs, paramètres, permissions et facturation |
| Responsable production (`production_manager`) | Création et planification des lots, enregistrement des remplissages et semis, campagnes de criblage et mélange |
| Responsable stock (`stock_manager`) | Réceptions, sorties, inventaires, achats et fournisseurs |
| Superviseur des ouvriers (`labor_supervisor`) | Saisie des tâches, quantités et salaires (Phase 3b) |
| Agronome (`agronomist`) | Planification de l’entretien, saisie de la germination et de la qualité (Phase 4) |
| Comptable (`accountant`) | Revue des coûts, paiements et rapports financiers |
| Ventes (`sales`) | Clients, commandes et livraisons (Phase 5) |
| Lecteur (`viewer`) | Consultation des indicateurs et rapports uniquement |

**Le propriétaire de la plateforme (super-admin)** n’est pas un rôle dans la pépinière ; c’est un indicateur sur l’utilisateur qui donne accès uniquement à la console de la plateforme.

## Clés de permission

| Clé | Signification |
|---|---|
| `members.manage` | Inviter des membres et gérer les rôles |
| `settings.manage` | Modifier catalogues, politiques et questionnaire |
| `batch.create` | Créer et planifier des lots, enregistrer remplissages et semis, créer des campagnes de criblage et mélange, terminer la production, annuler un lot non démarré ou une opération |
| `batch.approve` | Approuver ou rejeter une surconsommation en attente (`pending_approval`), annuler un lot démarré (`in_production` ou `growing`), gérer les mouvements de stock de pépinière (`transfer`, `loss`, `adjustment`, `reverse`), et clôturer un lot (`closeBatch`, normale ou forcée) |
| `stock.issue` | Saisir la consommation/sortie manuelle de matières dans le journal des stocks |
| `stock.receive` | Gérer le catalogue des fournisseurs, effectuer les actions d'achats, et consulter les coûts et valeurs financières |
| `stock.adjust` | Ajustements d’inventaire et mouvements exceptionnels |
| `stock.negative` | Autoriser le passage d’un solde de stock sous zéro (lorsque la politique `stock.allow_negative = with_permission`) |
| `wages.view` | Consulter les salaires, montants d'avances et de paiements, montants convenus des contrats, tarifs et gains au rendement, bruts/nets de clôture, compléments journaliers et soldes dus aux ouvriers |
| `wages.record` | Gérer les ouvriers et conditions de paie, saisir la présence quotidienne, clôturer/rouvrir les mois, gérer les contrats à la tâche (création, achèvement, paiement), enregistrer et approuver les saisies de travail au rendement, et consigner avances, paiements et contre-passations |
| `care.schedule` | Consulter les plannings d'entretien, reporter ou ignorer une tâche, et gérer les programmes d'entretien |
| `care.record` | Enregistrer une intervention d'entretien agronomique (avec matières et main-d'œuvre), annuler un registre d'entretien, et saisir un comptage de germination ou un contrôle qualité en brouillon (`draft`) |
| `quality.approve` | Saisir (`draft`), approuver et annuler les contrôles qualité, approuver et annuler les comptages de germination, et ventiler les plants sains en stock prêt de pépinière |
| `pricing.manage` | Gérer prix et coûts |
| `sales.create` | Créer et confirmer les commandes (Phase 5) |
| `delivery.approve` | Valider les livraisons (Phase 5) |
| `reports.view.production` / `.stock` / `.agronomy` / `.finance` / `.sales` | Consulter le groupe de rapports concerné |

## Matrice des permissions par défaut

| Fonction | Admin | Production | Stock | Ouvriers | Agronome | Comptable | Ventes | Lecteur |
|---|---|---|---|---|---|---|---|---|
| Gestion des utilisateurs et permissions | Oui | Non | Non | Non | Non | Non | Non | Non |
| Création et planification des lots | Oui | Oui | Non | Non | Partiel (création) | Lecture | Non | Lecture |
| Approbation surconsommation et annulation de lots démarrés | Oui | Oui | Non | Non | Non | Non | Non | Non |
| Campagnes de criblage et mélange | Oui | Oui | Non | Non | Non | Lecture | Non | Lecture |
| Remplissage et semis de lots | Oui | Oui | Non | Non | Non | Lecture | Non | Non |
| Saisie de la consommation de matières (stock direct) | Oui | Oui | Oui | Non | Traitements assignés | Lecture | Non | Non |
| Validation des mouvements de stock | Oui | Sur délégation | Oui | Non | Non | Lecture | Non | Non |
| Achats, fournisseurs et réceptions | Oui | Non | Oui | Non | Non | Lecture | Non | Non |
| Dépassement en stock négatif (exceptionnel) | Oui | Non | Non | Non | Non | Non | Non | Non |
| Saisie ouvriers, présences et salaires (wages.record) | Oui | Non | Non | Oui | Non | Oui | Non | Non |
| Consultation des montants et salaires (wages.view) | Oui | Non | Non | Sur délégation | Non | Oui | Non | Non |
| Plannings et report d'entretien (care.schedule) | Oui | Oui | Non | Non | Oui | Lecture | Non | Lecture |
| Enregistrement et annulation des soins (care.record) | Oui | Oui | Non | Saisie | Oui | Lecture | Non | Lecture |
| Contrôles qualité et germination (quality.approve) | Oui | Oui | Non | Non | Oui | Lecture | Non | Lecture |
| Mouvements de stock prêt et clôture de lot (batch.approve) | Oui | Oui | Non | Non | Non | Lecture | Non | Lecture |
| Gestion des prix et coûts | Oui | Non | Lecture | Non | Non | Oui | Sur délégation | Non |
| Création des commandes (Phase 5) | Oui | Lecture | Non | Non | Non | Lecture | Oui | Lecture |
| Validation des livraisons (Phase 5) | Oui | Non | Sur délégation | Non | Non | Lecture | Oui | Non |
| Rapports | Tous | Production | Stock | Production | Agronomiques | Financiers | Ventes | Tous (lecture) |
| Paramètres | Oui | Production uniquement | Matières et emplacements | Non | Entretien et qualité | Politiques financières | Listes de prix | Non |

« Sur délégation » signifie que l’administrateur accorde la clé à un utilisateur précis.

## Permissions des actions de stock

Chaque action sur le moteur de stock, les approvisionnements et les fournisseurs exige une permission précise vérifiée par le serveur à l'exécution :

| Action de stock | Permission requise | Description |
|---|---|---|
| Consultation (Soldes, Lots, Mouvements, Inventaires, Achats, Fournisseurs) | N'importe quelle clé `stock.*` ou `reports.view.stock` | Accès aux écrans de stock et lecture des données physiques (matières, lots, emplacements, quantités). |
| Visibilité des prix d'achat, coûts et montants financiers | `stock.receive` ou `reports.view.finance` | Affichage des prix unitaires, coûts unitaires, frais de transport et montants totaux dans les achats et le stock. Sans l'une de ces clés, ces données sont masquées dans l'interface et omises des réponses API par le serveur. |
| Gestion des fournisseurs (`suppliers`) | `stock.receive` | Création, modification et désactivation des fiches fournisseurs dans le catalogue Stock. |
| Gestion des commandes d'achat (`purchases`) | `stock.receive` | Création de brouillon, modification, passation de commande, annulation et clôture anticipée. |
| Réception d'achats (`receipt`) et achat direct (`receiveNow`) | `stock.receive` | Enregistrement de réceptions complètes ou partielles adossées aux bons d'achat, avec affectation des lots et emplacements. |
| Annulation de réception (`reverse_receipt`) | `stock.receive` | Contre-passation d'une réception d'achat et des mouvements de stock associés, avec réajustement des quantités reçues. |
| Entrée initiale (`opening`) | `stock.adjust` | Saisie du stock de départ avec création de lot et valorisation initiale. |
| Sortie et consommation (`issue`) | `stock.issue` | Déduction de matières du stock (manuelle). |
| Transfert d'emplacement (`transfer`) | `stock.issue` | Déplacement physique entre deux emplacements distincts au sein de la pépinière. |
| Ajustement manuel (`adjustment`) | `stock.adjust` | Correction quantitative manuelle justifiée par un motif écrit. |
| Mise au rebut (`scrap`) | `stock.adjust` | Sortie pour avarie, péremption ou rebut avec motif catégorisé. |
| Annulation de mouvement (`reverse`) | `stock.adjust` | Contre-passation intégrale d'un groupe de mouvements avec motif obligatoire. |
| Gestion des inventaires (`counts`) | `stock.adjust` | Lancement, saisie, annulation et validation comptable d'un inventaire physique. |
| Passage sous zéro (stock négatif) | `stock.negative` | Dérogation exceptionnelle permettant un solde négatif (active uniquement si la politique est configurée sur `with_permission`). Attribuée par défaut au seul propriétaire (`owner`). |

## Permissions des actions de production

Toutes les opérations du cycle de production sont protégées par les clés de permission suivantes, contrôlées côté serveur :

| Action de production | Permission requise | Description |
|---|---|---|
| Consultation (Lots, Campagnes, Opérations) | `batch.create`, `batch.approve` ou `reports.view.production` | Accès au menu Production, liste des lots, fiches de lots, liste des campagnes et détails. |
| Visibilité des coûts et valeurs de production | `stock.receive` ou `reports.view.finance` | Affichage du coût de revient unitaire calculé (micro-centimes) sur les campagnes et de la valeur des matières consommées. Masqué pour les autres rôles. |
| Création et modification de lot | `batch.create` | Création d'un nouveau lot de production (`draft`), modification des informations d'en-tête, et lancement de la vérification de disponibilité (`plan`). |
| Remplissage d'un lot (`filling`) | `batch.create` | Enregistrement d'une opération de remplissage, déduisant les sachets et le substrat via `production_out` et passant le lot à `in_production`. Si la section main-d'œuvre (`labor`) est renseignée, `wages.record` est exigé en complément. |
| Semis d'un lot (`sowing`) | `batch.create` | Enregistrement d'un semis ou ressemis, déduisant les graines du lot de semences via `production_out`. Si la section main-d'œuvre (`labor`) est renseignée, `wages.record` est exigé en complément. |
| Fin de production (`finishProduction`) | `batch.create` | Clôture de l'atelier de production et passage du lot à l'état `growing` (requiert au moins un semis). |
| Annulation d'une opération de lot | `batch.create` | Contre-passation d'une opération de remplissage ou de semis et réajustement des compteurs du lot (annule également ses saisies de travail dans la même transaction). |
| Annulation d'un lot non démarré | `batch.create` | Annulation d'un lot à l'état `draft` ou `planned`. |
| Annulation d'un lot démarré | `batch.approve` | Annulation d'un lot à l'état `in_production` ou `growing` avec contre-passation atomique de toutes ses opérations et saisies de travail. |
| Création de campagne de criblage / mélange | `batch.create` | Saisie d'une campagne de criblage ou de mélange, entraînant les mouvements `production_out` et `production_in` (incluant surconsommation sous politique `allow`). Si la section main-d'œuvre (`labor`) est renseignée, `wages.record` est exigé en complément. |
| Approbation / rejet de surconsommation | `batch.approve` | Approbation (avec déduction des stocks à l'état courant) ou rejet d'une campagne de mélange en attente (`pending_approval`). |
| Annulation d'une campagne | `batch.create` | Contre-passation d'une campagne validée (reversals in puis out, annulant également ses saisies de travail) ou annulation d'une campagne en attente. |

## Permissions des actions de main-d’œuvre

Toutes les opérations de gestion du personnel et de paie sont protégées par les clés de permission suivantes, contrôlées rigoureusement côté serveur :

| Action de main-d’œuvre | Permission requise | Description |
|---|---|---|
| Consultation (Ouvriers, Présences, Contrats, Travail au rendement) | `wages.record`, `wages.view` ou `batch.create` | Accès au menu Ouvriers, consultation de la liste du personnel, de la feuille de présence quotidienne, de la liste des contrats et des saisies de travail (sans affichage des montants). La permission `batch.create` permet aux agents de production de choisir des ouvriers actifs pour les travaux d'atelier. |
| Visibilité financière (Salaires, Contrats, Tarifs, Avances, Paiements, Soldes) | `wages.view` | Affichage des salaires mensuels contractuels, montants convenus de contrats, tarifs unitaires et gains au rendement, montants d'avances et de paiements, compléments journaliers garantis, bruts/nets de clôture, et soldes dus aux ouvriers. Sans cette clé, ces données sont masquées dans l'interface et expurgées (null) des réponses serveur. |
| Gestion des fiches ouvriers (`employees`) | `wages.record` | Création de nouvelles fiches ouvriers, modification des coordonnées, activation et désactivation. |
| Gestion des conditions de rémunération (`terms`) | `wages.record` | Saisie de nouvelles conditions de rémunération (`monthly`, `contract`, `piece`) avec date de prise d'effet. |
| Saisie de la présence quotidienne (`attendance`) | `wages.record` | Enregistrement et modification du pointage journalier (présent, absent, demi-journée) pour les ouvriers mensualisés sur un mois ouvert. |
| Clôture mensuelle des salaires (`closeMonth`) | `wages.record` | Déclenchement du calcul et de la validation de clôture d'un mois de paie, figeant les montants dans `payroll_months`. |
| Réouverture d'un mois clôturé (`reopenMonth`) | `wages.record` | Déverrouillage d'un mois de paie clôturé avec saisie obligatoire d'un motif textuel consigné dans le journal d'audit. |
| Gestion des contrats à la tâche (`wage_contracts`) | `wages.record` | Création de contrat pour ouvrier contractuel, modification à l'état ouvert, validation de l'achèvement (`complete`), enregistrement d'avances ciblées, paiement du solde net après achèvement et annulation. |
| Saisie et gestion du travail au rendement (`labor_entries`) | `wages.record` | Saisie manuelle de prestations au rendement, saisie via la section main-d'œuvre des opérations de production, ajustement en brouillon et annulation. |
| Approbation des saisies de travail | `wages.record` | Validation groupée des saisies de travail à l'état `draft` sous politique avec approbation pour intégration dans les soldes et décomptes. |
| Enregistrement d'avances et paiements (`wage_payments`) | `wages.record` | Saisie d'une avance sur un mois ouvert, contrat ou pièce, ou d'un paiement de solde sur un mois clôturé, contrat achevé ou décompte au rendement. |
| Contre-passation de paiement ou avance (`reversePayment`) | `wages.record` | Annulation d'une écriture financière par émission d'une ligne d'inversion avec motif obligatoire. |

## Permissions des actions d'entretien agronomique

Toutes les opérations d'entretien agronomique et de suivi des cultures sont protégées par les clés de permission suivantes, contrôlées côté serveur :

| Action d'entretien | Permission requise | Description |
|---|---|---|
| Consultation (Tâches, Registres, Alertes retard) | `care.schedule`, `care.record`, `batch.create` ou `reports.view.agronomy` | Accès au menu Entretien (`/care`), consultation des listes de tâches (Aujourd'hui, En retard, À venir), du registre historique (`/care/records`), de l'onglet Entretien de la fiche lot, et de l'indicateur d'alerte sur le tableau de bord. |
| Génération automatique du calendrier d'entretien | Automatique via `batch.create` | Déclenchée automatiquement lors de l'achèvement de la production (`finishProduction`) ou lors d'un ressemis validé sur un lot en croissance. Ne requiert pas de permission distincte. |
| Report d'une tâche d'entretien (`postpone`) | `care.schedule` | Déplacement de la date d'échéance d'une tâche `due` ou `postponed` vers une date ultérieure (supérieure ou égale à la date du jour en Algérie). |
| Omission / Saut d'une tâche d'entretien (`skip`) | `care.schedule` | Abandon motivé d'une tâche avec saisie obligatoire d'un motif textuel consigné dans le journal d'audit. |
| Enregistrement d'un soin (`recordCare`) | `care.record` | Saisie d'une intervention sur 1 à 200 lots en croissance (avec volume d'eau optionnel, consommation de matières via `production_out`, et clôture des tâches associées). Si la section main-d'œuvre (`labor`) est renseignée, la permission `wages.record` est exigée en complément. |
| Annulation d'un registre d'entretien (`cancelCareRecord`) | `care.record` | Contre-passation atomique du registre : inversion des sorties de stock de matières, annulation des saisies de travail ouvriers, et réouverture des tâches associées (`done → due`). Motif obligatoire consigné en audit. |

## Permissions des actions de qualité et de stock prêt

Toutes les opérations d'évaluation de la qualité, de qualification des plants et de gestion des stocks de pépinière sont protégées par les clés suivantes, contrôlées côté serveur :

| Action de qualité et stock prêt | Permission requise | Description |
|---|---|---|
| Consultation (Contrôles, Comptages, Stock prêt, Mouvements) | `quality.approve`, `care.record`, `batch.create`, `batch.approve` ou `reports.view.agronomy` | Accès au menu Qualité, à la file d'approbation (`/quality`), au stock de pépinière et à son onglet Mouvements (`/nursery-stock`), et aux onglets Germination et Qualité de la fiche lot. |
| Saisie d'un comptage de germination (`draft`) | `care.record` ou `quality.approve` | Enregistrement d'un comptage de germination avec méthode (intégrale ou échantillon) et calcul automatique de l'estimation extrapolée pour le lot. |
| Approbation d'un comptage de germination | `quality.approve` | Validation du comptage brouillon, figeant définitivement l'estimation de plants germés et le taux de germination officiel du lot. |
| Saisie d'un contrôle qualité (`draft`) | `care.record` ou `quality.approve` | Enregistrement d'un contrôle qualité avec liste de vérification des critères de l'essence, effectifs physiques (sains, faibles, rejetés), causes de perte et calcul de l'estimation saine. Fait basculer le lot de `growing` à `quality_review`. |
| Approbation d'un contrôle qualité et mise en stock | `quality.approve` | Approbation du contrôle et saisie obligatoire de la répartition des plants sains sur 1 à 10 emplacements physiques. Émet les mouvements atomiques `ready_in` vers `nursery_stock` et fait passer le lot à l'état `ready` (ou le retourne à `growing` si aucun plant sain). |
| Annulation d'un contrôle ou comptage | `quality.approve` | Annulation d'un contrôle qualité ou d'un comptage de germination brouillon avec motif écrit obligatoire. Seul `quality.approve` peut annuler un contrôle ou un comptage ; pour les autres utilisateurs, le bouton « Annuler » est masqué dans la file d'approbation et l'action est rejetée par le serveur. |
| Transfert d'emplacement de stock prêt (`transfer`) | `batch.approve` | Déplacement physique de plants sains disponibles entre deux emplacements distincts de pépinière (`transfer_out` et `transfer_in` liés). |
| Déclaration de perte en pépinière (`loss`) | `batch.approve` | Enregistrement d'une perte physique sur un emplacement de pépinière avec motif catégorisé (`disease`, `drought`, `pests`, `damage`, `other`, et `closing` pour l'apurement de clôture de lot) et quantité plafonnée au stock disponible. |
| Ajustement d'inventaire de pépinière (`adjustment`) | `batch.approve` | Correction quantitative signée (+ ou −) du stock de plants prêts avec note explicative obligatoire. |
| Contre-passation d'un mouvement de pépinière (`reverse`) | `batch.approve` | Inversion atomique d'un groupe de mouvements de pépinière avec motif obligatoire, bloquée si elle engendre un solde négatif. |
| Clôture normale ou forcée d'un lot (`closeBatch`) | `batch.approve` | Clôture normale lorsque le stock physique est nul, ou clôture forcée avec note de réconciliation obligatoire apurant le stock disponible restant en perte (`loss` avec le motif `"closing"`). |

## Permissions des actions de coûts et frais généraux

Toutes les opérations d'analyse financière des lots, de saisie des charges d'exploitation et de répartition des frais généraux sont protégées par les clés de permission suivantes, contrôlées rigoureusement côté serveur :

| Action de coûts et frais généraux | Permission requise | Description |
|---|---|---|
| Consultation des coûts d'un lot (`getBatchCosts`) | `stock.receive` ou `reports.view.finance` (`canViewCosts`) | Affichage des 6 composantes de coût du lot, du tableau des 5 étapes cumulées, des coûts unitaires (sachet semé, plant sain, effet de perte) et des liaisons opérationnelles. Masqué et exclu des réponses API sans l'une de ces clés. |
| Consultation des charges et mois de frais (`listExpenses`, `listOverheadMonths`) | `stock.receive` ou `reports.view.finance` (`canViewCosts`) | Consultation du journal des charges d'exploitation, des mois de frais généraux et de la prévisualisation de répartition. |
| Saisie d'une charge d'exploitation (`recordExpense`) | `pricing.manage` ET (`stock.receive` ou `reports.view.finance`) | Enregistrement d'une nouvelle charge dans l'un des 8 postes de dépenses autorisés sur un mois ouvert. Exige le cumul strict des permissions de gestion des prix et de visibilité financière. |
| Contre-passation d'une charge (`reverseExpense`) | `pricing.manage` ET (`stock.receive` ou `reports.view.finance`) | Annulation d'une charge par émission d'une ligne d'inversion immuable avec motif obligatoire (1..200 caractères) sur un mois ouvert. |
| Import mensuel de la masse salariale (`importPayrollExpenses`) | `pricing.manage` ET (`stock.receive` ou `reports.view.finance`) | Création automatique d'une charge `permanent_staff` cumulant le brut des salaires d'un mois de paie clôturé (`payroll_months.status = 'closed'`). |
| Répartition des frais généraux (`allocateOverheadMonth`) | `pricing.manage` ET (`stock.receive` ou `reports.view.finance`) | Calcul et ventilation de l'assiette brute sur les lots éligibles au plus fort reste (Hare-Niemeyer), création des lignes `overhead_allocation_lines` et verrouillage du mois à `allocated`. |
| Réouverture d'un mois alloué (`reopenOverheadMonth`) | `pricing.manage` ET (`stock.receive` ou `reports.view.finance`) | Déverrouillage d'un mois de frais généraux avec motif obligatoire, suppression sous verrou atomique des lignes de répartition et retour à l'état `open`. |
| Calcul interne du coût de revient unitaire (`getBatchUnitCost`) | Aucun contrôle (interne) | Fonction interne de calcul analytique du coût unitaire par plant sain disponible, appelée automatiquement par le module d'expédition commerciale lors du dispatch d'une livraison pour figer `unit_cost_snapshot`. |

## Règles de sécurité

- Masquer un bouton ne suffit pas : le serveur vérifie la permission à **chaque** lecture, modification ou validation, même lors d’un appel direct à la fonction serveur (AC-12).
- Toutes les opérations de modification d'achats (création, modification, commande, annulation, clôture, réception, annulation de réception) et la gestion du catalogue des fournisseurs exigent rigoureusement la permission `stock.receive`, contrôlée au niveau des fonctions serveur.
- Toutes les écritures de production (création de lot, planification, remplissage, semis, finition, campagnes) exigent `batch.create` ou `batch.approve`.
- L'enregistrement d'une section main-d'œuvre (`labor`) sur un criblage, mélange, remplissage ou semis exige impérativement le cumul des permissions `batch.create` et `wages.record`.
- Toutes les opérations de modification de calendrier d'entretien (report et omission de tâches) exigent la permission `care.schedule`.
- L'enregistrement d'une intervention de soin ou l'annulation d'un registre d'entretien exige la permission `care.record`, contrôlée au niveau des fonctions serveur. Si l'enregistrement comporte une section main-d'œuvre (`labor`), les permissions `care.record` et `wages.record` doivent être impérativement cumulées.
- La consultation des tâches et registres d'entretien est accessible avec `care.schedule`, `care.record`, `batch.create` ou `reports.view.agronomy`.
- La création d'un comptage de germination ou d'un contrôle qualité en brouillon exige la permission `care.record` ou `quality.approve`.
- L'approbation d'un comptage de germination, l'approbation d'un contrôle qualité (avec répartition sur 1 à 10 emplacements) ainsi que l'annulation d'un contrôle qualité ou d'un comptage de germination exigent rigoureusement la permission `quality.approve`, contrôlée au niveau des fonctions serveur. Seul un utilisateur détenant `quality.approve` peut annuler un contrôle ou un comptage (le bouton « Annuler » est masqué dans la file d'approbation pour les autres utilisateurs).
- Tous les mouvements de stock de pépinière (`transfer`, `loss`, `adjustment`, `reverse`) ainsi que la clôture d'un lot (`closeBatch`, normale ou forcée avec note de réconciliation) exigent rigoureusement la permission `batch.approve`.
- Les contrôles de non-négativité sur `nursery_stock` sont systématiques et atomiques sous verrouillage `FOR UPDATE` ; aucune permission ne permet de forcer un solde négatif de plants prêts.
- Toutes les écritures de gestion de main-d'œuvre et de paie (fiches ouvriers, conditions de rémunération, pointage des présences, clôture et réouverture de mois, contrats à la tâche, saisies et approbations de travail au rendement, avances, paiements et contre-passations) exigent la permission `wages.record`, contrôlée côté serveur.
- Les données de coût unitaire, de prix d'achat, de frais de transport, de coût de revient de production et de valorisation globale ne sont accessibles qu'avec la clé `stock.receive` ou `reports.view.finance` ; pour tous les autres rôles, ces champs sont expurgés des réponses serveur.
- La visibilité des coûts de lot, des charges d'exploitation et des frais généraux exige rigoureusement le prédicat `canViewCosts` (`stock.receive` ou `reports.view.finance`). Le rôle de responsable de production (`production_manager`) n'a aucun accès aux coûts. Le responsable de stock (`stock_manager`) dispose d'un accès en lecture seule via `stock.receive`, mais ne peut ni saisir ni contre-passer de charges sans `pricing.manage`. Le comptable (`accountant`) dispose d'un accès complet en lecture et écriture.
- La saisie, la contre-passation, l'import de paie et la répartition ou réouverture des frais généraux exigent le contrôle de sécurité combiné : `pricing.manage` ET `canViewCosts(ctx)`. Détenir `pricing.manage` seul sans permission financière est insuffisant et rejeté par le serveur.
- La fonction interne `getBatchUnitCost` contourne intentionnellement les contrôles de permission utilisateur afin de permettre au sous-système de vente/livraison de capturer l'instantané du coût unitaire (`unit_cost_snapshot`) lors du dispatch de commande sans nécessiter que l'agent d'expédition détienne des droits d'accès financier.
- Toutes les opérations de répartition et réouverture de mois de frais généraux verrouillent le mois de manière atomique sous `FOR UPDATE` dans la même transaction.
- Les montants financiers liés aux ouvriers (salaires contractuels, montants convenus de contrats, tarifs unitaires de rendement, gains calculés, compléments journaliers garantis, avances, paiements, montants bruts/nets et soldes dus) ne sont accessibles qu'avec la clé `wages.view` ; un utilisateur ne possédant que `wages.record` peut pointer les présences, gérer les contrats et enregistrer les prestations sans pouvoir consulter les montants financiers.
- Un ouvrier ne voit ni salaires ni prix sans la clé `wages.view`.
- Les rapports financiers (`reports.view.finance` : prix, coûts, marges, salaires) ne sont accordés par défaut qu’à l’administrateur et au comptable ; une « Lecture » dans la matrice donne le groupe de rapports de la ligne « Rapports », jamais les rapports financiers.
- Le passage en stock négatif exige `stock.negative` lorsque la politique `stock.allow_negative = with_permission` est activée ; chaque mouvement sous zéro est tracé dans le journal d'audit.
- Chaque validation, modification, annulation et correction est enregistrée dans le journal d’audit avec l’utilisateur, la date et la référence (AC-14).
- L’isolement des pépinières est garanti par RLS dans la base de données, pas uniquement par le code.
