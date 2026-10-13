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
| Stock | Soldes des matières, lots, journal des mouvements (formulaires entrée initiale, sortie, transfert, ajustement, rebut et annulation), inventaires | Tableaux + panneaux latéraux (Sheet) + dialogues de confirmation | `components/stock/*` (balances, lots, movements, counts) |
| Main-d’œuvre | Ouvriers | Données, type, statut | `components/team/*` |
| Main-d’œuvre | Saisies de travail et salaires | Dû, payé, restant | `leads/leads-table.tsx` |
| Commerce | Stock de plants, clients, commandes, livraisons, paiements | Tableaux + détails + formulaires | `deals/*`, `contacts/*` |
| Analyse | Rapports | Production, ouvriers, stock, financier et agronomique | `components/reports/*` |
| Administration | Paramètres | Voir ci-dessous | `components/settings/*` |
| Administration | Journal d’audit | Tableau filtrable | `leads/leads-table.tsx` |

## Détail du groupe Stock

Le menu **Stock** regroupe quatre écrans principaux pour la gestion et le suivi des matières premières :

### 1. Soldes (`/stock`)
- **Vue d'ensemble :** tableau synthétique par matière et par emplacement, avec ligne de total et dépliage vers le détail par lot.
- **Indicateurs et alertes :** badges visuels pour stock bas (solde total < seuil `min_stock`), lot périmé ou lot arrivant à expiration sous 30 jours.
- **Filtres :** recherche par matière, sélection d'emplacement et filtre rapide « Stock bas uniquement ».
- **Confidentialité des coûts :** les colonnes de coût unitaire et de valeur totale du stock ne sont visibles que si l'utilisateur possède la permission `stock.receive` ou `reports.view.finance`. Pour les autres rôles, ces colonnes sont masquées et leurs données sont exclues de la réponse du serveur.

### 2. Lots (`/stock/lots`)
- **Traçabilité détaillée :** liste des lots par matière avec code de lot, date de réception, date d'expiration, taux de germination (pour les semences) et quantité en stock. Les lots créés automatiquement pour les matières sans suivi (`AUTO-...`) sont identifiés ou masqués.
- **Filtres :** filtre par matière et option pour inclure les lots épuisés (solde à zéro).
- **Coûts :** la colonne du coût unitaire d'achat est soumise aux mêmes permissions financières (`stock.receive` ou `reports.view.finance`).

### 3. Mouvements (`/stock/movements`)
- **Journal d'audit :** historique chronologique de tous les mouvements validés (triés du plus récent au plus ancien), avec filtres par matière, emplacement, type de mouvement et intervalle de dates.
- **Panneau de saisie (`movement-sheet`) :** bouton d'action affichant les formulaires de mouvement autorisés selon les permissions de l'utilisateur :
  - **Entrée initiale (`opening`) :** requiert `stock.adjust` ; saisie de la matière, de l'emplacement, de la quantité et de son unité, du prix unitaire d'achat en DZD (converti au coût unitaire de base) ; crée un nouveau lot (code obligatoire si `tracks_lots`, date de péremption si `tracks_expiry`).
  - **Sortie / Consommation (`issue`) :** requiert `stock.issue` ; pour les matières avec suivi, sélection du lot assistée par suggestion (péremption la plus proche d'abord, puis réception la plus ancienne) ; pour les matières sans suivi, déduction automatique selon l'ordre FIFO (avec division automatique en plusieurs lignes de mouvements si le lot le plus ancien ne suffit pas).
  - **Transfert (`transfer`) :** requiert `stock.issue` ; sélection de l'emplacement d'origine et d'un emplacement de destination distinct, du lot et de la quantité ; génère deux mouvements liés (`transfer_out` et `transfer_in`) au même coût unitaire au sein du même groupe.
  - **Ajustement (`adjustment`) :** requiert `stock.adjust` ; saisie d'une quantité signée (positive pour ajouter du stock dans un lot cible, négative pour réduire) et d'un motif textuel obligatoire.
  - **Mise au rebut (`scrap`) :** requiert `stock.adjust` ; sortie de stock avec motif obligatoire parmi `damaged` (abîmé), `expired` (périmé) ou `other` (autre), avec mise en avant des lots périmés.
  - **Annulation (`reverse`) :** action sur la ligne du journal ouvrant un dialogue de confirmation (`reverse-dialog`) avec motif textuel obligatoire ; crée des mouvements inverses à coût figé pour l'ensemble du groupe d'origine ; refusée si le mouvement est déjà annulé ou si la contre-passation entraîne un solde négatif non autorisé. Requiert `stock.adjust`.
  - **Idempotence :** chaque ouverture du panneau génère une clé d'idempotence unique (`idempotency_key`) ; le bouton d'envoi est désactivé pendant le traitement pour éviter toute double soumission.
- **Affichage des montants :** colonnes de coût et de valeur masquées sans droits financiers.

### 4. Inventaires (`/stock/counts` et `/stock/counts/$id`)
- **Gestion des campagnes :** liste des sessions d'inventaire avec statut (`draft`, `posted`, `cancelled`), emplacement ciblé (ou tous), date de lancement et date de clôture.
- **Démarrage d'un inventaire :** dialogue de création avec choix de l'emplacement et libellé optionnel ; capture un instantané immédiat des soldes système (`system_qty`) pour toutes les lignes actives concernées. Requiert `stock.adjust`.
- **Éditeur de comptage :** tableau interactif des lignes d'inventaire affichant la quantité système de départ, le champ de saisie de la quantité physique comptée, et le calcul en direct de l'écart (avec coloration visuelle). Bouton pour ajouter une ligne relative à un lot ou une matière non répertoriée (quantité système initialisée à zéro).
- **Validation (`Post`) :** applique les ajustements calculés par différence entre la quantité comptée et l'instantané initial (`counted - system`), préservant ainsi les mouvements intervenus en parallèle pendant la session d'inventaire. L'inventaire passe à l'état `posted` (verrouillé en lecture seule avec lien vers les mouvements générés). Requiert `stock.adjust`.
- **Annulation (`Cancel`) :** abandonne l'inventaire sans impacter les soldes.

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
