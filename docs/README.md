# Pépinière ERP — التوثيق / Documentation

**العربية:** نظام ERP متعدد المستأجرين (SaaS) لتسيير إنتاج مشاتل أشجار الغابات والتشجير، يتتبع كل دفعة إنتاج من استلام التراب إلى بيع الشتلات وتسليمها. كل القيم الخاصة بالمشتل (أحجام الساشيات، الوصفات، البذور، الأجور، معايير الجودة…) قابلة للتعديل من الإعدادات.

**Français :** ERP SaaS multi-locataire de gestion de la production des pépinières forestières et de reboisement. Il suit chaque lot de production, de la réception de la terre jusqu’à la vente et la livraison des plants. Toutes les valeurs propres à une pépinière (sachets, recettes, semences, salaires, critères qualité…) sont modifiables dans les paramètres.

## الوثائق / Documents

| # | العربية | Français |
|---|---|---|
| 00 | [نظرة عامة](ar/00-overview.md) | [Vue d’ensemble](fr/00-overview.md) |
| 01 | [دورة الإنتاج](ar/01-production-process.md) | [Processus de production](fr/01-production-process.md) |
| 02 | [المواصفات الوظيفية](ar/02-functional-spec.md) | [Spécification fonctionnelle](fr/02-functional-spec.md) |
| 03 | [البنية التقنية](ar/03-architecture.md) | [Architecture](fr/03-architecture.md) |
| 04 | [نموذج البيانات](ar/04-data-model.md) | [Modèle de données](fr/04-data-model.md) |
| 05 | [الحالات والانتقالات](ar/05-states-transitions.md) | [États et transitions](fr/05-states-transitions.md) |
| 06 | [الشاشات](ar/06-screens.md) | [Écrans](fr/06-screens.md) |
| 07 | [قواعد التحقق](ar/07-validation-rules.md) | [Règles de validation](fr/07-validation-rules.md) |
| 08 | [التكاليف والأجور](ar/08-costing-wages.md) | [Coûts et salaires](fr/08-costing-wages.md) |
| 09 | [الصلاحيات](ar/09-permissions.md) | [Permissions](fr/09-permissions.md) |
| 10 | [إعدادات SaaS](ar/10-saas-settings.md) | [Paramètres SaaS](fr/10-saas-settings.md) |
| 11 | [الاستبيان](ar/11-questionnaire.md) | [Questionnaire](fr/11-questionnaire.md) |
| 12 | [معايير القبول](ar/12-acceptance-criteria.md) | [Critères d’acceptation](fr/12-acceptance-criteria.md) |
| 13 | [خارطة الطريق](ar/13-roadmap.md) | [Feuille de route](fr/13-roadmap.md) |

## مراجع المطورين / Références développeurs

- Spec (EN): [superpowers/specs/2026-10-12-pepiniere-erp-design.md](superpowers/specs/2026-10-12-pepiniere-erp-design.md)
- Plans (EN): [superpowers/plans/](superpowers/plans/)
- Source : `New Text Document.txt` (racine du dépôt / جذر المستودع)

## المزامنة / Synchronisation

**AR:** ملفات `ar/` و`fr/` متطابقة البنية (نفس الملفات، نفس العناوين، نفس عدد أسئلة الاستبيان في كل قسم). بعد أي تعديل شغّل:

**FR :** Les dossiers `ar/` et `fr/` sont des miroirs (mêmes fichiers, mêmes titres, même nombre de questions par section). Après toute modification, lancer :

```bash
npm run docs:check
```
