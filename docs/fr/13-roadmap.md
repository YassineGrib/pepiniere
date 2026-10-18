---
title: Feuille de route
lang: fr
---

# Feuille de route

## Phases

Chaque phase a son propre plan d’implémentation dans `docs/superpowers/plans/`.

| Phase | Livrables | Critères d’acceptation | Statut |
|---|---|---|---|
| 0 | Documentation bilingue (`docs/ar`, `docs/fr`), monorepo issu du modèle Nexora, retrait des modules CRM | — | Terminée |
| 1 | Base de données + RLS, Better Auth + pépinières + rôles, arabe/français et RTL, structure des paramètres, catalogues, politiques, moteur de questionnaire + éditeur + démarrage | AC-12, AC-14, AC-16, AC-17, AC-18 | Terminée |
| 2 | Stock et achats | AC-01, AC-02, AC-13 | Terminée |
| 3 | Production : lots, criblage, mélange, remplissage, semis, ouvriers et salaires | AC-03, AC-04, AC-05, AC-06 | Terminée |
| 4 | Programmes et plannings d’entretien, contrôles qualité | AC-07, AC-08 | Terminée |
| 5 | Coûts, stock de plants, ventes, livraisons, paiements, tableau de bord et rapports, exports | AC-09, AC-10, AC-11, AC-15 + scénario de bout en bout | Terminée (5a coûts, 5b commerce, 5c tableau de bord, rapports, exports et sauvegardes) |

## La phase 0 en détail

- Vérificateur de documentation `scripts/check-docs.mjs` (`npm run docs:check`).
- Monorepo (Turborepo) issu du modèle Nexora : `apps/web` et `packages/ui`.
- Renommage en « Pépinière ERP » et retrait des modules leads/deals/contacts/companies (conservés comme référence dans le dossier du modèle).
- Documents 00–13 en arabe et en français.

**Points reportés à la phase 1 :**

- Activer `noUncheckedIndexedAccess` puis corriger les erreurs lint restantes héritées du modèle.
- Réécrire les textes de la page d’accueil (ils décrivent encore un CRM).
- Ajouter Vitest à `apps/web`.

## Prochaines étapes avec le client

Inutile de réunir tous les chiffres d’un coup. Les trois données prioritaires :

1. **Photos des sachets avec leurs mesures** (longueur, largeur, épaisseur, poids de remplissage, prix).
2. **Liste des essences et des semences avec leurs prix** (graines par kg et taux de germination si connus).
3. **Historique complet d’un lot du début à la fin** (sachets remplis, semés, germés, sains, durée).

Ces données permettent de tester la logique de production et de coût avant de construire tout le système, et constituent les premières réponses au questionnaire (voir [11-questionnaire](11-questionnaire.md)).
