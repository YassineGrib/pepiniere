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
| Vue d’ensemble | Tableau de bord | Sachets remplis aujourd’hui, lots en croissance, tâches d’entretien en retard, alertes stock bas (`low-stock-card`), lots expirant bientôt (`expiring-lots-card`), plants prêts, graphique de production, tâches à venir | `components/dashboard/*` |
| Production | Liste des lots | Tableau avec filtres, recherche et pagination | `leads/leads-table.tsx` + toolbar + columns |
| Production | Tableau des lots par statut | Kanban par colonnes de statut | `deals/pipeline/*` |
| Production | Détail du lot | Onglets (voir ci-dessous) | `companies/details/*` |
| Production | Nouveau lot | Formulaire : essence, sachet, recette, quantité, emplacement | `leads/new-leads/*` |
| Opérations | Criblage, mélange, remplissage, semis | Formulaires de saisie rapide (Sheet) adaptés au mobile | `activities/create-activity-sheet.tsx` |
| Entretien | Calendrier d’entretien | Tâches dues et en retard, saisie de l’exécution | `components/calendar/*` |
| Qualité | Contrôles | Liste + formulaire de saisie + photos | `activities/*` |
| Stock | Soldes des matières, lots, journal des mouvements, inventaires, achats (liste, éditeur, dialogue de réception, historique avec annulation), catalogue des fournisseurs | Tableaux + panneaux latéraux (Sheet) + dialogues de confirmation | `components/stock/*` (balances, lots, movements, counts), `components/purchasing/*` (purchases-table, purchase-editor, receive-dialog) |
| Main-d’œuvre | Ouvriers | Données, type, statut | `components/team/*` |
| Main-d’œuvre | Saisies de travail et salaires | Dû, payé, restant | `leads/leads-table.tsx` |
| Commerce | Stock de plants, clients, commandes, livraisons, paiements | Tableaux + détails + formulaires | `deals/*`, `contacts/*` |
| Analyse | Rapports | Production, ouvriers, stock, financier et agronomique | `components/reports/*` |
| Administration | Paramètres | Voir ci-dessous | `components/settings/*` |
| Administration | Journal d’audit | Tableau filtrable | `leads/leads-table.tsx` |

## Détail du groupe Stock

Le menu **Stock** regroupe six écrans principaux pour la gestion et le suivi des matières premières, des approvisionnements et des fournisseurs :

### 1. Soldes (`/stock`)
- **Vue d'ensemble :** tableau synthétique par matière et par emplacement, avec ligne de total et dépliage vers le détail par lot.
- **Indicateurs et alertes :** badges visuels pour stock bas (solde total < seuil `min_stock`), lot périmé ou lot arrivant à expiration sous 30 jours.
- **Filtres :** recherche par matière, sélection d'emplacement et filtre rapide « Stock bas uniquement ».
- **Confidentialité des coûts :** les colonnes de coût unitaire et de valeur totale du stock ne sont visibles que si l'utilisateur possède la permission `stock.receive` ou `reports.view.finance`. Pour les autres rôles, ces colonnes sont masquées et leurs données sont exclues de la réponse du serveur.

### 2. Lots (`/stock/lots`)
- **Traçabilité détaillée :** liste des lots par matière avec code de lot, fournisseur d'origine, date de réception, date d'expiration, taux de germination (pour les semences) et quantité en stock. Les lots créés automatiquement pour les matières sans suivi (`AUTO-...`) sont identifiés ou masqués.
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

### 5. Achats (`/stock/purchases` et `/stock/purchases/$id`)
- **Liste des achats (`purchases-table`) :**
  - Tableau paginé avec recherche et filtres par statut (`draft`, `ordered`, `partially_received`, `received`, `cancelled`) et par fournisseur.
  - Colonnes affichées : numéro séquentiel (`number`, ex. `ACH-2026-00001`), fournisseur, date de commande (`ordered_at`), badge de statut, taux de réception cumulé (`receivedPct`), et montant total de la commande (visible uniquement avec `stock.receive` ou `reports.view.finance`, masqué sinon).
  - Bouton d'action « Nouvel achat » ouvrant l'éditeur de commande. Requiert `stock.receive`.
- **Éditeur d'achat (`purchase-editor`) :**
  - Modifiable exclusivement à l'état brouillon (`draft`) ; verrouillé en lecture seule dès le passage en commande (`ordered`, `partially_received`, `received`, `cancelled`).
  - *En-tête de commande :* sélection du fournisseur actif (menu déroulant avec indicateur obligatoire), date de commande (`orderedAt`), référence de facture externe (`supplierInvoiceRef`, max 60 caractères), frais de transport globaux en DZD (`transportCost`, défaut 0), et notes libres (max 500 caractères).
  - *Lignes d'articles (1 à 100 articles) :* sélection de la matière active, quantité commandée (`qty > 0`), unité de saisie restreinte à la dimension physique de la matière (masse, volume, comptage), prix unitaire d'achat en DZD par unité de saisie (`unitPrice ≥ 0`), et calcul automatique en direct du montant de ligne.
  - *Bloc des totaux :* synthèse affichant le total des articles, les frais de transport et le montant total général (soumis à la visibilité financière).
  - *Actions selon le statut :*
    - **Brouillon (`draft`) :** « Enregistrer le brouillon », « Passer commande » (`Order` : verrouille les articles et fige la quote-part de transport par unité `transport_cost_micro` si la politique `costing.include_transport_in_material` est active), « Acheter et réceptionner » (`Receive now` : ordonnance et réceptionne intégralement en une transaction atomique pour les achats comptants), « Annuler » (`Cancel`).
    - **Commandé (`ordered`) :** « Réceptionner » (`Receive` : ouvre le dialogue de réception), « Annuler » (`Cancel` : possible uniquement tant qu'aucune réception n'a eu lieu).
    - **Partiellement reçu (`partially_received`) :** « Réceptionner » (`Receive`), « Clôturer anticipé » (`Close short` : passe le statut à `received` avec `closed_short = true` lorsque le fournisseur ne livrera pas le reliquat).
    - **Reçu (`received`) ou Annulé (`cancelled`) :** consultation d'archive en lecture seule.
- **Dialogue de réception (`receive-dialog`) :**
  - Dialogue modal pour réceptionner tout ou partie des articles restants :
    - Pour chaque article avec reliquat : quantité à réceptionner (pré-remplie par défaut avec le solde restant dans l'unité de saisie de l'article), emplacement cible (menu déroulant avec choix obligatoire), code de lot (obligatoire pour matières suivies en lot), date de péremption (obligatoire si `tracks_expiry`), et taux de germination (pour les semences, 0–100 %).
    - Contrôle strict de sur-réception : la quantité saisie ne peut dépasser le restant dû de la ligne (`ordered - received`), sous peine de rejet immédiat affichant le solde disponible (`remaining`).
    - Idempotence : une clé unique (`idempotency_key`) est générée à l'ouverture du dialogue, empêchant tout double enregistrement en cas de double clic ou de re-soumission réseau.
- **Historique des réceptions :**
  - Section sous l'éditeur listant chronologiquement les réceptions enregistrées sur la commande :
    - Date et heure de réception, auteur, notes, et liste des lignes réceptionnées (lot, emplacement, quantité).
    - Bouton d'annulation (`Reverse`) sur chaque réception active : ouvre une boîte de dialogue exigeant un motif écrit (jusqu'à 200 caractères). L'annulation contre-passe les mouvements de stock via `reverseStock`, déduit les quantités reçues des articles (`received_qty`), et recalcule le statut de la commande (retour à `ordered` si le total reçu retombe à zéro, sinon `partially_received`). L'annulation est refusée si les matières ont déjà été consommées et entraîneraient un solde négatif non autorisé.

### 6. Fournisseurs (`/stock/suppliers`)
- **Gestion intégrée dans le menu Stock :** le catalogue des fournisseurs est géré directement dans Stock (et non dans les Paramètres SaaS), sous la responsabilité opérationnelle du responsable de stock (`stock.receive`).
- **Données du fournisseur :** nom (obligatoire, unique insensible à la casse, max 120 caractères), numéro de téléphone (max 40 caractères), adresse (max 200 caractères), notes (max 500 caractères), et statut actif/inactif.
- **Interface :** tableau avec recherche, filtrage par statut actif/inactif, barre d'outils, panneau latéral (Sheet) de création/modification, et désactivation douce (`active = false`) préservant l'intégrité référentielle des commandes et lots historiques.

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
| Règles | Politiques, unités, numérotation (formats des lots et des achats) |
| Questionnaire | Réponses et réapplication |

Chaque page de catalogue suit le modèle : tableau + barre d’outils + formulaire Sheet + boîte de suppression (`companies/*`).

## Console du propriétaire de la plateforme

| Écran | Fonctions |
|---|---|
| Locataires | Liste des pépinières, offre, statut, date de création |
| Offres | Limites et tarifs |
| Modèles de questionnaire | Éditeur de sections et de questions (glisser pour réordonner), textes arabe/français, choix de la liaison aux paramètres, publication d’une nouvelle version |

## Remarques générales

- **Cartes d'alertes du tableau de bord :**
  - *Stock bas (`low-stock-card`)* : affiche les matières dont le solde total disponible est inférieur au seuil `min_stock`, avec le stock actuel, le seuil d'alerte et un lien rapide vers `/stock?material=...`. Masquée sans permission de lecture du stock ; état vide explicite lorsque tous les stocks sont satisfaisants.
  - *Lots expirant bientôt (`expiring-lots-card`)* : répertorie les lots en stock (`on_hand > 0`) arrivant à péremption sous 30 jours, avec mise en évidence rouge pour les lots périmés. Masquée sans permission de lecture du stock ; état vide explicite en l'absence d'échéance proche.
- Tous les écrans sont responsives ; les formulaires d’opérations sont conçus pour une utilisation sur mobile sur le terrain.
- L’interface s’affiche selon les permissions, mais c’est le serveur qui les impose rigoureusement.
- L’export Excel/PDF et l’impression des étiquettes de lot sont prévus en phase 5.
