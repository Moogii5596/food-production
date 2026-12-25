-- Агуулахын чийглэг, хэмжих цэгийн удирдлага, олгохын өмнөх чанарын шалгалт. Зөвхөн нэмнэ.
alter table food_production.temperature_points
  add column min_humidity numeric, add column max_humidity numeric, add column since date not null default '2026-12-24', add column until date,
  add constraint humidity_range check ((min_humidity is null) = (max_humidity is null) and (min_humidity is null or min_humidity < max_humidity));
alter table food_production.temperature_logs add column humidity numeric check (humidity between 0 and 100);

insert into food_production.temperature_points (site_id, id, name, min, max, source, min_humidity, max_humidity, since)
  select distinct site_id, 'store', 'Хүнсний агуулах', 15, 22, 'А/406, 4-р бүлгийн 9', 30, 60, current_date from food_production.temperature_points
  on conflict do nothing;

create table food_production.quality_checks (
  site_id uuid not null, seq bigint generated always as identity,
  id text not null, at timestamptz not null, day date not null, order_id text not null, ok boolean not null, note text, by text not null,
  primary key (site_id, id), check (ok or note is not null),
  foreign key (site_id, order_id) references food_production.production_orders deferrable initially deferred
);
create trigger keep_records before update or delete on food_production.quality_checks for each row execute function food_production.keep_records();

create or replace function food_production.site_tables() returns text[] language sql immutable set search_path = '' as $$
  select array['positions', 'position_access', 'employees', 'employee_certs', 'shifts', 'suppliers', 'ingredients', 'recipes', 'menu_plans',
    'production_orders', 'quality_checks', 'purchase_orders', 'stock_moves', 'stock_counts', 'kitchen_slips', 'kitchen_moves', 'kitchen_counts', 'kitchen_days',
    'temperature_points', 'temperature_logs', 'food_samples',
    'duty_logs', 'contracts', 'self_checks', 'violations', 'health_checks', 'equipment', 'maintenance', 'supplies', 'supply_moves', 'audit_log']
$$;

alter table food_production.quality_checks enable row level security;
grant select, insert, update, delete on food_production.quality_checks to service_role;
grant usage on all sequences in schema food_production to service_role;
