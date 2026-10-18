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

Le module de rapports fournit une vision consolidée et analytique des opérations, de la main-d'œuvre, des stocks et des performances financières et agronomiques. Il est structuré en 4 onglets principaux, chacun protégé par sa permission propre.

### Règles communes de filtrage et de volumétrie

- **Filtre de période :** dates de début (`from`) et de fin (`to`) au format ISO. Par défaut, la période s'étend du premier jour du mois courant en Algérie (`Africa/Algiers`) jusqu'à la date du jour (`todayInAlgeria()`). La date de début doit être antérieure ou égale à la date de fin (`errors.field.range`), et la durée inclusive ne peut excéder 366 jours (`errors.reports.periodTooLong`). La date de fin peut être future pour les prévisions de plants prêts.
- **Filtres optionnels :** identifiants d'essence (`speciesId`), de lot (`batchId`), de client (`customerId`), d'ouvrier (`employeeId`), de matière (`materialId`) et de fournisseur (`supplierId`).
- **Plafond et limitation de requêtes :** chaque tableau est extrait par une requête agrégée plafonnée à 2 001 lignes. Si le volume dépasse 2 000 lignes (`REPORT_ROW_LIMIT = 2 000`), le tableau affiche les 2 000 premières lignes accompagnées d'un avis de troncature (`reports.truncated`). Le calcul analytique des coûts de lots est borné à 200 lots par requête.
- **Export Excel (.xlsx) :** chaque tableau dispose d'un bouton d'export générant côté client un classeur Excel typé via la bibliothèque `write-excel-file`. Les cellules préservent les types stricts (monnaies en nombre décimal avec format `#,##0.00`, taux en pourcentage `0.00%`, entiers au format `#,##0`, dates au format `dd/mm/yyyy`). En langue arabe, la feuille est orientée de droite à gauche (`rightToLeft="1"`). Les colonnes restreintes sans permission sont exclues de l'export.

### Les 4 groupes de rapports

| Groupe | Accès | Règle de confidentialité et champs restreints | Données en direct (Live) vs Périodiques |
|---|---|---|---|
| **Production** | `reports.view.production` | Aucun champ financier. | **Périodique :** opérations de remplissage, semis, pertes et cadence journalière.<br>**En direct :** état des stocks de plants en pépinière et synthèse des statuts de lots. |
| **Ouvriers** | `wages.view` ou `wages.record` | Sans `wages.view`, les colonnes financières (montant, prime, total, brut, net, solde dû) sont omises de la réponse serveur et de l'export (`moneyVisible: false`). `wages.record` consulte uniquement les quantités et effectifs. | **Périodique :** pointages de travail validés, heures et décomptes de paie.<br>**En direct :** soldes nets restant dus aux ouvriers actifs. |
| **Stock et achats** | `reports.view.stock` | Sans `stock.receive` ni `reports.view.finance` (`canViewCosts`), les prix unitaires, coûts et valorisations globales sont omis (`valuesVisible: false`). | **Périodique :** consommations, sorties, mouvements de stock et achats de la période.<br>**En direct :** soldes actuels en magasin, alertes stock bas et lots expirant sous 30 jours. |
| **Financier et agronomique** | Gating par section : `reports.view.finance` (coûts et créances), `reports.view.sales` (ventes), `reports.view.agronomy` (agronomie). | Les marges et coûts de revient des ventes sont omis sans `reports.view.finance` (`marginVisible: false`). | **Périodique :** charges mensuelles, ventes, livraisons, retours, marge et soins réalisés.<br>**En direct :** balance âgée des créances clients et coût cumulé des lots à date. |

### Détail des tableaux par groupe

#### 1. Groupe Production
- **Lots de production (`batches`) :** lot, essence, statut, sachets prévus, remplis bons, remplis abîmés, semés, ressemés, germés, taux de germination (bp / %), sains, taux de rendement (bp / %), plants entrés en pépinière, stock actuel en pépinière, date prévisionnelle de disponibilité, retard en jours.
- **Cadence journalière (`days`) :** date, sachets bons remplis, abîmés, sachets semés.
- **Production par essence (`species`) :** essence, nombre de lots, sachets prévus, semés, germés, sains, entrés en pépinière, taux de germination moyen, rendement global.
- **Lots en retard (`late`) :** lots actifs dont la date prévisionnelle est échue par rapport à aujourd'hui, avec nombre de jours de retard.
- **Causes de perte (`lossCauses`) :** dépouillement ventilé par cause (`disease`, `drought`, `pests`, `damage`, `other`) et par source (`quality`, `nursery`, `return`).
- **Répartition par statut (`statuses`) :** décompte instantané de l'ensemble des lots actifs par état (brouillon, planifié, en production, en croissance, revue qualité, prêt).

#### 2. Groupe Ouvriers
- **Main-d'œuvre par ouvrier (`byWorker`) :** ouvrier, modalité de rémunération (`monthly`, `contract`, `piece`), nombre de pointages, montant de base, primes, total perçu, compléments au minimum journalier (`topUps`).
- **Main-d'œuvre par tâche (`byTask`) :** tâche (`wage_rules`), pointages, quantité physique cumulée, coût total de main-d'œuvre.
- **Ventilation ouvrier × tâche (`byWorkerTask`) :** détail croisé de chaque ouvrier par tâche exécutée.
- **Coût de main-d'œuvre par lot (`byBatch`) :** ventilation des coûts directs de main-d'œuvre opérationnelle rattachés à chaque lot de production.
- **Mois de paie (`payroll`) :** récapitulatif des clôtures de paie mensuelles des ouvriers mensualisés (salaire brut, avances, net à payer, statut de clôture).
- **Soldes dus (`balances`) :** solde net exigible restant dû pour chaque ouvrier actif (cumul des gains approuvés diminué des paiements effectués).
- **Pointages en attente (`pendingApproval`) :** synthèse des pointages de travail à l'état brouillon en attente d'approbation (effectif et montant estimé).

#### 3. Groupe Stock et achats
- **Soldes et valorisation des matières (`balances`) :** matière, unité de base, quantité en stock, seuil minimum d'alerte, indicateur de stock bas, valeur financière du stock au coût unitaire moyen pondéré ou selon politique.
- **Matières les plus consommées (`consumption`) :** matière, quantité totale sortie en production ou ajustement, nombre de mouvements, valorisation totale des sorties.
- **Journal des mouvements (`movements`) :** historique des mouvements de stock de la période avec date, matière, code de lot, emplacement, type de mouvement, quantité, valeur et référence documentaire.
- **Achats par fournisseur (`purchases`) :** fournisseur, nombre de commandes passées, date de dernière commande, montant total commandé, montant total réceptionné.
- **Matières en stock bas (`lowStock`) :** liste d'alerte des matières dont le solde disponible est inférieur au seuil `min_stock`.
- **Lots arrivant à expiration (`expiringLots`) :** lots en stock avec date de péremption dans les 30 jours (ou déjà expirés), quantité restante et décompte des jours restants.

#### 4. Groupe Financier et agronomique
- **Section Financière :**
  - *Coûts des lots (`batchCosts`) :* lot, essence, statut, les 6 composantes de coût cumulées à date (matières directes, matières d'entretien, main-d'œuvre directe, main-d'œuvre d'entretien, main-d'œuvre amont de substrat, quote-part de frais généraux alloués), coût total, sachets semés, plants sains obtenus, coût de revient par sachet semé, coût de revient par plant sain, indicateur de coût final.
  - *Coût par essence (`speciesCosts`) :* essence, nombre de lots, lots avec plants sains, coût cumulé global, plants sains totaux, coût unitaire pondéré par plant sain (`weightedUnitCost`).
  - *Charges par catégorie (`overheadByCategory`) :* mois, catégorie de charge d'exploitation (eau, énergie, carburant, outillage, loyer, personnel permanent, transport, divers), montant net corrigé des réversals.
  - *Mois de frais généraux (`overheadMonths`) :* mois, statut (`open` ou `allocated`), assiette globale (`pool`), montant total réparti sur les lots, solde non réparti (coûts de période).
  - *Balance âgée des créances (`receivables`) :* client, créances réparties par tranche d'ancienneté d'échéance (0–30 j, 31–60 j, 61–90 j, > 90 j), avoirs et acomptes non imputés, solde exigible net, nombre de factures impayées échues.
- **Section Ventes :**
  - *Ventes par client (`byCustomer`) :* client, segment (`administration`, `company`, `individual`), plants commandés, expédiés, retournés, quantité nette vendue, chiffre d'affaires HT, coût de revient des ventes (somme des instantanés de coût), marge commerciale brute, taux de marge (bp / %).
  - *Ventes par essence (`bySpecies`) :* essence, quantités expédiées et retournées, chiffre d'affaires, coût des ventes, marge brute et taux de marge.
  - *Ventes par lot (`byBatch`) :* détail des ventes rattachées à chaque lot de production.
  - *Suivi des commandes (`orders`) :* commande, date, client, statut, quantité commandée, quantité expédiée, reliquat restant à livrer, montant total.
- **Section Agronomique :**
  - *Germination et pertes (`germination`) :* lot, essence, sachets semés, plants germés, taux de germination officiel, plants sains validés, taux de rendement, taux de perte global.
  - *Bilan des soins d'entretien (`care`) :* type d'intervention (arrosage, fertilisation, traitement, désherbage, cernage), soins exécutés, omis avec motif, en retard, à venir, taux d'achèvement (`completionBp`).
  - *Pertes agronomiques (`losses`) :* récapitulatif détaillé des pertes avec distinction de la cause et de l'origine (qualité, pépinière, retours).
  - *Plants prêts et prévus (`readyAndExpected`) :* essence, plants sains prêts en pépinière (stock physique, réservations commerciales, disponible net à la vente), plants prévus en culture (lots en production et croissance) et nombre de lots attendus.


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
