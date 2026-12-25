-- Зөрчил (илрүүлэх → засах → шалгаж хаах), ажилчдын өдрийн үзлэг. Зөвхөн нэмнэ.
create table food_production.violations (
  site_id uuid not null references food_production.sites (id), seq bigint generated always as identity,
  id text not null, at timestamptz not null, day date not null, text text not null, source_id text, owner_id text, due_day date not null, by text not null,
  fix text, fixed_by text, fixed_day date, returned text, verified_by text, verified_day date,
  primary key (site_id, id), check ((fixed_by is null) = (fixed_day is null) and (fixed_by is null) = (fix is null)),
  check ((verified_by is null) = (verified_day is null)), check (verified_by is null or (fixed_by is not null and verified_by <> fixed_by))
);
create table food_production.health_checks (
  site_id uuid not null references food_production.sites (id), seq bigint generated always as identity,
  id text not null, at timestamptz not null, day date not null, employee_id text not null, ok boolean not null, by text not null,
  primary key (site_id, id)
);

/* Хаасан зөрчил, илрүүлсэн бичвэр өөрчлөгдөхгүй */
create function food_production.keep_violations() returns trigger language plpgsql set search_path = '' as $$
declare fixing text[] := array['fix', 'fixed_by', 'fixed_day', 'returned', 'verified_by', 'verified_day'];
begin
  if tg_op = 'DELETE' or old.verified_by is not null or to_jsonb(new) - fixing <> to_jsonb(old) - fixing then
    raise exception 'Зөрчлийн бүртгэлийг өөрчлөхгүй';
  end if;
  return new;
end $$;
create trigger keep_violations before update or delete on food_production.violations for each row execute function food_production.keep_violations();
create trigger keep_records before update or delete on food_production.health_checks for each row execute function food_production.keep_records();

create or replace function food_production.site_tables() returns text[] language sql immutable set search_path = '' as $$
  select array['positions', 'position_access', 'employees', 'employee_certs', 'shifts', 'suppliers', 'ingredients', 'recipes', 'menu_plans',
    'production_orders', 'purchase_orders', 'stock_moves', 'stock_counts', 'kitchen_slips', 'kitchen_moves', 'kitchen_counts', 'kitchen_days',
    'temperature_points', 'temperature_logs', 'food_samples',
    'duty_logs', 'contracts', 'self_checks', 'violations', 'health_checks', 'equipment', 'maintenance', 'supplies', 'supply_moves', 'audit_log']
$$;

alter table food_production.violations enable row level security;
alter table food_production.health_checks enable row level security;
grant select, insert, update, delete on food_production.violations, food_production.health_checks to service_role;
grant usage on all sequences in schema food_production to service_role;
revoke execute on function food_production.keep_violations() from public, anon, authenticated;
grant execute on function food_production.keep_violations() to service_role;
