---
title: الحالات والانتقالات
lang: ar
---

# الحالات والانتقالات

## المبادئ

- يمتلك كل كيان دورة حياة مستقلة: تشغيلات الإنتاج الكتلية (`production_runs`)، ودفعات الإنتاج (`production_batches`)، وعمليات الدفعات (`batch_operations`) تمتلك آلات حالات مخصصة ومنفصلة.
- آلات الحالات معرّفة في `packages/domain/src/production/` كدوال صافية (`canBatchTransition`، وقواعد الضبط والتحقق)، وتُختبر بالكامل عبر أرقام وحسابات واقعية.
- كل انتقال يخضع للتحقق في الخادم: قفل تشاؤمي للسطر (`SELECT ... FOR UPDATE`)، والتحقق من الشرط (guard)، والفحص الصارم لصلاحيات المستأجر (`batch.create` أو `batch.approve`)، والتسجيل في سجل التدقيق (`writeAudit`).
- أسماء الحالات بالإنجليزية في الكود؛ وتعرضها الواجهة مترجمة بلغة المستخدم.

## تشغيلات الإنتاج (Runs)

```mermaid
stateDiagram-v2
  [*] --> posted : إنشاء عادي أو تجاوز استهلاك مسموح به (allow)
  [*] --> pending_approval : تجاوز استهلاك (سياسة needs_approval)
  pending_approval --> posted : اعتماد التجاوز (batch.approve)
  pending_approval --> cancelled : رفض التجاوز مع سبب (batch.approve)
  posted --> cancelled : إلغاء بالحركة العكسية (batch.create)
  cancelled --> [*]
```

| الحالة | المعنى |
|---|---|
| `pending_approval` قيد الانتظار | تشغيل خلط مسجل دون حركات مخزون عندما تتجاوز كمية أحد المكونات الوصفة تحت سياسة `needs_approval`. يتطلب قرارًا إداريًا. |
| `posted` معتمد | تشغيل مسجل مع ترحيل حركات المخزون: صرف المدخلات (`production_out`) وإدخال المنتج النهائي (`production_in`) في دفعة تلقائية مقيّمة بتكلفة الإنتاج الفعلية. |
| `cancelled` ملغى | تشغيل ملغى مع سبب نصي. إن كان `pending_approval`، يُعلَّم كملغى دون مساس بالمخزون؛ وإن كان `posted`، تُعكس حركات المخزون (المدخل النهائي أولاً ثم المصروفات). يُرفض الإلغاء إذا كان الناتج قد استُهلك لاحقًا في العمليات. |

## دفعة الإنتاج

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> planned : تخطيط (التحقق من توافر المواد)
  draft --> in_production : أول تعبئة مباشرة
  draft --> cancelled : إلغاء (batch.create)
  planned --> in_production : أول تعبئة (batch.create)
  planned --> cancelled : إلغاء (batch.create)
  in_production --> growing : إنهاء الإنتاج بعد البذر (batch.create)
  in_production --> cancelled : إلغاء مع عكس العمليات (batch.approve)
  growing --> cancelled : إلغاء مع عكس العمليات (batch.approve)
  cancelled --> [*]
```

> [!NOTE]
> في المرحلة 3a، تمتد دورة حياة الدفعة من `draft` إلى `growing`. أما الانتقالات اللاحقة (`growing` ← `quality_review` ← `ready` ← `closed`) فستدخل في المرحلة 4 مع فحوص الجودة وبرامج الرعاية.

| الحالة | المعنى |
|---|---|
| `draft` مسودة | بيانات الدفعة قابلة للتعديل بحرية (نوع الشجرة، نوع الساشي، الوصفة الإرشادية، الساشيات المخططة، الموقع، التاريخ المستهدف). |
| `planned` مخططة | جرى فحص توافر الموارد (الركيزة، الساشيات، البذور المطلوبة مقابل المخزون المتاح في المشتل؛ والنقص يظهر كتنبيهات بصرية دون منع الحفظ). قابلة للتعديل. |
| `in_production` قيد الإنتاج | اعتُمدت أول عملية تعبئة فعلية. تُقفل بيانات الرأس الأساسية؛ وتستقبل الدفعة عمليات تعبئة وبذر متتابعة على مدار عدة أيام. |
| `growing` قيد النمو | نُفّذ إجراء «إنهاء الإنتاج» بعد تسجيل عملية بذر واحدة معتمدة على الأقل. تغادر الدفعة مرحلة ورشة الإنتاج إلى مرحلة النمو والرعاية في المشتل. |
| `cancelled` ملغاة | أُلغيت الدفعة بسبب نصي إلزامي. إن كانت `draft` أو `planned`، فالإلغاء بسيط. وإن كانت `in_production` أو `growing`، يتطلب الإلغاء `batch.approve` ويعكس ذريًا جميع عمليات التعبئة والبذر المسجلة. |

## عمليات الدفعة

```mermaid
stateDiagram-v2
  [*] --> posted : إدخال واعتماد فوري
  posted --> cancelled : إلغاء بالحركة العكسية (batch.create)
  cancelled --> [*]
```

| الحالة | المعنى |
|---|---|
| `posted` معتمدة | عملية تعبئة أو بذر معتمدة فور إدخالها، مع ترحيل مجموعة حركات المخزون `production_out` (استهلاك الساشيات والركيزة، أو البذور). |
| `cancelled` ملغاة | عملية معكوسة بسبب نصي إلزامي (`cancel_reason`). تنشئ مجموعة حركات عكسية (`reversal_group_id`) وتعيد ضبط عدادات الدفعة فورًا (`filledGood`, `filledDamaged`, `sown`, `resown`). تُرفض إذا كان المخزون غير كافٍ. |

## طلب البيع

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> confirmed
  draft --> cancelled
  confirmed --> partially_delivered
  confirmed --> delivered
  confirmed --> cancelled
  partially_delivered --> delivered
  delivered --> [*]
  cancelled --> [*]
```

- عند التأكيد تُحجز الكميات حسب السياسة `sales.reserve_on`.
- يجب الفصل بين: الكمية المطلوبة، المحجوزة، المسلّمة فعليًا، والمتبقية.
- الطلب لا يصبح «مسلّمًا» عند تسليم جزء منه فقط.

## التسليم

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> prepared
  draft --> cancelled
  prepared --> dispatched
  prepared --> cancelled
  dispatched --> delivered
  delivered --> [*]
  cancelled --> [*]
```

- الإلغاء ممكن فقط قبل خروج الشحنة (`dispatched`).
- عند `dispatched` تُخصم الكمية من `nursery_stock` ويُحرَّر الحجز المقابل.

## جدول الانتقالات والشروط والصلاحيات

| الكيان | الانتقال | الشرط | الصلاحية |
|---|---|---|---|
| تشغيل | إنشاء ← posted | مواد صالحة، مادة الناتج تختلف عن المدخلات، الناتج الصالح ≤ إجمالي المدخلات، وصفة معتمدة، لا تجاوز أو تجاوز مسموح به حسب سياسة `allow` | `batch.create` |
| تشغيل | إنشاء ← pending_approval | تجاوز استهلاك مكون تحت سياسة `needs_approval`؛ لا حركات مخزون مرحلة | `batch.create` |
| تشغيل | pending_approval ← posted | اعتماد التجاوز؛ يرحل حركات خصم المخزون وإدخال الناتج مقيّمًا حسب المخزون الحالي | `batch.approve` |
| تشغيل | pending_approval ← cancelled | رفض التجاوز مع سبب نصي؛ لا حركات مخزون لعكسها | `batch.approve` |
| تشغيل | posted ← cancelled | سبب نصي إلزامي؛ الناتج النهائي لم يُستهلك في العمليات؛ تُعكس حركة الإدخال ثم الصرف | `batch.create` |
| دفعة | draft ← planned | فحص إرشادي لتوافر الموارد (الركيزة، الساشيات، البذور) | `batch.create` |
| دفعة | draft/planned ← in_production | أول تعبئة معتمدة بساشيات سليمة أو تالفة > 0 | `batch.create` |
| دفعة | in_production ← growing | إجراء «إنهاء الإنتاج»؛ يشترط وجود عملية بذر معتمدة واحدة على الأقل في الدفعة | `batch.create` |
| دفعة | draft/planned ← cancelled | إلغاء دفعة قبل بدء عملياتها | `batch.create` |
| دفعة | in_production/growing ← cancelled | سبب نصي إلزامي؛ يعكس ذريًا جميع عمليات التعبئة والبذر المسجلة في الدفعة | `batch.approve` |
| عملية | إنشاء ← posted | التعبئة: سليمة أو تالفة > 0، توفر المخزون. البذر: ساشيات مبذورة ≤ المعبأة المتاحة (يُستثنى إعادة البذر)، دفعة بذور صالحة | `batch.create` |
| عملية | posted ← cancelled | سبب إلزامي؛ يعكس مجموعة حركات المخزون؛ يعيد حساب إجماليات الدفعة | `batch.create` |
| طلب بيع | draft ← confirmed | الكمية ≤ المتاح بعد الحجوزات | `sales.create` |
| تسليم | prepared ← dispatched | الكمية ≤ المتبقي في الطلب المؤكد | `delivery.approve` |
