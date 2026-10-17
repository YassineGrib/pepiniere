---
title: Processus de production
lang: fr
---

# Processus de production

## Vue générale

```mermaid
flowchart TD
  subgraph Approvisionnement["01 Approvisionnement"]
    A[Réception des matières premières et semences]
  end

  subgraph Campagnes["Campagnes en vrac (Stock vers Stock)"]
    B[02 Criblage de la terre brute<br/>Terre brute → Terre criblée + Déchets]
    C[03 Préparation du mélange<br/>Ingrédients de la recette → Substrat]
    B --> C
  end

  subgraph Lots["Lots de production (Consommation de stock)"]
    D[04 Remplissage des sachets<br/>Consomme substrat et sachets vides]
    E[05 Semis direct et ressemis<br/>Consomme graines du lot de semences]
    F[Fin de production → En croissance]
    D --> E
    E --> F
  end

  subgraph Phase4["Phase 4 : Aval agronomique"]
    G[06 Entretien et suivi]
    H[07 Germination et contrôle qualité]
    I[08 Tri et mise en vente]
    G --> H
    H --> I
  end

  A --> B
  A --> C
  A --> D
  A --> E
  C -. Substrat disponible en stock .-> D
  F --> G
```

Le cycle de production ne s'exécute pas comme une séquence fermée par lot :
1. **Les campagnes en vrac (in bulk) :** le **criblage** et le **mélange** constituent des campagnes de transformation indépendantes (`production_runs`) opérant de stock à stock. Elles transforment les matières premières brutes en produits semi-finis ou finis en stock (terre brute → terre criblée utilisable + déchets ; composants d'une recette validée → substrat homogène + pertes).
2. **Les lots de production :** les **lots** (`production_batches`) sont créés pour une essence et un format de sachet donnés. Ils ne gèrent pas le mélange en leur sein, mais consomment au fur et à mesure le substrat préparé, les sachets vides et les graines lors des opérations séquentielles de **remplissage** et de **semis** (`batch_operations`).
3. **Transition vers la croissance :** dès que les semis sont achevés, l'action « Terminer la production » bascule le lot vers l'état `growing` (en croissance). L'entretien agronomique, la germination et les contrôles qualité interviendront lors de la phase 4.

## Les huit étapes

| # | Étape | Entrées | Sorties | Ce qui est enregistré | Rôle responsable |
|---|---|---|---|---|---|
| 01 | Réception des intrants | Terre brute, sable, sachets, semences, engrais, produits phytosanitaires | Lots de matières en stock | Poids, quantité, fournisseur, n° de lot, date de péremption, prix | Responsable stock |
| 02 | Criblage de la terre (Campagne en vrac) | Terre brute (kg) | Terre criblée utilisable en stock + déchets | Quantité entrée, utilisable, perte/déchet, emplacement, n° de campagne `RUN-...` | Responsable production |
| 03 | Préparation du mélange (Campagne en vrac) | Terre criblée, sable, amendements selon recette | Substrat en stock (kg) | Recette approuvée, quantités réelles pesées, perte, coût unitaire résultant | Responsable production |
| 04 | Remplissage des sachets (Opération de lot) | Substrat + sachets vides du stock | Sachets remplis dans le lot | Nombre de sachets bons et abîmés, substrat consommé, emplacement | Responsable production |
| 05 | Semis direct (Opération de lot) | Sachets remplis + lot de semences | Sachets semés dans le lot | Lot de semences, sachets semés, graines par sachet, grammes sortis, ressemis | Responsable production |
| 06 | Entretien agronomique (Phase 4a) | Eau, engrais, traitements, travail | Lot en croissance | Arrosage, fertilisation, traitement, désherbage, cernage des racines | Agronome / Ouvrier |
| 07 | Germination et contrôle qualité (Phase 4b) | Lot en croissance | Comptages de levée et contrôles qualité | Méthode (intégrale ou échantillon), sachets inspectés, levés, sains, faibles, rejetés, causes de perte, instantané des critères de l'essence | Agronome (`quality.approve`) |
| 08 | Stock de plants prêts et clôture (Phase 4b) | Plants sains validés | Stock de plants prêts (`nursery_stock`), transferts, pertes, clôture | Répartition par emplacement, mouvements d'entrée prête, transferts, pertes, ajustements, clôture automatique ou forcée | Agronome (`quality.approve`) / Responsable production (`batch.approve`) |

### Points importants par étape

- **Réception :** la terre et le sable sont saisis au poids. S’il existe un pont-bascule, on enregistre le poids brut et le poids à vide. Le transport peut être intégré au coût de la matière selon la politique `costing.include_transport_in_material`.
- **Criblage :** réalisé en vrac (`RUN-{YYYY}-{#####}`) indépendamment des lots de plants. La terre brute et la terre criblée constituent deux matières distinctes (`outputMaterialId ≠ inputs.materialId`). Le coût d'entrée total est intégralement imputé sur la quantité utilisable en sortie (les pertes augmentent le coût unitaire du lot obtenu).
- **Mélange :** exécuté en vrac selon une recette approuvée (`soil_recipes`). Les quantités réelles consommées sont saisies et peuvent différer de la théorie ; tout dépassement est encadré par la politique `production.over_consumption`. Le coût de revient du substrat au kilogramme découle de la somme des valeurs des composants divisée par le poids obtenu.
- **Remplissage :** opération rattachée à un lot de production spécifique. Les sachets sortis du stock englobent les bons et les abîmés (`bons + abîmés`). Le substrat est déduit du stock au poids standard du sachet (`bons × fillWeightG`) ou selon le poids réel saisi.
- **Semis :** le semis s'effectue directement dans les sachets remplis et cible obligatoirement un **lot de semences** précis (`seed_lot_id`). Les graines sont converties en grammes selon le profil semences de l'essence (`seedsPerKg`). Les sachets semés ne peuvent excéder les sachets remplis disponibles.
- **Ressemis :** si des graines n'ont pas levé, une nouvelle opération de semis marquée `resowing = true` consomme de nouvelles semences du lot sans exiger de nouveaux sachets et sans être bloquée par le plafond de remplissage.
- **Fin de production :** dès qu'au moins une opération de semis est enregistrée, le lot quitte la phase de production pour devenir un lot `growing` (en croissance).
- **Entretien agronomique (Phase 4a) :** dès qu'un lot entre en croissance (`growing`) ou reçoit un ressemis, ses tâches d'entretien (`care_schedules`) sont automatiquement générées depuis les programmes actifs de l'essence ou généraux. Les tâches sont réparties en aujourd'hui (`today`), en retard (`late`, selon la date en Algérie) et à venir (`upcoming` sur 7 jours). L'exécution est enregistrée via un registre d'entretien (`care_records`) pouvant couvrir un ou plusieurs lots d'une zone (emplacement). L'arrosage permet la saisie optionnelle du volume d'eau en litres (avec 3 décimales). Les engrais et traitements sont déduits du stock via un mouvement `production_out` lié au registre. Les ouvriers participants sont consignés et rémunérés selon les règles de salaire (`wage_rules`) de la tâche (irrigation, traitement, désherbage, etc.).
- **Comptages de germination (Phase 4b) :** enregistrement de la levée à une date donnée. La méthode peut être intégrale (`full`) ou par échantillon (`sample`, taux issu de la politique `quality.count_method`, configurable entre 1 % et 100 %). L'agronome saisit les sachets inspectés et les sachets germés ($\le$ inspectés). En méthode intégrale, le nombre estimé de sachets germés égale le nombre observé ; en échantillon, l'estimation globale du lot est extrapolée par arrondi au plus proche (`roundHalfAwayFromZero(germés × sachets_semés ÷ inspectés)`). Le taux de germination est `germés ÷ inspectés`. Le dernier comptage approuvé (`quality.approve`) fige le chiffre officiel de germination du lot. Les sachets non germés peuvent faire l'objet d'un ressemis.
- **Contrôles qualité et répartition en stock prêt (Phase 4b) :** évaluation des plants par rapport aux critères d'aptitude de l'essence (`quality_criteria` : âge minimum en jours, hauteur minimale en cm, diamètre au collet en mm, critères racinaires, durée d'endurcissement en jours) affichés sous forme de liste de vérification. La saisie impose une arithmétique rigoureuse : `inspectés = sains + faibles + rejetés` (entiers $\ge 0$, `inspectés > 0`). Pour les plants rejetés, les causes de mortalité ou rebut sont ventilées par motif (`disease`, `drought`, `pests`, `damage`, `other`), la somme des pertes devant être inférieure ou égale au nombre de rejetés. En contrôle par échantillon, le nombre de plants sains pour le lot disponible est extrapolé par `roundHalfAwayFromZero(sains × sachets_disponibles ÷ inspectés)`. Le démarrage d'un contrôle bascule le lot de `growing` à `quality_review`. L'approbation par un agronome (`quality.approve`) avec au moins un plant sain (`healthy > 0`) génère des mouvements de stock `ready_in` répartissant les plants sains estimés sur 1 à 10 emplacements physiques saisis par l'utilisateur (la somme des quotes-parts devant égaler exactement l'estimation saine), et fait passer le lot à l'état `ready`. Les plants faibles restent en culture dans le lot (`growing`) : un même lot peut ainsi faire l'objet de contrôles qualité échelonnés dans le temps (disponibilité partielle ou readiness progressive). Si un contrôle approuve 0 plant sain, le lot retourne à l'état `growing`.
- **Gestion du stock de plants prêts et clôture de lot (Phase 4b) :** les soldes sont tenus par couple (lot, emplacement) dans `nursery_stock` en quantité physique disponible (`on_hand`) et réservée (`reserved` pour les commandes de vente de la phase 5). Les mouvements (`nursery_stock_movements`) sont strictement append-only : entrées de plants prêts (`ready_in`), transferts entre emplacements distincts (`transfer_out` et `transfer_in`), déclarations de perte avec motif obligatoire (`loss` : `disease`, `drought`, `pests`, `damage`, `closing`, `other`), et ajustements d'inventaire (`adjustment`). Le solde disponible ne peut jamais devenir négatif. Un lot à l'état `ready` se clôture automatiquement dès que son stock physique disponible atteint zéro (`Σ on_hand = 0`). Une clôture manuelle forcée est également possible (requiert `batch.approve`) en saisissant une note explicative obligatoire de réconciliation, laquelle apure le reliquat de stock disponible en mouvement de perte (`loss` avec le motif `"closing"`).

## Règles opérationnelles

- **Dissociation vrac et lots :** le criblage et le mélange ne sont pas des opérations de lot ; ils constituent des campagnes de production de stock vers stock. Les lots de plants consomment le substrat et les sachets disponibles dans les magasins de la pépinière.
- **Traçabilité des semences :** chaque semis est adossé à un lot de graines tracé en stock, garantissant l'origine, la date de péremption et le taux de germination historique.
- **Gestion des ressemis :** les sachets non germés peuvent être ressemés ; l'opération porte l'indicateur « ressemis », ce qui évite de fausser le compte des sachets physiques du lot.
- **Immuabilité et annulation par contre-passation :** aucune écriture validée n'est supprimée directement. L'annulation d'une campagne ou d'une opération génère des mouvements de stock opposés au coût figé d'origine. Si le stock généré a déjà été consommé en aval, l'annulation est bloquée jusqu'à résolution de la dépendance.
- **Comptages distincts :** la traçabilité maintient des compteurs étanches : sachets remplis bons vs abîmés → sachets semés initiaux → ressemis → plants en croissance → plants prêts en pépinière.
- **Idempotence et mutualisation de l'entretien :** la génération des tâches d'entretien est strictement idempotente par lot, étape de programme et date d'échéance. Un registre d'entretien peut mutualiser l'intervention sur toute une zone regroupant plusieurs lots en croissance ; la consommation des matières et les charges de main-d'œuvre sont réparties proportionnellement au nombre de sachets semés de chaque lot.
- **Arithmétique stricte des contrôles :** la somme des plants sains, faibles et rejetés doit égaler exactement les sachets inspectés. La somme des causes de perte ne peut excéder les rejetés. La répartition sur les emplacements de stock prêt doit égaler rigoureusement le nombre de plants sains estimés.
- **Disponibilité partielle et dégressivité :** un lot de plants peut être mis en stock prêt par vagues successives. Les plants sains quittent le lot pour le stock prêt (`nursery_stock`), tandis que les plants jugés faibles poursuivent leur croissance jusqu'au prochain contrôle.
- **Immuabilité du stock de pépinière :** le journal `nursery_stock_movements` est protégé contre toute modification ou suppression (`UPDATE` et `DELETE` interdits). Tout mouvement de transfert, d'ajustement ou de perte est tracé de manière indélébile avec motif obligatoire, et le solde physique ne peut jamais être négatif.
- **Clôture et réconciliation :** la clôture d'un lot garantit qu'aucun plant fantôme ne subsiste dans le système : soit le lot est totalement écoulé ou éliminé (`Σ on_hand = 0`), soit le superviseur acte la clôture forcée avec une note explicative apurant le reliquat.

## Comparaison avec le cycle type des pépinières forestières

| Aspect | Cycle type en pépinière forestière | Pratique de cette pépinière |
|---|---|---|
| Lieu du semis | Planches de semis puis repiquage en sachets, ou semis direct | **Semis direct en sachets** — pas d’étape de repiquage |
| Substrat | Terre + sable + matière organique/compost, parfois substrats commerciaux | Terre criblée + sable + engrais/amendements selon la recette préparée en vrac |
| Prétraitement des graines | Trempage, scarification, stratification selon l’essence | Réglé par essence dans la fiche semences (`seed_profiles`) |
| Démariage | Garder un seul plant si plusieurs graines germent | Règle paramétrable par essence (phase 4) |
| Cernage des racines | Déplacement périodique des sachets ou taille des racines sortantes | Enregistré comme opération d’entretien du programme (phase 4) |
| Endurcissement | Réduction de l’arrosage et de l’ombrage avant plantation | La durée d’endurcissement fait partie des critères qualité par essence (phase 4) |
| Critères de livraison | Âge, hauteur, diamètre au collet, équilibre racines/tige | Réglés par essence dans `quality_criteria` (phase 4) |

**Conclusion :** le cycle de cette pépinière est plus court qu’un cycle avec repiquage et économise de la main-d’œuvre, mais le coût en semences peut être plus élevé (deux graines ou plus par sachet) ; il faut donc suivre précisément le nombre de graines par sachet et le taux de germination.

## Ce qui varie selon chaque pépinière

Tous les chiffres de ce cycle se règlent dans les paramètres et ne sont pas figés dans le système :

- Dimensions des sachets et poids de remplissage → `sachet_types`
- Recettes et proportions → `soil_recipes`
- Graines au kilo et taux de germination → `seed_profiles`
- Politiques de surconsommation et tolérances → `tenant_policies` (`production.over_consumption`)
- Tarifs et bases de rémunération par tâche → `wage_rules` (phase 3b)
- Programmes d’arrosage et de fertilisation → `care_programs` (phase 4)
- Critères de disponibilité → `quality_criteria` (phase 4)

Détails dans [10-saas-settings](10-saas-settings.md).
