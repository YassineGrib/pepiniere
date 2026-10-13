---
title: Règles de validation
lang: fr
---

# Règles de validation

Chaque règle est appliquée côté serveur (`packages/domain/validation`) et affichée dans l’interface comme erreur de champ ou notification via une clé de traduction. L’identifiant de chaque règle est stable et utilisé dans les tests.

## Stock et matières

| ID | Règle |
|---|---|
| VR-STK-01 | Aucune quantité négative ni prix invalide n’est accepté en saisie. |
| VR-STK-02 | Aucune sortie au-delà du stock disponible, sauf si la politique `stock.allow_negative = with_permission` et que l’utilisateur dispose de l’autorisation, avec traçabilité. |
| VR-STK-03 | La conversion d’unités se fait uniquement dans la même dimension (masse/volume/comptage) avec le bon facteur (1 t = 1 000 kg = 1 000 000 g). |
| VR-STK-04 | Lots et dates de péremption obligatoires pour les matières où `tracks_lots` ou `tracks_expiry` est activé. |
| VR-STK-05 | L’annulation d’une opération validée crée des mouvements inverses ; les mouvements d’origine ne sont pas supprimés. |
| VR-STK-06 | Une requête renvoyée ou une coupure de connexion ne déduit jamais deux fois le stock (clé d’idempotence unique). |
| VR-STK-07 | Tout ajustement d’inventaire exige un motif écrit. |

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
