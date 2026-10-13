---
title: Vue d’ensemble du projet
lang: fr
---

# Vue d’ensemble du projet

## Définition du projet

Un ERP spécialisé dans la gestion de la production des pépinières forestières et de reboisement, proposé en SaaS multi-locataire : plusieurs pépinières peuvent s’inscrire, chacune avec ses données et ses paramètres totalement isolés.

Le système couvre la réception de la terre, du sable et des intrants, puis le criblage, le mélange, le remplissage des sachets et le semis direct, ensuite l’entretien agronomique et le suivi de la germination et de la croissance, jusqu’au tri des plants prêts, à leur vente et à leur livraison.

Il repose sur le **suivi par lot de production (Batch Tracking)** : chaque opération, chaque matière consommée, chaque ouvrier et chaque coût est rattaché à un lot, avec l’historique complet de chaque lot.

**Règle SaaS fondamentale :** aucune valeur propre à une pépinière n’est codée en dur. Tout ce que demande le questionnaire (dimensions des sachets, poids de remplissage, nombre de graines au kilo, taux de germination, tarifs de main-d’œuvre, recettes, critères qualité, méthode de calcul des coûts…) se trouve dans les **Paramètres** et reste modifiable. Le questionnaire lui-même est modifiable par le propriétaire de la plateforme (voir [10-saas-settings](10-saas-settings.md)).

## Objectifs

- Maîtriser le stock des matières premières et les mouvements de consommation.
- Standardiser les recettes de préparation du substrat.
- Enregistrer la productivité des ouvriers selon la nature de chaque tâche.
- Suivre chaque lot du semis jusqu’à la disponibilité à la vente.
- Calculer le coût réel du lot et le coût du plant sain.
- Surveiller les taux de germination, de perte et la qualité.
- Fournir des rapports opérationnels et financiers pour la prise de décision.

**Résultat visé :** un système qui montre à tout moment ce que l’on produit, qui travaille sur chaque lot, quelles matières ont été consommées, combien a coûté chaque étape et combien de plants sains sont disponibles à la vente, sans rupture entre production, stock, main-d’œuvre et coûts.

## Décisions retenues

| Sujet | Décision |
|---|---|
| Type de plantes | Arbres forestiers et de reboisement |
| Mode de culture | Semis direct en sachets |
| Unité de suivi | Lot de production (Batch) |
| Rémunération | Méthode différente selon la tâche |
| Mesure terre et sable | Au poids (stocké en grammes, affiché en kg ou tonnes) |
| Tailles de sachets | Plusieurs tailles selon l’essence |
| Irrigation | Programme planifié + saisie manuelle de l’exécution |
| Ventes et livraisons | Incluses dans la première version (MVP) |
| Plateforme | Application web responsive (PC, tablette, mobile) |
| Devise | Dinar algérien DZD |
| Modèle commercial | SaaS multi-locataire |
| Technologie | TanStack Start + React + PostgreSQL (voir [03-architecture](03-architecture.md)) |
| Langues | Arabe (par défaut, RTL) et français (LTR) |

## Hors périmètre de la première version

- Paie complète et fiscalité.
- Comptabilité légale intégrée.
- Application mobile native (l’interface responsive suffit au départ).
- Intégration avec des ponts-bascules ou des logiciels comptables externes.
- Fonctionnement hors ligne.

Ces fonctions pourront être ajoutées plus tard.

## Premier locataire

| Information | Valeur |
|---|---|
| Nom | Pépinière Ain Zaroug (pepiniere ain zaroug) |
| Superficie totale | 3 hectares |
| Superficie en production | 1 hectare |
| Autres informations | Collectées via le [questionnaire](11-questionnaire.md) |

## Critères de réussite

- Une nouvelle pépinière peut s’inscrire, remplir le questionnaire de démarrage puis arriver dans une application prête, dont les catalogues et politiques sont pré-remplis à partir de ses réponses.
- Chaque sujet du questionnaire reste modifiable ensuite dans les Paramètres, sans aucune modification du code.
- Les critères d’acceptation AC-01 à AC-18 sont validés, y compris le scénario de bout en bout (voir [12-acceptance-criteria](12-acceptance-criteria.md)).
- L’interface fonctionne en arabe (RTL) et en français (LTR), sur mobile et sur ordinateur.
- L’interface conserve le style du modèle Nexora (mêmes composants, même expérience utilisateur).
