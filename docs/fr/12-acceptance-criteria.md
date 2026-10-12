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
| AC-10 | Ventes | On peut créer une commande liée aux lots, réserver les quantités disponibles et empêcher de dépasser le stock. |
| AC-11 | Livraisons | On peut livrer une commande en plusieurs fois et suivre précisément les quantités livrées et restantes. |
| AC-12 | Permissions | Toute action non autorisée est rejetée, même en appelant directement la fonction serveur. |
| AC-13 | Intégrité du stock | Des transactions simultanées ou une requête renvoyée ne déduisent jamais deux fois la même quantité. |
| AC-14 | Journal d’audit | Les validations, modifications, annulations et corrections sont enregistrées avec l’utilisateur, la date et la référence. |
| AC-15 | Responsive et sauvegardes | Les écrans principaux fonctionnent sur mobile et ordinateur, et une restauration de sauvegarde réussit en environnement de test. |
| AC-16 | Questionnaire de démarrage | Une nouvelle pépinière complète le questionnaire et ses catalogues et politiques sont remplis à partir des réponses liées. |
| AC-17 | Modification du questionnaire | Le propriétaire de la plateforme modifie ou ajoute une question et publie une nouvelle version ; les pépinières existantes sont invitées à répondre uniquement à la nouvelle question. |
| AC-18 | Langues | L’interface est entièrement utilisable en arabe (RTL) et en français (LTR), sur mobile et ordinateur. |

## Scénario de bout en bout

Pour vérifier que les modules fonctionnent ensemble, un test réaliste est exécuté (Playwright) :

1. Inscrire une nouvelle pépinière, compléter et appliquer le questionnaire de démarrage.
2. Réceptionner une quantité de terre, un lot de semences et des sachets.
3. Créer un lot pour une essence forestière donnée.
4. Cribler la terre et enregistrer la perte et le salaire de l’ouvrier.
5. Mélanger le substrat et sortir les matières selon la recette.
6. Remplir un nombre défini de sachets, puis enregistrer le semis.
7. Effectuer l’arrosage et enregistrer les opérations d’entretien.
8. Saisir la germination et le contrôle, et valider les plants sains.
9. Créer une commande et réserver une quantité du lot.
10. Livrer une partie de la quantité puis compléter le reste.
11. Vérifier le stock restant, le coût final, la marge et le journal d’audit.

**Condition :** les soldes des matières et des plants, les salaires et les coûts, ainsi que les quantités vendues et livrées doivent concorder, sans écart inexpliqué.

## Niveaux de test

| Niveau | Outil | Ce qui est testé |
|---|---|---|
| Unitaire | Vitest | Chaque fonction de `packages/domain` : unités, stock, coûts, salaires, prévision, machine à états, validation, application du questionnaire |
| Intégration | Vitest + PostgreSQL éphémère | Fonctions serveur, **test RLS prouvant que la pépinière A ne lit ni n’écrit les données de la pépinière B**, refus de permission par rôle, test de double sortie simultanée |
| Bout en bout | Playwright | Le scénario ci-dessus, en arabe et en français, en format mobile et ordinateur |
| Documentation | `npm run docs:check` | Miroir des fichiers ar/fr et liaisons des questions du questionnaire |
