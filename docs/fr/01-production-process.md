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
| 07 | Germination et contrôle qualité (Phase 4) | Lot en croissance | Comptages germés/sains/faibles/rejetés | Méthode de comptage, résultats, causes, photos, responsable | Agronome |
| 08 | Tri et mise en vente (Phase 4) | Plants sains | Stock de plants prêts | Quantité validée, emplacement, statut de vente | Responsable production |

### Points importants par étape

- **Réception :** la terre et le sable sont saisis au poids. S’il existe un pont-bascule, on enregistre le poids brut et le poids à vide. Le transport peut être intégré au coût de la matière selon la politique `costing.include_transport_in_material`.
- **Criblage :** réalisé en vrac (`RUN-{YYYY}-{#####}`) indépendamment des lots de plants. La terre brute et la terre criblée constituent deux matières distinctes (`outputMaterialId ≠ inputs.materialId`). Le coût d'entrée total est intégralement imputé sur la quantité utilisable en sortie (les pertes augmentent le coût unitaire du lot obtenu).
- **Mélange :** exécuté en vrac selon une recette approuvée (`soil_recipes`). Les quantités réelles consommées sont saisies et peuvent différer de la théorie ; tout dépassement est encadré par la politique `production.over_consumption`. Le coût de revient du substrat au kilogramme découle de la somme des valeurs des composants divisée par le poids obtenu.
- **Remplissage :** opération rattachée à un lot de production spécifique. Les sachets sortis du stock englobent les bons et les abîmés (`bons + abîmés`). Le substrat est déduit du stock au poids standard du sachet (`bons × fillWeightG`) ou selon le poids réel saisi.
- **Semis :** le semis s'effectue directement dans les sachets remplis et cible obligatoirement un **lot de semences** précis (`seed_lot_id`). Les graines sont converties en grammes selon le profil semences de l'essence (`seedsPerKg`). Les sachets semés ne peuvent excéder les sachets remplis disponibles.
- **Ressemis :** si des graines n'ont pas levé, une nouvelle opération de semis marquée `resowing = true` consomme de nouvelles semences du lot sans exiger de nouveaux sachets et sans être bloquée par le plafond de remplissage.
- **Fin de production :** dès qu'au moins une opération de semis est enregistrée, le lot quitte la phase de production pour devenir un lot `growing` (en croissance).
- **Entretien agronomique (Phase 4a) :** dès qu'un lot entre en croissance (`growing`) ou reçoit un ressemis, ses tâches d'entretien (`care_schedules`) sont automatiquement générées depuis les programmes actifs de l'essence ou généraux. Les tâches sont réparties en aujourd'hui (`today`), en retard (`late`, selon la date en Algérie) et à venir (`upcoming` sur 7 jours). L'exécution est enregistrée via un registre d'entretien (`care_records`) pouvant couvrir un ou plusieurs lots d'une zone (emplacement). L'arrosage permet la saisie optionnelle du volume d'eau en litres (avec 3 décimales). Les engrais et traitements sont déduits du stock via un mouvement `production_out` lié au registre. Les ouvriers participants sont consignés et rémunérés selon les règles de salaire (`wage_rules`) de la tâche (irrigation, traitement, désherbage, etc.).
- **Germination, qualité et tri (Phase 4b) :** les étapes 07 et 08 (comptages de germination, contrôles qualité et mise en stock de vente) complètent le cycle aval.

## Règles opérationnelles

- **Dissociation vrac et lots :** le criblage et le mélange ne sont pas des opérations de lot ; ils constituent des campagnes de production de stock vers stock. Les lots de plants consomment le substrat et les sachets disponibles dans les magasins de la pépinière.
- **Traçabilité des semences :** chaque semis est adossé à un lot de graines tracé en stock, garantissant l'origine, la date de péremption et le taux de germination historique.
- **Gestion des ressemis :** les sachets non germés peuvent être ressemés ; l'opération porte l'indicateur « ressemis », ce qui évite de fausser le compte des sachets physiques du lot.
- **Immuabilité et annulation par contre-passation :** aucune écriture validée n'est supprimée directement. L'annulation d'une campagne ou d'une opération génère des mouvements de stock opposés au coût figé d'origine. Si le stock généré a déjà été consommé en aval, l'annulation est bloquée jusqu'à résolution de la dépendance.
- **Comptages distincts :** la traçabilité maintient des compteurs étanches : sachets remplis bons vs abîmés → sachets semés initiaux → ressemis → plants en croissance.
- **Idempotence et mutualisation de l'entretien :** la génération des tâches d'entretien est strictement idempotente par lot, étape de programme et date d'échéance. Un registre d'entretien peut mutualiser l'intervention sur toute une zone regroupant plusieurs lots en croissance ; la consommation des matières et les charges de main-d'œuvre sont réparties proportionnellement au nombre de sachets semés de chaque lot.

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
