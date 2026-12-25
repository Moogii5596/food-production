-- Аж ахуй: тоног төхөөрөмж, засвар, хүнсний бус бараа. Зөвхөн нэмнэ.

create table food_production.equipment (
  site_id uuid not null references food_production.sites (id), seq bigint generated always as identity,
  id text not null, name text not null, place text not null, serial text,
  service_days int check (service_days between 1 and 3650), added_day date not null, retired_day date,
  primary key (site_id, id)
);
create table food_production.maintenance (
  site_id uuid not null, seq bigint generated always as identity,
  id text not null, equipment_id text not null, kind text not null check (kind in ('repair', 'service')),
  day date not null, problem text not null, stopped boolean not null, reported_by text not null,
  done_day date check (done_day >= day), work text, cost numeric check (cost >= 0), done_by text,
  primary key (site_id, id),
  check ((done_day is null) = (work is null) and (done_day is null) = (cost is null) and (done_day is null) = (done_by is null)),
  foreign key (site_id, equipment_id) references food_production.equipment deferrable initially deferred
);
create table food_production.supplies (
  site_id uuid not null references food_production.sites (id), seq bigint generated always as identity,
  id text not null, name text not null, "group" text not null check ("group" in ('cleaning', 'utensil', 'clothing', 'other')),
  unit text not null, min_stock numeric not null check (min_stock >= 0), price numeric not null check (price >= 0),
  primary key (site_id, id)
);
create table food_production.supply_moves (
  site_id uuid not null, seq bigint generated always as identity,
  id text not null, at timestamptz not null, day date not null, type text not null check (type in ('receipt', 'issue', 'count', 'waste')),
  supply_id text not null, qty numeric not null, unit_cost numeric not null, employee_id text, note text, by text not null,
  primary key (site_id, id),
  foreign key (site_id, supply_id) references food_production.supplies deferrable initially deferred,
  foreign key (site_id, employee_id) references food_production.employees deferrable initially deferred
);

/* Хөдөлгөөнийг засахгүй. Хаагдсан засварыг өөрчлөхгүй. */
create trigger keep_records before update or delete on food_production.supply_moves for each row execute function food_production.keep_records();
create function food_production.keep_closed_repair() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' or old.done_day is not null then raise exception 'Засварын бүртгэлийг өөрчлөхгүй'; end if;
  return new;
end $$;
create trigger keep_closed_repair before update or delete on food_production.maintenance for each row execute function food_production.keep_closed_repair();

create or replace function food_production.site_tables() returns text[] language sql immutable set search_path = '' as $$
  select array['positions', 'position_access', 'employees', 'employee_certs', 'shifts', 'suppliers', 'ingredients', 'recipes', 'menu_plans',
    'production_orders', 'purchase_orders', 'stock_moves', 'stock_counts', 'temperature_points', 'temperature_logs', 'food_samples',
    'duty_logs', 'contracts', 'self_checks', 'equipment', 'maintenance', 'supplies', 'supply_moves', 'audit_log']
$$;

/* Эрх: 10 дахь багана нь «Аж ахуй». Нэвтрэх эрх олгох нь одоо «Ажилтан: батална» тул менежерт өгнө. */
update food_production.position_access set levels = levels || case position_id
  when 'director' then 'view' when 'production-manager' then 'approve' when 'head-chef' then 'view' when 'shift-lead' then 'view'
  when 'cook' then 'view' when 'storekeeper' then 'edit' when 'hygiene-officer' then 'view' when 'accountant' then 'view' else 'none' end
  where cardinality(levels) = 9;
update food_production.position_access set levels[1] = 'approve' where position_id = 'production-manager' and levels[1] = 'edit';

do $$ declare t text; begin
  foreach t in array array['equipment', 'maintenance', 'supplies', 'supply_moves'] loop
    execute format('alter table food_production.%I enable row level security', t);
    execute format('grant select, insert, update, delete on food_production.%I to service_role', t);
  end loop;
end $$;
grant usage on all sequences in schema food_production to service_role;
revoke execute on function food_production.keep_closed_repair() from public, anon, authenticated;
grant execute on function food_production.keep_closed_repair() to service_role;
