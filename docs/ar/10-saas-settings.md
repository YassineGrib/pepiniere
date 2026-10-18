---
title: إعدادات SaaS
lang: ar
---

# إعدادات SaaS

## الطبقات الثلاث

المتطلب الأساسي: **كل ما يسأل عنه الاستبيان قابل للتعديل من الإعدادات**، ولا توجد قيمة خاصة بمشتل معيّن في الكود. لتحقيق ذلك، تنقسم الإعدادات إلى ثلاث طبقات:

| الطبقة | الشكل | من يعدّلها | الاستعمال |
|---|---|---|---|
| 1. الكتالوجات | جداول مُنمّطة لكل مشتل | المشتل (`settings.manage`) | تقود منطق الإنتاج والتكلفة مباشرة |
| 2. السياسات | `tenant_policies(key, value)` بقيم افتراضية | المشتل (`settings.manage`) | قواعد العمل و«الأسئلة الفلسفية» |
| 3. محرك الاستبيان | قوالب مُصدَرة بأقسام وأسئلة وروابط | مالك المنصة | استبيان الانطلاق، يملأ الطبقتين 1 و2 |

## الكتالوجات

| الكتالوج | الحقول الأساسية | قسم الاستبيان |
|---|---|---|
| `sachet_types` | code, name, length_cm, width_cm, thickness_micron, fill_weight_g, empty_weight_g, drain_holes, reusable, unit_price, default_species, active | 2 |
| `materials` | name, category (soil, sand, fertilizer, amendment, insecticide, fungicide, herbicide, bag, consumable, other), base_unit, min_stock, tracks_lots, tracks_expiry | 3، 5 |
| `soil_recipes` + `recipe_items` | name, version, status (draft/approved/archived), batch_size_kg, items (المادة، كغ أو %)، expected_loss_pct, fertilizer_stage (during/after), species | 3 |
| `tree_species` | name (عربي/فرنسي)، scientific_name, category, default_sachet_type, default_recipe | 1، 4 |
| `seed_profiles` | species, seeds_per_kg, expected_germination_pct, seeds_per_sachet, pretreatment (none/soak/scarify/stratify), pretreatment_cost, germination_days, thinning_rule (keep_one/keep_all) | 4 |
| `treatment_protocols` | material, dose, dilution, allowed_species, growth_stage, approved_by | 5 |
| `wage_rules` | task, basis (per_ton, per_bag, per_hour, per_day, per_task, per_seedling), rate, pay_on (produced/accepted), daily_target, bonus_rule, min_daily | 6 |
| `care_programs` + `care_program_steps` | species/stage, type (irrigation, fertilization, treatment, weeding, root_pruning), recurrence, method (manual/sprinkler/drip) | 7 |
| `quality_criteria` | species, min_age_days, min_height_cm, min_stem_mm, root_criteria, hardening_days | 8 |
| `stock_locations` | name, type (warehouse, raw_soil_pile, sieved_soil_pile, seed_store, chemical_store, bed, zone, greenhouse, quarantine) | 11 |
| `price_lists` + `price_list_items` | segment (individual, contractor, administration…)، species, sachet_type/age, unit_price | 12 |

> [!NOTE]
> كتالوج الموردين (`suppliers`) يُدار مباشرة ضمن قائمة **المخزون** التشغيلية (المخزون ← الموردون) بصلاحية `stock.receive`، وليس ضمن إعدادات SaaS. هذا يفصل جهات التوريد التشغيلية عن معايير الإعدادات الهيكلية للمشتل.

كل كتالوج يُدار بنفس نمط القالب: جدول + شريط أدوات + نموذج Sheet + حوار حذف. الحذف الفعلي ممنوع لعنصر مستعمل في حركات أو دفعات؛ يُعطَّل بدلًا من ذلك (`active = false`).

## السياسات

| المفتاح | القيم الممكنة (الأولى هي الافتراضية) | المعنى |
|---|---|---|
| `costing.valuation` | `weighted_average` \| `fifo` | طريقة تقييم المخزون |
| `costing.include_transport_in_material` | `true` \| `false` | إضافة النقل إلى تكلفة المادة |
| `costing.overhead_allocation` | `per_sachet` \| `per_batch_days` \| `none` | توزيع المصاريف العامة |
| `stock.allow_negative` | `false` \| `with_permission` | السماح برصيد سالب |
| `production.over_consumption` | `needs_approval` \| `allow` \| `block` | تجاوز استهلاك الوصفة |
| `production.base_unit_of_output` | `healthy_seedling` \| `sown_sachet` \| `ready_seedling` | الوحدة المرجعية للإنتاج |
| `wages.pay_period` | `weekly` \| `daily` \| `monthly` | فترة صرف الأجور |
| `wages.require_supervisor_approval` | `true` \| `false` | اعتماد المشرف قبل احتساب الأجر |
| `wages.daily_rate_divisor` | `fixed_30` \| `calendar_days` | قاسم احتساب الأجر اليومي للرواتب الشهرية (30 يومًا ثابتة افتراضيًا، أو عدد الأيام التقويمية الفعلية للشهر) |
| `quality.count_method` | `full` \| `sample` (+ نسبة العيّنة) | طريقة عدّ الإنبات والجودة |
| `sales.reserve_on` | `confirmation` \| `manual` | توقيت حجز الشتلات الجاهزة (عند تأكيد الطلب أو يدويًا) |
| `sales.returns_go_to` | `quality_review` \| `stock` | مسار توجيه الشتلات المرتجعة (حجر المراجعة الصحية أو الإرجاع المباشر للمخزون) |
| `numbering.batch_format` | `NUR-{YYYY}-{#####}` | صيغة رقم دفعة الإنتاج |
| `numbering.purchase_format` | `ACH-{YYYY}-{#####}` | صيغة رقم أمر الشراء |
| `numbering.order_format` | `CMD-{YYYY}-{#####}` | صيغة رقم طلب البيع (مثل `CMD-2026-00001` أو `VTE-{YYYY}-{###}`) |
| `numbering.delivery_format` | `BL-{YYYY}-{#####}` | صيغة رقم وصل التسليم (مثل `BL-2026-00001` أو `EXP-{YYYY}-{###}`) |
| `numbering.invoice_format` | `FAC-{YYYY}-{#####}` | صيغة رقم فاتورة البيع (مثل `FAC-2026-00001` أو `FC-{YYYY}-{###}`) |
| `sales.tva_rate_bp` | `0` (نقاط أساس، 0 = 0% معفى) | النسبة القياسية للرسم على القيمة المضافة (TVA) لفواتير البيع (من 0 إلى 10 000 نقطة أساس؛ مثل `900` لـ 9%، و`1900` لـ 19%) |
| `sales.stamp_duty` | `{ enabled: false, rateBp: 100, minCentimes: 500, maxCentimes: 1_000_000 }` | إعدادات حق الطابع الجبائي الجزائري للدفع نقدًا (مفعل/معطل، النسبة بنقاط الأساس = 1%، الحد الأدنى 5,00 د.ج، الحد الأقصى 10 000,00 د.ج) |
| `sales.invoice_header` | `""` (نص حر حتى 500 حرف) | البيانات القانونية الإلزامية المطبوعة في ترويسة فواتير البيع (الرقم الجبائي NIF، الإحصائي NIS، السجل التجاري RC، المادة الضريبية، الحساب البنكي) |
| `locale.default_language` | `ar` \| `fr` | اللغة الافتراضية للمشتل |
| `display.weight_unit` | `ton` \| `kg` | وحدة عرض الأوزان الكبيرة |

القيم الافتراضية معرّفة في الكود بأنواع صارمة؛ الصف في `tenant_policies` يُنشأ فقط عند تغيير القيمة.

## محرك الاستبيان

**البنية:** `questionnaire_templates` ← `q_sections` ← `q_questions`.

**أنواع الأسئلة:** `text`، `number` (مع وحدة)، `choice`، `multi_choice`، `boolean`، `table` (مكرِّر: صف لكل عنصر، مثل بطاقة الساشي)، `file` (صور، دفاتر).

**حقول السؤال:** `key`، `type`، `label_ar`، `label_fr`، `help_ar`، `help_fr`، `options`، `unit`، `required`، `order`، `binding`.

**الربط (`binding`)** يحدد أين تذهب الإجابة:

```json
{ "target": "policy", "key": "costing.valuation" }
{ "target": "catalog", "catalog": "sachet_types", "mode": "rows", "fieldMap": { "length": "length_cm", "width": "width_cm" } }
{ "target": "tenant", "field": "name" }
```

السؤال بدون ربط يُحفظ كـ **ملاحظة** تظهر في الإعدادات ← الاستبيان.

في وثيقة [11-questionnaire](11-questionnaire.md)، كل سؤال يحمل وسمًا مختصرًا للربط: `→ catalog:<الجدول>.<الحقل>`، `→ catalog:<الجدول>` (صف كامل عبر `fieldMap`)، `→ policy:<المفتاح>`، `→ tenant:<الحقل>`، أو `→ note`.

**الإصدارات:** النشر ينشئ إصدارًا غير قابل للتعديل. كل مشتل يحتفظ بالإصدار الذي أجاب عليه، ويمكن للمنصة دعوته للإجابة عن الأسئلة الجديدة فقط (AC-17).

## مسار الانطلاق والتطبيق

```mermaid
flowchart TD
  A[تسجيل مشتل جديد] --> B[معالج الاستبيان: أقسام + تقدم + حفظ واستئناف]
  B --> C[q_responses]
  D{تطبيق}
  C --> D
  D -->|أسئلة مربوطة| E[upsert الكتالوجات والسياسات في معاملة واحدة]
  D -->|أسئلة غير مربوطة| F[ملاحظات]
  E --> G[التطبيق جاهز بإعدادات المشتل]
  G --> H[الإعدادات هي المرجع بعد ذلك]
  H -->|إعادة الإجابة| I[معاينة الفروقات ثم إعادة التطبيق]
  I --> E
```

- الدالة `domain/questionnaire.apply()` تحوّل الإجابات إلى عمليات upsert وتسجّل `applied_to` لكل إجابة.
- بعد الانطلاق، **الإعدادات هي مصدر الحقيقة**؛ تعديل إعداد لا يغيّر الإجابة الأصلية (تبقى في التاريخ).
- إعادة الإجابة تعرض الفروقات مع الإعدادات الحالية قبل التطبيق.

## واجهة الإعدادات

| المجموعة | الأقسام | الطبقة |
|---|---|---|
| الحساب | الملف الشخصي، الأمان، المظهر، اللغة | المستخدم |
| المشتل | عام، الأعضاء والأدوار، الفوترة | المستأجر |
| الإنتاج | الساشيات، المواد، الوصفات، الأنواع والبذور، المعالجات، برامج الرعاية، معايير الجودة | الكتالوجات |
| العمالة | قواعد الأجور | الكتالوجات |
| التجارة | قوائم الأسعار، المواقع | الكتالوجات |
| القواعد | السياسات، الوحدات، الترقيم (صيغ الدفعات وأوامر الشراء والطلبات والتسليمات والفواتير) | السياسات |
| الاستبيان | الإجابات، الملاحظات، إعادة التطبيق | محرك الاستبيان |

## مسؤول المنصة

تُحدد عناوين البريد الإلكتروني لمسؤولي المنصة عبر متغير البيئة `PLATFORM_ADMIN_EMAILS` (مفصولة بفواصل). في بيئة الإنتاج، يجب أن يكون البريد الإلكتروني للحساب مؤكدًا ومفعلاً (`email_verified = true`). وإلى حين ربط نظام التحقق التلقائي من البريد الإلكتروني، يتم تفعيل الحساب يدويًا بتنفيذ أمر SQL التالي:

```sql
UPDATE "user" SET email_verified = true WHERE email = '<admin email>';
```
