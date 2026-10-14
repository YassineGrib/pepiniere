---
title: Règles de validation
lang: fr
---

# Règles de validation

Chaque règle est appliquée côté serveur (`packages/domain/src/production/*`, `validation`, `stock`) et affichée dans l’interface comme erreur de champ ou notification via une clé de traduction. L’identifiant de chaque règle est stable et utilisé dans les tests.

## Stock et matières

| ID | Règle |
|---|---|
| VR-STK-01 | Saisie des quantités et prix : quantité strictement non nulle (`qty <> 0`), au maximum 3 décimales dans l'unité de saisie (`errors.field.decimals`), prix unitaire d'achat non négatif en DZD (`errors.field.range`, `errors.stock.costRequired` pour l'entrée initiale). |
| VR-STK-02 | Politique de stock négatif (`stock.allow_negative`) : si `false` (valeur par défaut), toute sortie ou annulation laissant un solde < 0 est strictement bloquée (`errors.stock.insufficient` avec quantité disponible retournée). Si `with_permission`, le passage sous zéro exige la permission `stock.negative`. Les mouvements entrants (entrée initiale, réception, ajustement positif, entrée de production) ne sont jamais bloqués par cette politique. |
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
| VR-PRD-01 | Identification et numérotation : chaque lot porte un numéro unique généré selon `numbering.batch_format` (clé `batch`, défaut `NUR-{YYYY}-{#####}`), une essence active, un type de sachet actif et une quantité prévue strictement positive (`plannedSachets > 0`, `errors.field.range`). Les campagnes portent un numéro annuel séquentiel fixe `RUN-{YYYY}-{#####}` (clé `run`). |
| VR-PRD-02 | Matière de sortie distincte (`output ≠ input`) : dans toute campagne de criblage ou de mélange, la matière produite en sortie doit être strictement différente de chacune des matières consommées en entrée (`outputMaterialId ≠ inputs.materialId`). Tout doublon est rejeté (`errors.production.sameMaterial`). |
| VR-PRD-03 | Conservation de la masse et rendement (`usable ≤ inputs`) : dans une campagne de criblage ou de mélange, la quantité utile obtenue en sortie ne peut excéder la somme totale des matières entrées (`outputQty ≤ Σ inputs`). Tout dépassement est rejeté avec `errors.production.outputExceedsInput`. La perte ou les déchets sont calculés automatiquement (`wasteQty = Σ inputs − outputQty`). |
| VR-PRD-04 | Approbation obligatoire de la recette : une campagne de mélange requiert une recette existante dont le statut est impérativement approuvé (`recipe.status = 'approved'`). Toute tentative d'utiliser une recette en brouillon ou archivée renvoie `errors.production.recipeNotApproved`. |
| VR-PRD-05 | Politique de surconsommation (`production.over_consumption`) : lors d'un mélange, si la quantité réelle d'au moins un ingrédient dépasse la quantité théorique calculée (`actual > expected`), le comportement dépend de la politique : `block` (enregistrement strictement refusé, `errors.production.overConsumptionBlocked`), `allow` (campagne enregistrée et validée directement à l'état `posted`), ou `needs_approval` (défaut : campagne enregistrée à l'état `pending_approval` sans mouvement de stock ; l'approbation par `batch.approve` déclenche le débit du stock à cet instant, tandis que le rejet annule la campagne). |
| VR-PRD-06 | Consommations de remplissage : une opération de remplissage consomme du stock de sachets vides et de substrat. Sachets sortis = `bons + abîmés` (`goodSachets + damagedSachets`), avec au moins l'un des deux > 0 (`errors.production.nothingFilled`). Substrat sorti = par défaut `bons × fillWeightG` (en grammes ramenés à l'échelle milli-base), ou la quantité réelle saisie en kg (`substrateKg`). Le premier remplissage fait passer automatiquement un lot `draft` ou `planned` à `in_production`. |
| VR-PRD-07 | Plafond de semis et exemption du ressemis : dans une opération de semis initiale (`resowing = false`), le nombre de sachets semés ne peut excéder le disponible non encore semé (`sachetsSown ≤ Σ bons_remplis − Σ déjà_semés`). Tout dépassement est rejeté avec `errors.production.sowingExceedsFilled` et le paramètre `available`. L'opération de ressemis (`resowing = true`) est expressément exemptée de ce plafond et ne consomme aucun sachet supplémentaire. |
| VR-PRD-08 | Conversion des graines en masse (`seeds → grams`) : le nombre total de graines nécessaires est `sachetsSown × seedsPerSachet`. Si l'essence possède une fiche semences avec `seedsPerKg > 0`, la masse consommée est dérivée automatiquement en micro/milli grammes par `roundHalfAwayFromZero(totalGraines × 10^6 / seedsPerKg)`. Si aucune fiche semences n'est renseignée, la saisie manuelle de la masse en grammes par l'utilisateur est obligatoire (`errors.production.seedProfileMissing`). |
| VR-PRD-09 | Achèvement de la production (`finishProduction`) : le passage d'un lot de `in_production` à `growing` exige qu'au moins une opération de semis validée ait été enregistrée sur le lot. À défaut, l'action est refusée (`errors.production.noSowing`). |
| VR-PRD-10 | Refus d'annulation si le stock est déjà consommé : l'annulation d'une campagne contre-passe l'entrée du produit fini (`production_in`) puis les sorties d'intrants (`production_out`). Si la matière produite a déjà été consommée en aval (ex. substrat utilisé dans un remplissage) et que le solde restant est insuffisant, l'annulation est strictement bloquée avec `errors.stock.insufficient`. L'utilisateur doit préalablement annuler les opérations consommatrices en aval. |
| VR-PRD-11 | Annulation d'un lot démarré : l'annulation d'un lot à l'état `draft` ou `planned` est libre (`batch.create`). En revanche, l'annulation d'un lot démarré (`in_production` ou `growing`) exige la permission `batch.approve` ainsi qu'un motif obligatoire, et contre-passe en une seule transaction toutes les opérations de remplissage et de semis enregistrées (du plus récent au plus ancien), réinitialisant les compteurs du lot à zéro. |
| VR-PRD-12 | Imperméabilité des mouvements de production au journal des stocks : les mouvements de stock de type `production_out` et `production_in` portent les types de référence `production_run` et `batch_operation`. Ils ne peuvent être ni saisis manuellement dans le formulaire public de stock, ni contre-passés directement depuis le journal des mouvements (`errors.stock.reverseFromSource`). Leur annulation s'effectue exclusivement depuis leur document source d'origine. |
| VR-PRD-13 | Section Main-d’œuvre sur les opérations de production (`labor`) : toute saisie d'un tableau `labor` non vide sur un criblage, mélange, remplissage ou semis exige la permission `wages.record` en plus de `batch.create`. Pour un mélange passant au statut `pending_approval` (surconsommation sous politique `needs_approval`), la saisie de lignes de travail est strictement refusée (`errors.wages.pendingRunLabor`) jusqu'à l'approbation du run. L'annulation de la campagne ou de l'opération parente annule automatiquement toutes ses saisies de travail dans la même transaction. |

### Transitions de statut des campagnes et lots de production

| Entité | État source | Action | État cible | Règles et conditions |
|---|---|---|---|---|
| Campagne | - | `create` | `posted` | Pas de dépassement ou surconsommation sous politique `allow`. Débite les intrants et crédite le produit fini. |
| Campagne | - | `create` | `pending_approval` | Dépassement d'ingrédient sous politique `needs_approval`. Aucun mouvement de stock créé. |
| Campagne | `pending_approval` | `approve` | `posted` | Requiert `batch.approve`. Débite les intrants et crédite le produit fini selon l'état actuel du stock. |
| Campagne | `pending_approval` | `reject` | `cancelled` | Requiert `batch.approve` et motif obligatoire. Marqué annulé sans impacter les stocks. |
| Campagne | `posted` | `cancel` | `cancelled` | Motif obligatoire. Inverse l'entrée puis les sorties. Refusé si le produit fini a été consommé en aval. |
| Lot | `draft` | `plan` | `planned` | Exécute la vérification de disponibilité des matières (avertissements non bloquants). |
| Lot | `draft` / `planned` | `addFilling` | `in_production` | Premier remplissage validé. Débite sachets et substrat. Verrouille l'en-tête du lot. |
| Lot | `in_production` | `finish` | `growing` | Exige au moins une opération de semis (`errors.production.noSowing`). |
| Lot | `draft` / `planned` | `cancel` | `cancelled` | Annulation simple avec `batch.create`. |
| Lot | `in_production` / `growing` | `cancel` | `cancelled` | Requiert `batch.approve` et motif obligatoire. Contre-passe toutes les opérations de remplissage et semis. |

## Ouvriers et salaires

| ID | Règle |
|---|---|
| VR-WRK-01 | Fiche ouvrier et unicité du nom : le nom de l'ouvrier est obligatoire (au plus 120 caractères) et unique au sein de la pépinière, insensible à la casse (`lower(name) = lower(?)`, `errors.field.required`, `errors.field.range`). Téléphone optionnel (au plus 40 caractères), notes optionnelles (au plus 500 caractères). L'ouvrier doit être actif (`active = true`) pour enregistrer des avances, paiements ou présences (`errors.wages.inactiveEmployee`). |
| VR-WRK-02 | Conditions de rémunération et obligation de salaire (`employee_pay_terms`) : le type de rémunération doit être l'un des trois types autorisés (`monthly`, `contract`, `piece`, `errors.field.choice`). Pour le type `monthly`, un salaire mensuel en DZD strictement positif est obligatoire (`monthlySalary > 0`, `errors.field.required`, `errors.field.range`, `errors.field.money`). Pour les types `contract` et `piece`, la saisie d'un salaire mensuel est strictement interdite (`errors.field.range`). Date de prise d'effet obligatoire au format ISO `YYYY-MM-DD` (`errors.field.required`, `errors.field.date`). Clé unique par ouvrier et date d'effet `(employee_id, effective_from)`. |
| VR-WRK-03 | Conditions en vigueur au dernier jour du mois : lors de la clôture d'un mois, les conditions appliquées sont celles en vigueur au dernier jour calendaire du mois (condition la plus récente avec `effective_from ≤ dernier_jour`). Une augmentation de salaire en cours de mois s'applique à l'intégralité du mois concerné. Si un ouvrier n'est plus au statut `monthly` au dernier jour du mois, il est automatiquement exclu de la clôture mensuelle. |
| VR-WRK-04 | Feuille de présence quotidienne réservée aux ouvriers mensualisés (`attendance`) : le pointage de présence ne peut être enregistré que pour les ouvriers dont les conditions actives à cette date sont de type `monthly` (`errors.wages.notMonthly`). Le statut doit être impérativement parmi `present`, `absent`, ou `half_absent` (`errors.field.choice`). Clé unique par ouvrier et par date `(employee_id, date)`. |
| VR-WRK-05 | Interdiction de modifier la présence sur un mois clôturé : tout enregistrement, modification ou suppression de présence sur une date appartenant à un mois dont le statut est `closed` est strictement rejeté (`errors.wages.monthClosed`). |
| VR-WRK-06 | Avances ciblées sur un mois ouvert : une avance de salaire (`kind = 'advance'`) ciblant un mois (`targetType = 'month'`) exige un format de mois valide `YYYY-MM` (`errors.field.date`) et ne peut être enregistrée que si ce mois n'est pas encore clôturé. Si le mois ciblé est `closed`, l'avance est rejetée avec `errors.wages.monthClosed`. Le montant en DZD doit être strictement supérieur à 0 (`errors.field.required`, `errors.field.range`, `errors.field.money`). |
| VR-WRK-07 | Paiements ciblés sur un mois clôturé : un paiement de salaire (`kind = 'payment'`) ciblant un mois (`targetType = 'month'`) ne peut être enregistré que si ce mois a été préalablement clôturé au statut `closed`. Tout paiement sur un mois ouvert renvoie `errors.wages.monthNotClosed`. Le montant en DZD doit être strictement supérieur à 0. |
| VR-WRK-08 | Formule du brut mensuel et déduction des absences : le brut mensuel est calculé par `brut = max(0, salaire_mensuel − roundHalfAwayFromZero(salaire_mensuel × absentHalfDays ÷ (2 × diviseur)))`. Le diviseur est fixé par la politique `wages.daily_rate_divisor` (`fixed_30` pour 30 jours, `calendar_days` pour le nombre réel de jours calendaires du mois). Les demi-journées d'absence sont issues de la feuille de présence (`half_absent` = 1, `absent` = 2, `present` = 0) et éditables lors de la clôture. Le salaire ne peut jamais être négatif. |
| VR-WRK-09 | Déduction intégrale des avances et calcul du net : lors de la clôture mensuelle, le net est calculé par `net = brut − Σ avances_non_inversées` ciblées sur ce mois. Le net peut être négatif si les avances cumulées dépassent le brut (l'ouvrier a un solde débiteur). |
| VR-WRK-10 | Clôture et réouverture du mois (`payroll_months`) : la clôture fige les absences, le salaire de base, le brut, les avances et le net. La réouverture (`reopenMonth`) nécessite la permission `wages.record`, exige un motif textuel consigné dans le journal d'audit, et passe le statut à `reopened`. Le mois redevient modifiable pour corrections et sera recalculé lors de la prochaine clôture. |
| VR-WRK-11 | Immutabilité et contre-passation (`wage_payments`) : les avances et paiements ne sont ni modifiables ni supprimables. Une correction s'effectue exclusivement par création d'une ligne d'inversion portant la référence `reverses_id` pointant sur l'écriture initiale, avec un montant strictement identique et un motif obligatoire (jusqu'à 200 caractères). Une écriture ne peut être contre-passée qu'une seule fois (`errors.wages.alreadyReversed`, index unique sur `reverses_id`), et une écriture d'inversion ne peut elle-même être contre-passée. Une avance contre-passée n'est plus déduite du net du mois. |
| VR-WRK-12 | Type de rémunération au rendement et rejet en l'absence de règle : pour qu'une saisie de travail génère une rémunération (`paid = true`), l'ouvrier doit impérativement avoir un type de rémunération `piece` à la date de travail (`work_date`). Les ouvriers d'un autre type (`monthly` ou `contract`) peuvent être saisis comme participants sur la production, mais avec un montant à 0 et `paid = false`. Si aucune règle active dans `wage_rules` ne correspond à la tâche exécutée, la saisie est strictement rejetée pour un ouvrier au rendement avec l'erreur `errors.wages.noRule` (paramètre `task`). |
| VR-WRK-13 | Instantané figé de la règle de rémunération (`rule snapshot`) et formule du montant : le tarif unitaire, la base de calcul (`per_bag`, `per_ton`, `per_hour`, `per_day`, `per_task`, `per_seedling`), le mode de calcul (`pay_on` : `produced` ou `accepted`), l'objectif journalier et le minimum journalier sont figés dans l'enregistrement au moment de la création (`snapshot`). Toute modification ultérieure des règles globales dans `wage_rules` n'altère pas les saisies passées. Le montant brut de la saisie est calculé selon `roundHalfAwayFromZero(qty_paid × rate) + bonus`, où la prime manuelle éventuelle `bonus ≥ 0`. |
| VR-WRK-14 | Répartition d'équipe au plus fort reste (`splitTeam`) : lorsque la section main-d'œuvre soumet une quantité collective d'équipe (`teamQty`), la quantité est divisée également entre les $N$ ouvriers au millième d'unité près, les millièmes résiduels étant attribués un par un aux premiers ouvriers de la liste (`largest remainder at milli`). |
| VR-WRK-15 | Politique d'approbation des superviseurs (`wages.require_supervisor_approval`) : si active (`true`), les nouvelles saisies de travail adoptent le statut `draft`. Seul le passage à l'état `approved` par un superviseur via `approveLaborEntries` (requiert `wages.record`) intègre la ligne dans le solde dû de l'ouvrier et le calcul du minimum journalier garanti. Si la politique est `false`, les saisies sont créées directement à l'état `approved`. |
| VR-WRK-16 | Complément au minimum journalier garanti (`dailyTopUps`) : pour chaque ouvrier au rendement et par date de travail (`work_date`), le système calcule la somme des montants approuvés de la journée (`Σ approved amounts`). Si ce total est inférieur au maximum des minima journaliers (`min_daily`) des règles des saisies approuvées de ce jour, un complément automatique (`top-up`) est calculé (`topUp = max(min_daily) − Σ approved`). Les saisies en brouillon (`draft`) sont exclues de ce calcul. |
| VR-WRK-17 | Solde courant au rendement et interdiction de sur-paiement : le solde disponible pour paiement d'un ouvrier au rendement est `balance = Σ gains_approuvés + Σ compléments_top_up − Σ avances_non_inversées − Σ paiements_non_inversés`. Tout paiement au rendement (`target = 'piece'`) supérieur au solde courant est strictement rejeté (`errors.wages.overpayment`). |
| VR-WRK-18 | Contrats de travail à la tâche et éligibilité (`wage_contracts`) : un contrat exige un ouvrier actif dont le type de rémunération est `contract` à la date de début (`errors.wages.notContract`), une description (jusqu'à 200 caractères), un montant convenu strictement positif (`agreed_amount > 0` en DZD), une date de début et une date d'échéance supérieure ou égale à la date de début (`deadline ≥ start_date`, `errors.field.range`). Le montant convenu ne peut être modifié qu'à l'état `open` avec une note explicative obligatoire. |
| VR-WRK-19 | Retard de contrat (`overdue`) et achèvement : un contrat est réputé en retard (`overdue = true`, calculé dynamiquement) s'il est à l'état `open` et que sa date d'échéance est strictement antérieure à la date du jour (fuseau horaire Algérie `Africa/Algiers`). Le contrat passe à `completed` via l'action `complete` dès que la tâche est réalisée. |
| VR-WRK-20 | Règlement du contrat net des avances, interdiction de sur-paiement et annulation : le montant net exigible est `net = montant_convenu − Σ avances_non_inversées` rattachées au contrat. Les avances sont autorisées aux états `open` ou `completed`. Les paiements sont strictement interdits tant que le contrat n'est pas achevé (`errors.wages.contractNotCompleted`). Le montant d'un paiement ne peut excéder le reste à payer (`paid ≤ net`, sinon `errors.wages.overpayment`). Dès que `paid = net`, le contrat passe automatiquement au statut `settled` (si `net ≤ 0`, le contrat est soldé dès son achèvement). L'annulation d'un contrat est autorisée aux états `open` ou `completed` à la condition stricte qu'aucun paiement non contre-passé n'ait été effectué (`errors.wages.contractHasPayments`). |

### Transitions de statut du mois de paie

| État source | Action | État cible | Règles et conditions |
|---|---|---|---|
| `open` | `closeMonth` | `closed` | Ouvriers mensualisés au dernier jour du mois ; calcule absences, brut, avances, net ; fige `payroll_months`. |
| `closed` | `reopenMonth` | `reopened` | Requiert `wages.record` et motif obligatoire consigné en audit ; déverrouille feuille de présence et avances. |
| `reopened` | `closeMonth` | `closed` | Recalcul complet après corrections et nouveau gel des données. |

### Transitions de statut des contrats de travail à la tâche (`wage_contracts`)

| État source | Action | État cible | Règles et conditions |
|---|---|---|---|
| - | `create` | `open` | Ouvrier de type `contract` à la date de début (`errors.wages.notContract`) ; `agreed_amount > 0` ; `deadline ≥ start_date`. |
| `open` | `edit` | `open` | Montant convenu et infos modifiables ; note obligatoire si révision du montant. |
| `open` | `complete` | `completed` / `settled` | Tâche achevée. Calcule `net = convenu − avances`. Si `net ≤ 0`, passe directement à `settled`. |
| `open` | `cancel` | `cancelled` | Motif obligatoire. Autorisée si aucun paiement non contre-passé (`errors.wages.contractHasPayments`). |
| `completed` | `pay` | `completed` / `settled` | Paiement partiel ou total (`paid ≤ net`, sinon `errors.wages.overpayment`). Devient `settled` dès que `paid = net`. |
| `completed` | `cancel` | `cancelled` | Motif obligatoire. Autorisée uniquement si aucun paiement non contre-passé n'a été émis. |

### Transitions de statut des saisies de travail au rendement (`labor_entries`)

| État source | Action | État cible | Règles et conditions |
|---|---|---|---|
| - | `create` (politique avec approbation) | `draft` | `wages.require_supervisor_approval = true`. Règle active requise pour ouvrier `piece` (`errors.wages.noRule`). Non compté dans le solde. |
| - | `create` (politique sans approbation) | `approved` | `wages.require_supervisor_approval = false`. Intégré immédiatement dans le solde courant et le calcul de `min_daily`. |
| `draft` | `approve` | `approved` | Requiert `wages.record`. Intègre la saisie dans le solde courant et les compléments journaliers. |
| `draft` | `edit` | `draft` | Ajustement des quantités ou du bonus tant que la ligne est en brouillon (`errors.wages.notDraft` sinon). |
| `draft` / `approved` | `cancel` | `cancelled` | Motif obligatoire (ou annulation automatique lors de l'annulation de la campagne/opération parente). Déduit du solde. |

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
