-- Хоолны гүний хэмийн бүртгэл (болсон, олгох үед), бараа хүлээн авах шалгалт.
create table food_production.dish_temps (
  site_id uuid not null, seq bigint generated always as identity,
  id text not null, at timestamptz not null, day date not null, order_id text not null, stage text not null check (stage in ('cook', 'serve')),
  temp numeric not null, ok boolean not null, action text, by text not null,
  primary key (site_id, id), check (ok or action is not null),
  foreign key (site_id, order_id) references food_production.production_orders deferrable initially deferred
);
create trigger keep_records before update or delete on food_production.dish_temps for each row execute function food_production.keep_records();

alter table food_production.purchase_orders add column receive_checks jsonb not null default '[]';

-- Нэг ч порц гараагүй бол олгох хэм байхгүй
alter table food_production.production_orders drop constraint production_orders_check1,
  add constraint done_is_complete check (status <> 'done' or (made is not null and served is not null and (served = 0 or serve_temp is not null)));

create or replace function food_production.site_tables() returns text[] language sql immutable set search_path = '' as $$
  select array['positions', 'position_access', 'employees', 'employee_certs', 'shifts', 'suppliers', 'ingredients', 'recipes', 'menu_plans',
    'production_orders', 'quality_checks', 'dish_temps', 'purchase_orders', 'stock_moves', 'stock_counts', 'kitchen_slips', 'kitchen_moves', 'kitchen_counts', 'kitchen_days',
    'temperature_points', 'temperature_logs', 'food_samples',
    'duty_logs', 'contracts', 'self_checks', 'violations', 'health_checks', 'equipment', 'maintenance', 'supplies', 'supply_moves', 'audit_log']
$$;

alter table food_production.dish_temps enable row level security;
grant select, insert, update, delete on food_production.dish_temps to service_role;
grant usage on all sequences in schema food_production to service_role;
