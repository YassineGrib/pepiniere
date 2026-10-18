---
title: نموذج البيانات
lang: ar
---

# نموذج البيانات

## اتفاقيات التخزين

- **قاعدة البيانات:** PostgreSQL، والمخطط معرّف في `packages/db` باستخدام Drizzle.
- **تعدد المستأجرين:** يحمل كل جدول تشغيلي الحقل `tenant_id uuid not null` وهو محمي بسياسة أمان على مستوى السطر RLS (`tenant_isolation`). كما يحمل كل جدول حقلي `created_at` و`created_by`.
- **الكميات:** `numeric(14,3)` بوحدات الأساس: الكتلة بالغرام (g)، الحجم بالمليلتر (ml)، والعدد بالقطعة (unit). يدخل التراب بالكيلوغرام أو الطن ويُخزن بالغرام (2 500 كغ = 2 500 000 غ = 2,5 طن)، مما يتفادى الأخطاء العشرية.
- **تكاليف الوحدة:** `numeric(18,6)` بسنتيم الدينار الجزائري لكل وحدة أساس. هذا المقياس ضروري للمواد الثقيلة ذات التكلفة المنخفضة: على سبيل المثال 5 000 دج/طن تعادل 500 000 سنتيم / 1 000 000 غ = 0,5 سنتيم/غ (أي `0.500000`). التخزين بالسنتيم الصحيح يتلف الدقة عند الاستهلاك الصغير.
- **القيم والمبالغ:** `bigint` بسنتيم الدينار الجزائري (1 دج = 100 سنتيم). تُحسب قيمة الحركة عبر `roundHalfAwayFromZero(quantite_milli × cout_micro / 10^9)`.
- **عدم الحذف (append-only):** حركات المخزون والقيود المالية المعتمدة لا تُعدل ولا تُحذف؛ جدول `stock_movements` هو للإلحاق فقط append-only (صلاحيات `INSERT` و`SELECT` فقط لدور `app_user` مع مُشغّل PostgreSQL يمنع `UPDATE` و`DELETE`). أي تصحيح يتم عبر حركة عكسية (`reversal`). بالمثل، إيصالات استلام المشتريات (`purchase_receipts`) وتشغيلات الإنتاج (`production_runs`) وعمليات الدفعات (`batch_operations`) لا تُحذف أبدًا بل تُعكس. والأمر عينه ينطبق على تسبيقات ومدفوعات العمال (`wage_payments`)، فهي للإلحاق فقط (محمية بسياسات RLS لـ `SELECT` و`INSERT`) وكل تصحيح فيها يتم عبر قيد عكسي (`reverses_id`). أما عقود العمل بالمهمة (`wage_contracts`) وإدخالات العمل (`labor_entries`) فتتبع دورات حالات محكومة دون حذف فيزيائي بمجرد ارتباطها بمدفوعات أو عمليات إنتاجية. وبالمثل، فإن سجل حركات مخزون الشتلات الجاهزة (`nursery_stock_movements`) هو للإلحاق فقط (محمي بصلاحيات SELECT وINSERT ومشغّل يمنع UPDATE وDELETE)، وكل تصحيح أو إلغاء يتم عبر قيد عكسي (`reversal` مع مفتاح فريد `reverses_id`). وكذلك الأمر بالنسبة لسجل المصاريف والأعباء التشغيلية (`expenses`)، فهو للإلحاق فقط (مقتصر على صلاحيات SELECT وINSERT لدور `app_user` ومشغّل يمنع UPDATE وDELETE)، وكل تصحيح فيه يتم بإنشاء قيد عكسي (`reverses_id` فريد مع سبب إلزامي من 1 إلى 200 حرف).
- **الترقيم التسلسلي:** ينشئ جدول `tenant_counters (tenant_id, key, year, next_value)` السلاسل السنوية بقفل ذري للسطر `FOR UPDATE`:
  - أوامر الشراء: المفتاح `purchase`، بصيغة `numbering.purchase_format` (مثل `ACH-{YYYY}-{#####}`).
  - دفعات الإنتاج: المفتاح `batch`، بصيغة `numbering.batch_format` (الافتراضي `NUR-{YYYY}-{#####}`).
  - تشغيلات الإنتاج (الغربلة والخلط): المفتاح `run`، بصيغة سنوية ثابتة `RUN-{YYYY}-{#####}`.
  يُمنح الرقم فور الإنشاء (بما في ذلك المسودة)، مع قبول حدوث فجوات تسلسلية في حال الإلغاء.
- **أنواع حركات المخزون:** يتعامل سجل `stock_movements` مع الأنواع القياسية (`opening`, `receipt`, `issue`, `transfer_out`, `transfer_in`, `adjustment`, `scrap`, `reversal`) بالإضافة إلى نوعين داخليين مخصصين للإنتاج:
  - `production_out`: صرف المواد الأولية أو المستهلكات المستهلكة في تشغيل كتلي (`ref_type = 'production_run'`) أو في عملية دفعة (`ref_type = 'batch_operation'`) أو في سجل رعاية زراعية (`ref_type = 'care_record'`).
  - `production_in`: دخول المنتج النهائي الناتج عن تشغيل غربلة أو خلط إلى المخزون (`ref_type = 'production_run'`)، مقيّمًا بتكلفة الوحدة الفعلية المحسوبة.
  هذان النوعان محميان: يتطلبان صلاحية `batch.create` أو `care.record`، ولا يظهران في نموذج الصرف العام للمخزون، ولا يمكن عكسهما مباشرة من سجل المخزون العام (`errors.stock.reverseFromSource`) بل حصرًا من وثيقتهما المصدرية.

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

  PRODUCTION_RUNS ||--o{ PRODUCTION_RUN_INPUTS : consumes
  SOIL_RECIPES ||--o{ PRODUCTION_RUNS : guides
  MATERIALS ||--o{ PRODUCTION_RUNS : yields
  STOCK_LOCATIONS ||--o{ PRODUCTION_RUNS : receives
  MATERIAL_LOTS ||--o{ PRODUCTION_RUNS : lands_in
  MATERIALS ||--o{ PRODUCTION_RUN_INPUTS : takes
  STOCK_LOCATIONS ||--o{ PRODUCTION_RUN_INPUTS : takes_from
  MATERIAL_LOTS ||--o{ PRODUCTION_RUN_INPUTS : chooses_lot
  PRODUCTION_RUNS ||--o{ STOCK_MOVEMENTS : posts

  TREE_SPECIES ||--o{ PRODUCTION_BATCHES : grows
  SACHET_TYPES ||--o{ PRODUCTION_BATCHES : packs
  SOIL_RECIPES ||--o{ PRODUCTION_BATCHES : references
  STOCK_LOCATIONS ||--o{ PRODUCTION_BATCHES : placed_in
  PRODUCTION_BATCHES ||--o{ BATCH_OPERATIONS : undergoes
  BATCH_OPERATIONS ||--o{ STOCK_MOVEMENTS : posts
  MATERIALS ||--o{ BATCH_OPERATIONS : consumes_bags
  MATERIALS ||--o{ BATCH_OPERATIONS : consumes_substrate
  MATERIAL_LOTS ||--o{ BATCH_OPERATIONS : seeds_from

  CARE_PROGRAMS ||--o{ CARE_SCHEDULES : generates
  PRODUCTION_BATCHES ||--o{ CARE_SCHEDULES : scheduled_for
  CARE_RECORDS ||--o{ CARE_SCHEDULES : marks_done
  CARE_RECORDS ||--o{ CARE_RECORD_BATCHES : allocates
  PRODUCTION_BATCHES ||--o{ CARE_RECORD_BATCHES : allocated_in
  CARE_RECORDS ||--o{ STOCK_MOVEMENTS : posts
  CARE_RECORDS ||--o{ LABOR_ENTRIES : logs_labor
  PRODUCTION_BATCHES ||--o{ GERMINATION_COUNTS : counts
  PRODUCTION_BATCHES ||--o{ QUALITY_CHECKS : inspected_by
  QUALITY_CHECKS ||--o{ QUALITY_CHECK_LOSSES : details

  PRODUCTION_BATCHES ||--o{ NURSERY_STOCK : yields
  STOCK_LOCATIONS ||--o{ NURSERY_STOCK : holds
  PRODUCTION_BATCHES ||--o{ NURSERY_STOCK_MOVEMENTS : tracks
  STOCK_LOCATIONS ||--o{ NURSERY_STOCK_MOVEMENTS : locates
  NURSERY_STOCK_MOVEMENTS ||--o| NURSERY_STOCK_MOVEMENTS : reverses
  CUSTOMERS ||--o{ SALES_ORDERS : places
  SALES_ORDERS ||--o{ SALES_ITEMS : contains
  NURSERY_STOCK ||--o{ SALES_ITEMS : reserved_by
  SALES_ORDERS ||--o{ DELIVERIES : fulfilled_by
  DELIVERIES ||--o{ DELIVERY_ITEMS : contains
  SALES_ITEMS ||--o{ DELIVERY_ITEMS : delivered_as

  EMPLOYEES ||--o{ EMPLOYEE_PAY_TERMS : has_terms
  EMPLOYEES ||--o{ ATTENDANCE : logs
  EMPLOYEES ||--o{ PAYROLL_MONTHS : closes
  EMPLOYEES ||--o{ WAGE_PAYMENTS : receives
  WAGE_PAYMENTS ||--o| WAGE_PAYMENTS : reverses
  EMPLOYEES ||--o{ WAGE_CONTRACTS : signs
  PRODUCTION_RUNS ||--o{ WAGE_CONTRACTS : links_to
  PRODUCTION_BATCHES ||--o{ WAGE_CONTRACTS : links_to
  EMPLOYEES ||--o{ LABOR_ENTRIES : performs
  PRODUCTION_RUNS ||--o{ LABOR_ENTRIES : logs_labor
  BATCH_OPERATIONS ||--o{ LABOR_ENTRIES : logs_labor

  TENANTS ||--o{ EXPENSES : records
  EXPENSES ||--o| EXPENSES : reverses
  TENANTS ||--o{ OVERHEAD_MONTHS : tracks
  OVERHEAD_MONTHS ||--o{ OVERHEAD_ALLOCATION_LINES : allocates
  PRODUCTION_BATCHES ||--o{ OVERHEAD_ALLOCATION_LINES : receives
```

## جداول المنصة والاستبيان

| الجدول | الحقول الأساسية | الدور |
|---|---|---|
| `tenants` (المؤسسات) | id, name, slug, plan, locale | المشتل (المستأجر) |
| `members` | user_id, tenant_id, role | تبعية المستخدم للمشتل ودوره |
| `roles` | tenant_id, name, permissions[] | الأدوار القابلة للتعديل لكل مشتل |
| `plans`, `subscriptions` | name, limits, status | باقات SaaS والاشتراكات |
| `questionnaire_templates` | version, status (draft/published), title_ar, title_fr | قوالب الاستبيان ذات الإصدارات |
| `q_sections` | template_id, order, title_ar, title_fr | أقسام الاستبيان |
| `q_questions` | section_id, key, type, label_ar, label_fr, help_ar/fr, options, unit, required, order, binding | الأسئلة وربطها بالإعدادات |
| `q_responses` | tenant_id, template_version, question_id, answer (jsonb), applied_to | إجابات المشتل ومكان تطبيقها |
| `audit_logs` | user_id, action, entity_type, entity_id, before, after | سجل التدقيق |
| `attachments` | entity_type, entity_id, file, kind | الصور والمرفقات |

## جداول الإعدادات

**الكتالوجات** (التفاصيل في [10-saas-settings](10-saas-settings.md)):

| الجدول | الدور |
|---|---|
| `sachet_types` | أحجام الساشيات: الأبعاد، السماكة، وزن التعبئة، السعر |
| `materials` | تعريف المواد، الفئة، الوحدة، الحد الأدنى للمخزون |
| `soil_recipes` + `recipe_items` | وصفات الخلط (مُصدرة ومجمّدة بعد الاعتماد) |
| `tree_species` | أنواع الأشجار (الاسم بالعربية والفرنسية، والاسم العلمي) |
| `seed_profiles` | بيانات البذور لكل نوع: بذور/كغ، نسبة الإنبات، بذور/ساشي |
| `treatment_protocols` | الجرعات المعتمدة للأدوية والأسمدة |
| `wage_rules` | قواعد الأجور لكل مهمة |
| `care_programs` + `care_program_steps` | برامج السقي والتسميد والمعالجة |
| `quality_criteria` | معايير الجاهزية والبيع لكل نوع شجرة |
| `stock_locations` | المخازن، الأكوام، الأحواض والمظلات |
| `price_lists` + `price_list_items` | قوائم أسعار البيع حسب شريحة العملاء ونوع الشجرة |

> [!NOTE]
> كتالوج الموردين (`suppliers`) يُدار مباشرة في قائمة **المخزون** بصلاحية `stock.receive` ولا يدخل ضمن كتالوجات الإعدادات الإدارية.

**السياسات:** `tenant_policies(key, value jsonb)` مع قيم افتراضية مُنمّطة في الكود.

## جداول التشغيل

| المجال | الجدول | الحقول الأساسية |
|---|---|---|
| المشتريات | `suppliers` | كتالوج الموردين يُدار في المخزون (`writePermission: "stock.receive"`). id, tenant_id, name (فريد للمستأجر وغير حساس لحالة الأحرف), phone, address, notes, active |
| | `tenant_counters` | tenant_id, key ("purchase", "batch", "run"), year, next_value (مفتاح فريد tenant_id, key, year). عداد سنوي يُزاد ذريًا بقفل FOR UPDATE |
| | `purchases` | id, tenant_id, number (يُمنح عند الإنشاء وفق `numbering.purchase_format` مثل ACH-2026-00001، فريد للمستأجر), supplier_id (مفتاح أجنبي `suppliers`), ordered_at, supplier_invoice_ref (مرجع فاتورة المورد الخارجية ≤ 60 حرفًا), transport_cost (bigint سنتيم دج، الافتراضي 0), status (draft → ordered → partially_received → received / cancelled), closed_short (منطقي للإغلاق المبكر دون تسليم الباقي), notes (≤ 500 حرف), created_at, created_by |
| | `purchase_items` | id, tenant_id, purchase_id (مفتاح أجنبي `purchases` متسلسل), position (ترتيب العرض), material_id (مفتاح أجنبي `materials`), qty (الكمية المطلوبة numeric(14,3) بوحدة الأساس غ/مل/قطعة، > 0), entry_unit (وحدة الإدخال كغ، طن، لتر، إلخ), unit_price (bigint سنتيم دج لكل وحدة إدخال كما أدخلت), unit_cost (numeric(18,6) ميكرو-سنتيم دج لكل وحدة أساس مشتقة), transport_cost_micro (numeric(18,6) ميكرو-سنتيم دج لكل وحدة أساس، حصة النقل الموزعة والمجمّدة عند الطلب), received_qty (numeric(14,3) بوحدة الأساس، تراكمي الاستلام) |
| | `purchase_receipts` | id, tenant_id, purchase_id (مفتاح أجنبي `purchases`), received_at (طابع زمني), notes, idempotency_key (نص فريد للمستأجر لمنع التكرار), movement_group_id (معرف مجموعة الحركات في `stock_movements`), reversed_at (طابع زمني للإلغاء), reversal_group_id (معرف مجموعة حركة العكس), reversal_reason (سبب نصي إلزامي ≤ 200 حرف), created_at, created_by |
| | `purchase_receipt_lines` | id, tenant_id, receipt_id (مفتاح أجنبي `purchase_receipts` متسلسل), purchase_item_id (مفتاح أجنبي `purchase_items`), qty (numeric(14,3) بوحدة الأساس), location_id (مفتاح أجنبي `stock_locations`), lot_id (مفتاح أجنبي `material_lots`), movement_id (مفتاح أجنبي `stock_movements`) |
| المخزون | `material_lots` | material_id، lot_code (فريد للمستأجر والمادة وغير حساس لحالة الأحرف)، is_auto (منطقي مخفي للمواد غير المتبعة بالدفعة)، supplier_id (مفتاح أجنبي يقبل null يشير إلى `suppliers`، يُسجّل عند استلام الشراء)، expiry_date (يقبل null، إلزامي إذا كان tracks_expiry مفعلاً)، germination_pct (0–100 للبذور)، unit_cost (تكلفة وحدة الاستلام بالسنتيم/وحدة أساسية شاملة النقل إن حُددت السياسة)، received_at |
| | `stock_movements` | سجل إلحاق فقط append-only (صلاحيات SELECT+INSERT لدور app_user، ومُشغّل يمنع UPDATE/DELETE). group_id (معرّف يربط الحركات متعددة البنود والتحويلات وتجزئات FIFO)، type (opening, receipt, issue, transfer_out, transfer_in, adjustment, scrap, reversal, production_out, production_in)، material_id، lot_id، location_id، qty (كمية بإشارة، ≠ 0، numeric(14,3))، unit_cost (مجمّد عند الحركة، numeric(18,6))، value (قيمة بإشارة، bigint سنتيم)، reason (damaged/expired/other للإتلاف، نص إلزامي للتعديل والإلغاء)، ref_type (count, purchase_receipt, production_run, batch_operation, care_record)، ref_id، reverses_id (فريد: الحركة تُعكس مرة واحدة فقط)، idempotency_key (فريد للمستأجر لمنع التكرار)، posted_at |
| | `stock_balances` | material_id، lot_id، location_id (مفتاح فريد للمستأجر)، on_hand (numeric(14,3)). يُحدَّث فقط داخل معاملة الترحيل مع قفل FOR UPDATE؛ ويساوي دائمًا مجموع حركات المخزون المقابلة |
| | `material_valuation` | material_id (فريد للمستأجر)، total_qty (numeric(14,3) عبر كل المواقع)، avg_unit_cost (numeric(18,6) سنتيم/وحدة أساسية، متوسط التكلفة المرجح يُحدَّث مع كل دخول/خروج/إلغاء) |
| | `stock_counts` + lines | `stock_counts`: label، location_id (يقبل null = كل المواقع)، status (draft → posted / cancelled)، started_at، posted_at، posting_group_id. `stock_count_lines`: count_id، material_id، lot_id، location_id (مفتاح فريد)، system_qty (لقطة فورية عند البدء)، counted_qty. الاعتماد يُنشئ حركات تعديل للفروق (المحصي - لقطة النظام) |
| الإنتاج | `production_runs` | تشغيلات كتليّة لتحويل التربة والخلط (من مخزون إلى مخزون). id, tenant_id, number (صيغة ثابتة RUN-{YYYY}-{#####}، المفتاح run في tenant_counters، فريد للمستأجر), type (sieving, mixing), run_date, status (pending_approval, posted, cancelled), recipe_id (مفتاح أجنبي يقبل null يشير إلى soil_recipes، إلزامي للخلط), output_material_id (مفتاح أجنبي materials), output_location_id (مفتاح أجنبي stock_locations), output_qty (numeric(14,3)), waste_qty (numeric(14,3)، الافتراضي 0), output_lot_id (مفتاح أجنبي material_lots), out_group_id (معرف مجموعة production_out), in_group_id (معرف مجموعة production_in), over_consumption (منطقي، الافتراضي false), approved_by, approved_at, cancelled_at, cancel_reason, notes, created_at, created_by |
| | `production_run_inputs` | بنود المواد المستهلكة في التشغيلات. id, tenant_id, run_id (مفتاح أجنبي production_runs متسلسل), position (ترتيب العرض), material_id (مفتاح أجنبي materials), location_id (مفتاح أجنبي stock_locations), lot_id (مفتاح أجنبي material_lots، إذا كان null يُصرف بـ FIFO), qty (الكمية الفعلية numeric(14,3)), expected_qty (الكمية النظرية المحسوبة للخلطة), created_at, created_by |
| | `production_batches` | دفعات إنتاج الشتلات. id, tenant_id, number (صيغة numbering.batch_format، الافتراضي NUR-{YYYY}-{#####}، المفتاح batch في tenant_counters، فريد للمستأجر), species_id (مفتاح أجنبي tree_species), sachet_type_id (مفتاح أجنبي sachet_types), recipe_id (مفتاح أجنبي soil_recipes للإرشاد), planned_sachets (عدد صحيح موجز > 0), location_id (مفتاح أجنبي stock_locations للحوض أو المظلة), status (draft, planned, in_production, growing, cancelled), expected_ready_date (تاريخ), cancelled_at, cancel_reason, notes, created_at, created_by |
| | `batch_operations` | عمليات الدفعة (التعبئة والبذر). id, tenant_id, batch_id (مفتاح أجنبي production_batches متسلسل), type (filling, sowing), op_date, status (posted, cancelled), movement_group_id (معرف مجموعة production_out), reversal_group_id (معرف مجموعة حركة العكس), cancel_reason, cancelled_at; التعبئة: good_sachets, damaged_sachets, bag_material_id (مفتاح أجنبي materials), substrate_material_id (مفتاح أجنبي materials), substrate_qty (numeric(14,3)); البذر: seed_lot_id (مفتاح أجنبي material_lots), sachets_sown, seeds_per_sachet, seeds_used, seed_qty (numeric(14,3)), resowing (منطقي، الافتراضي false); notes, created_at, created_by |
| العمال (المرحلة 3b) | `employees` | دليل العمال. id, tenant_id, name (فريد وغير حساس لحالة الأحرف للمستأجر، حتى 120 حرفًا)، phone (حتى 40 حرفًا)، notes (حتى 500 حرف)، active (منطقي، الافتراضي true)، created_at، created_by |
| | `employee_pay_terms` | سجل شروط الأجور التعاقدية. id, tenant_id, employee_id (مفتاح أجنبي `employees`)، pay_type (فحص: monthly, contract, piece)، monthly_salary (bigint سنتيم دج، إلزامي > 0 إن كان monthly، وإلا null)، effective_from (تاريخ سريان الشروط، مفتاح فريد employee_id + effective_from)، created_at، created_by |
| | `attendance` | تسجيل الحضور والغياب اليومي للعمال الشهريين. id, tenant_id, employee_id (مفتاح أجنبي `employees`)، date (تاريخ)، status (فحص: present, absent, half_absent)، مفتاح فريد employee_id + date، created_at، created_by |
| | `payroll_months` | سجل الإغلاق الشهري للأجور. id, tenant_id, employee_id (مفتاح أجنبي `employees`)، month (بصيغة YYYY-MM)، absent_half_days (عدد صحيح، الافتراضي 0)، monthly_salary (bigint سنتيم دج)، gross (bigint سنتيم دج)، advances (bigint سنتيم دج، الافتراضي 0)، net (bigint سنتيم دج)، status (فحص: closed, reopened)، closed_by، closed_at، مفتاح فريد employee_id + month، created_at، created_by |
| | `wage_payments` | السجل المالي للتسبيقات والمدفوعات (إلحاق فقط). id, tenant_id, employee_id (مفتاح أجنبي `employees`)، pay_date (تاريخ)، kind (فحص: advance, payment)، amount (bigint سنتيم دج، فحص > 0)، method (فحص: cash, bank, other)، target_type (فحص: month, contract, piece)، target_ref (نص: شهر YYYY-MM لـ month، معرف العقد لـ contract، فارغ لـ piece)، note (حتى 200 حرف)، reverses_id (مفتاح أجنبي فريد يقبل null يشير إلى `wage_payments`، للتصحيح بالعكس)، created_at، created_by |
| | `wage_contracts` | عقود العمل بالمهمة (المرحلة 3b-2). id, tenant_id, employee_id (مفتاح أجنبي `employees`)، description (نص 1..200 حرف)، agreed_amount (bigint سنتيم دج، فحص > 0)، start_date (تاريخ)، deadline (تاريخ، فحص >= start_date)، run_id (مفتاح أجنبي يقبل null يشير إلى `production_runs`)، batch_id (مفتاح أجنبي يقبل null يشير إلى `production_batches`، فحص رابط واحد على الأكثر)، status (فحص: open, completed, settled, cancelled؛ الافتراضي open)، completed_at (طابع زمني)، settled_at (طابع زمني)، cancelled_at (طابع زمني)، cancel_reason (نص)، notes (نص)، فهرس (tenant_id, employee_id)، created_at، created_by |
| | `labor_entries` | إدخالات العمل والعمالة بالقطعة (المرحلة 3b-2). id, tenant_id, employee_id (مفتاح أجنبي `employees`)، work_date (تاريخ)، task (فحص: sieving, mixing, filling, sowing, irrigation, treatment, weeding, sorting, misc)، source_type (فحص: run, operation, manual, care)، source_id (uuid)، qty_produced (numeric(14,3))، qty_accepted (numeric(14,3)، يقبل null)، basis (فحص: per_ton, per_bag, per_hour, per_day, per_task, per_seedling)، rate (bigint سنتيم دج)، pay_on (فحص: produced, accepted)، daily_target (numeric(14,3))، min_daily (bigint سنتيم دج)، amount (bigint سنتيم دج، الافتراضي 0)، bonus (bigint سنتيم دج، الافتراضي 0)، paid (منطقي، الافتراضي true؛ false لمشاركة العمال غير المأجورين بالمردود)، status (فحص: draft, approved, cancelled؛ الافتراضي draft)، approved_by، approved_at، cancel_reason، notes، فهرس (tenant_id, employee_id, work_date)، فهرس (tenant_id, source_type, source_id)، created_at، created_by |
| الرعاية الزراعية (المرحلة 4a) | `care_schedules` | id, tenant_id, batch_id (مفتاح أجنبي `production_batches`), program_id (مفتاح أجنبي `care_programs`), step_id (مفتاح أجنبي `care_program_steps`), type (فحص: irrigation, fertilization, treatment, weeding, root_pruning), due_date (تاريخ), status (فحص: due, done, skipped, postponed, cancelled؛ الافتراضي due), postponed_to (تاريخ يقبل null), skip_reason (نص يقبل null), care_record_id (مفتاح أجنبي يقبل null يشير إلى `care_records`), resowing (منطقي، الافتراضي false), مفتاح فريد (tenant_id, batch_id, step_id, due_date), فهرس (tenant_id, status, due_date), created_at, created_by |
| | `care_records` | id, tenant_id, record_date (تاريخ), type (فحص: irrigation, fertilization, treatment, weeding, root_pruning), water_litres (numeric(14,3) يقبل null، فحص ≥ 0), movement_group_id (معرف مجموعة production_out في `stock_movements`), status (فحص: posted, cancelled؛ الافتراضي posted), cancel_reason (نص يقبل null), notes (نص يقبل null، حتى 500 حرف), idempotency_key (نص فريد للمستأجر), created_at, created_by |
| | `care_record_batches` | id, tenant_id, care_record_id (مفتاح أجنبي `care_records` متسلسل), batch_id (مفتاح أجنبي `production_batches`), sachets (عدد صحيح، فحص sachets >= 0), share_micro (bigint حصص بالميكرو من إجمالي 1 000 000 n، فحص بين 0 و1000000 بطريقة أكبر باقٍ), مفتاح فريد (care_record_id, batch_id)، فهرس (tenant_id, batch_id) |
| الجودة والشتلات الجاهزة (المرحلة 4b) | `germination_counts` | id, tenant_id, batch_id (مفتاح أجنبي `production_batches`), count_date (تاريخ), method (فحص: full, sample), sample_pct (عدد صحيح 1..100 يقبل null), inspected (عدد صحيح > 0), germinated (عدد صحيح 0..inspected), estimated_germinated (عدد صحيح ≥ 0), germination_rate (numeric(5,4) أو نسبة germinated/inspected), status (فحص: draft, approved؛ الافتراضي draft), approved_by, approved_at, cancel_reason (نص يقبل null يُسجّل عند الإلغاء), notes (نص يقبل null ≤ 500 حرف), فهرس (tenant_id, batch_id, count_date), created_at, created_by. آخر فحص معتمد يمثل الرقم الرسمي لإنبات الدفعة. |
| | `quality_checks` | id, tenant_id, batch_id (مفتاح أجنبي `production_batches`), check_date (تاريخ), method (فحص: full, sample), sample_pct (عدد صحيح 1..100 يقبل null), inspected (عدد صحيح > 0), healthy (عدد صحيح ≥ 0), weak (عدد صحيح ≥ 0), rejected (عدد صحيح ≥ 0, فحص: healthy + weak + rejected = inspected), estimated_healthy (عدد صحيح ≥ 0), criteria_snapshot (jsonb لمعايير النوع وقت الفحص), criteria_checklist (jsonb للمعايير المحققة), status (فحص: draft, approved, cancelled؛ الافتراضي draft), approved_by, approved_at, cancelled_at, cancel_reason (نص يقبل null), notes (نص يقبل null ≤ 500 حرف), فهرس (tenant_id, batch_id, check_date), created_at, created_by |
| | `quality_check_losses` | id, tenant_id, check_id (مفتاح أجنبي `quality_checks` متسلسل), cause (فحص: disease, drought, pests, damage, other), count (عدد صحيح ≥ 0), فحص: sum(count) <= rejected في الفحص ذاته, فهرس (tenant_id, check_id), created_at, created_by |
| | `nursery_stock` | أرصدة الشتلات الجاهزة في المشتل. id, tenant_id, batch_id (مفتاح أجنبي `production_batches`), location_id (مفتاح أجنبي `stock_locations`), on_hand (عدد صحيح ≥ 0، الرصيد المادي المتوفر), reserved (عدد صحيح ≥ 0، الافتراضي 0، محجوز لمبيعات المرحلة 5), مفتاح فريد (tenant_id, batch_id, location_id), updated_at, created_at, created_by. يُدار تحت قفل ذري FOR UPDATE |
| | `nursery_stock_movements` | سجل حركات مخزون الشتلات الجاهزة للإلحاق فقط append-only (صلاحيات SELECT+INSERT لدور app_user، ومُشغّل يمنع UPDATE/DELETE). id, tenant_id, batch_id (مفتاح أجنبي `production_batches`), location_id (مفتاح أجنبي `stock_locations`), to_location_id (مفتاح أجنبي يقبل null يشير إلى `stock_locations` للتحويلات، فحص to_location_id <> location_id), type (فحص: ready_in, transfer_out, transfer_in, loss, adjustment, reversal), qty (عدد صحيح بإشارة ≠ 0، فحص > 0 للتحويلات والخسائر), reason (سبب الخسارة: disease, drought, pests, damage, closing, other؛ سبب نصي إلزامي ≤ 500 حرف للتسويات), ref_type (فحص: quality_check, batch_close, manual), ref_id (uuid يقبل null), reverses_id (مفتاح أجنبي فريد يقبل null يشير إلى `nursery_stock_movements`), idempotency_key (نص فريد للمستأجر), posted_at, created_at, created_by |
| التكاليف (المرحلة 5أ) | `expenses` | سجل المصاريف والأعباء التشغيلية (إلحاق فقط، مُشغّل يمنع UPDATE/DELETE). id, tenant_id, month (بصيغة YYYY-MM، فحص `^[0-9]{4}-(0[1-9]|1[0-2])$`), category (فحص: water, energy, fuel, equipment, rent, permanent_staff, transport, other), amount (bigint سنتيم دج، فحص > 0), label (نص 1..120 حرف), notes (نص يقبل null ≤ 500 حرف), source (فحص: manual, payroll؛ الافتراضي manual), reason (نص يقبل null 1..200 حرف، إلزامي عند العكس), reverses_id (مفتاح أجنبي فريد يقبل null يشير إلى `expenses`), request_id (uuid فريد يقبل null للمستأجر), created_at, created_by. فهرس (tenant_id, month)، قيد فريد (reverses_id) إن لم يكن null، قيد فريد (tenant_id, request_id) إن لم يكن null |
| | `overhead_months` | الفترات الشهرية للمصاريف العامة. id, tenant_id, month (بصيغة YYYY-MM), status (فحص: open, allocated؛ الافتراضي open), method (فحص يقبل null: per_sachet, per_batch_days), pool (bigint سنتيم دج يقبل null، إلزامي إذا كانت الحالة allocated), allocated_at, allocated_by, reopened_at, reopened_by, reopen_reason (نص يقبل null 1..200 حرف), created_at, created_by. مفتاح فريد (tenant_id, month). يُقفل ذريًا بـ `FOR UPDATE` عند كل كتابة لمصروف أو توزيع |
| | `overhead_allocation_lines` | أسطر توزيع المصاريف العامة على الدفعات. id, tenant_id, month_id (مفتاح أجنبي `overhead_months` متسلسل), batch_id (مفتاح أجنبي `production_batches`), weight (bigint، فحص > 0), share_micro (bigint، فحص بين 0 و1000000), amount (bigint سنتيم دج، فحص ≥ 0، الافتراضي 0). مفتاح فريد (month_id, batch_id)، فهرس (tenant_id, batch_id) |
| التجارة (المرحلة 5) | `customers` | name, segment, phone, address |
| | `sales_orders` + `sales_items` | customer_id, status, batch_id, quantity, unit_price |
| | `deliveries` + `delivery_items` | sales_order_id, status, sales_item_id, quantity, unit_cost_snapshot (bigint سنتيم دج، مجمّد عند الإرسال `dispatched`؛ توجد لقطة تكلفة الوحدة على أسطر التسليم `delivery_items` وليس على `sales_items` لأن بند الطلب الواحد قد يُسلَّم عبر عدة إرساليات متتابعة بتكاليف مختلفة) |
| | `payments` | sales_order_id, amount, method, paid_at |

## قواعد السلامة

- **التحقق الصارم من الوصول في الخادم:** جميع عمليات الكتابة في المشتريات والمخزون والإنتاج والعمالة والرعاية الزراعية والمصاريف/التكاليف يتم فحصها عبر دوال النطاق وصلاحيات المستأجر (`stock.receive`, `stock.issue`, `stock.adjust`, `batch.create`, `batch.approve`, `wages.record`, `care.schedule`, `care.record`, `pricing.manage`).
- **القفل التشاؤمي الذري:** كل انتقال للحالة أو تعديل (في المشتريات، والتشغيلات، ودفعات الإنتاج، والاستلامات، والإغلاق الشهري للأجور، وإلغاء سجلات الرعاية، أو توزيع/إعادة فتح المصاريف العامة عبر `overhead_months`) يقفل السطر المعني باستخدام `SELECT ... FOR UPDATE` في بداية المعاملة، لمنع التعارض وحالات عدم الاتساق.
- **العكس حصرًا من الوثيقة المصدرية وثبات القيود:** حركات المخزون المرتبطة بالمشتريات (`purchase_receipt`) أو الإنتاج (`production_run`, `batch_operation`) أو سجلات الرعاية (`care_record`) محمية من العكس المباشر في سجل المخزون؛ وإلغاؤها يجب أن ينطلق إلزاميًا من إجراء الإلغاء في الوثيقة المصدرية الأصلية. والقيود المالية للأجور (`wage_payments`) وسجل المصاريف (`expenses`) هي للإلحاق فقط (مقتصرة على `SELECT` و`INSERT`) ولا تُحذف فيزيائيًا، ويتم أي تصحيح عبر العكس (`reverses_id`).
- **سرية المبالغ المالية والتكاليف:** الرواتب التعاقدية، ومبالغ التسبيقات والمدفوعات، وصافي الأجور في الإغلاق الشهري، والأرصدة المستحقة للعمال مشروطة بامتلاك صلاحية `wages.view`. والاطلاع على تكاليف إنتاج الدفعات والمصاريف الشهرية وتوزيعات المصاريف العامة مشروط بامتلاك `canViewCosts` (`stock.receive` أو `reports.view.finance`)؛ وبدونها تُحجب هذه الحقول وتُستبعد تمامًا من استجابة الخادم (`PermissionDeniedError`).
- **عزل المستأجرين:** مضمون فيزيائيًا على مستوى PostgreSQL عبر سياسات أمان الأسطر (RLS) لكل جدول باستخدام `tenant_id`.
