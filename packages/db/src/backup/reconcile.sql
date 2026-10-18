-- name: table_counts
select 'audit_logs' as table_name, count(*)::bigint as row_count from audit_logs
union all
select 'batch_operations', count(*)::bigint from batch_operations
union all
select 'care_records', count(*)::bigint from care_records
union all
select 'customer_payments', count(*)::bigint from customer_payments
union all
select 'customers', count(*)::bigint from customers
union all
select 'deliveries', count(*)::bigint from deliveries
union all
select 'delivery_items', count(*)::bigint from delivery_items
union all
select 'expenses', count(*)::bigint from expenses
union all
select 'invoices', count(*)::bigint from invoices
union all
select 'labor_entries', count(*)::bigint from labor_entries
union all
select 'nursery_stock', count(*)::bigint from nursery_stock
union all
select 'nursery_stock_movements', count(*)::bigint from nursery_stock_movements
union all
select 'overhead_allocation_lines', count(*)::bigint from overhead_allocation_lines
union all
select 'payment_allocations', count(*)::bigint from payment_allocations
union all
select 'production_batches', count(*)::bigint from production_batches
union all
select 'quality_checks', count(*)::bigint from quality_checks
union all
select 'sales_items', count(*)::bigint from sales_items
union all
select 'sales_orders', count(*)::bigint from sales_orders
union all
select 'sales_returns', count(*)::bigint from sales_returns
union all
select 'stock_balances', count(*)::bigint from stock_balances
union all
select 'stock_movements', count(*)::bigint from stock_movements
union all
select 'tenants', count(*)::bigint from tenants
union all
select 'wage_payments', count(*)::bigint from wage_payments
order by table_name;

-- name: stock_cells
with balances as (
  select
    tenant_id,
    material_id,
    location_id,
    coalesce(sum(on_hand::numeric), 0)::numeric(14, 3) as balance_qty
  from stock_balances
  group by tenant_id, material_id, location_id
),
movements as (
  select
    tenant_id,
    material_id,
    location_id,
    coalesce(sum(qty::numeric), 0)::numeric(14, 3) as movement_qty
  from stock_movements
  group by tenant_id, material_id, location_id
)
select
  coalesce(b.tenant_id, m.tenant_id) as tenant_id,
  coalesce(b.material_id, m.material_id) as material_id,
  coalesce(b.location_id, m.location_id) as location_id,
  coalesce(b.balance_qty, 0)::numeric(14, 3) as balance_qty,
  coalesce(m.movement_qty, 0)::numeric(14, 3) as movement_qty
from balances b
full outer join movements m on
  b.tenant_id = m.tenant_id
  and b.material_id = m.material_id
  and b.location_id = m.location_id
order by tenant_id, material_id, location_id;

-- name: nursery_cells
with balances as (
  select
    tenant_id,
    batch_id,
    location_id,
    coalesce(sum(on_hand), 0)::bigint as on_hand,
    coalesce(sum(reserved), 0)::bigint as reserved
  from nursery_stock
  group by tenant_id, batch_id, location_id
),
movements as (
  select
    tenant_id,
    batch_id,
    location_id,
    coalesce(sum(qty), 0)::bigint as movement_qty
  from nursery_stock_movements
  group by tenant_id, batch_id, location_id
),
reservations as (
  select
    tenant_id,
    batch_id,
    location_id,
    coalesce(sum(qty), 0)::bigint as reserved_qty
  from sales_reservations
  group by tenant_id, batch_id, location_id
),
keys as (
  select tenant_id, batch_id, location_id from balances
  union
  select tenant_id, batch_id, location_id from movements
  union
  select tenant_id, batch_id, location_id from reservations
)
select
  k.tenant_id,
  k.batch_id,
  k.location_id,
  coalesce(b.on_hand, 0)::bigint as on_hand,
  coalesce(b.reserved, 0)::bigint as reserved,
  coalesce(m.movement_qty, 0)::bigint as movement_qty,
  coalesce(r.reserved_qty, 0)::bigint as reserved_qty
from keys k
left join balances b on
  k.tenant_id = b.tenant_id
  and k.batch_id = b.batch_id
  and k.location_id = b.location_id
left join movements m on
  k.tenant_id = m.tenant_id
  and k.batch_id = m.batch_id
  and k.location_id = m.location_id
left join reservations r on
  k.tenant_id = r.tenant_id
  and k.batch_id = r.batch_id
  and k.location_id = r.location_id
order by k.tenant_id, k.batch_id, k.location_id;

-- name: money_totals
select
  t.id as tenant_id,
  coalesce((select sum(sm.value) from stock_movements sm where sm.tenant_id = t.id), 0)::bigint as stock_value,
  coalesce((select sum(le.amount + le.bonus) from labor_entries le where le.tenant_id = t.id and le.status = 'approved'), 0)::bigint as approved_labor,
  coalesce((select sum(e.amount) from expenses e where e.tenant_id = t.id), 0)::bigint as expenses,
  coalesce((select sum(oal.amount) from overhead_allocation_lines oal where oal.tenant_id = t.id), 0)::bigint as allocation_lines,
  coalesce((select sum(inv.total) from invoices inv where inv.tenant_id = t.id and inv.status = 'issued'), 0)::bigint as issued_invoices,
  coalesce((select sum(cp.amount) from customer_payments cp where cp.tenant_id = t.id), 0)::bigint as customer_payments,
  coalesce((select sum(sr.credit_amount) from sales_returns sr where sr.tenant_id = t.id), 0)::bigint as return_credits,
  coalesce((select sum(di.qty::bigint * coalesce(di.unit_cost_snapshot, 0)) from delivery_items di where di.tenant_id = t.id), 0)::bigint as delivery_cost
from tenants t
order by t.id;

-- name: order_lines
with dispatched_deliveries as (
  select
    di.item_id,
    coalesce(sum(di.qty), 0)::bigint as dispatched_delivery_qty
  from delivery_items di
  join deliveries d on d.id = di.delivery_id
  where d.status in ('dispatched', 'delivered')
  group by di.item_id
)
select
  si.tenant_id,
  si.order_id,
  si.id as item_id,
  si.qty::bigint as qty,
  si.reserved_qty::bigint as reserved_qty,
  si.dispatched_qty::bigint as dispatched_qty,
  si.returned_qty::bigint as returned_qty,
  coalesce(dd.dispatched_delivery_qty, 0)::bigint as dispatched_delivery_qty
from sales_items si
left join dispatched_deliveries dd on dd.item_id = si.id
order by si.tenant_id, si.order_id, si.id;

-- name: rls_tables
select
  c.relname as table_name
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where c.relrowsecurity
  and c.relforcerowsecurity
  and n.nspname = 'public'
order by c.relname;

-- name: triggers
select
  c.relname as table_name,
  t.tgname as trigger_name
from pg_trigger t
join pg_class c on c.oid = t.tgrelid
join pg_namespace n on n.oid = c.relnamespace
where not t.tgisinternal
  and n.nspname = 'public'
order by c.relname, t.tgname;
