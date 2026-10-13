---
title: Écrans
lang: fr
---

# Écrans

Tous les écrans sont construits avec les composants du modèle Nexora. Les composants présents dans l’application se trouvent dans `apps/web/src/components/…` ; les modèles CRM retirés de l’application (leads, deals, companies, contacts) sont conservés comme référence dans `nexoratanstack-10/main-files/nexora-crm/apps/web/src/components/<module>`.

## Écrans par groupe

| Groupe | Écran | Fonctions | Modèle du template réutilisé |
|---|---|---|---|
| Public | Connexion, inscription, récupération, 2FA, acceptation d’invitation | Authentification et adhésion à une pépinière | `components/auth/*` |
| Public | Questionnaire de démarrage | Sections, progression « 3 / 27 », enregistrer et reprendre, appliquer | `leads/new-leads/*` (formulaire par sections) |
| Vue d’ensemble | Tableau de bord | Sachets remplis aujourd’hui, lots en croissance, tâches d’entretien en retard, stock bas, plants prêts, graphique de production, tâches à venir | `components/dashboard/*` |
| Production | Liste des lots | Tableau avec filtres, recherche et pagination | `leads/leads-table.tsx` + toolbar + columns |
| Production | Tableau des lots par statut | Kanban par colonnes de statut | `deals/pipeline/*` |
| Production | Détail du lot | Onglets (voir ci-dessous) | `companies/details/*` |
| Production | Nouveau lot | Formulaire : essence, sachet, recette, quantité, emplacement | `leads/new-leads/*` |
| Opérations | Criblage, mélange, remplissage, semis | Formulaires de saisie rapide (Sheet) adaptés au mobile | `activities/create-activity-sheet.tsx` |
| Entretien | Calendrier d’entretien | Tâches dues et en retard, saisie de l’exécution | `components/calendar/*` |
| Qualité | Contrôles | Liste + formulaire de saisie + photos | `activities/*` |
| Stock | Matières et soldes, lots, mouvements, inventaires, achats et réceptions, fournisseurs | Tableaux + formulaires | `companies/*` (tableau + sheet + suppression) |
| Main-d’œuvre | Ouvriers | Données, type, statut | `components/team/*` |
| Main-d’œuvre | Saisies de travail et salaires | Dû, payé, restant | `leads/leads-table.tsx` |
| Commerce | Stock de plants, clients, commandes, livraisons, paiements | Tableaux + détails + formulaires | `deals/*`, `contacts/*` |
| Analyse | Rapports | Production, ouvriers, stock, financier et agronomique | `components/reports/*` |
| Administration | Paramètres | Voir ci-dessous | `components/settings/*` |
| Administration | Journal d’audit | Tableau filtrable | `leads/leads-table.tsx` |

## Détail de l’écran du lot de production

| Onglet | Contenu |
|---|---|
| Vue d’ensemble | Essence, type de sachet, quantité visée, statut, emplacement, lot parent/enfants |
| Matières | Recette et version, matières consommées, quantités réelles et leur coût |
| Opérations | Criblage, mélange, remplissage et semis avec dates d’exécution et statuts |
| Ouvriers | Tâches, quantités, tarifs et salaires |
| Entretien | Échéances d’arrosage, de fertilisation et de traitement et historique d’exécution |
| Qualité | Germination, pertes, contrôles et décisions de validation |
| Coûts | Coût cumulé par étape, coût par sachet et par plant sain |
| Historique | Toutes les modifications, validations et transitions |

## Paramètres

Même modèle que le template (`settings-sidebar.tsx` + `settings-content.tsx`), avec la section dans l’URL (`/settings/$section`) :

| Groupe | Sections |
|---|---|
| Compte | Profil, sécurité, apparence, langue |
| Pépinière | Général, membres et rôles, facturation |
| Production | Sachets, matières, recettes, essences et semences, traitements, programmes d’entretien, critères qualité |
| Main-d’œuvre | Règles de rémunération |
| Commerce | Listes de prix, emplacements |
| Règles | Politiques, unités, numérotation |
| Questionnaire | Réponses et réapplication |

Chaque page de catalogue suit le modèle : tableau + barre d’outils + formulaire Sheet + boîte de suppression (`companies/*`).

## Console du propriétaire de la plateforme

| Écran | Fonctions |
|---|---|
| Locataires | Liste des pépinières, offre, statut, date de création |
| Offres | Limites et tarifs |
| Modèles de questionnaire | Éditeur de sections et de questions (glisser pour réordonner), textes arabe/français, choix de la liaison aux paramètres, publication d’une nouvelle version |

## Remarques générales

- Tous les écrans sont responsives ; les formulaires d’opérations sont conçus pour une utilisation sur mobile sur le terrain.
- L’interface s’affiche selon les permissions, mais c’est le serveur qui les impose.
- L’export Excel/PDF et l’impression des étiquettes de lot sont prévus en phase 5.
