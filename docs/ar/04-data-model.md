---
title: نموذج البيانات
lang: ar
---

# نموذج البيانات

## اصطلاحات التخزين

- **قاعدة البيانات:** PostgreSQL، المخطط معرَّف في `packages/db` عبر Drizzle.
- **تعدد المستأجرين:** كل جدول أعمال يحمل `tenant_id uuid not null` ومحمي بسياسة RLS (`tenant_isolation`). كل جدول يحمل أيضًا `created_at` و`created_by`.
- **الكميات:** `numeric(14,3)` بوحدات أساسية: الكتلة بالغرام (g)، الحجم بالمليلتر (ml)، العدد بالقطعة (unit). التراب يُدخل بالكغ أو الطن ويُخزَّن بالغرام (2,500 كغ = 2,500,000 g = 2.5 طن)، وهذا يتجنب الأرقام العشرية غير الدقيقة.
- **تكلفة الوحدة:** `numeric(18,6)` بالسنتيم من الدينار الجزائري لكل وحدة أساسية. هذا المقياس ضروري للمواد السائبة منخفضة التكلفة: على سبيل المثال، 5,000 دج/طن تعادل 500,000 سنتيم / 1,000,000 غ = 0.5 سنتيم/غ (أي `0.500000`). التخزين بالسنتيم الصحيح كان سيتلف الدقة المالية عند الصرف بكميات صغيرة.
- **القيم والمبالغ:** `bigint` بالسنتيم من الدينار الجزائري (1 دج = 100 سنتيم). تُحسب قيمة الحركة بالمعادلة `roundHalfAwayFromZero(quantite_milli × cout_micro / 10^9)`.
- **عدم الحذف (إلحاق فقط append-only):** الحركات المخزنية والقيود المالية المعتمدة لا تُعدَّل ولا تُحذف؛ جدول `stock_movements` مخصص للإلحاق فقط (صلاحيات مقتصرة على `INSERT` و`SELECT` للمستخدم `app_user`، مع مُشغّل قاعدة بيانات يرفض `UPDATE` و`DELETE`). كل تصحيح يمر بحركة إلغاء عكسية (`reversal`). وبالمثل، إيصالات استلام المشتريات (`purchase_receipts`) لا تُحذف أبدًا بل تُعكس عبر `reversed_at` و`reversal_group_id`.
- **الترقيم التسلسلي:** الجدول `tenant_counters (tenant_id, key, year, next_value)` يولّد الأرقام التسلسلية السنوية (أرقام الدفعات `NUR-{YYYY}-{#####}`، أوامر الشراء `ACH-{YYYY}-{#####}`، البيع والتسليم) مع قفل أسطر ذري `FOR UPDATE`. يُمنح رقم أمر الشراء فور إنشائه (بما في ذلك المسودة)، وتُقبل الفجوات في التسلسل عند إلغاء المسودات.

## مخطط العلاقات

```mermaid
erDiagram
  TENANTS ||--o{ TENANT_POLICIES : configures
  TENANTS ||--o{ TENANT_COUNTERS : sequences
  TENANTS ||--o{ Q_RESPONSES : answers
  QUESTIONNAIRE_TEMPLATES ||--o{ Q_SECTIONS : contains
  Q_SECTIONS ||--o{ Q_QUESTIONS : contains
  Q_QUESTIONS ||--o{ Q_RESPONSES : answered_by

  SUPPLIERS ||--o{ PURCHASES : receives
  PURCHASES ||--o{ PURCHASE_ITEMS : contains
  PURCHASES ||--o{ PURCHASE_RECEIPTS : receives
  PURCHASE_RECEIPTS ||--o{ PURCHASE_RECEIPT_LINES : contains
  PURCHASE_ITEMS ||--o{ PURCHASE_RECEIPT_LINES : fulfilled_by
  PURCHASE_RECEIPT_LINES ||--|| STOCK_MOVEMENTS : posts
  PURCHASE_RECEIPT_LINES ||--|| MATERIAL_LOTS : lands_in

  MATERIALS ||--o{ PURCHASE_ITEMS : purchased_as
  MATERIALS ||--o{ MATERIAL_LOTS : tracked_in
  SUPPLIERS ||--o{ MATERIAL_LOTS : supplies
  MATERIAL_LOTS ||--o{ STOCK_MOVEMENTS : moves
  MATERIALS ||--o{ STOCK_MOVEMENTS : moves
  STOCK_LOCATIONS ||--o{ STOCK_MOVEMENTS : stores
  STOCK_MOVEMENTS ||--o| STOCK_MOVEMENTS : reverses
  MATERIALS ||--o{ STOCK_BALANCES : tracks
  MATERIAL_LOTS ||--o{ STOCK_BALANCES : holds
  STOCK_LOCATIONS ||--o{ STOCK_BALANCES : locates
  MATERIALS ||--|| MATERIAL_VALUATION : values
  STOCK_LOCATIONS ||--o{ STOCK_COUNTS : counts
  STOCK_COUNTS ||--o{ STOCK_COUNT_LINES : contains
  MATERIALS ||--o{ STOCK_COUNT_LINES : audits
  MATERIAL_LOTS ||--o{ STOCK_COUNT_LINES : audits
  STOCK_LOCATIONS ||--o{ STOCK_COUNT_LINES : audits

  SOIL_RECIPES ||--o{ RECIPE_ITEMS : contains
  MATERIALS ||--o{ RECIPE_ITEMS : used_in
  TREE_SPECIES ||--o{ SEED_PROFILES : described_by
  TREE_SPECIES ||--o{ QUALITY_CRITERIA : judged_by
  SACHET_TYPES ||--o{ PRODUCTION_BATCHES : packs
  TREE_SPECIES ||--o{ PRODUCTION_BATCHES : grows
  SOIL_RECIPES ||--o{ PRODUCTION_BATCHES : feeds
  PRODUCTION_BATCHES ||--o{ PRODUCTION_BATCHES : splits_into

  PRODUCTION_BATCHES ||--o{ OPERATIONS : has
  OPERATIONS ||--o{ OPERATION_MATERIALS : consumes
  OPERATION_MATERIALS ||--|| STOCK_MOVEMENTS : posts
  OPERATIONS ||--o{ LABOR_ENTRIES : staffed_by
  EMPLOYEES ||--o{ LABOR_ENTRIES : performs
  WAGE_RULES ||--o{ LABOR_ENTRIES : priced_by
  PRODUCTION_BATCHES ||--o{ SOWING_RECORDS : sown_in
  MATERIAL_LOTS ||--o{ SOWING_RECORDS : seeds_from

  CARE_PROGRAMS ||--o{ CARE_SCHEDULES : generates
  PRODUCTION_BATCHES ||--o{ CARE_SCHEDULES : scheduled_for
  CARE_SCHEDULES ||--o{ CARE_RECORDS : executed_as
  PRODUCTION_BATCHES ||--o{ QUALITY_CHECKS : inspected_by

  PRODUCTION_BATCHES ||--o{ NURSERY_STOCK : yields
  STOCK_LOCATIONS ||--o{ NURSERY_STOCK : holds
  CUSTOMERS ||--o{ SALES_ORDERS : places
  SALES_ORDERS ||--o{ SALES_ITEMS : contains
  NURSERY_STOCK ||--o{ SALES_ITEMS : reserved_by
  SALES_ORDERS ||--o{ DELIVERIES : fulfilled_by
  DELIVERIES ||--o{ DELIVERY_ITEMS : contains
  SALES_ITEMS ||--o{ DELIVERY_ITEMS : delivered_as
```

## جداول المنصة والاستبيان

| الجدول | الحقول الأساسية | الوظيفة |
|---|---|---|
| `tenants` (organizations) | id, name, slug, plan, locale | المشتل (المستأجر) |
| `members` | user_id, tenant_id, role | عضوية المستخدم في المشتل ودوره |
| `roles` | tenant_id, name, permissions[] | أدوار قابلة للتعديل لكل مشتل |
| `plans`, `subscriptions` | name, limits, status | باقات SaaS والاشتراكات |
| `questionnaire_templates` | version, status (draft/published), title_ar, title_fr | قوالب الاستبيان المُصدَرة |
| `q_sections` | template_id, order, title_ar, title_fr | أقسام الاستبيان |
| `q_questions` | section_id, key, type, label_ar, label_fr, help_ar/fr, options, unit, required, order, binding | الأسئلة وربطها بالإعدادات |
| `q_responses` | tenant_id, template_version, question_id, answer (jsonb), applied_to | إجابات المشتل وأين طُبّقت |
| `audit_logs` | user_id, action, entity_type, entity_id, before, after | سجل التدقيق |
| `attachments` | entity_type, entity_id, file, kind | الصور والمرفقات |

## جداول الإعدادات

**الكتالوجات** (التفاصيل في [10-saas-settings](10-saas-settings.md)):

| الجدول | الوظيفة |
|---|---|
| `sachet_types` | أحجام الساشيات: الأبعاد، السماكة، وزن التعبئة، السعر |
| `materials` | تعريف المواد وتصنيفها ووحدتها والحد الأدنى للمخزون |
| `soil_recipes` + `recipe_items` | وصفات الخلط (بإصدارات، غير قابلة للتعديل بعد الاعتماد) |
| `tree_species` | أنواع الأشجار (اسم عربي/فرنسي، اسم علمي) |
| `seed_profiles` | بيانات البذور لكل نوع: عدد البذور في الكغ، نسبة الإنبات، البذور لكل ساشي |
| `treatment_protocols` | الجرعات المعتمدة للأدوية والأسمدة |
| `wage_rules` | قاعدة الأجر لكل مهمة |
| `care_programs` + `care_program_steps` | برامج السقي والتسميد والمعالجة |
| `quality_criteria` | معايير الجاهزية لكل نوع |
| `stock_locations` | المستودعات والأكوام والأحواض والبيوت الزراعية |
| `price_lists` + `price_list_items` | أسعار البيع حسب فئة العميل والنوع |

> [!NOTE]
> كتالوج الموردين (`suppliers`) يُدار مباشرة في قائمة **المخزون** بصلاحية `stock.receive` ولا يدخل ضمن كتالوجات الإعدادات الإدارية.

**السياسات:** `tenant_policies(key, value jsonb)` مع قيم افتراضية مُنمّطة في الكود.

## جداول التشغيل

| المجال | الجدول | الحقول الأساسية |
|---|---|---|
| المشتريات | `suppliers` | كتالوج الموردين يُدار في المخزون (`writePermission: "stock.receive"`). id, tenant_id, name (فريد للمستأجر وغير حساس لحالة الأحرف), phone, address, notes, active |
| | `tenant_counters` | tenant_id, key ("purchase", "batch", إلخ), year, next_value (مفتاح فريد tenant_id, key, year). عداد سنوي يُزاد ذريًا بقفل FOR UPDATE |
| | `purchases` | id, tenant_id, number (يُمنح عند الإنشاء وفق `numbering.purchase_format` مثل ACH-2026-00001، فريد للمستأجر), supplier_id (مفتاح أجنبي `suppliers`), ordered_at, supplier_invoice_ref (مرجع فاتورة المورد الخارجية ≤ 60 حرفًا), transport_cost (bigint سنتيم دج، الافتراضي 0), status (draft → ordered → partially_received → received / cancelled), closed_short (منطقي للإغلاق المبكر دون تسليم الباقي), notes (≤ 500 حرف), created_at, created_by |
| | `purchase_items` | id, tenant_id, purchase_id (مفتاح أجنبي `purchases` متسلسل), position (ترتيب العرض), material_id (مفتاح أجنبي `materials`), qty (الكمية المطلوبة numeric(14,3) بوحدة الأساس غ/مل/قطعة، > 0), entry_unit (وحدة الإدخال كغ، طن، لتر، إلخ), unit_price (bigint سنتيم دج لكل وحدة إدخال كما أدخلت), unit_cost (numeric(18,6) ميكرو-سنتيم دج لكل وحدة أساس مشتقة), transport_cost_micro (numeric(18,6) ميكرو-سنتيم دج لكل وحدة أساس، حصة النقل الموزعة والمجمّدة عند الطلب), received_qty (numeric(14,3) بوحدة الأساس، تراكمي الاستلام) |
| | `purchase_receipts` | id, tenant_id, purchase_id (مفتاح أجنبي `purchases`), received_at (طابع زمني), notes, idempotency_key (نص فريد للمستأجر لمنع التكرار), movement_group_id (معرف مجموعة الحركات في `stock_movements`), reversed_at (طابع زمني للإلغاء), reversal_group_id (معرف مجموعة حركة العكس), reversal_reason (سبب نصي إلزامي ≤ 200 حرف), created_at, created_by |
| | `purchase_receipt_lines` | id, tenant_id, receipt_id (مفتاح أجنبي `purchase_receipts` متسلسل), purchase_item_id (مفتاح أجنبي `purchase_items`), qty (numeric(14,3) بوحدة الأساس), location_id (مفتاح أجنبي `stock_locations`), lot_id (مفتاح أجنبي `material_lots`), movement_id (مفتاح أجنبي `stock_movements`) |
| المخزون | `material_lots` | material_id، lot_code (فريد للمستأجر والمادة وغير حساس لحالة الأحرف)، is_auto (منطقي مخفي للمواد غير المتبعة بالدفعة)، supplier_id (مفتاح أجنبي يقبل null يشير إلى `suppliers`، يُسجّل عند استلام الشراء)، expiry_date (يقبل null، إلزامي إذا كان tracks_expiry مفعلاً)، germination_pct (0–100 للبذور)، unit_cost (تكلفة وحدة الاستلام بالسنتيم/وحدة أساسية شاملة النقل إن حُددت السياسة)، received_at |
| | `stock_movements` | سجل إلحاق فقط append-only (صلاحيات SELECT+INSERT لدور app_user، ومُشغّل يمنع UPDATE/DELETE). group_id (معرّف يربط الحركات متعددة البنود والتحويلات وتجزئات FIFO)، type (opening, receipt, issue, transfer_out, transfer_in, adjustment, scrap, reversal)، material_id، lot_id، location_id، qty (كمية بإشارة، ≠ 0، numeric(14,3))، unit_cost (مجمّد عند الحركة، numeric(18,6))، value (قيمة بإشارة، bigint سنتيم)، reason (damaged/expired/other للإتلاف، نص إلزامي للتعديل والإلغاء)، ref_type، ref_id (count, purchase_receipt)، reverses_id (فريد: الحركة تُعكس مرة واحدة فقط)، idempotency_key (فريد للمستأجر لمنع التكرار)، posted_at |
| | `stock_balances` | material_id، lot_id، location_id (مفتاح فريد للمستأجر)، on_hand (numeric(14,3)). يُحدَّث فقط داخل معاملة الترحيل مع قفل FOR UPDATE؛ ويساوي دائمًا مجموع حركات المخزون المقابلة |
| | `material_valuation` | material_id (فريد للمستأجر)، total_qty (numeric(14,3) عبر كل المواقع)، avg_unit_cost (numeric(18,6) سنتيم/وحدة أساسية، متوسط التكلفة المرجح يُحدَّث مع كل دخول/خروج/إلغاء) |
| | `stock_counts` + lines | `stock_counts`: label، location_id (يقبل null = كل المواقع)، status (draft → posted / cancelled)، started_at، posted_at، posting_group_id. `stock_count_lines`: count_id، material_id، lot_id، location_id (مفتاح فريد)، system_qty (لقطة فورية عند البدء)، counted_qty. الاعتماد يُنشئ حركات تعديل للفروق (المحصي - لقطة النظام) |
| الإنتاج | `production_batches` | batch_code, species_id, sachet_type_id, recipe_version_id, planned_sachets, status, location_id, parent_batch_id, expected_ready_date |
| | `operations` | batch_id, type (sieving/mixing/filling/sowing/care/sorting), status, started_at, completed_at, data (jsonb) |
| | `operation_materials` | operation_id, stock_movement_id |
| | `sieving_runs` | operation_id, input_g, usable_g, waste_g |
| | `mix_runs` | operation_id, recipe_version_id, input_g, output_g, loss_g |
| | `sowing_records` | batch_id, seed_lot_id, sachets_sown, seeds_used, is_resowing |
| العمال | `employees` | name, phone, type (permanent/seasonal), is_active |
| | `labor_entries` | operation_id, employee_id أو team_id, qty_produced, qty_accepted, wage_rule_snapshot, amount_due, status |
| | `wage_payments`, `advances` | employee_id, amount, paid_at |
| الرعاية والجودة | `care_schedules` | batch_id, program_step_id, due_at, status |
| | `care_records` | schedule_id, batch_id, performed_at, employee_id, notes |
| | `quality_checks` | batch_id, method (full/sample), inspected, germinated, healthy, weak, rejected, reasons, checked_by |
| التجارة | `customers` | name, segment, phone, address |
| | `nursery_stock` | batch_id, location_id, on_hand, reserved |
| | `sales_orders` + `sales_items` | customer_id, status, batch_id, quantity, unit_price, unit_cost_snapshot |
| | `deliveries` + `delivery_items` | sales_order_id, status, sales_item_id, quantity |
| | `payments` | sales_order_id, amount, method, paid_at |
| مشترك | `batch_status_history` | batch_id, from, to, by, at, note |

## قواعد السلامة

- كل استهلاك يشير إلى حركة مخزون، ومن خلالها إلى عملية ودفعة مادة.
- `unit_cost` يُجمَّد لحظة حركة المخزون: تغيّر أسعار الشراء لاحقًا لا يغيّر تكلفة الحركات أو الدفعات السابقة.
- تصحيح المخزون يتم حصريًا بحركة عكسية (`reversal`): لا يُسمح بأي تعديل أو حذف مباشر في `stock_movements`.
- حركة المخزون تُعكس مرة واحدة على الأكثر (`reverses_id` فريد وغير فارغ لحركات الإلغاء).
- قاعدة توازن المخزون الثابتة: لكل ثلاثية (مادة، دفعة، موقع)، الرصيد `stock_balances.on_hand` يطابق تمامًا المجموع الجبري لكميات الحركات المقابلة (`stock_movements.qty`)؛ و`material_valuation.total_qty` يساوي مجموع الأرصدة المتاحة.
- تسلسل العمليات المتزامنة يضمنه قفل الأسطر بترتيب إلزامي صارم: أولاً `material_valuation` حسب `material_id`، ثم `stock_balances` حسب `(material_id, lot_id, location_id)`.
- استلام المشتريات يمر إلزاميًا عبر محرك المخزون (`postStock` بنوع `receipt` ضمن معاملة خارجية): ينشئ كل بند حركة مخزون بتكلفة وحدة مجمّدة تشمل حصة النقل (`unit_cost + transport_cost_micro`) وتستقر في دفعة مادة تحمل معرّف المورد (`supplier_id`).
- سلامة كميات الاستلام: الكمية المستلمة لكل بند لا تتجاوز المتبقي من الكمية المطلوبة (`received_qty ≤ qty`)؛ وأي تجاوز (استلام زائد) يُرفض قطعيًا مع إرجاع الكمية المتبقية.
- إلغاء الاستلام دون حذف: إيصالات الاستلام لا تُحذف ماديًا أبدًا من قاعدة البيانات. إجراء الإلغاء (`reverseReceipt`) يعكس حركات المخزون عبر `reverseStock` للمجموعة المعنية، ويسجل `reversed_at` و`reversal_group_id` وسبب الإلغاء `reversal_reason`، ويخصم الكميات المستلمة من بنود الشراء (`received_qty`)، ويعيد احتساب حالة أمر الشراء (تعود إلى `ordered` إذا انعدم المستلم، أو تبقى `partially_received`). ويُرفض الإلغاء إذا استُهلكت المواد ونتج عن ذلك رصيد سالب غير مصرح به.
- الترقيم التسلسلي السنوي: تُمنح أرقام أوامر الشراء فور الإنشاء بقفل `FOR UPDATE` على `tenant_counters`؛ وتُقبل الفجوات في التسلسل عند إلغاء المسودات أو حذفها.
- الوصفات المعتمدة غير قابلة للتعديل؛ التعديل ينشئ إصدارًا جديدًا.
- البذر مرتبط بدفعة البذور (`seed_lot_id`)، وليس بنوع الشجرة فقط.
- الكميات المسلّمة مرتبطة بأصناف الطلب الأصلي، ولا تتجاوز الكمية المؤكدة المتبقية.
- مفتاح عدم التكرار الفريد (`idempotency_key`) وقفل الأرصدة يمنعان الخصم المزدوج أو التكرار عند إعادة الإرسال.
- لا عمليات حسابية بين وحدات من أبعاد مختلفة (كتلة/حجم/عدد) دون معامل تحويل معتمد.
