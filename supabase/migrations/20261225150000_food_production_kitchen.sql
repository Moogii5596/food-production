-- Гал тогооны үлдэгдэл, дээд үлдэгдэл, автомат захиалга. Зөвхөн нэмнэ.

alter table food_production.ingredients add column max_stock numeric not null default 0 check (max_stock = 0 or max_stock > min_stock);
alter table food_production.purchase_orders add column auto boolean not null default false;
alter table food_production.stock_moves add column slip_id text;

/* Нярав олгоно → гал тогоо хүлээж авна */
create table food_production.kitchen_slips (
  site_id uuid not null references food_production.sites (id), seq bigint generated always as identity,
  id text not null, at timestamptz not null, day date not null, lines jsonb not null,
  status text not null check (status in ('sent', 'received', 'cancelled')),
  sent_by text not null, received_by text, received_at timestamptz, note text,
  primary key (site_id, id),
  check (received_by <> sent_by), check ((status = 'received') = (received_by is not null))
);
create table food_production.kitchen_moves (
  site_id uuid not null, seq bigint generated always as identity,
  id text not null, at timestamptz not null, day date not null, type text not null check (type in ('receipt', 'use', 'return', 'count', 'waste')),
  ingredient_id text not null, qty numeric not null, unit_cost numeric not null, order_id text, reason text, by text not null,
  primary key (site_id, id),
  foreign key (site_id, ingredient_id) references food_production.ingredients deferrable initially deferred,
  foreign key (site_id, order_id) references food_production.production_orders deferrable initially deferred
);
create table food_production.kitchen_counts (
  site_id uuid not null references food_production.sites (id), seq bigint generated always as identity,
  id text not null, at timestamptz not null, day date not null, by text not null, kind text not null check (kind in ('day', 'shift')), lines jsonb not null,
  accepted_by text, accepted_at timestamptz,
  primary key (site_id, id), check (accepted_by <> by)
);
alter table food_production.stock_moves add foreign key (site_id, slip_id) references food_production.kitchen_slips deferrable initially deferred;

/* Хөдөлгөөн, хаагдсан олголт, хүлээж авсан тооллогыг өөрчлөхгүй */
create trigger keep_records before update or delete on food_production.kitchen_moves for each row execute function food_production.keep_records();
create function food_production.keep_kitchen_records() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'Гал тогооны бүртгэлийг өөрчлөхгүй'; end if;
  if tg_table_name = 'kitchen_slips' and to_jsonb(old) ->> 'status' <> 'sent' then raise exception 'Хаагдсан олголтыг өөрчлөхгүй'; end if;
  if tg_table_name = 'kitchen_counts' and (to_jsonb(old) ->> 'accepted_by' is not null
      or to_jsonb(new) - array['accepted_by', 'accepted_at'] <> to_jsonb(old) - array['accepted_by', 'accepted_at']) then raise exception 'Тооллогыг өөрчлөхгүй'; end if;
  return new;
end $$;
create trigger keep_kitchen_records before update or delete on food_production.kitchen_slips for each row execute function food_production.keep_kitchen_records();
create trigger keep_kitchen_records before update or delete on food_production.kitchen_counts for each row execute function food_production.keep_kitchen_records();

create or replace function food_production.site_tables() returns text[] language sql immutable set search_path = '' as $$
  select array['positions', 'position_access', 'employees', 'employee_certs', 'shifts', 'suppliers', 'ingredients', 'recipes', 'menu_plans',
    'production_orders', 'purchase_orders', 'stock_moves', 'stock_counts', 'kitchen_slips', 'kitchen_moves', 'kitchen_counts',
    'temperature_points', 'temperature_logs', 'food_samples',
    'duty_logs', 'contracts', 'self_checks', 'equipment', 'maintenance', 'supplies', 'supply_moves', 'audit_log']
$$;

/* Нярав жор, норм, цэс, хоолны нэр харахгүй. Гараар өөрчилсөн эрхийг хөндөхгүй. */
update food_production.position_access set levels = array['none', 'none', 'none', 'none', 'none', 'edit', 'edit', 'none', 'none', 'edit']
  where position_id = 'storekeeper' and levels = array['none', 'none', 'view', 'view', 'view', 'edit', 'edit', 'view', 'none', 'edit'];

do $$ declare t text; begin
  foreach t in array array['kitchen_slips', 'kitchen_moves', 'kitchen_counts'] loop
    execute format('alter table food_production.%I enable row level security', t);
    execute format('grant select, insert, update, delete on food_production.%I to service_role', t);
  end loop;
end $$;
grant usage on all sequences in schema food_production to service_role;
revoke execute on function food_production.keep_kitchen_records() from public, anon, authenticated;
grant execute on function food_production.keep_kitchen_records() to service_role;
