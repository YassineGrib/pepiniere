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
| Responsable production (`production_manager`) | Création des lots et recettes, validation des étapes |
| Responsable stock (`stock_manager`) | Réceptions, sorties, inventaires, achats et fournisseurs |
| Superviseur des ouvriers (`labor_supervisor`) | Saisie des tâches, quantités et salaires |
| Agronome (`agronomist`) | Planification de l’entretien, saisie de la germination et de la qualité |
| Comptable (`accountant`) | Revue des coûts, paiements et rapports financiers |
| Ventes (`sales`) | Clients, commandes et livraisons |
| Lecteur (`viewer`) | Consultation des indicateurs et rapports uniquement |

**Le propriétaire de la plateforme (super-admin)** n’est pas un rôle dans la pépinière ; c’est un indicateur sur l’utilisateur qui donne accès uniquement à la console de la plateforme.

## Clés de permission

| Clé | Signification |
|---|---|
| `members.manage` | Inviter des membres et gérer les rôles |
| `settings.manage` | Modifier catalogues, politiques et questionnaire |
| `batch.create` | Créer un lot et démarrer les opérations |
| `batch.approve` | Valider le plan, terminer le semis, clôturer ou annuler le lot |
| `stock.issue` | Saisir la consommation/sortie de matières |
| `stock.receive` | Gérer le catalogue des fournisseurs et effectuer toutes les actions sur les achats (création, modification, commande, annulation, clôture anticipée, réception, annulation de réception) |
| `stock.adjust` | Ajustements d’inventaire et mouvements exceptionnels |
| `stock.negative` | Autoriser le passage d’un solde de stock sous zéro (lorsque la politique stock.allow_negative = with_permission) |
| `wages.view` | Consulter tarifs et salaires |
| `wages.record` | Saisir le travail et les paiements |
| `care.schedule` | Créer les plannings et programmes d’entretien |
| `care.record` | Saisir l’exécution de l’entretien |
| `quality.approve` | Saisir et valider les contrôles qualité |
| `pricing.manage` | Gérer prix et coûts |
| `sales.create` | Créer et confirmer les commandes |
| `delivery.approve` | Valider les livraisons |
| `reports.view.production` / `.stock` / `.agronomy` / `.finance` / `.sales` | Consulter le groupe de rapports concerné |

## Matrice des permissions par défaut

| Fonction | Admin | Production | Stock | Ouvriers | Agronome | Comptable | Ventes | Lecteur |
|---|---|---|---|---|---|---|---|---|
| Gestion des utilisateurs et permissions | Oui | Non | Non | Non | Non | Non | Non | Non |
| Création et validation des lots | Oui | Oui | Non | Non | Partiel (création) | Lecture | Non | Lecture |
| Saisie de la consommation de matières | Oui | Oui | Oui | Non | Traitements assignés | Lecture | Non | Non |
| Validation des mouvements de stock | Oui | Sur délégation | Oui | Non | Non | Lecture | Non | Non |
| Achats, fournisseurs et réceptions | Oui | Non | Oui | Non | Non | Lecture | Non | Non |
| Dépassement en stock négatif (exceptionnel) | Oui | Non | Non | Non | Non | Non | Non | Non |
| Saisie des salaires | Oui | Oui | Non | Oui | Selon la tâche | Oui | Non | Non |
| Planification et saisie de l’entretien | Oui | Oui | Non | Saisie | Oui | Lecture | Non | Lecture |
| Validation qualité | Oui | Oui | Non | Non | Oui | Lecture | Non | Lecture |
| Gestion des prix et coûts | Oui | Lecture | Lecture | Non | Lecture | Oui | Sur délégation | Non |
| Création des commandes | Oui | Lecture | Non | Non | Non | Lecture | Oui | Lecture |
| Validation des livraisons | Oui | Non | Sur délégation | Non | Non | Lecture | Oui | Non |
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
| Sortie et consommation (`issue`) | `stock.issue` | Déduction de matières du stock (manuelle ou lors des opérations de production). |
| Transfert d'emplacement (`transfer`) | `stock.issue` | Déplacement physique entre deux emplacements distincts au sein de la pépinière. |
| Ajustement manuel (`adjustment`) | `stock.adjust` | Correction quantitative manuelle justifiée par un motif écrit. |
| Mise au rebut (`scrap`) | `stock.adjust` | Sortie pour avarie, péremption ou rebut avec motif catégorisé. |
| Annulation de mouvement (`reverse`) | `stock.adjust` | Contre-passation intégrale d'un groupe de mouvements avec motif obligatoire. |
| Gestion des inventaires (`counts`) | `stock.adjust` | Lancement, saisie, annulation et validation comptable d'un inventaire physique. |
| Passage sous zéro (stock négatif) | `stock.negative` | Dérogation exceptionnelle permettant un solde négatif (active uniquement si la politique est configurée sur `with_permission`). Attribuée par défaut au seul propriétaire (`owner`). |

## Règles de sécurité

- Masquer un bouton ne suffit pas : le serveur vérifie la permission à **chaque** lecture, modification ou validation, même lors d’un appel direct à la fonction serveur (AC-12).
- Toutes les opérations de modification d'achats (création, modification, commande, annulation, clôture, réception, annulation de réception) et la gestion du catalogue des fournisseurs exigent rigoureusement la permission `stock.receive`, contrôlée au niveau des fonctions serveur.
- Les données de coût unitaire, de prix d'achat, de frais de transport et de valeur globale (achats et stock) ne sont accessibles qu'avec la clé `stock.receive` ou `reports.view.finance` ; pour tous les autres rôles, ces champs sont expurgés des réponses serveur.
- Un ouvrier ne voit ni salaires ni prix sans la clé `wages.view`.
- Les rapports financiers (`reports.view.finance` : prix, coûts, marges, salaires) ne sont accordés par défaut qu’à l’administrateur et au comptable ; une « Lecture » dans la matrice donne le groupe de rapports de la ligne « Rapports », jamais les rapports financiers.
- Le passage en stock négatif exige `stock.negative` lorsque la politique `stock.allow_negative = with_permission` est activée ; chaque mouvement sous zéro est tracé dans le journal d'audit.
- Chaque validation, modification, annulation et correction est enregistrée dans le journal d’audit avec l’utilisateur, la date et la référence (AC-14).
- L’isolement des pépinières est garanti par RLS dans la base de données, pas uniquement par le code.
