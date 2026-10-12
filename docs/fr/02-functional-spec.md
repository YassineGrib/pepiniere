---
title: Spécification fonctionnelle
lang: fr
---

# Spécification fonctionnelle

## Modules principaux

### Module 1 — Stock et achats

Gestion des matières premières, fournisseurs, achats, réceptions, sorties et inventaires.

| Matière | Unité de saisie | Unité de stockage |
|---|---|---|
| Terre et sable | kg ou tonne | gramme |
| Sachets | pièce (classés par taille) | pièce |
| Semences | kg, gramme ou nombre de graines | gramme ou pièce |
| Engrais et amendements | kg ou litre | gramme ou ml |
| Produits phytosanitaires | selon la nature du produit | gramme ou ml |
| Fournitures (plateaux, étiquettes, ficelle…) | pièce | pièce |

### Module 2 — Criblage et préparation de la terre

Enregistrement de chaque traitement de la terre avant son entrée dans le mélange :

- Quantité entrée au criblage.
- Quantité utilisable.
- Quantité d’impuretés et de perte.
- Ouvrier ou équipe.
- Heure de début et de fin.
- Coût du criblage par tonne.

### Module 3 — Recettes de mélange et production

Création d’une recette par type de substrat, avec plusieurs versions possibles :

- Nom de la recette et numéro de version.
- Matières incluses et proportion ou quantité de chacune.
- Quantité standard du mélange et quantité visée.
- Quantités réellement consommées.
- Ouvrier responsable et durée du mélange.
- Quantité finale produite et perte.
- Moment d’ajout des engrais (pendant ou après le mélange).

### Module 4 — Remplissage des sachets et semis

Enregistrement de la production de sachets et du semis direct, en **séparant comptablement les deux opérations** :

- Type et taille du sachet.
- Nombre de sachets remplis, bons et abîmés.
- Quantité de semences utilisée et lot de semences.
- Nombre de sachets réellement semés.
- Nombre de graines par sachet (selon l’essence).
- Ouvriers, salaires et durée.

### Module 5 — Gestion des lots et entretien agronomique

Suivi de la croissance, de l’emplacement et des opérations de chaque lot :

- Programme d’arrosage et saisie de l’arrosage réel.
- Fertilisation et traitements (doses validées par l’agronome uniquement).
- Lutte contre les mauvaises herbes, ravageurs et maladies.
- Nombre de plants germés et de plants perdus.
- Observations du superviseur et résultats des contrôles.
- Date prévisionnelle de disponibilité, ajustable selon la croissance réelle.

### Module 6 — Contrôle qualité, produit fini et ventes

Détermination de la quantité commercialisable ou livrable aux projets de reboisement :

- Contrôle de la santé, de la taille et de la croissance des plants (comptage complet ou échantillon).
- Saisie des plants sains, faibles et rejetés avec les causes.
- Validation du lot par le responsable.
- Emplacement et quantités disponibles et réservées.
- Commandes, réservations, livraisons partielles et paiements.

## Fiche du lot de production

Chaque lot porte un numéro unique selon le format paramétrable `numbering.batch_format` (par défaut `NUR-{YYYY}-{#####}`, ex. `NUR-2026-00125`).

| Champ | Description |
|---|---|
| Numéro de lot | Identifiant unique automatique |
| Essence | Ex. pin, chêne, caroubier |
| Variété | Si plusieurs variétés existent |
| Type de sachet | Issu du catalogue des sachets |
| Version de recette | Recette validée utilisée |
| Origine et lot des semences | Pour tracer la qualité et la provenance |
| Date de début | Date de la première opération |
| Date de semis | Date réelle du semis |
| Sachets prévus / réels | Nombre de sachets affectés au lot |
| Nombre de graines | Quantité ou nombre utilisé |
| Emplacement | Zone, planche, secteur ou serre |
| Responsable du lot | Ouvrier ou superviseur désigné |
| Statut | Brouillon, planifié, en production, en croissance, contrôle qualité, prêt, clôturé, annulé |
| Quantité valide | Plants sains après tri |
| Taux de germination | Résultat mesuré selon une méthode définie |
| Lot parent | En cas de division en sous-lots |

Un lot est lié à plusieurs opérations, plusieurs ouvriers, plusieurs mouvements de stock et plusieurs contrôles qualité.

## Stock intégré

Chaque consommation est rattachée à une opération et à un lot. Exemple : pour remplir 1 000 sachets, le système sort 1 000 sachets du stock et enregistre la quantité de substrat consommée selon la quantité réelle. Au semis, la consommation de semences est enregistrée séparément.

Le système gère :

- Un stock minimum et des alertes de réapprovisionnement.
- Un inventaire périodique comparant stock physique et stock théorique.
- Le suivi des lots d’achat de semences et d’engrais et de leurs dates de péremption.
- La saisie du stock abîmé ou périmé.
- L’interdiction des sorties rendant le stock négatif (politique `stock.allow_negative`).
- La traçabilité de qui a reçu, sorti ou ajusté.

## Rapports

| Groupe | Rapports |
|---|---|
| Production | Sachets remplis et semés par jour ; production par essence, lot et période ; lots en retard ; quantités valides, abîmées et pertes |
| Ouvriers | Productivité par ouvrier et par tâche ; coût de main-d’œuvre par lot ; salaires dus et payés ; réel vs objectif |
| Stock et achats | Stock actuel ; matières les plus consommées ; mouvements par lot ; achats et fournisseurs ; matières en rupture proche |
| Financier et agronomique | Coût par lot et par plant sain ; taux de germination et de perte ; comparaison des coûts par essence ; plants prêts et prévus ; marge |

## Périmètre de la première version (MVP)

- Utilisateurs, rôles et permissions, multi-pépinières (SaaS).
- Paramètres : catalogues, politiques et questionnaire de démarrage.
- Matières, fournisseurs, achats et réceptions.
- Recettes de mélange, criblage et mélange.
- Tailles de sachets, essences et semences.
- Lots de production et leurs étapes.
- Productivité des ouvriers et salaires par tâche.
- Planification de l’arrosage, de la fertilisation et des traitements, et saisie de l’exécution.
- Suivi de la germination, des pertes et contrôle qualité.
- Calcul des coûts réels de production.
- Stock de plants prêts, ventes et livraisons.
- Tableau de bord et rapports opérationnels et financiers.
