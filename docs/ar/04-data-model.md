---
title: نموذج البيانات
lang: ar
---

# نموذج البيانات

## اصطلاحات التخزين

- **قاعدة البيانات:** PostgreSQL، المخطط معرَّف في `packages/db` عبر Drizzle.
- **تعدد المستأجرين:** كل جدول أعمال يحمل `tenant_id uuid not null` ومحمي بسياسة RLS. كل جدول يحمل أيضًا `created_at` و`created_by`.
- **الكميات:** `numeric(14,3)` بوحدات أساسية: الكتلة بالغرام (g)، الحجم بالمليلتر (ml)، العدد بالقطعة (unit). التراب يُدخل بالكغ أو الطن ويُخزَّن بالغرام (2,500 كغ = 2,500,000 g = 2.5 طن)، وهذا يتجنب الأرقام العشرية غير الدقيقة.
- **المبالغ:** `bigint` بالسنتيم من الدينار الجزائري (1 DZD = 100).
- **عدم الحذف:** الحركات المخزنية والمالية المعتمدة لا تُعدَّل ولا تُحذف؛ التصحيح بحركة عكسية.
- **الأرقام التسلسلية:** الجدول `tenant_counters` يولّد أرقام الدفعات وطلبات الشراء والبيع والتسليم حسب صيغة كل مشتل.

## مخطط العلاقات

```mermaid
erDiagram
  TENANTS ||--o{ TENANT_POLICIES : configures
  TENANTS ||--o{ Q_RESPONSES : answers
  QUESTIONNAIRE_TEMPLATES ||--o{ Q_SECTIONS : contains
  Q_SECTIONS ||--o{ Q_QUESTIONS : contains
  Q_QUESTIONS ||--o{ Q_RESPONSES : answered_by

  SUPPLIERS ||--o{ PURCHASES : receives
  PURCHASES ||--o{ PURCHASE_ITEMS : contains
  MATERIALS ||--o{ PURCHASE_ITEMS : purchased_as
  MATERIALS ||--o{ MATERIAL_LOTS : tracked_in
  SUPPLIERS ||--o{ MATERIAL_LOTS : supplies
  MATERIAL_LOTS ||--o{ STOCK_MOVEMENTS : moves
  MATERIALS ||--o{ STOCK_MOVEMENTS : moves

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

**السياسات:** `tenant_policies(key, value jsonb)` مع قيم افتراضية مُنمّطة في الكود.

## جداول التشغيل

| المجال | الجدول | الحقول الأساسية |
|---|---|---|
| المشتريات | `suppliers` | name, phone, address |
| | `purchases` | supplier_id, reference, status (draft → ordered → partially_received → received), date |
| | `purchase_items` | purchase_id, material_id, quantity, unit_cost, transport_cost |
| المخزون | `material_lots` | material_id, supplier_id, lot_code, expiry_date, unit_cost, germination_rate (للبذور) |
| | `stock_movements` | material_id, lot_id, location_id, type (receipt/issue/transfer/adjustment/reversal/scrap), quantity (بإشارة), unit_cost_snapshot, ref_type, ref_id, idempotency_key (فريد), reason |
| | `stock_counts` + lines | location_id, counted_at, expected, counted, difference |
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

- كل استهلاك يشير إلى حركة مخزون، ومن خلالها إلى عملية ودفعة.
- `unit_cost_snapshot` يُجمَّد لحظة الاستهلاك: تغيّر أسعار الشراء لاحقًا لا يغيّر تكلفة الدفعات القديمة.
- الوصفات المعتمدة غير قابلة للتعديل؛ التعديل ينشئ إصدارًا جديدًا.
- البذر مرتبط بدفعة البذور (`seed_lot_id`)، وليس بنوع الشجرة فقط.
- الكميات المسلّمة مرتبطة بأصناف الطلب الأصلي، ولا تتجاوز الكمية المؤكدة المتبقية.
- مفتاح عدم التكرار الفريد + قفل الأرصدة يمنعان الخصم المزدوج.
- لا عمليات حسابية بين وحدات من أبعاد مختلفة (كتلة/حجم/عدد) دون معامل تحويل معتمد.
