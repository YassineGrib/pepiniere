---
title: Règles de validation
lang: fr
---

# Règles de validation

Chaque règle est appliquée côté serveur (`packages/domain/validation`) et affichée dans l’interface comme erreur de champ ou notification via une clé de traduction. L’identifiant de chaque règle est stable et utilisé dans les tests.

## Stock et matières

| ID | Règle |
|---|---|
| VR-STK-01 | Saisie des quantités et prix : quantité strictement non nulle (`qty <> 0`), au maximum 3 décimales dans l'unité de saisie (`errors.field.decimals`), prix unitaire d'achat non négatif en DZD (`errors.field.range`, `errors.stock.costRequired` pour l'entrée initiale). |
| VR-STK-02 | Politique de stock négatif (`stock.allow_negative`) : si `false` (valeur par défaut), toute sortie ou annulation laissant un solde < 0 est strictement bloquée (`errors.stock.insufficient` avec quantité disponible retournée). Si `with_permission`, le passage sous zéro exige la permission `stock.negative`. Les mouvements entrants (entrée initiale, réception, ajustement positif) ne sont jamais bloqués par cette politique. |
| VR-STK-03 | Cohérence dimensionnelle des unités : conversion autorisée uniquement au sein de la même dimension physique (masse, volume ou comptage) ; tout croisement dimensionnel est rejeté (`errors.stock.unitMismatch`). |
| VR-STK-04 | Traçabilité des lots et dates de péremption : si la matière a `tracks_lots = true`, le code de lot est obligatoire à l'entrée et la sélection du lot est requise pour toute sortie (`errors.stock.lotRequired`). Si `tracks_expiry = true`, la date de péremption est obligatoire à l'entrée (`errors.stock.expiryRequired`). Les matières sans suivi reçoivent un lot interne automatique (`AUTO-YYYYMMDD-n`). |
| VR-STK-05 | Règle de transfert : l'emplacement de destination doit être obligatoirement distinct de l'emplacement d'origine (`toLocationId <> locationId`) ; le transfert vers le même emplacement est rejeté (`errors.stock.sameLocation`). |
| VR-STK-06 | Motifs obligatoires : la mise au rebut (`scrap`) exige un motif parmi `damaged`, `expired` ou `other` (`errors.field.choice`). Tout ajustement de stock (`adjustment`) exige un motif textuel explicite (jusqu'à 500 caractères). |
| VR-STK-07 | Sélection des lots à la sortie : pour les matières sans suivi de lot, allocation automatique selon la règle FIFO (lots consommés du plus ancien au plus récent selon `received_at`, avec division multi-lignes au besoin). Pour les matières suivies en lot, l'utilisateur choisit le lot parmi des suggestions ordonnées par date de péremption la plus proche d'abord (`expiry_date` croissante, péremptions indéterminées en dernier), puis date de réception la plus ancienne. |
| VR-STK-08 | Méthodes de valorisation (`costing.valuation`) : en Coût Moyen Pondéré (`weighted_average`), chaque entrée recalcule le coût moyen unitaire ; les sorties s'effectuent au coût moyen courant ; l'annulation d'une entrée déduit sa quantité au coût figé d'origine. En FIFO (`fifo`), les sorties consomment les lots dans l'ordre d'arrivée en conservant le coût d'achat spécifique de chaque lot. |
| VR-STK-09 | Réconciliation des inventaires sur instantané initial : un inventaire capture un instantané des soldes système (`system_qty`) au démarrage. La validation applique un ajustement basé sur l'écart par rapport à cet instantané (`counted_qty - system_qty`), préservant intacts les mouvements saisis pendant le comptage. |
| VR-STK-10 | Idempotence et sécurité de soumission : chaque transaction de mouvement porte une clé unique (`idempotency_key`). Une seconde soumission identique renvoie le groupe déjà créé sans dupliquer de mouvement ni réaltérer les soldes. |
| VR-STK-11 | Annulation par contre-passation : aucune suppression directe. L'annulation crée des mouvements opposés au coût figé d'origine. Un mouvement ne peut être annulé qu'une seule fois (`reverses_id` unique), et une annulation ne peut être contre-passée. |

## Achats et approvisionnements

| ID | Règle |
|---|---|
| VR-PUR-01 | Entête de commande et fournisseur : une commande d'achat requiert un fournisseur obligatoire et actif (`supplierId` UUID valide, `errors.field.required`, `errors.field.reference`), une date de commande valide au format `YYYY-MM-DD` (`errors.field.required`, `errors.field.date`), une référence facture fournisseur optionnelle (au maximum 60 caractères, `errors.field.range`), des frais de transport non négatifs (`transportCost ≥ 0`, `errors.field.range`), et des notes optionnelles (au maximum 500 caractères, `errors.field.range`). |
| VR-PUR-02 | Lignes d'articles et rejet des nombres ambigus : la commande doit comporter entre 1 et 100 lignes d'articles (`errors.purchase.noItems`, `errors.field.range`). Pour chaque article, la matière doit être active (`materialId` existant), la quantité commandée strictement positive (`qty > 0`, `errors.field.range`), et le prix unitaire d'achat non négatif en DZD (`unitPrice ≥ 0`, `errors.field.range`). Toute saisie numérique ambiguë comportant à la fois un point et une virgule (comme `"1.500"`) est strictement rejetée (`errors.field.number`). L'unité de saisie doit être compatible avec la dimension physique de la matière (`errors.stock.unitMismatch`). |
| VR-PUR-03 | Machine à états des achats : les transitions d'état suivent strictement le cycle de vie : `draft` (modifiable, commandable via `order`, réceptionnable immédiatement au comptant via `receiveNow`, ou annulable via `cancel`) ; `ordered` (réceptionnable via `receive`, ou annulable via `cancel` tant qu'aucune réception n'a eu lieu) ; `partially_received` (réceptionnable via `receive`, ou clôturable anticipé via `close_short`) ; `received` (clôturé) ; `cancelled` (annulé). Toute modification hors brouillon est rejetée (`errors.purchase.notDraft`), toute annulation après un premier début de réception est refusée (`errors.purchase.alreadyReceived`), et toute action incompatible avec l'état courant renvoie `errors.purchase.invalidStatus`. |
| VR-PUR-04 | Contrôle de sur-réception (Over-receipt) : lors d'une réception, pour chaque ligne, la quantité saisie ne peut dépasser le solde restant à livrer (`qtyMilli ≤ orderedMilli - receivedMilli`). Tout dépassement est strictement rejeté avec l'erreur `errors.purchase.overReceipt` et le paramètre `remaining` indiquant la quantité restante dans l'unité d'origine. |
| VR-PUR-05 | Répartition des frais de transport (`costing.include_transport_in_material`) : si la politique est active (`true`), les frais de transport sont répartis sur les lignes d'articles au prorata de leur valeur de ligne (`lineValue`) selon la méthode du plus fort reste (les arrondis s'ajustent pour que la somme des quotes-parts égale exactement les frais de transport au centime près). Si toutes les lignes ont une valeur nulle (prix à 0), la ventilation s'effectue au prorata des quantités. La quote-part de transport par unité de base en micro-centimes (`transport_cost_micro`) est figée dès le passage à l'état `ordered` ; ainsi, les réceptions partielles successives partagent le même coût unitaire figé. Si la politique est `false`, le transport est enregistré au niveau de la commande sans impacter les coûts de stock. |
| VR-PUR-06 | Annulation de réception et consommation de matières : l'annulation d'une réception (`reverseReceipt` avec motif textuel obligatoire jusqu'à 200 caractères) contre-passe tous les mouvements de stock associés via `reverseStock`. Si une partie des matières réceptionnées a déjà été consommée par la production et que la politique interdit le stock négatif (`stock.allow_negative = false`), l'annulation est strictement rejetée (`errors.stock.insufficient`). En cas de succès, les quantités reçues sont déduites (`received_qty`) et le statut repasse à `ordered` (si aucun reliquat reçu) ou `partially_received`. |
| VR-PUR-07 | Numérotation à la création et tolérance aux discontinuités : le numéro de document (formaté selon la politique `numbering.purchase_format`, défaut `ACH-{YYYY}-{#####}`) est alloué dès la création de l'enregistrement (y compris à l'état `draft`) en incrémentant sous verrou `FOR UPDATE` le compteur annuel de `tenant_counters`. En cas d'annulation ou suppression d'un brouillon, le numéro n'est pas réattribué ; les discontinuités (trous dans la séquence) sont admises. |
| VR-PUR-08 | Idempotence des réceptions : chaque dialogue de réception soumet une clé d'idempotence unique (`idempotency_key`, au plus 100 caractères). La réémission d'une même clé (ex. double clic) renvoie le résultat de la première réception sans créer de mouvements de stock en double ni réaugmenter `received_qty`. |

### Transitions de statut des commandes d'achat

| État source | Action | État cible | Règles et conditions |
|---|---|---|---|
| `draft` | `edit` | `draft` | Seul le brouillon est modifiable (`errors.purchase.notDraft`). |
| `draft` | `order` | `ordered` | Fige la répartition du transport sur les articles (`transport_cost_micro`). |
| `draft` | `receive` (`receiveNow`) | `partially_received` / `received` | Commande et réceptionne en une seule transaction atomique. |
| `draft` | `cancel` | `cancelled` | Annulation immédiate du brouillon. |
| `ordered` | `receive` | `partially_received` / `received` | Réceptionne les articles livrés. |
| `ordered` | `cancel` | `cancelled` | Annulation permise uniquement si aucune réception n'a eu lieu (`errors.purchase.alreadyReceived`). |
| `partially_received` | `receive` | `partially_received` / `received` | Réceptions partielles complémentaires. |
| `partially_received` | `close_short` | `received` | Clôture sans reliquat (`closed_short = true`). |

## Production

| ID | Règle |
|---|---|
| VR-PRD-01 | Chaque lot a un numéro unique, une essence, un type de sachet et une quantité visée > 0. |
| VR-PRD-02 | Impossible de démarrer la production avant la validation du lot et la vérification de la disponibilité des matières. |
| VR-PRD-03 | Les quantités réellement consommées sont saisies ; on ne se fie pas uniquement à la recette théorique. |
| VR-PRD-04 | Le dépassement de la recette suit la politique `production.over_consumption` (approbation requise / autorisé / bloqué). |
| VR-PRD-05 | Le nombre de sachets semés ne dépasse pas le nombre de sachets remplis disponibles pour le lot. |
| VR-PRD-06 | La consommation de semences ne dépasse pas le solde du lot de semences choisi. |
| VR-PRD-07 | La cohérence des unités est vérifiée avant tout calcul de consommation. |
| VR-PRD-08 | Une recette validée n’est pas modifiée rétroactivement ; la modification crée une nouvelle version. |
| VR-PRD-09 | Criblage : utilisable + perte = entrée (à l’arrondi de l’unité près). Mélange : production ≤ somme des entrées. |
| VR-PRD-10 | Remplissage : bons + abîmés = sachets sortis du stock. |

## Ouvriers et salaires

| ID | Règle |
|---|---|
| VR-WRK-01 | Chaque saisie de travail est liée à un ouvrier (ou une équipe), une opération et une date. |
| VR-WRK-02 | Aucun tarif unitaire ni quantité négatif n’est accepté. |
| VR-WRK-03 | La base de paiement est obligatoire : tonne, sachet, heure, jour, tâche ou plant — issue de la règle de rémunération. |
| VR-WRK-04 | Pas de validation de saisies en double (même ouvrier, même opération, même quantité) sans revue. |
| VR-WRK-05 | Distinction entre salaire dû et payé ; le payé ne dépasse le dû que sous forme d’avance enregistrée. |
| VR-WRK-06 | Si la politique `wages.require_supervisor_approval = true`, la saisie n’entre dans les salaires qu’après validation du superviseur. |

## Germination et qualité

| ID | Règle |
|---|---|
| VR-QLT-01 | Sains + faibles + rejetés ≤ nombre de plants contrôlés. |
| VR-QLT-02 | Germés ≤ sachets semés × graines par sachet. |
| VR-QLT-03 | Un plant n’est pas considéré prêt à la vente du seul fait du semis. |
| VR-QLT-04 | Date du contrôle et responsable obligatoires. |
| VR-QLT-05 | Les critères qualité proviennent de `quality_criteria` pour l’essence, pas d’un critère unique pour tous les arbres. |
| VR-QLT-06 | En contrôle par échantillon, le taux d’échantillonnage vient de la politique `quality.count_method` et est conservé avec le résultat. |

## Ventes et livraisons

| ID | Règle |
|---|---|
| VR-SAL-01 | Impossible de réserver ou vendre une quantité supérieure au disponible après réservations. |
| VR-SAL-02 | Impossible de livrer plus que le reste de la commande confirmée. |
| VR-SAL-03 | Une commande n’est pas considérée entièrement livrée si une partie seulement l’a été. |
| VR-SAL-04 | Le prix de vente réel et le coût du produit (instantané) sont enregistrés pour le calcul de la marge. |
| VR-SAL-05 | La date, la référence et le responsable de chaque livraison sont conservés. |
| VR-SAL-06 | Les plants retournés suivent la politique `sales.returns_go_to` (contrôle qualité ou retour direct en stock). |
