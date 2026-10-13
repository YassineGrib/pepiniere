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
