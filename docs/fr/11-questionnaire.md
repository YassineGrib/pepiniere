---
title: Questionnaire d’analyse de la pépinière
lang: fr
---

# Questionnaire d’analyse de la pépinière

Ce questionnaire est le **contenu initial (version 1)** du modèle de questionnaire de la plateforme. Il est rempli par le responsable de la pépinière avant le démarrage. L’objectif n’est pas seulement de connaître la taille des sachets ou la quantité de terre, mais de comprendre comment la pépinière fonctionne réellement et comment elle calcule la production, les coûts, les salaires et les pertes.

**L’étiquette de liaison** à la fin de chaque question indique où va la réponse lors de l’« application » (voir [10-saas-settings](10-saas-settings.md)) :

- `→ catalog:<table>.<champ>` remplit un catalogue des paramètres.
- `→ catalog:<table>` (sans champ) réponse à plusieurs champs appliquée comme une ligne complète du catalogue via `fieldMap`.
- `→ policy:<clé>` règle une politique.
- `→ tenant:<champ>` remplit les données de la pépinière.
- `→ note` est conservée comme note (information d’analyse sans paramètre direct).

**Comment remplir :**

- Répondre avec des chiffres réels si possible, pas des estimations générales.
- Si la réponse varie selon l’essence, détailler chaque essence séparément.
- Si l’information est inconnue, écrire « inconnu » ; nous ne voulons pas inventer de taux ou de mesures.
- S’il existe des pratiques différentes selon les ouvriers ou les saisons, expliquer la différence.
- On peut joindre des photos des sachets, de la balance, des sacs de semences, des recettes papier, des carnets d’ouvriers ou des tableaux de production.

## 1. Informations générales

1. Quel est le nom commercial de la pépinière et sa localisation ? `→ tenant:name`
   > Réponse actuelle : pepiniere ain zaroug
2. Quelle est la superficie totale de la pépinière ? Et la superficie consacrée à la production ? `→ tenant:area`
   > Réponse actuelle : 3 hectares au total, 1 hectare exploité
3. Combien d’ouvriers permanents ? Combien d’ouvriers saisonniers ? `→ note`
   > Pas encore répondu (la réponse enregistrée est incomplète).
4. Combien de superviseurs et de responsables prennent les décisions ? `→ note`
5. Quelles essences la pépinière produit-elle actuellement ? Indiquer le nom local et scientifique si possible. `→ catalog:tree_species.name`
6. La pépinière produit-elle autre chose que des arbres forestiers et de reboisement ? `→ note`
7. Qui sont les principaux clients : particuliers, entrepreneurs, sociétés de reboisement, administrations ou autres ? `→ catalog:price_lists.segment`
8. La production est-elle à la commande, pour constituer un stock à vendre, ou les deux ? `→ note`

**Parties manquantes dans la source :** la maquette d’origine présente cette section en quatre parties (27 questions, compteur « 3 / 27 ») :

- Informations générales (8) — questions ci-dessus.
- Cycle de production réel (8) — texte des questions absent de la source.
- Calendrier et saisons (6) — texte des questions absent de la source.
- Mesure et documentation actuelles (5) — texte des questions absent de la source.

Les 19 questions manquantes seront rédigées et ajoutées dans l’éditeur de modèle de questionnaire de la plateforme avant la publication de la version 1.

## 2. Caractéristiques du sachet (Sachet / Grow Bag)

C’est l’une des sections les plus importantes : la taille du sachet détermine la quantité de substrat, la consommation de sachets, les quantités produites et les coûts. **La fiche sachet (questions 1–10) est répétée pour chaque taille différente**, même si une taille sert à plusieurs essences.

### Fiche sachet

1. Essence associée (ex. pin). `→ catalog:sachet_types.default_species`
2. Nom ou code du sachet (ex. S-01). `→ catalog:sachet_types.code`
3. Longueur en centimètres (ex. 20). `→ catalog:sachet_types.length_cm`
4. Largeur en centimètres (ex. 10). `→ catalog:sachet_types.width_cm`
5. Épaisseur ou type de plastique (ex. 80 microns). `→ catalog:sachet_types.thickness_micron`
6. Quantité de terre dans le sachet en grammes ou en kilogrammes (ex. 1,2 kg). `→ catalog:sachet_types.fill_weight_g`
7. Poids du sachet vide en grammes (si connu). `→ catalog:sachet_types.empty_weight_g`
8. Prix unitaire du sachet en dinars (ex. 3,50). `→ catalog:sachet_types.unit_price`
9. Nombre ou type de trous de drainage (ex. 6 trous). `→ catalog:sachet_types.drain_holes`
10. Le sachet est-il neuf ou réutilisé ? `→ catalog:sachet_types.reusable`

### Questions complémentaires sur le sachet

11. Les dimensions indiquées sont-elles celles du sachet à plat ou une fois ouvert ? `→ note`
12. Existe-t-il des tailles dédiées aux petits et aux grands arbres ? `→ note`
13. La quantité de terre est-elle déterminée au poids ou à la hauteur de remplissage ? `→ note`
14. Le taux de remplissage est-il uniforme ou varie-t-il selon l’essence ? `→ note`
15. L’ouvrier remplit-il complètement le sachet ou laisse-t-il un espace en haut ? `→ note`
16. Des sachets s’abîment-ils pendant le remplissage ? Comment est-ce enregistré ? `→ note`
17. La pépinière achète-t-elle les sachets prêts ou les fabrique-t-elle ? `→ note`
18. Les prix d’achat varient-ils selon la taille, l’épaisseur ou le fournisseur ? `→ note`
19. Faut-il calculer le nombre de sachets remplissables par tonne de mélange ? `→ note`

## 3. Terre, sable et mélanges

### a. Terre

1. Où la terre est-elle achetée ? Y a-t-il plusieurs sources ou fournisseurs ? `→ note`
2. La terre arrive-t-elle par camion ? Comment la charge est-elle comptée : poids déclaré ou poids mesuré ? `→ note`
3. Existe-t-il un pont-bascule ou une autre balance ? `→ note`
4. Le poids brut du camion et son poids à vide sont-ils enregistrés ? `→ note`
5. Y a-t-il un coût de transport distinct du prix de la terre ? `→ policy:costing.include_transport_in_material`
6. La terre est-elle stockée en tas différents selon la source ou la qualité ? `→ note`
7. Quel type de terre est utilisé ? Existe-t-il des qualités ou des classes ? `→ catalog:materials.name`
8. Combien de tonnes entrent au criblage par opération ? `→ note`
9. Combien de tonnes ressortent utilisables après criblage ? `→ note`
10. Quel est habituellement le taux d’impuretés ou de perte ? `→ note`
11. Existe-t-il un salaire spécifique par tonne criblée ? `→ catalog:wage_rules.rate`
12. Le coût du criblage varie-t-il selon le type de terre ou la méthode ? `→ note`
13. La terre criblée peut-elle être stockée avant le mélange ? `→ catalog:stock_locations.type`
14. Faut-il suivre séparément le stock de terre brute et de terre criblée ? `→ note`

### b. Sable

15. Quel type de sable est utilisé et quelle est sa provenance ? `→ catalog:materials.name`
16. Est-il acheté lavé ou nécessite-t-il un traitement ? `→ note`
17. Comment sa quantité et son prix sont-ils mesurés ? `→ catalog:materials.base_unit`
18. Est-il mélangé à la terre dans une proportion fixe ? `→ catalog:soil_recipes.items`
19. La proportion varie-t-elle selon l’essence ? `→ catalog:soil_recipes.species`
20. Y a-t-il des pertes au transport ou au mélange ? `→ catalog:soil_recipes.expected_loss_pct`
21. Faut-il suivre le stock de sable séparément de la terre ? `→ note`

### c. Recette du mélange

Pour chaque recette : nom et numéro, essences concernées, quantités de terre, sable, engrais et autres matières en kilogrammes, quantité visée, perte attendue, production réelle et nombre de sachets remplissables.

22. Quelle est la quantité standard du mélange (ex. 500 kg) ? `→ catalog:soil_recipes.batch_size_kg`
23. Quelle est la proportion de terre (kg ou %) ? `→ catalog:soil_recipes.items`
24. Quelle est la proportion de sable (kg ou %) ? `→ catalog:soil_recipes.items`
25. Quelles autres matières entrent dans le mélange (engrais, amendement…) et en quelles quantités ? `→ catalog:soil_recipes.items`
26. Les engrais sont-ils ajoutés pendant ou après le mélange ? `→ catalog:soil_recipes.fertilizer_stage`
27. Existe-t-il des recettes différentes par essence ou groupe d’essences ? `→ catalog:soil_recipes.species`
28. Quelle est la perte attendue du mélange ? `→ catalog:soil_recipes.expected_loss_pct`
29. Qui valide la recette ? `→ note`
30. La recette peut-elle changer en cours de saison ? Avec quel processus de validation ? `→ note`

## 4. Semences et germination

Un kilogramme de semences ne donne pas le même nombre de plants pour toutes les essences, et les résultats varient selon la qualité des semences et leur conservation. **La fiche semences (questions 1–9) est répétée pour chaque essence.**

### Fiche semences

1. Nom de l’arbre (local et scientifique). `→ catalog:tree_species`
2. Origine ou fournisseur (nom du fournisseur ou lieu de récolte). `→ note`
3. Quantité achetée en kilogrammes (ex. 10 kg). `→ note`
4. Prix du kilogramme en dinars algériens. `→ note`
5. Nombre approximatif de graines par kilogramme (si connu). `→ catalog:seed_profiles.seeds_per_kg`
6. Taux de germination attendu en % (ex. 75). `→ catalog:seed_profiles.expected_germination_pct`
7. Mode de semis : direct ou après prétraitement ? `→ catalog:seed_profiles.pretreatment`
8. Nombre de graines par sachet (ex. 2). `→ catalog:seed_profiles.seeds_per_sachet`
9. Durée de germination en jours (selon l’expérience ou les registres). `→ catalog:seed_profiles.germination_days`

### Questions sur les semences

10. La pépinière achète-t-elle les semences au kilo ou les récolte-t-elle elle-même ? `→ note`
11. Les prix varient-ils selon le fournisseur ou la saison d’achat ? `→ note`
12. Connaît-elle le nombre approximatif de graines par kilo pour chaque essence ? `→ catalog:seed_profiles.seeds_per_kg`
13. Les graines sont-elles semées directement ou nécessitent-elles trempage, traitement ou levée de dormance ? `→ catalog:seed_profiles.pretreatment`
14. Met-on une, deux graines ou plus par sachet ? `→ catalog:seed_profiles.seeds_per_sachet`
15. Si plusieurs graines germent dans le même sachet, les garde-t-on toutes ou un seul plant ? `→ catalog:seed_profiles.thinning_rule`
16. Y a-t-il des graines qui ne germent pas malgré le semis ? `→ note`
17. Comment la pépinière mesure-t-elle le taux de germination : comptage de tous les sachets ou échantillon ? `→ policy:quality.count_method`
18. Le taux de germination varie-t-il entre les lots d’achat ? `→ catalog:materials.tracks_lots`
19. Les semences ont-elles des dates de péremption ou des conditions de stockage particulières ? `→ catalog:materials.tracks_expiry`
20. La pépinière veut-elle suivre chaque lot de semences avec un numéro distinct ? `→ catalog:materials.tracks_lots`
21. Comment le système doit-il traiter les semences abîmées ou rejetées ? `→ note`
22. Le prétraitement des semences a-t-il un coût supplémentaire ? `→ catalog:seed_profiles.pretreatment_cost`
23. Le système doit-il prévoir le nombre de plants à partir de la quantité de semences avant la production ? `→ note`

## 5. Engrais, amendements et produits phytosanitaires

Les matières sont séparées selon leur fonction : un amendement n’est pas toujours un engrais, et les insecticides diffèrent des herbicides et des fongicides. **Les questions 1–12 sont répétées pour chaque produit.**

### Fiche produit

1. Nom commercial et matière active le cas échéant. `→ catalog:materials.name`
2. Catégorie : engrais, amendement, insecticide, fongicide, herbicide ou autre. `→ catalog:materials.category`
3. Unité d’achat et de sortie : kg, g, litre ou ml. `→ catalog:materials.base_unit`
4. Prix unitaire et fournisseur. `→ note`
5. Quantité actuellement en stock. `→ note`
6. Dose ou concentration validée. `→ catalog:treatment_protocols.dose`
7. Quantité d’eau ou de mélange utilisée pour appliquer la dose. `→ catalog:treatment_protocols.dilution`
8. Essences sur lesquelles le produit est autorisé. `→ catalog:treatment_protocols.allowed_species`
9. Stade de croissance approprié. `→ catalog:treatment_protocols.growth_stage`
10. Conditions de stockage et date de péremption. `→ catalog:materials.tracks_expiry`
11. Ouvrier responsable de l’application. `→ note`
12. Coût par lot de production. `→ note`

### Questions opérationnelles

13. Quelles matières sont ajoutées au mélange avant le remplissage ? `→ catalog:soil_recipes.items`
14. Quelles matières sont ajoutées après le semis ? `→ catalog:care_programs.type`
15. Quelles matières sont utilisées lors de l’arrosage ou de la pulvérisation ? `→ catalog:care_programs.type`
16. Existe-t-il un programme de fertilisation fixe par essence ? `→ catalog:care_programs.species`
17. Les doses changent-elles selon l’âge ou la saison ? `→ catalog:treatment_protocols.growth_stage`
18. Qui détermine et valide la dose ? `→ catalog:treatment_protocols.approved_by`
19. La quantité réellement utilisée est-elle enregistrée à chaque opération ? `→ note`
20. Existe-t-il des registres d’incidents de traitement ou de dégâts sur les plants ? `→ note`
21. Comment le désherbage est-il enregistré ? `→ catalog:care_programs.type`
22. Faut-il une alerte pour les produits périmés ou proches de la rupture ? `→ catalog:materials.min_stock`

Le système enregistre uniquement les doses validées par l’agronome et ne propose jamais automatiquement de doses chimiques non documentées.

## 6. Ouvriers et productivité

### Grille des salaires

Pour chaque tâche : base de paiement, tarif unitaire en dinars et production journalière visée (le cas échéant).

1. Criblage de la terre : base, tarif, objectif journalier. `→ catalog:wage_rules`
2. Mélange du substrat : base, tarif, objectif journalier. `→ catalog:wage_rules`
3. Remplissage des sachets : base, tarif, objectif journalier. `→ catalog:wage_rules`
4. Semis : base, tarif, objectif journalier. `→ catalog:wage_rules`
5. Arrosage : base, tarif, objectif journalier. `→ catalog:wage_rules`
6. Tri : base, tarif, objectif journalier. `→ catalog:wage_rules`

### Questions détaillées

7. L’ouvrier est-il spécialisé dans une tâche ou peut-il travailler à plusieurs étapes ? `→ note`
8. L’ouvrier est-il payé sur la quantité réalisée ou sur la quantité acceptée après contrôle qualité ? `→ catalog:wage_rules.pay_on`
9. Si un sachet est mal rempli, le remplissage est-il quand même payé ? `→ catalog:wage_rules.pay_on`
10. Paie-t-on une équipe entière ou chaque ouvrier séparément ? `→ note`
11. Comment le salaire d’équipe est-il réparti entre les membres ? `→ note`
12. Existe-t-il des primes en cas de dépassement de l’objectif journalier ? `→ catalog:wage_rules.bonus_rule`
13. Existe-t-il un salaire journalier minimum ? `→ catalog:wage_rules.min_daily`
14. Le superviseur enregistre-t-il les présences ? `→ note`
15. Le système doit-il gérer les avances et acomptes des ouvriers ? `→ note`
16. Les salaires sont-ils payés chaque jour, chaque semaine ou chaque mois ? `→ policy:wages.pay_period`
17. La pépinière a-t-elle besoin d’un rapport de productivité par ouvrier ? `→ note`
18. L’ouvrier saisit-il son travail lui-même ou est-ce le superviseur ? `→ policy:wages.require_supervisor_approval`

## 7. Arrosage et entretien agronomique

1. Quel mode d’arrosage : manuel, aspersion, goutte-à-goutte ou autre ? `→ catalog:care_programs.method`
2. Le programme est-il fixe ou varie-t-il selon la météo ? `→ catalog:care_programs.recurrence`
3. L’arrosage concerne-t-il toute la pépinière ou chaque zone ou lot ? `→ note`
4. Qui fixe l’heure d’arrosage ? `→ note`
5. Comment l’ouvrier enregistre-t-il que l’arrosage a été fait ? `→ note`
6. Enregistre-t-on la quantité d’eau ou seulement l’exécution ? `→ note`
7. Y a-t-il un coût de l’eau, du pompage ou de l’énergie ? `→ note`
8. Existe-t-il un programme de fertilisation périodique ? `→ catalog:care_programs.type`
9. Chaque traitement est-il enregistré séparément ? `→ note`
10. Existe-t-il des tâches récurrentes planifiables ? `→ catalog:care_programs.recurrence`
11. Que se passe-t-il si un arrosage est manqué ? `→ note`
12. Le système doit-il alerter le superviseur des tâches en retard ? `→ note`
13. Faut-il un registre journalier de la météo ou de la température ? `→ note`
14. Existe-t-il des zones aux besoins d’arrosage différents ? `→ catalog:stock_locations.type`

## 8. Suivi de croissance et pertes

1. À quel moment considère-t-on qu’un lot a germé ? `→ note`
2. Les plants germés sont-ils comptés à une seule date ou en plusieurs fois ? `→ note`
3. Les plants sont-ils comptés en totalité ou par échantillon ? `→ policy:quality.count_method`
4. Combien de fois les plants sont-ils contrôlés pendant la croissance ? `→ note`
5. Quelles sont les causes de perte les plus fréquentes ? `→ note`
6. Comment les plants perdus ou malades sont-ils enregistrés ? `→ note`
7. Les sachets qui n’ont pas germé sont-ils ressemés ? `→ note`
8. En cas de ressemis, le sachet garde-t-il le même numéro de lot ou est-il enregistré comme sous-opération ? `→ note`
9. Quel est le critère d’un plant prêt pour le reboisement : âge, hauteur, diamètre de tige, racines ou autres ? `→ catalog:quality_criteria`
10. Qui valide la décision qualité ? `→ note`
11. Faut-il conserver des photos ou des rapports de contrôle ? `→ note`
12. Le lot nécessite-t-il une période d’endurcissement avant le transfert vers les sites de reboisement ? `→ catalog:quality_criteria.hardening_days`

Le système conserve des compteurs séparés : sachets remplis, semés, germés, plants sains et prêts à la vente.

## 9. Production réelle et comparaison des résultats

Nous demandons des données réelles sur la production passée afin de tester les formules.

1. Registre de production de référence — une ligne par lot ancien : essence, sachets remplis, semés, germés, plants sains, délai en jours (laisser vide si inconnu). `→ note`
2. Quelle est la production habituelle par essence et par saison ? `→ note`
3. Les résultats varient-ils beaucoup d’un lot à l’autre ? `→ note`
4. Quel taux de germination est considéré comme acceptable ? `→ note`
5. Quel taux de perte est considéré comme normal selon l’expérience ? `→ note`
6. Quelle est la qualité minimale d’un plant vendable ? `→ catalog:quality_criteria`
7. Voulez-vous comparer les résultats réels aux prévisions ? `→ note`
8. Voulez-vous que le système apprenne des lots passés pour améliorer les prévisions (estimations statistiques simples) ? `→ note`

## 10. Coûts, achats et dépenses

### Postes

1. Terre : prix à la tonne, transport, criblage, perte. `→ note`
2. Sable : prix à la tonne, transport, traitement éventuel. `→ note`
3. Sachets : prix unitaire selon la taille et l’épaisseur. `→ catalog:sachet_types.unit_price`
4. Semences : prix au kilo selon l’essence, le fournisseur et le lot. `→ note`
5. Engrais : prix au kilo ou au litre. `→ note`
6. Produits phytosanitaires : prix unitaire et quantité consommée. `→ note`
7. Ouvriers : salaire selon la tâche ou l’unité. `→ catalog:wage_rules.rate`
8. Eau et énergie : coût mensuel ou coût de consommation. `→ note`
9. Matériel : carburant, entretien et réparations. `→ note`
10. Transport et livraison : coût par voyage ou par quantité livrée. `→ note`
11. Autres dépenses : loyer, fournitures et frais d’exploitation validés. `→ note`

### Questions comptables

12. Le coût des matières repose-t-il sur le prix d’achat moyen ou sur chaque lot d’achat ? `→ policy:costing.valuation`
13. Le coût de la terre inclut-il le transport ? `→ policy:costing.include_transport_in_material`
14. Les frais généraux sont-ils répartis sur tous les lots ou enregistrés à part ? `→ policy:costing.overhead_allocation`
15. Voulez-vous le coût par sachet, par plant sain et par plant vendu ? `→ policy:production.base_unit_of_output`
16. Faut-il comparer le coût réel au coût estimé ? `→ note`
17. Enregistre-t-on les avances, dettes et paiements partiels ? `→ note`
18. Voulez-vous un rapport de marge par essence ou par commande ? `→ note`

## 11. Stock et emplacements

1. Combien de magasins ou zones de stockage des matières ? `→ catalog:stock_locations.name`
2. La terre brute est-elle stockée à un autre endroit que la terre criblée ? `→ catalog:stock_locations.type`
3. Existe-t-il des emplacements séparés pour les semences, engrais et produits phytosanitaires ? `→ catalog:stock_locations.type`
4. Existe-t-il des zones ou planches numérotées pour les plants ? `→ catalog:stock_locations.name`
5. Faut-il transférer du stock entre emplacements ? `→ note`
6. Y a-t-il des inventaires hebdomadaires ou mensuels ? `→ note`
7. Qui a le droit de corriger le stock ? `→ note`
8. Faut-il enregistrer le motif de chaque ajustement ? `→ note`
9. Certaines matières doivent-elles être isolées en cas de dégradation ou de péremption ? `→ catalog:stock_locations.type`
10. Voulez-vous une alerte automatique quand le stock passe sous un seuil ? `→ catalog:materials.min_stock`
11. Faut-il imprimer une étiquette par lot portant le numéro, l’essence, la date et la quantité ? `→ note`

## 12. Ventes et livraisons

1. La vente se fait-elle au plant, au sachet ou au lot ? `→ note`
2. Le prix varie-t-il selon l’essence, la taille et l’âge ? `→ catalog:price_lists.unit_price`
3. Existe-t-il des prix spéciaux pour les entrepreneurs ou les administrations ? `→ catalog:price_lists.segment`
4. La vente est-elle au comptant, à crédit ou par échéances ? `→ note`
5. Le client a-t-il besoin d’un devis avant confirmation ? `→ note`
6. Les plants doivent-ils être réservés dès la confirmation de la commande ? `→ policy:sales.reserve_on`
7. Une commande peut-elle être livrée en plusieurs fois ? `→ note`
8. Le système doit-il produire une facture ou un bon de livraison ? `→ note`
9. Enregistre-t-on le coût du transport et de la livraison ? `→ note`
10. Faut-il connaître à tout moment le stock de plants disponible à la vente ? `→ note`
11. Voulez-vous un historique par client et de ses commandes ? `→ note`
12. Existe-t-il des ventes ou livraisons sans paiement immédiat ? `→ note`
13. Faut-il enregistrer les retours de plants ou les réclamations ? `→ policy:sales.returns_go_to`
14. Faut-il lier les ventes à des projets ou contrats de reboisement ? `→ note`

## 13. Utilisateurs et rapports

1. Qui utilisera le système au quotidien ? `→ note`
2. Les ouvriers utiliseront-ils leur téléphone pour saisir les tâches ? `→ note`
3. Le superviseur doit-il valider les données avant le calcul des salaires ? `→ policy:wages.require_supervisor_approval`
4. Voulez-vous un écran simple en arabe pour les ouvriers ? `→ note`
5. Le directeur a-t-il besoin de rapports quotidiens, hebdomadaires et mensuels ? `→ note`
6. Voulez-vous des rapports exportables en Excel ou PDF ? `→ note`
7. Faut-il imprimer les listes de production et d’ouvriers ? `→ note`
8. Voulez-vous des permissions empêchant l’ouvrier de voir les salaires ou les prix ? `→ note`
9. Voulez-vous un historique des modifications des utilisateurs ? `→ note`
10. Le système doit-il fonctionner avec une connexion faible, ou suffit-il qu’il soit accessible par navigateur avec une connexion stable ? `→ note`
11. Faut-il gérer plusieurs utilisateurs simultanément ? `→ note`

## 14. Questions d’analyse approfondie

Ces questions définissent la philosophie et les règles du système ; elles sont aussi importantes que les dimensions et les quantités.

1. Quelle unité la direction considère-t-elle comme « la production » : sachet rempli, sachet semé, plant sain ou plant prêt à la vente ? `→ policy:production.base_unit_of_output`
2. À quel moment le coût d’une matière devient-il partie du coût du lot ? `→ note`
3. Si un lot de semences germe mal, comment la perte doit-elle apparaître dans les rapports ? `→ note`
4. Si un même mélange sert à deux lots, comment répartir son coût ? `→ note`
5. Si trois ouvriers travaillent sur la même tâche, comment répartir le coût entre eux ? `→ note`
6. Si la consommation dépasse la recette validée, est-ce autorisé directement ou faut-il une approbation ? `→ policy:production.over_consumption`
7. Si une erreur est découverte après validation, peut-on modifier ou faut-il un mouvement correctif ? (règle du système : toujours un mouvement correctif) `→ note`
8. Si le prix d’une matière change après la production, le coût des lots passés change-t-il ? (règle du système : non ; le coût au moment de la consommation est conservé) `→ note`
9. Si des plants sont déplacés entre deux emplacements, suit-on seulement le transfert ou aussi la responsabilité de l’entretien ? `→ note`
10. Si des plants prêts ne sont pas vendus, comment compter le coût de leur stockage ou de leur entretien continu ? `→ policy:costing.overhead_allocation`
11. Si une partie d’un lot est vendue, faut-il conserver séparément le coût de la partie restante ? `→ note`
12. Si des plants sont retournés par le client, reviennent-ils automatiquement en stock ou passent-ils par un contrôle qualité ? `→ policy:sales.returns_go_to`
13. Voulez-vous que le système soit un simple registre des opérations ou qu’il empêche les étapes non autorisées ? `→ note`
14. Quelles décisions le système doit-il proposer, et lesquelles doivent rester au responsable ? `→ note`
15. Quel est l’indicateur de réussite le plus important : baisse du coût du plant, hausse de la germination, productivité des ouvriers, réduction des pertes ou livraison à temps ? `→ note`

## 15. Livrables construits à partir des réponses

Une fois le questionnaire complété et les données réelles analysées, les paramètres suivants sont produits automatiquement ou manuellement :

- **Catalogue des sachets :** dimensions, épaisseur, poids, contenance et prix par type.
- **Catalogue des essences et semences :** données des essences, origines des semences et caractéristiques de germination.
- **Recettes de production :** composition des mélanges, quantités et coût.
- **Tableau de production prévisionnelle :** relation entre quantité de semences, nombre de sachets, taux de germination et de perte.
- **Grille des salaires :** méthode de calcul par tâche, tarif et productivité.
- **Règles de stock :** unités de mesure, réception, sortie, transfert et inventaire.
- **Règles de qualité :** conditions d’acceptation des plants et calcul des pertes.
- **Modèle de coût :** coût du lot, du sachet, du plant sain et du plant vendu.
- **Règles de vente et de livraison :** réservation, sortie, facturation et suivi des quantités.

**Conseil pratique :** ne cherchez pas à réunir tous les chiffres d’un coup. Commencez par trois éléments réels : des photos des sachets avec leurs mesures, la liste des essences et semences avec leurs prix, et l’historique complet d’un lot du début à la fin.
