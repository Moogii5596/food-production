-- Гал тогооны өдрийн нээлт, ээлж хүлээлцэх чеклист, өдрийн хаалт. Зөвхөн нэмнэ.
alter table food_production.kitchen_counts add column checks jsonb not null default '[]', add column note text;

create table food_production.kitchen_days (
  site_id uuid not null references food_production.sites (id), seq bigint generated always as identity,
  id text not null, day date not null, opened_by text not null, opened_at timestamptz not null, open_checks jsonb not null, open_note text,
  closed_by text, closed_at timestamptz, close_checks jsonb not null, close_note text, uncounted int not null check (uncounted >= 0),
  primary key (site_id, id), check ((closed_by is null) = (closed_at is null))
);
create unique index kitchen_days_one_open on food_production.kitchen_days (site_id) where closed_at is null;

/* Хаасан өдөр, нээлтийн бүртгэл өөрчлөгдөхгүй */
create function food_production.keep_kitchen_days() returns trigger language plpgsql set search_path = '' as $$
declare closing text[] := array['closed_by', 'closed_at', 'close_checks', 'close_note', 'uncounted'];
begin
  if tg_op = 'DELETE' or old.closed_at is not null or to_jsonb(new) - closing <> to_jsonb(old) - closing then
    raise exception 'Гал тогооны өдрийн бүртгэлийг өөрчлөхгүй';
  end if;
  return new;
end $$;
create trigger keep_kitchen_days before update or delete on food_production.kitchen_days for each row execute function food_production.keep_kitchen_days();

create or replace function food_production.site_tables() returns text[] language sql immutable set search_path = '' as $$
  select array['positions', 'position_access', 'employees', 'employee_certs', 'shifts', 'suppliers', 'ingredients', 'recipes', 'menu_plans',
    'production_orders', 'purchase_orders', 'stock_moves', 'stock_counts', 'kitchen_slips', 'kitchen_moves', 'kitchen_counts', 'kitchen_days',
    'temperature_points', 'temperature_logs', 'food_samples',
    'duty_logs', 'contracts', 'self_checks', 'equipment', 'maintenance', 'supplies', 'supply_moves', 'audit_log']
$$;

alter table food_production.kitchen_days enable row level security;
grant select, insert, update, delete on food_production.kitchen_days to service_role;
grant usage on all sequences in schema food_production to service_role;
revoke execute on function food_production.keep_kitchen_days() from public, anon, authenticated;
grant execute on function food_production.keep_kitchen_days() to service_role;
