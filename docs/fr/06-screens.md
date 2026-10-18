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
| Vue d’ensemble | Tableau de bord (`/dashboard`) | KPIs temps réel (production du jour, lots actifs, commandes à expédier, chiffre d'affaires du mois, créances clients) et cartes modulaires soumises aux permissions (`production-today-card`, `batches-status-card`, `orders-to-deliver-card`, `sales-month-card`, `receivables-card`, `cost-margin-card`, `late-care-card`, `ready-seedlings-card`, `low-stock-card`, `expiring-lots-card`) | `components/dashboard/*` |
| Production | Liste des lots (`/production/batches`) | Tableau avec filtres par statut et essence, recherche et pagination | `leads/leads-table.tsx` + toolbar + columns |
| Production | Fiche du lot (`/production/batches/$id`) | En-tête, planification (disponibilité), remplissages, semis, matières consommées, entretien, onglet Germination, onglet Qualité, onglet Coûts, clôture de lot, annulation, liens d'impression d'étiquette et de fiche de coût | `companies/details/*` + tables dédiées |
| Production | Liste des campagnes (`/production/runs`) | Tableau des campagnes de criblage/mélange, file d'approbation des surconsommations | `leads/leads-table.tsx` + tabs + badges |
| Production | Formulaires de campagne (`/production/runs/new-*`) | Formulaires de criblage (entrées, utilisable, déchet) et mélange (recette, taille, pesées réelles) | `leads/new-leads/*` |
| Entretien | Tâches d'entretien (`/care`), Registre d'entretien (`/care/records`) | Vue des tâches du jour, en retard et à venir, filtrage par zone et lot, dialogue d'enregistrement de l'entretien (eau, matières sorties du stock, ouvriers), historique des registres et annulation | `components/care/*`, `apps/web/src/routes/_admin.care.*` |
| Qualité (Phase 4b) | File d'approbation (`/quality`), comptages et contrôles | File des brouillons à approuver, formulaires de comptage de levée et de contrôle qualité avec liste de vérification des critères et répartition en stock prêt | `activities/*`, `components/quality/*` |
| Stock et Plants prêts | Soldes matières (`/stock`), lots, mouvements, inventaires, achats, fournisseurs, stock de plants prêts (`/nursery-stock` avec transferts, pertes, ajustements et journal) | Tableaux + panneaux latéraux (Sheet) + dialogues de confirmation | `components/stock/*`, `components/purchasing/*`, `components/nursery-stock/*` |
| Main-d’œuvre | Ouvriers (`/workers`), feuille de présence (`/workers/attendance`), clôture mensuelle (`/workers/payroll`), avances et paiements (`/workers/payments`), contrats à la tâche (`/workers/contracts`), travail à la tâche (`/workers/labor`), fiche ouvrier (`/workers/$id`) | Répertoire des ouvriers et conditions de paie, pointage journalier, clôture mensuelle, gestion financière des avances et paiements, gestion et suivi des contrats à la tâche, saisies et approbation du travail au rendement, décomptes périodiques | `components/wages/*`, `apps/web/src/routes/_admin.workers.*` |
| Coûts (Phase 5a) | Charges et frais (`/costs/expenses`), onglet Coûts de la fiche de lot | Journal des charges d'exploitation, clôture et répartition mensuelle des frais généraux, vue financière détaillée des lots | `leads/leads-table.tsx` + dialogues de répartition |
| Commerce (Phase 5b) | Clients (`/sales/customers`), devis et commandes (`/sales/orders`), livraisons (`/sales/deliveries`), factures (`/sales/invoices`), encaissements (`/sales/payments`), retours clients (`/sales/returns`) | Tableaux récapitulatifs + formulaires d'édition + assistants de sélection et dialogue d'imputation financière + documents d'impression PDF (devis `/print/quote/$id`, BL `/print/delivery/$id`, facture `/print/invoice/$id`) | `deals/*`, `contacts/*` |
| Analyse | Rapports (`/reports`) | 4 onglets : Production, Ouvriers, Stock et achats, Financier et agronomique avec filtres, limitation à 2 000 lignes et bouton d'export Excel (.xlsx) sur chaque tableau | `components/reports/*` |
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

## Détail du groupe Production

Le menu **Production** regroupe la gestion complète des lots de plants et des campagnes en vrac de transformation de substrat. Accessible aux utilisateurs possédant `batch.create`, `batch.approve` ou `reports.view.production` :

### 1. Liste des lots (`/production/batches`)
- **Vue d'ensemble :** tableau paginé des lots de production avec filtres par statut (`draft`, `planned`, `in_production`, `growing`, `cancelled`) et par essence (`speciesId`), avec recherche textuelle sur le numéro.
- **Colonnes :** numéro séquentiel du lot (format `numbering.batch_format`, ex. `NUR-2026-00001`), essence d'arbre (`tree_species`), type de sachet (`sachet_types`), quantité prévue (`plannedSachets`), sachets bons remplis (`filledGood`), sachets semés (`sown`), badge de statut, et date prévisionnelle de disponibilité (`expectedReadyDate`).
- **Dialogue « Nouveau lot » (`new-batch-dialog`) :** formulaire modal demandant l'essence d'arbre, le type de sachet, une recette de terreau indicative (optionnelle), le nombre de sachets prévus (> 0), l'emplacement de culture (planche/serre), une date prévisionnelle optionnelle et des notes. Requiert `batch.create`.

### 2. Fiche du lot de production (`/production/batches/$id`)
- **En-tête et barre d'actions :**
  - Informations de base (numéro, essence, format de sachet, statut, emplacement) avec badge visuel d'état.
  - **Action « Planifier » (`Plan`) :** exécute la vérification de disponibilité des ressources (`availabilityNeeds`) comparant les besoins théoriques calculés (substrat en kg, sachets vides, et semences en grammes selon le profil de graines) aux stocks actuellement disponibles en pépinière. Affiche un tableau récapitulatif où les éventuelles pénuries (`short`) sont surlignées en avertissement sans jamais bloquer l'enregistrement.
  - **Action « Terminer la production » (`Finish production`) :** disponible à l'état `in_production` dès qu'au moins une opération de semis a été enregistrée (`errors.production.noSowing` sinon). Fait basculer le lot à l'état `growing` et propose une date prête estimée dérivée du temps de germination de l'essence.
  - **Action « Clôturer le lot » (`Close batch`) :** disponible lorsque le lot est à l'état `ready`. Si le stock physique restant est nul (`Σ on_hand = 0`), la clôture s'exécute directement et passe le lot à `closed`. Si le lot possède encore du stock physique en pépinière (`on_hand > 0`), le dialogue exige la confirmation d'une clôture forcée (`force = true`) avec la saisie obligatoire d'une note de réconciliation (≤ 500 caractères) ; la validation apure atomiquement l'intégralité du stock disponible restant en mouvement de perte (`loss` avec le motif `"closing"`) et clôture le lot. La clôture annule automatiquement toutes les tâches d'entretien ouvertes du lot (`due` ou `postponed` → `skipped` avec motif `'Batch closed'`). Requiert la permission `batch.approve`.
  - **Action « Annuler le lot » (`Cancel batch`) :** ouvre une boîte de dialogue exigeant un motif écrit obligatoire (jusqu'à 200 caractères). L'annulation d'un lot est strictement refusée s'il subsiste du stock prêt en pépinière (`Σ on_hand > 0`, `errors.batch.hasReadyStock`). Requiert `batch.create` pour un lot en brouillon ou planifié ; requiert `batch.approve` pour un lot déjà démarré (`in_production` ou `growing`) et contre-passe en une seule transaction toutes ses opérations de remplissage et de semis.
- **Tableau des remplissages (`fillings-table`) :**
  - Liste chronologique des opérations de remplissage : date, nombre de sachets bons et abîmés, matière et emplacement des sachets vides, matière et emplacement du substrat, poids de substrat consommé, et badge de statut (`posted` / `cancelled`).
  - **Dialogue « Ajouter un remplissage » (`add-filling-dialog`) :** affiché et disponible uniquement lorsque le lot est à l'état `draft`, `planned` ou `in_production` (masqué dès que le lot passe en revue qualité, prêt, clôturé ou annulé). Permet de saisir la date, le nombre de sachets bons et abîmés (au moins un > 0), la sélection de la matière sachet et de son emplacement, la sélection du substrat et de son emplacement, la quantité de substrat en kg (pré-calculée par défaut via `bons × fillWeightG`, modifiable manuellement). La validation déduit les matières du stock via `production_out` et fait automatiquement passer un lot `draft` ou `planned` à `in_production`. Intègre la section Main-d'œuvre (`labor-section`) permettant d'enregistrer les ouvriers participants en mode équipe (répartition égale de la quantité collective avec plus fort reste) ou individuel (produit = bons + abîmés, accepté = bons, prime éventuelle) ; seuls les ouvriers au rendement (`piece`) sont rémunérés (`paid = true`), les autres sont enregistrés à montant nul (`paid = false`). Requiert `wages.record` en plus de `batch.create`.
  - **Bouton d'annulation d'opération (`Cancel`) :** ouvre une boîte de dialogue avec motif obligatoire. Masqué lorsque le lot est à l'état `quality_review`, `ready`, `closed` ou `cancelled` (le serveur refuserait l'annulation avec `BatchInvalidStatusError`). Contre-passe les mouvements de stock associés, annule automatiquement les saisies de travail liées dans la même transaction et réajuste immédiatement les compteurs du lot.
- **Tableau des semis (`sowings-table`) :**
  - Liste chronologique des opérations de semis : date, lot de semences utilisé, sachets semés, graines par sachet, graines totales, poids en grammes déduit, indicateur de ressemis, et badge de statut.
  - **Dialogue « Ajouter un semis » (`add-sowing-dialog`) :** l'ajout d'un semis initial est proposé uniquement aux statuts `draft`, `planned` ou `in_production` ; le ressemis est quant à lui autorisé aux statuts `in_production` et `growing`. Ces actions sont masquées dès que le lot passe en revue qualité (`quality_review`, `ready`, `closed`, `cancelled`). Saisie de la date, sélection du lot de semences (affichant le stock disponible et la date de péremption), emplacement des semences, nombre de sachets semés, graines par sachet (pré-rempli selon la fiche semences), calcul dynamique des grammes consommés (via `seedsPerKg` ou saisie manuelle si le profil est absent), et interrupteur « Ressemis » (`resowing`). Le nombre de sachets semés initiaux est strictement plafonné aux sachets remplis disponibles non encore semés (`bons_remplis - déjà_semés`), tandis que le ressemis est exempté de ce plafond. Intègre la section Main-d'œuvre (`labor-section`) avec quantité par défaut égale aux sachets semés (rémunéré pour ouvriers au rendement, requiert `wages.record`).
  - **Bouton d'annulation d'opération (`Cancel`) :** masqué lorsque le lot est à l'état `quality_review`, `ready`, `closed` ou `cancelled`. Contre-passe la sortie de semences et annule les lignes de travail associées avec motif obligatoire.
- **Synthèse des matières consommées et valorisation :**
  - Tableau récapitulatif des matières sorties du stock pour le lot. Les colonnes de coût unitaire et de valeur totale ne sont affichées qu'aux utilisateurs disposant de la permission `stock.receive` ou `reports.view.finance`.
- **Onglet « Entretien » (`care-tab`) :**
  - *Tâches d'entretien du lot :* tableau des tâches générées depuis les programmes d'entretien, avec date d'échéance, type d'intervention, étape du programme et statut (`due`, `late`, `done`, `skipped`, `postponed`). L'onglet et ses actions d'enregistrement sont actifs sur les lots en croissance, en revue qualité et prêts (`growing`, `quality_review`, `ready`).
  - *Actions contextuelles :* bouton « Fait » ouvrant le dialogue de saisie d'entretien pré-rempli (`record-care-dialog`), bouton « Reporter » ouvrant la modale de report (`postponeCareTask`) vers une nouvelle date valide, et bouton « Ignorer » ouvrant la modale d'omission avec motif écrit obligatoire (`skipCareTask`).
  - *Historique des registres :* liste des interventions ayant couvert ce lot, avec date, type, volume d'eau, part calculée du lot (`share_micro` / sachets), matières consommées et ouvriers participants.
- **Onglet « Germination » (`germination-tab`) :**
  - *Tableau des comptages :* liste chronologique des comptages de germination avec date (`countDate`), méthode (intégrale ou échantillon avec pourcentage), nombre de sachets inspectés, sachets germés, estimation des plants germés extrapolée pour le lot (`estimated_germinated`), taux de germination (`germination_rate`), badge de statut (`draft`, `approved`), approbateur et notes.
  - *Dialogue « Nouveau comptage » (`new-germination-dialog`) :* date, méthode (pré-remplie selon `quality.count_method`, avec pourcentage 1..100 modifiable si échantillon), sachets inspectés (> 0), sachets germés (0..inspectés), calcul automatique en direct du taux et de l'estimation pour le lot, notes libres (≤ 500 caractères). Requiert `care.record` ou `quality.approve`.
  - *Action « Approuver » (`Approve`) :* disponible sur les comptages brouillons. Valide le comptage et fige immédiatement l'estimation et le taux comme chiffres officiels de germination du lot. Requiert `quality.approve`.
- **Onglet « Qualité » (`quality-tab`) :**
  - *Tableau des contrôles qualité :* liste des contrôles avec date (`checkDate`), méthode, effectifs (inspectés, sains, faibles, rejetés), estimation saine pour le lot (`estimated_healthy`), résumé des causes de perte, badge de statut (`draft`, `approved`, `cancelled`), approbateur et actions.
  - *Dialogue « Nouveau contrôle qualité » (`new-quality-dialog`) :*
    - Date du contrôle et méthode (intégrale ou échantillon avec pourcentage).
    - Liste de vérification dynamique (`criteriaChecklist`) reprenant les critères de l'essence (`quality_criteria` : âge, hauteur, collet, racines, endurcissement) avec cases à cocher.
    - Saisie des effectifs physiques : inspectés (> 0), sains, faibles, rejetés (validation arithmétique stricte en direct : `sains + faibles + rejetés = inspectés`).
    - Tableau dynamique des causes de perte (`losses`) pour les rejetés : sélection de la cause (`disease`, `drought`, `pests`, `damage`, `other`) et quantité associée (contrôle en direct : `Σ pertes ≤ rejetés`).
    - Calcul automatique en direct de l'estimation saine extrapolée sur les sachets disponibles du lot. Notes libres (≤ 500 caractères).
    - La création bascule automatiquement le lot de `growing` à `quality_review`. Requiert `care.record` ou `quality.approve`.
  - *Dialogue d'approbation et de répartition (`approve-quality-dialog`) :*
    - Accessible sur les contrôles au statut `draft`. Affiche le nombre de plants sains estimés à mettre en stock prêt.
    - Saisie de la répartition sur 1 à 10 emplacements physiques de la pépinière (`ReadySplitLine`) : sélection de l'emplacement et quantité allouée (> 0).
    - Contrôle strict d'égalité : la somme des quantités réparties doit égaler exactement le nombre de plants sains estimés (`errors.quality.splitMismatch`).
    - La validation émet les mouvements de stock `ready_in` vers `nursery_stock` et passe le lot à l'état `ready` (ou le retourne à `growing` si le nombre de plants sains est nul). Requiert `quality.approve`.
  - *Action « Annuler le contrôle » (`Cancel`) :* ouvre une boîte de dialogue exigeant un motif textuel obligatoire. Passe le contrôle à `cancelled` et rétablit le lot à `growing` s'il n'avait pas d'autre contrôle validé. Requiert `quality.approve`.
- **Onglet « Coûts » (`costs-tab`) :**
  - Accessible aux utilisateurs disposant de la permission financière (`stock.receive` ou `reports.view.finance`) ; masqué pour les autres rôles (les données de coût sont également exclues de la réponse API).
  - *Cartes des 6 composantes :* 6 cartes de synthèse affichant les montants en DZD des composantes de coût du lot : matières directes (`materials`), matières d'entretien (`care_materials`), main-d'œuvre directe (`labour`), main-d'œuvre d'entretien (`care_labour`), main-d'œuvre amont de criblage et mélange du terreau (`upstream_labour`), et quote-part de frais généraux alloués (`overhead`).
  - *Tableau des 5 étapes cumulées :* tableau d'analyse détaillant le coût cumulé par stade de production avec cumul progressif (`running total`) : substrat (`substrate`), remplissage (`filling`), semis (`sowing`), entretien (`care`), et frais généraux (`overhead`).
  - *Indicateurs de coût unitaire :* affichage du coût unitaire par sachet semé (`perSown`), du coût unitaire par plant sain disponible (`perHealthy`), et de l'effet de perte (`lossEffect = perHealthy − perSown`).
  - *Bannière d'avertissement main-d'œuvre en attente :* si des pointages de travail rattachés au lot ou à ses campagnes amont sont encore à l'état `draft`, un bandeau d'alerte jaune prévient que le coût de main-d'œuvre affiché est provisoire et exclut les saisies non encore approuvées.
  - *Traçabilité et liaisons :* liens cliquables vers les registres d'entretien (`care_records`), les contrats de travail (`contracts`), les campagnes en vrac (`runs`), et les mois de frais généraux (`overhead_months`) ayant alloué des charges au lot.

### 3. Liste des campagnes (`/production/runs`) et file d'approbation
- **Tableau chronologique des campagnes :** liste paginée affichant le numéro séquentiel (`RUN-{YYYY}-{#####}`), le type (`sieving` pour criblage, `mixing` pour mélange), la date d'exécution, la matière et quantité produite en sortie, le badge de statut (`pending_approval`, `posted`, `cancelled`), et un badge d'avertissement en cas de surconsommation d'ingrédients (`over_consumption`).
- **File d'attente d'approbation (`pending-approval`) :** onglet ou filtre rapide isolant les campagnes bloquées en attente de décision managériale sous la politique `production.over_consumption = needs_approval`. Les boutons « Approuver » (`Approve` : valide la campagne et débite les stocks) et « Rejeter » (`Reject` : annule sans mouvement de stock) sont réservés aux porteurs de la permission `batch.approve`.
- **Boutons d'accès :** accès direct aux formulaires « Nouveau criblage » et « Nouveau mélange ». Requiert `batch.create`.

### 4. Formulaire de criblage (`/production/runs/new-sieving`)
- Formulaire dédié à la transformation en vrac de terre brute en terre criblée utilisable :
  - Date de campagne et notes libres.
  - Lignes de matières brutes consommées : matière d'entrée (terre brute), emplacement de départ, sélection de lot (optionnelle, allocation FIFO par défaut), et quantité saisie (en kg ou tonnes).
  - Produit fini : sélection de la matière cible (terre criblée, obligatoirement distincte des matières d'entrée) et emplacement de stockage cible.
  - Quantité utilisable : poids net tamisé utilisable (strictement inférieur ou égal à la somme des entrées).
  - Calcul dynamique en direct des déchets/pertes (`wasteQty = entrées - utilisable`) affiché à l'écran.
  - **Section Main-d’œuvre (`labor-section`) :** sélection des ouvriers participants en mode équipe ou par ouvrier, avec quantité par défaut égale au cumul des intrants bruts en kg (`Σ input kg`). Rémunéré pour les ouvriers au rendement (`paid = true`), consigné sans montant pour les autres. Requiert `wages.record`.

### 5. Formulaire de mélange (`/production/runs/new-mixing`)
- Formulaire dédié à la préparation en vrac de substrat selon une recette validée :
  - Sélection d'une recette approuvée (`soil_recipes`, filtrée exclusivement sur les recettes au statut `approved`).
  - Saisie de la taille globale de la gâchée (`batchSize` en kg).
  - Pré-remplissage automatique des lignes d'ingrédients au prorata de la taille de gâchée (`expectedQty`). Pour chaque composant, l'utilisateur indique l'emplacement, le lot (optionnel) et ajuste la quantité réellement pesée/consommée (`actualQty`).
  - Détection dynamique et avertissement visuel de surconsommation : si une quantité réelle dépasse la théorie, un badge prévient l'opérateur du comportement configuré (blocage, passage direct ou passage en file d'attente pour approbation).
  - Produit fini : matière de sortie (substrat) et emplacement, avec quantité produite pré-calculée par défaut après déduction de la perte théorique de la recette (`expectedLossPct`), modifiable au besoin.
  - **Section Main-d’œuvre (`labor-section`) :** sélection des ouvriers participants avec quantité par défaut égale au produit fini utilisable en kg (`output kg`). Si la campagne part en attente d'approbation (`pending_approval` sous surconsommation), la saisie de main-d'œuvre est strictement refusée jusqu'à validation managériale. Requiert `wages.record`.

### 6. Fiche détaillée d'une campagne (`/production/runs/$id`)
- Consultation complète de la campagne : en-tête avec statuts et approbateurs, tableau comparatif des matières consommées (quantités attendues vs réelles), et lot généré en sortie.
- Coût de revient unitaire calculé (en micro-centimes) et valeur totale produite, visibles uniquement avec permission financière (`stock.receive` ou `reports.view.finance`).
- Action « Annuler la campagne » (`Cancel run`) : dialogue modal exigeant un motif écrit obligatoire. Contre-passe les mouvements de stock associés (sortie du produit fini puis réintégration des intrants). L'action est strictement refusée si le produit fini a déjà été consommé en aval par des opérations de remplissage.

## Détail du groupe Main-d’œuvre

Le menu **Main-d’œuvre** (ou **Ouvriers**) regroupe la gestion complète du personnel, le suivi des présences quotidiennes, la clôture mensuelle des salaires et le journal des avances et paiements. Il est accessible aux utilisateurs possédant la permission `wages.record` ou `wages.view` (groupe de navigation `nav.groups.workers`) :

### 1. Liste des ouvriers (`/workers`)
- **Vue d'ensemble :** tableau paginé répertoriant tous les ouvriers de la pépinière avec filtres par statut actif/inactif, type de rémunération en cours (`monthly`, `contract`, `piece`) et recherche textuelle par nom.
- **Colonnes :** nom de l'ouvrier, type de rémunération actif à la date du jour, salaire mensuel actuel (affiché uniquement si l'utilisateur possède `wages.view`, masqué sinon), solde net dû (`balance`, soumis à `wages.view`), et badge de statut actif/inactif.
- **Panneau latéral de création/modification (`worker-sheet`) :**
  - Informations générales : nom (obligatoire, unique insensible à la casse par locataire, max 120 caractères), numéro de téléphone (max 40 caractères), notes libres (max 500 caractères), et statut actif/inactif.
  - Historique des conditions de rémunération (`employee_pay_terms`) : tableau chronologique des conditions passées et futures, avec formulaire d'ajout d'une nouvelle condition (type de rémunération, salaire mensuel en DZD obligatoire pour `monthly`, et date de prise d'effet `effective_from`).
  - Requiert la permission `wages.record`.

### 2. Feuille de présence quotidienne (`/workers/attendance`)
- **Pointage journalier :** sélecteur de date (initialisé par défaut à la date du jour) et tableau des ouvriers dont les conditions actives à cette date sont de type `monthly` (les ouvriers sous contrat ou au rendement n'y figurent pas).
- **Statut de présence à trois états :** pour chaque ouvrier mensualisé, un sélecteur à boutons bascule permet d'indiquer :
  - **Présent (`present`) :** journée normale travaillée (0 demi-journée d'absence).
  - **Absent (`absent`) :** journée entière d'absence (comptabilisée pour 2 demi-journées d'absence).
  - **Demi-journée (`half_absent`) :** demi-journée d'absence (1 demi-journée d'absence).
- **Enregistrement et gel :** bouton « Enregistrer » (`Save`) sauvegardant les pointages dans la table `attendance`.
- **Protection du mois clôturé :** si la date sélectionnée appartient à un mois dont la paie a été clôturée (`payroll_months.status = 'closed'`), la feuille bascule automatiquement en lecture seule avec un bandeau d'avertissement explicite interdisant toute modification (`errors.wages.monthClosed`).

### 3. Clôture mensuelle (`/workers/payroll`)
- **Sélecteur de période :** sélection du mois au format `YYYY-MM`.
- **Tableau de paie :** pour chaque ouvrier mensualisé actif au dernier jour du mois :
  - Jours d'absence issus de la feuille de présence (affichés en jours et demi-jours, par exemple "1,5", et éditables directement pour ajustement avant clôture).
  - Salaire mensuel contractuel de référence (issu des conditions en vigueur au dernier jour du mois).
  - Salaire brut calculé selon la formule : `brut = salaire − round(salaire × demi_journées ÷ (2 × diviseur))`.
  - Total des avances non contre-passées ciblées sur ce mois (`advances`).
  - Montant net à payer (`net = brut − avances`).
  - Les colonnes de salaire, brut, avances et net ne sont visibles que pour les porteurs de la permission `wages.view`.
- **Action « Clôturer le mois » (`Close month`) :** dialogue modal de confirmation récapitulant les totaux. La validation fige atomiquement les montants dans `payroll_months` au statut `closed`, verrouillant la feuille de présence et les avances du mois. Requiert `wages.record`.
- **Actions sur un mois clôturé :**
  - **« Rouvrir » (`Reopen`) :** action par ouvrier ou globale exigeant un motif écrit obligatoire consigné en audit, passant le statut à `reopened` et déverrouillant les données pour correction.
  - **« Payer le net » (`Pay net`) :** bouton ouvrant directement le dialogue d'enregistrement d'un paiement, pré-rempli avec l'ouvrier, le montant net restant dû et le ciblage du mois.

### 4. Avances et paiements (`/workers/payments`)
- **Historique financier :** tableau chronologique complet de toutes les opérations financières liées à la main-d'œuvre, avec filtres par ouvrier, par nature (`advance` ou `payment`), par mode de règlement (`cash`, `bank`, `other`), par cible (`month`, `contract`, `piece`) et par période de dates.
- **Colonnes :** date du versement (`pay_date`), ouvrier, badge de nature (Avance ou Paiement), montant en DZD (masqué sans `wages.view`), mode de règlement, cible (mois 'YYYY-MM', contrat ou pièce), notes, et statut actif ou contre-passé.
- **Dialogue « Nouvelle avance » (`add-advance-dialog`) :**
  - Sélection de l'ouvrier actif, date de versement, montant en DZD (> 0), mode de règlement, ciblage (`target`) et note optionnelle :
    - Pour un ouvrier mensualisé : ciblage d'un mois au format `YYYY-MM` encore ouvert.
    - Pour un ouvrier à la tâche : sélection d'un contrat en cours de l'ouvrier (statut `open` ou `completed`).
    - Pour un ouvrier au rendement : ciblage direct de la paie à la pièce (`piece`, avec `target_ref = ""`).
  - Requiert `wages.record`.
- **Dialogue « Nouveau paiement » (`add-payment-dialog`) :**
  - Sélection de l'ouvrier actif, date de versement, montant en DZD (> 0), mode de règlement, ciblage (`target`) et note optionnelle :
    - Pour un mois mensualisé : ciblage d'un mois obligatoirement clôturé (`payroll_months.status = 'closed'`). Tout paiement ciblant un mois non clôturé est refusé (`errors.wages.monthNotClosed`).
    - Pour un contrat : sélection d'un contrat au statut `completed`. Tout paiement sur un contrat encore ouvert est refusé (`errors.wages.contractNotCompleted`). Le montant ne peut excéder le reste à payer net (`errors.wages.overpayment`).
    - Pour un travail au rendement : sélection de la modalité `piece`. Le montant ne peut excéder le solde courant approuvé (`errors.wages.overpayment`).
  - Requiert `wages.record`.
- **Action de contre-passation (`Reverse`) :** bouton sur chaque ligne financière active ouvrant un dialogue de confirmation avec saisie obligatoire d'un motif textuel (jusqu'à 200 caractères). Génère une écriture inverse liée à `reverses_id` et réajuste immédiatement le solde dû et les calculs de clôture ou de décompte.

### 5. Contrats à la tâche (`/workers/contracts` et `/workers/contracts/$id`)
- **Navigation et vue d'ensemble (`contracts-list`) :** accessible via l'élément de menu « Contrats » (`nav.items.contracts`, icône `FileSignature`). Tableau complet filtrable par ouvrier, par statut (`open`, `completed`, `settled`, `cancelled`) et par alerte d'échéance dépassée (`overdue`).
- **Colonnes :** numéro/titre de tâche (`description`), ouvrier associé, montant convenu en DZD (masqué sans `wages.view`), date de début, date d'échéance, badge de statut, badge d'alerte « En retard » (`overdue` calculé dynamiquement si `open` et `deadline < aujourd'hui`), total des avances déduites, montant net, montant payé et reste à payer.
- **Formulaire et éditeur de contrat (`contract-editor`) :**
  - Création (`/workers/contracts/new` ou dialogue modal) : sélection d'un ouvrier actif dont le type de paie à la date de début est `contract` (`errors.wages.notContract` sinon), description de la tâche (jusqu'à 200 caractères), montant convenu (`agreed_amount > 0` en DZD), date de début, date d'échéance (obligatoirement postérieure ou égale à la date de début), lien contextuel optionnel vers une campagne (`run_id`) ou un lot de production (`batch_id`), et notes libres. Requiert `wages.record`.
  - Modification : le montant convenu et les informations générales sont modifiables tant que le contrat est à l'état `open` (une note explicative est alors exigée en cas de révision du montant convenu). Verrouillé dès l'achèvement.
- **Actions sur le contrat :**
  - **« Marquer achevé » (`Complete`) :** disponible à l'état `open`. Valide l'exécution conforme de la tâche par l'ouvrier, passe le statut à `completed` et calcule le net exigible (`net = convenu − avances`). Si `net ≤ 0`, le contrat passe immédiatement à `settled`.
  - **« Payer le solde » (`Pay remaining`) :** disponible uniquement à l'état `completed` pour les détenteurs de `wages.record`. Ouvre le dialogue de paiement pré-rempli avec l'ouvrier, la cible contrat et le reliquat exact dû. Tout versement supérieur au reste à payer est bloqué (`errors.wages.overpayment`). Le contrat passe automatiquement à `settled` dès que `paid = net`.
  - **« Enregistrer une avance » (`Add advance`) :** disponible aux statuts `open` ou `completed`. Ouvre le dialogue d'avance ciblé sur ce contrat.
  - **« Annuler le contrat » (`Cancel contract`) :** ouvre une boîte de dialogue avec motif obligatoire. Autorisée à l'état `open` ou `completed` à la condition stricte qu'aucun paiement non contre-passé n'ait été émis (`errors.wages.contractHasPayments`). Les avances rattachées sont libérées ou contre-passées.

### 6. Saisies de travail et approbation (`/workers/labor`)
- **Navigation et vue d'ensemble (`labor-list`) :** accessible via l'élément de menu « Travail au rendement » (`nav.items.labor`, icône `ClipboardList`). Tableau paginé de l'ensemble des pointages de travail à la pièce et des participations de la main-d'œuvre.
- **Filtres :** par ouvrier, par tâche (`wage_rules.task` : criblage, mélange, remplissage, semis, etc.), par source (`manual`, `sieving`, `mixing`, `filling`, `sowing`), par statut (`draft`, `approved`, `cancelled`) et par période de dates.
- **Colonnes :** date de travail, ouvrier, tâche exécutée, source opérationnelle (avec lien cliquable vers le lot ou la campagne d'origine), quantité produite, quantité acceptée (si rebuts), règle de rémunération appliquée (base et tarif unitaire figés au moment de la saisie), prime manuelle éventuelle (`bonus`), montant brut calculé en DZD (masqué sans `wages.view`), et badge de statut.
- **Dialogue « Saisie manuelle de travail » (`labor-dialog`) :**
  - Permet d'enregistrer des prestations directes hors chaîne de production automatisée (désherbage, irrigation, manutention).
  - Sélection de l'ouvrier (le type de paie à la date du travail doit être `piece` pour donner lieu à rémunération), sélection de la tâche parmi les règles actives (`wage_rules`), date de travail, quantité produite, quantité acceptée optionnelle, prime éventuelle, et notes.
  - Si aucune règle de rémunération n'existe pour cette tâche, la saisie est strictement rejetée pour un ouvrier au rendement (`errors.wages.noRule`, avec nom de la tâche en paramètre). Pour un ouvrier d'un autre type, la saisie est consignée avec montant nul et `paid = false`.
  - À la création, la ligne adopte le statut `draft` si la politique `wages.require_supervisor_approval` est active, ou `approved` directement si la politique est désactivée. Requiert `wages.record`.
- **Barre d'approbation groupée (`Approve selected`) :**
  - Sélection multiple de lignes à l'état `draft` et validation groupée d'un clic pour les passer à l'état `approved`. Seules les lignes approuvées sont intégrées dans le calcul du solde dû, le complément journalier garanti (`min_daily`) et les relevés de paie.
- **Annulation (`Cancel labor entry`) :** bouton sur chaque ligne ouvrant un dialogue avec motif obligatoire. Fait passer la saisie à l'état `cancelled` et réajuste immédiatement le solde de la période.

### 7. Fiche détaillée de l'ouvrier (`/workers/$id`)
- **En-tête :** identité, coordonnées, type de rémunération actif et badge de statut.
- **Solde total dû (`balance`) :** encadré financier visible uniquement avec `wages.view`, affichant la décomposition complète selon le type d'ouvrier :
  - *Mensualisé :* somme des montants nets des mois clôturés diminuée des paiements validés non contre-passés.
  - *À la tâche :* somme des montants nets des contrats achevés ou soldés diminuée des paiements reçus.
  - *Au rendement :* solde courant dynamique cumulant les gains approuvés (`Σ approved amounts`), les compléments au minimum journalier garantis (`top-ups`), diminué de l'ensemble des avances et paiements à la pièce non contre-passés.
- **Onglet « Conditions de rémunération » :** tableau historique complet des conditions contractuelles (`employee_pay_terms`) avec date d'effet, type (`monthly`, `contract`, `piece`) et salaire/taux associé.
- **Onglet « Mois de paie » :** récapitulatif de tous les mois de paie de l'ouvrier mensualisé avec statut (`closed` / `reopened`), absences, salaire de base, brut, avances déduites, net, montants déjà payés et reliquat.
- **Onglet « Contrats » :** tableau des contrats de travail à la tâche attribués à cet ouvrier (`contracts-list` filtrée), avec avancement, montants convenus, statut, avances, paiements et boutons d'action contextuels (marquer achevé, payer le solde).
- **Onglet « Décompte au rendement » (`piece-statement`) :**
  - Relevé périodique selon la politique `wages.pay_period` (hebdomadaire du lundi au dimanche, journalier ou mensuel).
  - Sélecteur de période avec navigation précédente/suivante.
  - Synthèse du décompte : solde reporté de la période précédente (`carried balance`), détail des prestations et saisies de travail approuvées de la période, compléments automatiques au minimum journalier (`daily top-ups`), total des avances versées sur la période, total des paiements perçus sur la période, et solde net reporté ou restant à payer.
  - Boutons d'action rapide : « Enregistrer une avance » et « Payer le solde » pré-remplissant automatiquement le dialogue avec le montant restant exigible.
- **Onglet « Avances et paiements » :** historique chronologique complet des versements reçus par l'ouvrier avec badge de statut (actif ou contre-passé), nature et lien vers l'élément ciblé (mois de paie, contrat ou décompte au rendement).

## Détail du groupe Entretien

Le menu **Entretien** (groupe de navigation `nav.groups.care`) regroupe la gestion complète du calendrier des interventions agronomiques, le suivi des retards et le registre des soins apportés aux lots de plants. Accessible aux utilisateurs possédant la permission `care.schedule`, `care.record`, `batch.create` ou `reports.view.agronomy` :

### 1. Tâches d'entretien (`/care`)
- **Navigation et vue synthétique :** accessible via l'élément de menu « Tâches » (`nav.items.careTasks`, icône `ListChecks`). Tableau paginé et groupé affichant l'ensemble des tâches d'entretien planifiées dans la pépinière.
- **Onglets temporels :**
  - *Aujourd'hui (`Today`) :* tâches dont la date d'échéance coïncide avec le jour courant selon le fuseau horaire d'Algérie (`due_date = todayInAlgeria()`).
  - *En retard (`Late`) :* tâches aux statuts `due` ou `postponed` dont la date d'échéance est antérieure à aujourd'hui (`due_date < todayInAlgeria()`). Badge d'alerte rouge et affichage prioritaire.
  - *À venir (`Upcoming`) :* tâches programmées pour les 7 prochains jours calendaires (`due_date > aujourd'hui` et `≤ aujourd'hui + 7 jours`).
- **Filtres et regroupements :** filtres combinables par lot de plants (`batchId`), par emplacement/zone de culture (`locationId`) et par type d'intervention (`irrigation`, `fertilization`, `treatment`, `weeding`, `root_pruning`). Les tâches sont visuellement regroupées par zone (emplacement) et par lot pour organiser rationnellement les tournées d'entretien sur le terrain.
- **Actions rapides sur chaque tâche :**
  - **« Fait » (`Done`) :** ouvre le dialogue d'enregistrement d'entretien (`record-care-dialog`) avec la tâche, son lot et son type pré-sélectionnés.
  - **« Reporter » (`Postpone`) :** ouvre une modale de report demandant une nouvelle date d'échéance valide (`postponeCareTask`, requiert `care.schedule`). Met à jour `due_date` et renseigne `postponed_to`.
  - **« Ignorer » (`Skip`) :** ouvre une modale d'omission avec saisie obligatoire d'un motif explicatif (`skipCareTask`, requiert `care.schedule`, consignant `skip_reason`).
- **Bouton d'action principal :** bouton « Enregistrer un entretien » ouvrant le dialogue de saisie pour consigner une intervention sur un lot ou une zone entière.

### 2. Registre des entretiens (`/care/records`) et dialogue de saisie
- **Navigation et historique :** accessible via l'élément de menu « Registre » (`nav.items.careRecords`, icône `NotebookPen`). Tableau chronologique des registres d'entretien validés affichant la date d'intervention (`record_date`), le type d'entretien, le nombre et la liste des lots couverts, le volume d'eau en litres, les matières consommées, les ouvriers mobilisés, le badge de statut (`posted` / `cancelled`) et l'auteur.
- **Dialogue d'enregistrement d'entretien (`record-care-dialog`) :**
  - *Type et date :* choix du type d'entretien (`irrigation`, `fertilization`, `treatment`, `weeding`, `root_pruning`) et date de réalisation (initialisée par défaut à la date du jour en Algérie).
  - *Sélection des lots et couverture de zone :* sélection de 1 à 200 lots aux statuts autorisés (`growing`, `quality_review` ou `ready`). Bouton d'assistance « Toute la zone » permettant de sélectionner en un clic l'intégralité des lots éligibles d'un emplacement donné (arrosage ou traitement général d'une serre ou planche).
  - *Tâches associées :* liste à cocher des tâches dues ou reportées correspondant aux lots et au type choisis (marquées automatiquement `done` à la validation). L'enregistrement libre sans tâche planifiée préalable est également autorisé.
  - *Volume d'eau :* saisie optionnelle de la quantité d'eau consommée en litres (`waterLitres ≥ 0`, jusqu'à 3 décimales).
  - *Lignes de matières consommées :* tableau de sortie de stock (engrais, produits phytosanitaires) réutilisant les composants et contrôles du stock (matière active, emplacement de stockage, sélection du lot ou déduction FIFO, quantité et unité compatible). Les matières sont sorties en une transaction sous la forme d'un groupe atomique `production_out` lié au registre (`ref_type = 'care_record'`).
  - *Section Main-d’œuvre (`LaborSection`) :* sélection des ouvriers participants en mode équipe (répartition égale de la quantité collective avec plus fort reste) ou individuel. Mappe automatiquement le type d'entretien vers la tâche de salaire correspondante (`irrigation → irrigation`, `fertilization → treatment`, `treatment → treatment`, `weeding → weeding`, `root_pruning → misc`). Calcule la rémunération des ouvriers au rendement (`piece`) selon la règle active ; consigne les autres ouvriers avec `paid = false`.
  - *Notes et idempotence :* champ de notes libres (jusqu'à 500 caractères) et clé d'idempotence unique (`idempotency_key`, jusqu'à 100 caractères).
- **Annulation d'un registre (`Cancel care record`) :**
  - Bouton d'annulation sur chaque registre validé ouvrant une boîte de dialogue exigeant un motif écrit obligatoire (`cancel_reason`).
  - Requiert la permission `care.record`.
  - Contre-passe atomiquement le groupe de mouvements de stock (`reverseStock`), annule les écritures de main-d'œuvre liées dans `labor_entries`, et rétablit toutes les tâches associées à l'état `due` (`reopen`).

## Détail du groupe Qualité et Stock de pépinière

Le menu **Qualité et Stock** regroupe la validation des contrôles de germination et de conformité, la mise à disposition des plants sains et la gestion des stocks de plants prêts en pépinière. Il est accessible aux utilisateurs possédant la permission `quality.approve`, `care.record`, `batch.approve` ou `reports.view.agronomy` :

### 1. File d'approbation qualité (`/quality`)
- **Navigation et vue synthétique :** accessible via l'élément de menu « Contrôles qualité » (`nav.items.quality`, icône `ShieldCheck`). Vue dédiée au responsable qualité isolant l'ensemble des contrôles et comptages en attente de décision managériale.
- **Onglets :**
  - *Contrôles en attente (`Pending`) :* liste des contrôles qualité au statut `draft` nécessitant une décision d'approbation ou de rejet. Affiche la date, le lot, l'essence, la méthode d'inspection, les effectifs (inspectés, sains, faibles, rejetés) et l'estimation de plants sains.
  - *Comptages de germination (`Germination`) :* liste des comptages de germination récents et en attente de validation officielle.
  - *Historique validé (`History`) :* registre chronologique des contrôles passés (`approved` ou `cancelled`) avec filtre par essence, date et statut.
- **Actions rapides sur chaque contrôle en attente :**
  - **« Approuver » (`Approve`) :** ouvre le dialogue de répartition du stock prêt (`approve-quality-dialog`). Affiche le nombre calculé de plants sains estimés et permet de saisir la ventilation sur 1 à 10 emplacements physiques (`nursery_stock`). La validation passe le contrôle à `approved`, émet les mouvements atomiques `ready_in` et passe le lot à `ready`. Requiert `quality.approve`.
  - **« Rejeter / Annuler » (`Cancel`) :** ouvre une modale exigeant un motif écrit obligatoire. Passe le contrôle à `cancelled` et rétablit le lot à l'état `growing`. Requiert `quality.approve`.

### 2. Stock de pépinière (`/nursery-stock`)
- **Vue d'ensemble des plants prêts :** tableau synthétique des plants sains disponibles pour chaque lot et chaque essence, ventilé par emplacement physique de pépinière (planches, serres, ombrières).
- **Colonnes :** lot d'origine (`batch_id`), essence d'arbre (`tree_species`), emplacement physique (`locations`), quantité disponible en stock prêt (`on_hand`), date de mise à disposition et badge de statut du lot (`ready` ou `closed`).
- **Filtres et masquage :** recherche par essence, sélection d'emplacement, filtre par lot, interrupteur pour masquer les lignes dont le solde est nul, et masquage automatique des lignes vides (`on_hand = 0`) relatives aux lots clôturés (`closed`).
- **Panneau latéral de mouvement (`nursery-stock-sheet`) :** bouton d'action ouvrant les formulaires de gestion du stock de plants. Les actions sur le stock de plants prêts (transfert, déclaration de perte, ajustement) ne sont affichées et accessibles que pour les lots à l'état prêt (`ready`) ; elles sont masquées pour les lots clôturés ou dans un autre état :
  - **Transfert d'emplacement (`transfer`) :** sélection du lot et de l'emplacement source, sélection de l'emplacement cible (obligatoirement distinct), et quantité transférée (strictement positive et plafonnée au stock disponible sur l'emplacement source, `errors.nurseryStock.insufficient`). Génère deux mouvements liés `transfer_out` et `transfer_in` sous le même groupe atomique. Requiert `batch.approve`.
  - **Déclaration de perte (`loss`) :** saisie d'une perte physique sur un emplacement donné, avec choix obligatoire d'un motif (`disease`, `drought`, `pests`, `damage`, `other`, et `closing` pour l'apurement de clôture de lot), note explicative et quantité perdue (plafonnée au stock disponible sur l'emplacement, `errors.nurseryStock.insufficient`). Génère un mouvement `loss`. Requiert `batch.approve`.
  - **Ajustement d'inventaire (`adjustment`) :** saisie d'un ajustement signé (+ ou −) avec note explicative obligatoire. La diminution ne peut excéder le stock disponible. Génère un mouvement `adjustment_in` ou `adjustment_out`. Requiert `batch.approve`.
  - **Clôture de lot :** accès direct à l'action de clôture de lot pour les lots à l'état `ready`.

### 3. Registre des mouvements de pépinière (onglet de `/nursery-stock`)
- **Traçabilité en écriture seule (Append-only) :** tableau chronologique immuable accessible via l'onglet « Mouvements » de `/nursery-stock`, répertoriant tous les mouvements physiques ayant affecté le stock de plants prêts (`ready_in`, `transfer_out`, `transfer_in`, `loss`, `adjustment_in`, `adjustment_out`, `sale_out`).
- **Colonnes :** horodatage, lot, essence, emplacement, type de mouvement, quantité (avec indicateur de signe et code couleur), motif / raison, et auteur de l'opération.
- **Action de contre-passation (`reverse`) :** bouton sur chaque mouvement actif ouvrant un dialogue avec saisie obligatoire d'un motif textuel (jusqu'à 200 caractères). Émet les mouvements inverses atomiques pour l'ensemble du groupe. L'action est strictement refusée si elle conduit à un stock négatif sur l'un des emplacements concernés (`errors.nurseryStock.insufficient`). Le bouton « Contrepasser » est expressément absent et masqué sur les mouvements d'apurement de clôture de lot (`ref_type = 'batch'` pour motif `closing`), l'apurement de clôture étant strictement irréversible. Requiert `batch.approve`.

## Détail du groupe Coûts

Le menu **Coûts** (ou onglet financier) permet le suivi comptable analytique, la saisie des charges d'exploitation et la répartition mensuelle des frais généraux sur les lots de production. Accessible en consultation aux utilisateurs possédant `stock.receive` ou `reports.view.finance`, et en gestion/saisie à ceux possédant `pricing.manage` en plus :

### 1. Charges et frais d'exploitation (`/costs/expenses`)
- **Sélecteur de période :** sélection du mois au format `YYYY-MM`. La sélection d'un mois futur (postérieur au mois courant en Algérie) est strictement désactivée (`errors.costs.futureMonth`).
- **Fiche du mois de frais généraux (`overhead-month-card`) :**
  - Affiche le statut du mois (`open` ou `allocated`).
  - Bloc de synthèse financière : assiette brute des charges (`pool`), politique de répartition active (`per_sachet`, `per_batch_days` ou `none`), nombre de lots éligibles actifs sur la période, et montant total effectivement réparti.
  - Si le statut est `allocated`, un badge vert verrouille le mois en lecture seule.
- **Tableau des charges d'exploitation (`expenses-table`) :**
  - Tableau chronologique des charges rattachées au mois sélectionné.
  - Colonnes : date de la dépense (`expense_date`), catégorie normalisée (`category` : intrants, semences, eau, énergie, outillage, entretien des installations, personnel permanent, ou divers), libellé / description (`label`), montant en DZD, source (`manual` ou `payroll_import`), statut actif ou contre-passé, et actions.
  - Les écritures contre-passées sont barrées visuellement (`strikethrough`) avec affichage du motif de contre-passation et horodatage.
- **Dialogue « Ajouter une charge » (`add-expense-dialog`) :**
  - Disponible lorsque le mois est à l'état `open`. Requiert `pricing.manage`.
  - Champs obligatoires : date de la charge (appartenant obligatoirement au mois sélectionné), catégorie parmi les 8 catégories autorisées, libellé (1 à 120 caractères), montant en DZD (`amount > 0`), et notes libres optionnelles (jusqu'à 500 caractères).
  - Contrôle d'idempotence : génération d'un identifiant `request_id` unique pour éviter tout double enregistrement.
- **Action « Contre-passer » (`reverse-expense-dialog`) :**
  - Bouton présent sur chaque ligne active (non contre-passée). Disponible sur un mois `open`. Requiert `pricing.manage`.
  - Modale exigeant la saisie obligatoire d'un motif textuel (1 à 200 caractères).
  - Émet une contre-passation immuable en écriture seule (`reverses_id`), qui ne supprime pas la ligne d'origine. Une écriture de contre-passation ne peut être elle-même contre-passée.
- **Action « Importer les salaires du mois » (`import-payroll-button`) :**
  - Bouton d'action rapide interrogeant le module Main-d'œuvre (`payroll_months`).
  - Récupère la somme des salaires bruts (`gross`) de tous les ouvriers mensualisés pour ce mois, à la condition stricte que la paie du mois soit clôturée (`status = 'closed'`, `errors.costs.noPayroll` sinon).
  - Crée une charge dans la catégorie « Personnel permanent » (`permanent_staff`) avec le libellé « Masse salariale mensuelle YYYY-MM ».
  - Un contrôle d'unicité bloque tout réimport si une charge de masse salariale non contre-passée existe déjà pour ce mois (`errors.costs.payrollAlreadyImported`). Requiert `pricing.manage`.
- **Tableau de prévisualisation et répartition (`allocation-preview`) :**
  - Tableau des lots éligibles au prorata des sachets semés ou des jours-lots actifs, affichant pour chaque lot son poids, sa quote-part en micro-parts (`share_micro`) et le montant exact attribué en DZD selon la méthode des plus forts restes (Hare-Niemeyer).
  - **Bouton « Répartir les frais » (`Allocate`) :** disponible sur un mois `open` ayant une assiette positive et au moins un lot actif. Verrouille atomiquement le mois (`FOR UPDATE`), enregistre les lignes de répartition `overhead_allocation_lines`, et passe le statut à `allocated`. Requiert `pricing.manage`.
- **Dialogue « Rouvrir le mois » (`reopen-month-dialog`) :**
  - Disponible lorsque le mois est à l'état `allocated`. Requiert `pricing.manage`.
  - Boîte de dialogue exigeant un motif écrit obligatoire (1 à 200 caractères) consigné dans le journal d'audit.
  - Supprime les lignes de ventilation rattachées (`overhead_allocation_lines`) après avoir capturé un instantané d'audit, et repasse le mois à l'état `open` pour permettre des corrections.

## Détail du groupe Commerce

Le menu **Commerce** (groupe de navigation `nav.groups.sales`) centralise la relation client, la prise de commandes, les expéditions de plants, la facturation et les encaissements financiers. Accessible aux utilisateurs possédant `sales.create`, `delivery.approve` ou `reports.view.finance` :

### 1. Clients (`/sales/customers` et `/sales/customers/$id`)
- **Vue d'ensemble (`customers-table`) :**
  - Tableau paginé de tous les clients avec recherche textuelle sur le nom ou le téléphone, et filtres par type (`administration`, `company`, `individual`) et par statut actif/inactif.
  - Colonnes affichées : nom du client, type de client, wilaya, numéro de téléphone, solde dû en DZD (`balance`, solde exigible net non payé, affiché en rouge si débiteur), liste de prix par défaut, et badge d'état.
  - Bouton d'action « Nouveau client » (`customer-sheet`). Requiert `sales.create`.
- **Panneau latéral client (`customer-sheet`) :**
  - Nom officiel (obligatoire, unique insensible à la casse par locataire, max 120 caractères).
  - Type de client (sélection obligatoire : `administration`, `company`, `individual`).
  - Wilaya (liste déroulante normalisée des 58 wilayas d'Algérie).
  - Coordonnées : numéro de téléphone (max 40 car.), adresse email (optionnelle, validée par regex), adresse physique (max 200 car.).
  - Informations fiscales et légales (pour personnes morales) : numéro de registre de commerce (RC, max 40 car.), identifiant fiscal (NIF, max 20 car.), numéro d'identification statistique (NIS, max 20 car.), et article d'imposition (AI, max 20 car.).
  - Commercial : liste de prix tarifaire préférentielle attribuée par défaut (`price_list_id`), notes libres (max 500 car.), et statut actif/inactif.
- **Fiche détaillée du client (`/sales/customers/$id`) :**
  - En-tête avec coordonnées, identifiants légaux et solde global restant dû en DZD.
  - *Onglet Commandes :* historique complet des commandes du client avec statut et progression de livraison.
  - *Onglet Factures :* tableau de toutes les factures émises, échéances, montants TTC et badges de paiement (`unpaid`, `partially_paid`, `paid`, `overdue`, `cancelled`).
  - *Onglet Encaissements :* registre chronologique des paiements reçus avec ventilation sur factures et option de contre-passation.
  - *Onglet Retours :* historique des retours de plants et avoirs émis.

### 2. Devis et commandes de vente (`/sales/orders` et `/sales/orders/$id`)
- **Liste des commandes (`orders-table`) :**
  - Tableau paginé avec recherche textuelle sur le numéro ou le client, filtres par statut (`draft`, `confirmed`, `partially_delivered`, `delivered`, `cancelled`) et par période de dates.
  - Colonnes : numéro séquentiel (`CMD-YYYY-NNNNN`), date de commande, client, montant total TTC en DZD, avancement des livraisons (plants livrés / plants commandés), et badge de statut.
  - Bouton « Nouvelle commande » ouvrant l'éditeur. Requiert `sales.create`.
- **Éditeur de commande (`order-editor`) :**
  - *En-tête de commande :* sélection du client actif (avec indicateur de type et liste de prix associée), date de commande (`order_date`), date de validité pour les devis (`valid_until`), adresse de livraison, et notes libres.
  - *Lignes d'articles (1 à 100 articles) :*
    - Sélection de l'essence d'arbre (`species_id`) et du type de sachet (`sachet_type_id`).
    - Quantité commandée (`quantity > 0`).
    - Prix unitaire HT en DZD (pré-rempli automatiquement selon la liste de prix active du client pour cette essence et ce sachet, ou modifiable librement).
    - Remise commerciale unitaire ou globale (`discount_cents`).
    - Calcul automatique en direct du montant de ligne HT.
  - *Assistant « Remplir depuis les lots les plus anciens » (`fill-from-oldest-dialog`) :*
    - Boîte de dialogue d'aide à la sélection : pour une essence et une quantité données, explore le stock prêt disponible de pépinière (`nursery_stock`) et propose automatiquement les lots les plus anciens (ordre FIFO / FEFO) avec indication de leur emplacement physique et solde disponible.
  - *Contrôle de disponibilité des plants :*
    - Contrôle dynamique à la confirmation vérifiant pour chaque ligne que le stock disponible net (`on_hand - reserved >= ordered`) est suffisant. En cas d'insuffisance, affichage d'un message bloquant indiquant le solde disponible (`errors.sales.insufficientStock`).
  - *Bloc des totaux financiers :*
    - Sous-total HT, TVA calculée au taux légal selon la politique du locataire (ex. 9 % ou 19 %), droit de timbre fiscal (1 % plafonné à 10 000,00 DZD pour règlement en espèces selon l'article 353 du Code du timbre), et montant total TTC exigible en DZD.
  - *Actions selon l'état de la commande :*
    - **Brouillon (`draft`) :** « Enregistrer devis », « Imprimer devis » (PDF conforme avec mentions de validité), « Confirmer la commande » (`Confirm` : valide la commande, fige les prix et réserve les plants en stock), « Annuler » (`sales.create`).
    - **Confirmée (`confirmed`) :** « Créer un bon de livraison » (`New delivery`), « Annuler la commande » (`Cancel order` : libère intégralement les plants réservés, requiert `sales.cancel` avec motif obligatoire).
    - **Partiellement livrée (`partially_delivered`) :** « Créer un bon de livraison » (pour le reliquat restant), « Clôturer au réel » (`Close short` : passe le statut à `delivered` et libère les réservations non honorées, requiert `sales.cancel`).
    - **Livrée (`delivered`) ou Annulée (`cancelled`) :** consultation en lecture seule.

### 3. Bons de livraison (`/sales/deliveries` et `/sales/deliveries/$id`)
- **Liste des livraisons (`deliveries-table`) :**
  - Tableau chronologique des livraisons avec numéro séquentiel (`BL-YYYY-NNNNN`), commande associée, client, date d'expédition (`delivery_date`), transporteur/chauffeur, nombre total de plants, et badge d'état (`draft`, `prepared`, `dispatched`, `delivered`, `cancelled`).
- **Éditeur de livraison (`delivery-editor`) :**
  - Rattaché obligatoirement à une commande confirmée ou partiellement livrée.
  - Sélection des articles à expédier avec quantités pré-remplies au reste à livrer de la commande (`ordered - delivered`).
  - *Affectation des plants en pépinière :* pour chaque ligne, sélection des lots de production et des emplacements physiques réels où les plants sont prélevés.
  - Champs logistiques : nom du transporteur, matricule du véhicule, nom du chauffeur, et date prévue d'expédition.
- **Dialogue d'expédition (`dispatch-dialog`) :**
  - Accessible aux utilisateurs détenteurs de la permission `delivery.approve`.
  - Affiche un récapitulatif détaillé avec le coût unitaire calculé de chaque lot à l'instant T (`getBatchUnitCost`).
  - **Validation d'expédition (`Confirm dispatch`) :**
    1. Déduit physiquement les plants du stock de pépinière (`nursery_stock`) par un mouvement immuable `sale` (`quantity < 0`, `ref_type = 'delivery'`).
    2. Libère la réservation correspondante dans `sales_reservations`.
    3. Fige définitivement le coût unitaire dans `delivery_items.unit_cost_snapshot` (bloqué par le déclencheur `delivery_items_snapshot_frozen()`).
    4. Génère automatiquement la facture de vente correspondante (`FAC-YYYY-NNNNN`) à l'état `issued`.
    5. Met à jour l'avancement de la commande parente (`partially_delivered` ou `delivered`).
- **Actions post-expédition :**
  - **« Confirmer réception client » (`Mark delivered`) :** atteste de la remise physique effective des plants sur le site du client (`sales.create`).
  - **« Imprimer le bon de livraison » :** document PDF officiel imprimable incluant les références de commande, le détail par essence et sachet, et l'espace pour émargement transporteur et client.
  - *Règle stricte d'interdiction :* aucun bouton d'annulation n'est accessible après expédition ; tout désaccord ou avarie doit faire l'objet d'un bon de retour.

### 4. Factures de vente (`/sales/invoices` et `/sales/invoices/$id`)
- **Liste des factures (`invoices-table`) :**
  - Tableau complet affichant le numéro séquentiel (`FAC-YYYY-NNNNN`), la livraison liée (`BL-...`), le client, la date d'émission (`invoice_date`), la date d'échéance (`due_date`), le montant total TTC en DZD, le montant réglé, le solde restant dû, et le badge dynamique de paiement (`unpaid`, `partially_paid`, `paid`, `overdue`, `cancelled`).
- **Fiche détaillée de facture (`invoice-detail`) :**
  - Document comptable complet respectant les normes fiscales algériennes : en-tête légal de la pépinière (forme juridique, RC, NIF, NIS, AI, adresse), coordonnées complètes du client, références du bon de livraison et de la commande.
  - Tableau des articles : désignation des plants, quantité livrée, prix unitaire HT, taux de TVA appliqué, montant HT, TVA, et total TTC en DZD.
  - Mention légale du montant en toutes lettres en français et en arabe.
  - Historique des encaissements imputés : liste des paiements affectés à cette facture avec date, mode de règlement et montant amorti.
- **Actions sur la facture :**
  - **« Imprimer la facture » :** édition PDF officielle prête pour transmission au client ou à la comptabilité.
  - **« Enregistrer un encaissement » :** ouvre le dialogue de paiement pré-rempli avec le client et le solde restant dû de cette facture.
  - **« Annuler la facture » (`cancel-invoice-dialog`) :** réservé au rôle financier (`reports.view.finance`). Boîte de dialogue exigeant un motif écrit obligatoire (1 à 200 caractères) consigné dans le journal d'audit. L'annulation passe le statut à `cancelled`, libère les imputations de règlement éventuelles et réajuste le solde du compte client.

### 5. Encaissements clients (`/sales/payments`)
- **Journal des encaissements (`payments-table`) :**
  - Tableau chronologique de toutes les opérations financières d'encaissement client.
  - Colonnes : date de règlement (`payment_date`), client, montant perçu en DZD, mode de règlement (`cash`, `check`, `bank_transfer`, `other`), référence bancaire / numéro de chèque, statut actif ou contre-passé, et actions.
- **Dialogue « Nouvel encaissement » (`new-payment-dialog`) :**
  - Accessible aux utilisateurs détenteurs de `reports.view.finance`.
  - Sélection du client actif (affichant son solde total exigible).
  - Date de paiement, montant perçu en DZD (`amount > 0`), mode de règlement, référence de paiement (ex. n° de chèque ou référence de virement), et notes libres.
  - *Tableau de prévisualisation et d'imputation (`allocation-preview`) :*
    - Liste des factures impayées du client ordonnées de la plus ancienne à la plus récente (méthode FIFO).
    - Pré-remplissage automatique des montants affectés par ordre d'ancienneté jusqu'à épuisement du montant encaissé.
    - Possibilité d'ajuster manuellement la ventilation sur chaque facture ouverte (la somme des allocations ne pouvant excéder le montant perçu).
- **Action « Contre-passer » (`reverse-payment-dialog`) :**
  - Bouton présent sur chaque encaissement actif. Requiert `reports.view.finance`.
  - Dialogue exigeant la saisie obligatoire d'un motif textuel (1 à 200 caractères).
  - Émet une contre-passation immuable en écriture seule (`reverses_id`), rétablit les soldes des factures imputées et réajuste immédiatement le solde débiteur du client.

### 6. Retours clients (`/sales/returns` et `/sales/returns/$id`)
- **Liste des retours (`returns-table`) :**
  - Tableau chronologique des retours de plants avec numéro (`RET-YYYY-NNNNN`), commande et livraison référencées, client, date de retour, nombre de plants retournés, motif principal, et badge de statut (`draft`, `received`).
- **Formulaire de saisie d'un retour (`return-editor`) :**
  - Sélection de la commande et du bon de livraison expédié concerné.
  - Lignes d'articles : sélection des plants livrés, saisie de la quantité retournée (strictement plafonnée à la quantité livrée sur ce bon de livraison, `errors.sales.returnExceedsDelivery`).
  - Motif du retour : sélection parmi `damaged_transport`, `non_conforming`, `excess`, `customer_cancelled`, `other`.
  - *Choix du routage initial (`return_routing`) :*
    - **Stock disponible (`stock`) :** réintégration directe dans `nursery_stock` (mouvement `return`). Bloqué si le lot parent est clôturé (`errors.sales.batchClosed`).
    - **Contrôle agronomique (`quality_review`) :** mise en quarantaine en attente d'arbitrage par un agronome.
    - **Rebut direct (`discard`) :** destruction des plants non viables (constaté en perte). Obligatoire si le lot de production d'origine est clôturé.
- **Dialogue de libération de quarantaine (`release-quarantine-dialog`) :**
  - Accessible sur les retours en quarantaine pour les détenteurs de la permission `quality.approve`.
  - Examen agronomique des plants retournés : formulaire d'arbitrage ventilant la quantité en quarantaine entre plants sains réintégrés en pépinière (`transfer_in`) et rebuts détruits déclarés en perte (`loss` avec le motif préfixé `return:<cause>`).
## Détail du Tableau de bord, des Rapports et des Impressions

Le tableau de bord et les rapports fournissent les indicateurs clés de performance et les états consolidés pour piloter la pépinière.

### 1. Tableau de bord opérationnel et financier (`/dashboard`)
- **En-tête (`dashboard-header`) :**
  - Titre et sous-titre de l'application, affichage de la date du jour selon le fuseau horaire de la pépinière (`Africa/Algiers`).
  - Lien contextuel « Voir les rapports » affiché dès que l'utilisateur détient au moins une permission de lecture de rapport (`reports.view.*` ou `wages.*`).
  - Aucun sélecteur de date : le tableau de bord reflète l'activité immédiate et du mois civil en cours.
- **Ligne de tuiles KPI (`kpi-row`) :**
  - *Production du jour :* sachets remplis (bons et abîmés), sachets semés et nombre de lots traités aujourd'hui (`reports.view.production` ou `batch.create`).
  - *Lots actifs par statut :* nombre de lots en production, en croissance, en revue qualité et prêts (`reports.view.production`).
  - *Commandes à livrer :* nombre de commandes confirmées et restant à livrer, avec total des plants en attente (`sales.create` ou `reports.view.sales`).
  - *Ventes du mois :* chiffre d'affaires expédié net des retours sur le mois courant en Algérie et variation en pourcentage par rapport au mois précédent (`reports.view.sales`).
  - *Créances clients :* solde débiteur total échu et non échu, avec mise en évidence du nombre de factures en retard (`reports.view.finance`). Cette tuile financière est strictement omise sans la permission requise.
- **Cartes graphiques et alertes :**
  - *Lots par statut (`batches-status-card`) :* barres de progression horizontales cliquables menant à la liste filtrée (`/production/batches?status=...`). Requiert `reports.view.production`.
  - *Commandes à expédier (`orders-to-deliver-card`) :* liste des 5 commandes les plus anciennes ayant un reliquat avec lien direct vers le détail. Requiert `sales.create` ou `reports.view.sales`.
  - *Ventes des 6 derniers mois (`sales-month-card`) :* histogramme mensuel du chiffre d'affaires (Recharts, axe horizontal inversé en RTL). Requiert `reports.view.sales`.
  - *Créances clients (`receivables-card`) :* synthèse de l'encours et des factures échues impayées, avec lien direct vers l'onglet financier des rapports. Requiert `reports.view.finance`.
  - *Coût et marge par essence (`cost-margin-card`) :* comparatif graphique du coût unitaire moyen par plant sain et de la marge commerciale par essence sur les 12 derniers mois. Requiert `reports.view.finance`.
  - *Alertes opérationnelles intégrées :*
    - Tâches d'entretien en retard (`late-care-card`) : requiert `care.schedule`, `care.record` ou `reports.view.agronomy`.
    - Plants prêts ventilés (`ready-seedlings-card`) : affiche le disponible net face aux réservations commerciales. Requiert `reports.view.agronomy`, `sales.create` ou `reports.view.production`.
    - Stock bas (`low-stock-card`) : matières sous le seuil `min_stock`. Requiert `stock.*` ou `reports.view.stock`.
    - Lots expirant bientôt (`expiring-lots-card`) : matières avec péremption sous 30 jours. Requiert `stock.*` ou `reports.view.stock`.

### 2. Écran des rapports consolidés (`/reports`)
- **Navigation par onglets :** 4 onglets opérationnels et analytiques. L'URL synchronise en direct l'onglet actif et les paramètres de filtre (`tab`, `from`, `to`, `speciesId`, `batchId`, `customerId`, `employeeId`, `materialId`, `supplierId`). À l'ouverture, l'application oriente automatiquement vers le premier onglet autorisé.
- **Barre d'outils et filtres (`ReportFilters`) :** présets rapides de dates (ce mois, mois dernier, cette année, 12 derniers mois), sélecteurs de date ISO avec contrôle de plage (durée maximale de 366 jours), et listes déroulantes de sélection d'entités avec gestion d'erreur et réessai.
- **Tableaux de rapports (`ReportTable`) :** conteneur avec défilement horizontal fluide (`overflow-x-auto`), chiffres alignés à droite (`tabular-nums`), et bandeau d'avertissement de troncature au-delà de 2 000 lignes (`reports.truncated`).
- **Export Excel (`ExportButton`) :** bouton d'export dans l'en-tête de chaque tableau déclenchant la génération d'un fichier `.xlsx` typé au nom normalisé `<groupe>-<section>-<de>_<à>.xlsx` (ex. `finance-batch-costs-2026-10-01_2026-11-30.xlsx`).
- **Contenu des 4 onglets :**
  - *Production (`reports.view.production`) :* tableaux des lots de production (`production-batches`), de la cadence journalière (`production-days`), de la synthèse par essence (`production-species`), des lots en retard (`production-late`) et des causes de pertes (`production-losses`).
  - *Ouvriers (`wages.view` ou `wages.record`) :* tableaux de la main-d'œuvre par ouvrier (`workers-by-worker`), par tâche (`workers-by-task`), ouvrier × tâche (`workers-worker-task`), coût direct par lot (`workers-by-batch`), mois de paie (`workers-payroll`), soldes nets dus (`workers-balances`) et note des pointages en attente. Sans `wages.view`, les colonnes financières sont absentes (`moneyVisible: false`).
  - *Stock et achats (`reports.view.stock`) :* tableaux des soldes matières (`stock-balances`, valeurs soumises à `canViewCosts`), des consommations en production (`stock-consumption`), des mouvements de stock (`stock-movements`), des achats par fournisseur (`stock-purchases`), du stock bas (`stock-low`) et des lots expirants (`stock-expiring`).
  - *Financier et agronomique :*
    - Section Financière (`reports.view.finance`) : coûts complets des lots (`finance-batch-costs`), coût de revient par essence (`finance-species-costs`), charges par catégorie (`finance-overhead`), clôture des mois de frais (`finance-overhead-months`) et balance âgée des créances (`finance-receivables`).
    - Section Ventes (`reports.view.sales` ou `reports.view.finance`) : ventes par client (`sales-customers`), par essence (`sales-species`), par lot (`sales-batches`) et carnet de commandes (`sales-orders`). Marge et coût des ventes visibles uniquement avec `reports.view.finance`.
    - Section Agronomique (`reports.view.agronomy`) : taux de germination et pertes (`agronomy-germination`), suivi de l'entretien (`agronomy-care`), dépouillement des pertes (`agronomy-losses`) et plants prêts et prévus (`agronomy-ready`).

### 3. Documents d'impression et étiquettes
- **Étiquette de lot (`/print/batch-label/$id`) :**
  - Mise en page normalisée au format A4 en grille de 2 colonnes × 4 lignes (8 étiquettes par page par défaut, réglable via `?copies=1..48`).
  - Affiche en caractères très lisibles le numéro de lot (`NUR-YYYY-NNNNN`), l'essence en français et en arabe, le format de sachet, la date de premier semis, le nombre de sachets semés, les planches/serres de culture et la date prévisionnelle de disponibilité.
  - Styles CSS d'impression avec marges de 10 mm et saut de page sécurisé (`break-inside: avoid`). Requiert la lecture du lot (`batch.create`, `batch.approve` ou `reports.view.production`).
- **Fiche de coût analytique (`/print/batch-cost/$id`) :**
  - Document analytique réservé aux utilisateurs détenteurs de `canViewCosts` (`stock.receive` ou `reports.view.finance`).
  - En-tête officiel de la pépinière avec identification du lot et mention « Coût final » (lot clôturé) ou « Coût à date » avec horodatage d'édition.
  - Tableau détaillé des 6 composantes de coût analytique, tableau chronologique des 5 stades avec coût cumulé progressif (`running total`), indicateurs de coût unitaire (au sachet semé et au plant sain disponible), impact financier des pertes et mois de charges inclus.
- **Documents commerciaux existants :** bon de livraison (`/print/delivery/$id`), facture de vente (`/print/invoice/$id`) et devis (`/print/quote/$id`).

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
  - *Tâches d'entretien en retard (`late-care-card`)* : affiche le nombre total de tâches d'entretien en retard (`countLateCareTasks`), regroupées par essence et par zone/emplacement. Alerte visuelle orange/rouge si au moins une tâche est en retard, avec lien direct vers `/care` (onglet « En retard »). Masquée sans permission de lecture de l'entretien (`care.schedule`, `care.record`, `batch.create` ou `reports.view.agronomy`) ; état vide explicite lorsque toutes les tâches sont à jour.
  - *Plants prêts à la vente (`ready-seedlings-card`)* : affiche le nombre total de plants sains prêts (`Σ on_hand` de `nursery_stock`), regroupés par essence et par emplacement de pépinière, avec distinction entre disponible net et réservations commerciales. Alerte ou indicateur visuel de disponibilité avec lien direct vers `/nursery-stock`. Masquée sans permission de lecture de la production ou de la qualité (`batch.create`, `quality.approve` ou `reports.view.production`) ; état vide explicite lorsqu'aucun plant n'est encore prêt.
  - *Stock bas (`low-stock-card`)* : affiche les matières dont le solde total disponible est inférieur au seuil `min_stock`, avec le stock actuel, le seuil d'alerte et un lien rapide vers `/stock?material=...`. Masquée sans permission de lecture du stock ; état vide explicite lorsque tous les stocks sont satisfaisants.
  - *Lots expirant bientôt (`expiring-lots-card`)* : répertorie les lots en stock (`on_hand > 0`) arrivant à péremption sous 30 jours, avec mise en évidence rouge pour les lots périmés. Masquée sans permission de lecture du stock ; état vide explicite en l'absence d'échéance proche.
- Tous les écrans sont responsives : sur mobile (390 px), les tableaux disposent d'un conteneur avec défilement horizontal isolé (`overflow-x-auto`) sans défilement de page, les filtres s'empilent verticalement, et la grille KPI bascule en 2 colonnes (`grid-cols-2`).
- L’interface s’affiche selon les permissions, mais c’est le serveur qui les impose rigoureusement (les données restreintes sont expurgées des réponses serveur).
- L’export Excel (.xlsx) est généré entièrement côté client avec `write-excel-file`, et l’impression des documents (devis, BL, facture, étiquette de lot, fiche de coût) s’effectue via le dialogue d'impression du navigateur avec mise en page A4 (`PrintLayout`).
