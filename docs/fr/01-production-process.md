---
title: Processus de production
lang: fr
---

# Processus de production

## Vue générale

```mermaid
flowchart LR
  A[01 Réception des intrants] --> B[02 Criblage de la terre]
  B --> C[03 Préparation du mélange]
  C --> D[04 Remplissage des sachets]
  D --> E[05 Semis direct]
  E --> F[06 Entretien et suivi]
  F --> G[07 Germination et contrôle qualité]
  G -->|nouveau contrôle| F
  G --> H[08 Tri et mise en vente]
  H --> I[Vente et livraison]
```

Chaque étape est enregistrée comme une **opération** rattachée à un lot de production, et génère automatiquement, de façon liée, des mouvements de stock et des saisies de travail (salaires).

## Les huit étapes

| # | Étape | Entrées | Sorties | Ce qui est enregistré | Rôle responsable |
|---|---|---|---|---|---|
| 01 | Réception des intrants | Terre, sable, sachets, semences, engrais, produits phytosanitaires | Lots de matières en stock | Poids, quantité, fournisseur, n° de lot, date de péremption, prix | Responsable stock |
| 02 | Criblage de la terre | Terre brute (kg) | Terre criblée utilisable + déchets | Quantité entrée, utilisable, perte, ouvrier, durée | Superviseur des ouvriers |
| 03 | Préparation du mélange | Terre criblée, sable, engrais/amendements | Substrat (kg) | Recette et version, quantités réelles, production, perte | Responsable production |
| 04 | Remplissage des sachets | Substrat + sachets vides | Sachets remplis | Sachets bons et abîmés, productivité de chaque ouvrier | Superviseur des ouvriers |
| 05 | Semis direct | Sachets remplis + lot de semences | Sachets semés | Essence, lot de semences, sachets semés, graines par sachet | Responsable production |
| 06 | Entretien et suivi | Eau, engrais, traitements, travail | Lot en croissance | Arrosage, fertilisation, traitement, désherbage, observations | Agronome |
| 07 | Germination et contrôle qualité | Lot en croissance | Comptages germés/sains/faibles/rejetés | Méthode de comptage, résultats, causes, photos, responsable | Agronome |
| 08 | Tri et mise en vente | Plants sains | Stock de plants prêts | Quantité validée, emplacement, statut | Responsable production |

### Points importants par étape

- **Réception :** la terre et le sable sont saisis au poids. S’il existe un pont-bascule, on enregistre le poids brut et le poids à vide. Le transport peut être intégré au coût de la matière selon la politique `costing.include_transport_in_material`.
- **Criblage :** la terre brute et la terre criblée peuvent être suivies comme deux matières distinctes en stock (deux emplacements).
- **Mélange :** une recette validée n’est jamais modifiée ; tout changement crée une nouvelle version. La consommation réelle est saisie même si elle diffère de la recette, et le dépassement suit la politique `production.over_consumption`.
- **Remplissage :** sachets sortis du stock = bons + abîmés. Le salaire de l’ouvrier est calculé sur la quantité produite ou acceptée selon la règle de rémunération.
- **Semis :** le semis est rattaché au **lot de semences** (et pas seulement à l’essence) pour tracer la qualité de la source.
- **Entretien :** il se répète selon le programme d’entretien ; ce n’est pas une étape unique.
- **Qualité :** les critères de disponibilité (âge, hauteur, diamètre au collet, racines, endurcissement) varient selon l’essence et se règlent dans les paramètres.
- **Tri :** le passage à « Prêt » ne signifie pas que les plants sont vendus, mais qu’ils sont disponibles à la réservation et à la vente.

## Règles opérationnelles

- Un lot peut être divisé en **sous-lots** lorsque les plants sont répartis ou déplacés vers d’autres emplacements, en conservant le numéro du lot d’origine (`parent_batch_id`). Le coût cumulé est réparti au prorata du nombre de sachets.
- L’arrosage, la fertilisation et les traitements **se répètent** selon le programme agronomique.
- Les sachets qui n’ont pas germé peuvent être ressemés ; on enregistre alors une nouvelle opération de semis sur le même lot, marquée « ressemis ».
- Aucune consommation ou mouvement validé n’est supprimé ; la correction se fait par un mouvement inverse documenté.
- Les comptages restent séparés : sachets remplis → semés → germés → plants sains → prêts à la vente.

## Comparaison avec le cycle type des pépinières forestières

| Aspect | Cycle type en pépinière forestière | Pratique de cette pépinière |
|---|---|---|
| Lieu du semis | Planches de semis puis repiquage en sachets, ou semis direct | **Semis direct en sachets** — pas d’étape de repiquage |
| Substrat | Terre + sable + matière organique/compost, parfois substrats commerciaux | Terre criblée + sable + engrais/amendements selon la recette |
| Prétraitement des graines | Trempage, scarification, stratification selon l’essence | Réglé par essence dans la fiche semences (`seed_profiles`) |
| Démariage | Garder un seul plant si plusieurs graines germent | Règle paramétrable par essence |
| Cernage des racines | Déplacement périodique des sachets ou taille des racines sortantes | Enregistré comme opération d’entretien du programme |
| Endurcissement | Réduction de l’arrosage et de l’ombrage avant plantation | La durée d’endurcissement fait partie des critères qualité par essence |
| Critères de livraison | Âge, hauteur, diamètre au collet, équilibre racines/tige | Réglés par essence dans `quality_criteria` |

**Conclusion :** le cycle de cette pépinière est plus court qu’un cycle avec repiquage et économise de la main-d’œuvre, mais le coût en semences peut être plus élevé (deux graines ou plus par sachet) ; il faut donc suivre précisément le nombre de graines par sachet et le taux de germination.

## Ce qui varie selon chaque pépinière

Tous les chiffres de ce cycle se règlent dans les paramètres et ne sont pas figés dans le système :

- Dimensions des sachets et poids de remplissage → `sachet_types`
- Recettes et proportions → `soil_recipes`
- Graines au kilo et taux de germination → `seed_profiles`
- Tarifs et bases de rémunération par tâche → `wage_rules`
- Programmes d’arrosage et de fertilisation → `care_programs`
- Critères de disponibilité → `quality_criteria`

Détails dans [10-saas-settings](10-saas-settings.md).
