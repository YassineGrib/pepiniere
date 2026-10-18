---
title: Critères d’acceptation
lang: fr
---

# Critères d’acceptation

## Critères d’acceptation de la première version (MVP)

La première version est prête à être validée lorsque les tests suivants réussissent :

| ID | Domaine | Critère |
|---|---|---|
| AC-01 | Achats et réception | On peut créer un achat, réceptionner les matières, créer les lots de matières et mettre à jour le stock avec les bonnes valeurs. |
| AC-02 | Unités | On peut saisir la terre en kilogrammes et l’afficher en tonnes, sans écart dans le stock. |
| AC-03 | Recette de mélange | On peut définir et versionner une recette, exécuter un mélange et enregistrer les matières consommées et la quantité produite. |
| AC-04 | Tailles de sachets | On peut définir plusieurs tailles de sachets, rattacher chaque lot à la bonne taille et calculer la consommation de sachets. |
| AC-05 | Traçabilité des lots | On peut ouvrir un lot et voir toutes les opérations, matières, ouvriers, entretiens et contrôles qui lui sont liés. |
| AC-06 | Salaires variés | On peut calculer le criblage au poids, le remplissage à la pièce et l’entretien à l’heure ou à la tâche, selon les paramètres. |
| AC-07 | Arrosage et entretien | On peut créer un planning d’arrosage, afficher les tâches dues et saisir l’exécution réelle, le responsable et la date. |
| AC-08 | Germination et qualité | On peut saisir la germination et les pertes, valider le nombre de plants sains et empêcher les comptages de dépasser leurs limites logiques. |
| AC-09 | Coûts | Le lot affiche le coût des matières, de la main-d’œuvre et des frais, et calcule le coût du plant selon la quantité validée. |
| AC-10 | Ventes et réservations | On peut créer un devis/commande lié aux lots prêts (ex. 4 000 plants @ 45,00 DA = 180 000,00 DA), réserver atomiquement le stock disponible par ordre décroissant des planches (3 000 Planche A, 1 000 Planche B), refuser tout dépassement du disponible (disponible restant 1 200 plants), émettre un avertissement avec confirmation sur plafond de crédit, et libérer les réservations en cas d'annulation ou de clôture anticipée (close short). |
| AC-11 | Livraisons, facturation et marges | On peut livrer une commande en plusieurs fois (BL-1 2 500 plants figeant le coût instantané à 12,82 DA, puis BL-2 1 500 plants à 12,92 DA après soins), facturer au comptant avec droit de timbre fiscal de 1 % (113 625,00 DA), lettrer un encaissement bancaire (60 000,00 DA donnant un solde client de 53 625,00 DA), traiter un retour client avec crédit et routage (100 plants ajustant le solde à 49 125,00 DA) et réconcilier exactement la marge brute commerciale (128 570,00 DA puis 125 352,00 DA après retour). |
| AC-12 | Permissions | Toute action non autorisée est rejetée, même en appelant directement la fonction serveur. |
| AC-13 | Intégrité du stock | Des transactions simultanées ou une requête renvoyée ne déduisent jamais deux fois la même quantité. |
| AC-14 | Journal d’audit | Les validations, modifications, annulations et corrections sont enregistrées avec l’utilisateur, la date et la référence. |
| AC-15 | Responsive et sauvegardes | Les écrans principaux fonctionnent sur mobile (390 px) et ordinateur (1 280 px), et la restauration de sauvegarde est validée par test automatisé PGlite (`packages/db/src/backup/backup.test.ts`) et script de contrôle PostgreSQL (`scripts/backup-check.mjs`). |
| AC-16 | Questionnaire de démarrage | Une nouvelle pépinière complète le questionnaire et ses catalogues et politiques sont remplis à partir des réponses liées. |
| AC-17 | Modification du questionnaire | Le propriétaire de la plateforme modifie ou ajoute une question et publie une nouvelle version ; les pépinières existantes sont invitées à répondre uniquement à la nouvelle question. |
| AC-18 | Langues | L’interface est entièrement utilisable en arabe (RTL) et en français (LTR), sur mobile et ordinateur. |

## Scénario de bout en bout

Pour vérifier que les modules fonctionnent ensemble, la réconciliation complète des étapes 2 à 11 est automatisée au niveau dépôt par `packages/db/src/reports/scenario.test.ts`, tandis que la conformité visuelle et responsive de l’interface est validée par la checklist de navigation de bout en bout (Tâche 9) en français et en arabe sur mobile (390 px) et ordinateur (1 280 px) :

1. Inscrire une nouvelle pépinière, compléter et appliquer le questionnaire de démarrage.
2. Réceptionner une quantité de terre, un lot de semences et des sachets.
3. Créer un lot pour une essence forestière donnée.
4. Cribler la terre et enregistrer la perte et le salaire de l’ouvrier.
5. Mélanger le substrat et sortir les matières selon la recette.
6. Remplir un nombre défini de sachets, puis enregistrer le semis.
7. Effectuer l’arrosage et enregistrer les opérations d’entretien.
8. Saisir la germination et le contrôle, et valider les plants sains.
9. Créer la commande CMD-2026-00001 (4 000 plants @ 45,00 DA = 180 000,00 DA) et réserver les quantités sur les planches prêtes (3 000 sur Planche A, 1 000 sur Planche B ; disponible restant 1 200).
10. Émettre le premier bon de livraison BL-2026-00001 (2 500 plants sur Planche A) figeant le coût unitaire instantané à 12,82 DA, enregistrer un soin agronomique augmentant le coût à 12,92 DA, puis solder le reste par le bon BL-2026-00002 (500 sur Planche A, 1 000 sur Planche B) à 12,92 DA.
11. Émettre la facture FAC-2026-00001 au comptant (112 500,00 DA HT + 1 125,00 DA de timbre = 113 625,00 DA), enregistrer un virement bancaire de 60 000,00 DA (solde dû 53 625,00 DA), traiter un retour de 100 plants avec avoir de 4 500,00 DA (solde final 49 125,00 DA) et réconcilier la marge brute finale à 125 352,00 DA dans le journal d’audit.

**Condition :** les soldes des matières et des plants, les salaires et les coûts, ainsi que les quantités vendues et livrées doivent concorder, sans écart inexpliqué.

## Niveaux de test

| Niveau | Outil | Ce qui est testé |
|---|---|---|
| Unitaire | Vitest | Chaque fonction de `packages/domain` : unités, stock, coûts, salaires, prévision, machine à états, validation, application du questionnaire |
| Intégration | Vitest + PostgreSQL éphémère | Fonctions serveur, **test RLS prouvant que la pépinière A ne lit ni n’écrit les données de la pépinière B**, refus de permission par rôle, test de double sortie simultanée, restauration de sauvegarde (test PGlite `backup.test.ts` et script PostgreSQL `scripts/backup-check.mjs`) |
| Bout en bout | Réconciliation DB (`scenario.test.ts`) + Checklist de navigation | Le scénario ci-dessus (réconciliation comptable, stocks, coûts, ventes) + vérification responsive (390 px et 1 280 px) en arabe et en français |
| Documentation | `npm run docs:check` | Miroir des fichiers ar/fr et liaisons des questions du questionnaire |
