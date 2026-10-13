---
title: الحالات والانتقالات
lang: ar
---

# الحالات والانتقالات

## المبادئ

- لا يُستعمل حقل حالة واحد لتمثيل كل التفاصيل: للدفعة حالة عامة، ولكل عملية حالة مستقلة، مع سجل تاريخي للانتقالات (`batch_status_history`).
- آلة الحالات معرّفة في `packages/domain/batch-machine` كدوال صافية، وتُختبر بالكامل.
- كل انتقال يُفحص في الخادم: الشرط (guard) + الصلاحية + تسجيل في سجل التدقيق.
- أسماء الحالات في الكود بالإنجليزية؛ الواجهة تعرضها مترجمة.

## دفعة الإنتاج

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> planned
  draft --> cancelled
  planned --> in_production
  planned --> cancelled
  in_production --> growing
  in_production --> cancelled
  growing --> cancelled
  quality_review --> cancelled
  ready --> cancelled
  growing --> quality_review
  quality_review --> growing
  quality_review --> ready
  ready --> closed
  closed --> [*]
  cancelled --> [*]
```

| الحالة | المعنى |
|---|---|
| `draft` مسودة | بيانات الخطة قابلة للتعديل |
| `planned` مخططة | اعتُمدت الكميات والوصفة والمواد المطلوبة |
| `in_production` قيد الإنتاج | بدأت أول عملية فعلية (غربلة، خلط، تعبئة، بذر) |
| `growing` قيد النمو | اكتمل البذر وانتقلت الدفعة إلى الرعاية |
| `quality_review` مراجعة الجودة | يجري فحص الشتلات وتحديد المقبول والمرفوض |
| `ready` جاهزة | الشتلات الصالحة متاحة للحجز والبيع (ليس بالضرورة مباعة) |
| `closed` مغلقة | انتهت الدفعة وسُوّيت الكميات والتكاليف |
| `cancelled` ملغاة | أُلغيت مع الاحتفاظ بالسجل |

**الدفعات الفرعية:** التقسيم ينشئ دفعات أبناء تحمل `parent_batch_id`، وتُوزَّع التكلفة المتراكمة بالتناسب مع عدد الساشيات.

## العمليات

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> in_progress
  pending --> cancelled
  in_progress --> completed
  in_progress --> blocked
  blocked --> in_progress
  in_progress --> cancelled
  completed --> [*]
  cancelled --> [*]
```

- تنطبق على: الغربلة، الخلط، التعبئة، البذر، الرعاية، الفرز.
- **إتمام العملية** يرحّل حركات المخزون وإدخالات العمل في معاملة واحدة.
- لا يُسمح بالإتمام دون البيانات الإلزامية، ولا يُصرف المخزون مرتين عند إعادة إرسال طلب الإتمام (مفتاح عدم التكرار).
- إلغاء عملية مكتملة ينشئ حركات عكسية؛ لا تُحذف الحركات الأصلية.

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
| دفعة | draft → planned | النوع، نوع الساشي، إصدار الوصفة، الكمية المخططة محددة؛ التحقق من توافر المواد | `batch.approve` |
| دفعة | planned → in_production | بدء أول عملية | `batch.create` |
| دفعة | in_production → growing | اعتماد عملية البذر | `batch.approve` |
| دفعة | growing → quality_review | طلب فحص | `quality.approve` |
| دفعة | quality_review → growing | الحاجة لمتابعة النمو أو إعادة الفحص | `quality.approve` |
| دفعة | quality_review → ready | فحص معتمد بعدد سليم > 0؛ الكمية تدخل `nursery_stock` | `quality.approve` |
| دفعة | ready → closed | لا رصيد متبقٍ، أو إغلاق يدوي مع ملاحظة تسوية | `batch.approve` |
| دفعة | draft/planned → cancelled | لا شيء | `batch.create` |
| دفعة | in_production/growing/quality_review/ready → cancelled | عكس أو إتلاف المواد والشتلات المتبقية مع توثيق السبب؛ تُشطب التكلفة المتراكمة كخسارة | `batch.approve` + `stock.adjust` |
| عملية | in_progress → completed | البيانات الإلزامية كاملة؛ الأرصدة كافية | حسب نوع العملية |
| طلب بيع | draft → confirmed | الكمية ≤ المتاح بعد الحجوزات | `sales.create` |
| تسليم | prepared → dispatched | الكمية ≤ المتبقي في الطلب المؤكد | `delivery.approve` |
