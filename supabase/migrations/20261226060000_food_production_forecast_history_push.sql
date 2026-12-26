-- Хоолны тоо; хуучин түүхийг тусгаарлаж ачаалах; утасны мэдэгдэл. Зөвхөн нэмнэ, хуучин функц хэвээр ажиллана.
create table food_production.meal_counts (
  site_id uuid not null references food_production.sites (id), seq bigint generated always as identity,
  day date not null, meal text not null check (meal in ('Өглөө', 'Өдөр', 'Орой')),
  expected int check (expected between 0 and 10000), actual int check (actual between 0 and 10000), at timestamptz not null, by text not null,
  primary key (site_id, day, meal)
);

create or replace function food_production.site_tables() returns text[] language sql immutable set search_path = '' as $$
  select array['positions', 'position_access', 'employees', 'employee_certs', 'shifts', 'suppliers', 'ingredients', 'recipes', 'menu_plans', 'meal_counts',
    'production_orders', 'quality_checks', 'dish_temps', 'purchase_orders', 'supplier_docs', 'stock_moves', 'stock_counts', 'kitchen_slips', 'kitchen_moves', 'kitchen_counts', 'kitchen_days',
    'temperature_points', 'temperature_logs', 'food_samples',
    'duty_logs', 'contracts', 'self_checks', 'violations', 'health_checks', 'equipment', 'maintenance', 'supplies', 'supply_moves', 'audit_log']
$$;

/* Тасалбарын өмнөх үлдэгдэл. Түүх өөрөө хүснэгтдээ бүтнээрээ үлдэнэ; энэ нь зөвхөн дахин бодож болох хуулбар. */
create table food_production.openings (
  site_id uuid primary key references food_production.sites (id), day date not null check (extract(isodow from day) = 1), rows jsonb not null
);

/* `p_all` эсвэл тасалбаргүй бол бүх түүх. Үгүй бол тасалбараас хойших бүртгэл + дуусаагүй хуучин ажил + өмнөх үлдэгдэл. */
create function public.food_production_load(p_site uuid, p_all boolean) returns jsonb language plpgsql stable set search_path = '' as $$
declare t text; rows jsonb; data jsonb := '{}'; site food_production.sites; o food_production.openings;
begin
  select * into o from food_production.openings where site_id = p_site;
  if p_all or o.day is null then return public.food_production_load_site(p_site) || jsonb_build_object('since', null); end if;
  select * into strict site from food_production.sites where id = p_site;
  foreach t in array food_production.site_tables() loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x) - ''site_id'' - ''seq'' order by x.seq), ''[]'') from (select * from food_production.%I where site_id = $1 %s) x', t, case
      when t = 'audit_log' then 'order by seq desc limit 500'
      when t = 'production_orders' then 'and (day >= $2 or status in (''planned'', ''started''))'
      when t = 'kitchen_slips' then 'and (day >= $2 or status = ''sent'')'
      when t = 'kitchen_days' then 'and (day >= $2 or closed_at is null)'
      when t = 'food_samples' then 'and (taken_day >= $2 or discarded_day is null)'
      when t in ('shifts', 'meal_counts', 'quality_checks', 'dish_temps', 'stock_moves', 'stock_counts', 'kitchen_moves', 'kitchen_counts', 'temperature_logs', 'health_checks', 'supply_moves') then 'and day >= $2'
      else '' end) into rows using p_site, o.day;
    data := data || jsonb_build_object(t, coalesce(o.rows -> t, '[]') || rows);
  end loop;
  return jsonb_build_object('version', site.version, 'settings', site.settings, 'tables', data, 'since', o.day);
end $$;
create function public.food_production_version(p_site uuid) returns bigint language sql stable set search_path = '' as $$
  select version from food_production.sites where id = p_site
$$;
create function public.food_production_save_opening(p_site uuid, p_day date, p_rows jsonb) returns void language sql set search_path = '' as $$
  insert into food_production.openings (site_id, day, rows) values (p_site, p_day, p_rows)
  on conflict (site_id) do update set day = excluded.day, rows = excluded.rows where excluded.day > food_production.openings.day
$$;

/* Утасны мэдэгдэл: төхөөрөмж бүр нэг мөр. `notices`: аль анхааруулгыг хэнд аль хэдийн илгээсэн. */
create table food_production.push_devices (
  endpoint text primary key check (length(endpoint) <= 1000), site_id uuid not null, employee_id text not null,
  p256dh text not null check (length(p256dh) <= 200), auth text not null check (length(auth) <= 100), at timestamptz not null default now(),
  foreign key (site_id, employee_id) references food_production.employees deferrable initially deferred
);
create index push_devices_site on food_production.push_devices (site_id, employee_id);
create table food_production.notices (
  site_id uuid not null references food_production.sites (id), employee_id text not null, key text not null, at timestamptz not null default now(),
  primary key (site_id, employee_id, key)
);
create function public.food_production_add_device(p_site uuid, p_employee text, p_endpoint text, p_p256dh text, p_auth text) returns void language sql set search_path = '' as $$
  insert into food_production.push_devices (site_id, employee_id, endpoint, p256dh, auth) values (p_site, p_employee, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update set site_id = excluded.site_id, employee_id = excluded.employee_id, p256dh = excluded.p256dh, auth = excluded.auth, at = now()
$$;
create function public.food_production_remove_device(p_endpoint text) returns void language sql set search_path = '' as $$
  delete from food_production.push_devices where endpoint = p_endpoint
$$;
/* Зөвхөн идэвхтэй ажилтны төхөөрөмж */
create function public.food_production_devices(p_site uuid) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('employeeId', d.employee_id, 'endpoint', d.endpoint, 'p256dh', d.p256dh, 'auth', d.auth)), '[]')
  from food_production.push_devices d join food_production.employees e on e.site_id = d.site_id and e.id = d.employee_id
  where d.site_id = p_site and e.status = 'ACTIVE'
$$;
create function public.food_production_push_sites() returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(distinct site_id), '[]') from food_production.push_devices
$$;
/* Одоо хүчинтэй анхааруулгуудаас шинийг нь буцаана. Арилсныг мартана: дахин гарвал дахин мэдэгдэнэ. */
create function public.food_production_claim_notices(p_site uuid, p_employee text, p_keys jsonb) returns jsonb language plpgsql set search_path = '' as $$
declare fresh jsonb;
begin
  delete from food_production.notices n where n.site_id = p_site and n.employee_id = p_employee and not p_keys ? n.key;
  with added as (
    insert into food_production.notices (site_id, employee_id, key) select p_site, p_employee, k from jsonb_array_elements_text(p_keys) k on conflict do nothing returning key
  ) select coalesce(jsonb_agg(key), '[]') into fresh from added;
  return fresh;
end $$;

do $$ declare t text; f regprocedure; begin
  foreach t in array array['meal_counts', 'openings', 'push_devices', 'notices'] loop
    execute format('alter table food_production.%I enable row level security', t);
    execute format('grant select, insert, update, delete on food_production.%I to service_role', t);
  end loop;
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname in ('food_production_load', 'food_production_version', 'food_production_save_opening', 'food_production_add_device', 'food_production_remove_device', 'food_production_devices', 'food_production_push_sites', 'food_production_claim_notices') loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
grant usage on all sequences in schema food_production to service_role;
