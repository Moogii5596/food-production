-- Хоол үйлдвэрлэлийн өгөгдөл. Хүснэгт бүр байршлаар (site) тусгаарлагдана.
-- Дундын баазад: бүх хүснэгт `food_production` схемд. Бусад аппын `public` объект, эрхэд хүрэхгүй.
-- Хөтөч эдгээрт шууд хандахгүй: RLS асаалттай, policy байхгүй. Зөвхөн `food_production_api` функц service_role-оор ажиллана.

create schema food_production;

create table food_production.sites (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{2,40}$'),
  name text not null,
  settings jsonb,
  version bigint not null default 0,
  created_at timestamptz not null default now()
);

/* Нэвтрэх эрх ба ажилтны холбоо */
create table food_production.logins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  site_id uuid not null references food_production.sites (id),
  employee_id text not null,
  username text not null,
  must_change boolean not null default true,
  created_at timestamptz not null default now(),
  unique (site_id, employee_id),
  unique (site_id, username)
);

create table food_production.positions (
  site_id uuid not null references food_production.sites (id), seq bigint generated always as identity,
  id text not null, name text not null, is_active boolean not null,
  primary key (site_id, id)
);
create table food_production.position_access (
  site_id uuid not null, seq bigint generated always as identity,
  position_id text not null, levels text[] not null check (levels <@ array['none', 'view', 'edit', 'approve']),
  primary key (site_id, position_id),
  foreign key (site_id, position_id) references food_production.positions deferrable initially deferred
);
create table food_production.employees (
  site_id uuid not null, seq bigint generated always as identity,
  id text not null, employee_code text not null, last_name text, first_name text not null, position_id text not null,
  phone text, extra_phones text[] not null, email text,
  status text not null check (status in ('ACTIVE', 'INACTIVE', 'TERMINATED')),
  terminated_at date, termination_reason text, termination_note text, rehired_from_id text,
  primary key (site_id, id),
  foreign key (site_id, position_id) references food_production.positions deferrable initially deferred,
  foreign key (site_id, rehired_from_id) references food_production.employees deferrable initially deferred
);
-- Ажиллаж байгаа хоёр хүн нэг кодтой байж болохгүй
create unique index employees_live_code on food_production.employees (site_id, employee_code) where status <> 'TERMINATED';

-- Зөвхөн дуусах огноо. Онош, хариу хадгалахгүй.
create table food_production.employee_certs (
  site_id uuid not null, seq bigint generated always as identity,
  employee_id text not null, medical date, tb date, training date,
  primary key (site_id, employee_id),
  foreign key (site_id, employee_id) references food_production.employees deferrable initially deferred
);
create table food_production.shifts (
  site_id uuid not null, seq bigint generated always as identity,
  id text not null, employee_id text not null, day date not null, kind text not null check (kind in ('morning', 'evening', 'long')),
  worked_hours numeric check (worked_hours between 0 and 16),
  primary key (site_id, id), unique (site_id, employee_id, day) deferrable initially deferred,
  foreign key (site_id, employee_id) references food_production.employees deferrable initially deferred
);

create table food_production.suppliers (
  site_id uuid not null references food_production.sites (id), seq bigint generated always as identity,
  id text not null, name text not null, phone text not null,
  primary key (site_id, id)
);
create table food_production.ingredients (
  site_id uuid not null references food_production.sites (id), seq bigint generated always as identity,
  id text not null, name text not null, "group" text not null, unit text not null check (unit in ('г', 'мл', 'ш')),
  yield_rate numeric not null check (yield_rate > 0 and yield_rate <= 1), price_per_base numeric not null check (price_per_base > 0),
  min_stock numeric not null check (min_stock >= 0), allergens text[] not null, supplier_id text, prices jsonb not null,
  primary key (site_id, id),
  foreign key (site_id, supplier_id) references food_production.suppliers deferrable initially deferred
);
create table food_production.recipes (
  site_id uuid not null references food_production.sites (id), seq bigint generated always as identity,
  id text not null, version int not null, status text not null check (status in ('draft', 'approved', 'archived')),
  name text not null, category text not null, serve text not null check (serve in ('soup', 'hot', 'cold')),
  items jsonb not null, method text not null, minutes numeric, kcal numeric, approved_by text, approved_at date,
  primary key (site_id, id, version)
);
create unique index recipes_one_approved on food_production.recipes (site_id, id) where status = 'approved';

create table food_production.menu_plans (
  site_id uuid not null references food_production.sites (id), seq bigint generated always as identity,
  week_start date not null check (extract(isodow from week_start) = 1),
  status text not null check (status in ('draft', 'approved')), items jsonb not null, approved_by text,
  primary key (site_id, week_start)
);
create table food_production.production_orders (
  site_id uuid not null, seq bigint generated always as identity,
  id text not null, menu_item_id text not null, day date not null, meal text not null, recipe_id text not null, version int not null,
  portions int not null check (portions > 0), norm jsonb not null, norm_cost numeric not null, assignee_id text,
  status text not null check (status in ('planned', 'started', 'done', 'cancelled')),
  made int, served int, waste_reason text, serve_temp numeric, temp_action text, done_by text,
  primary key (site_id, id), check (served <= made), check (status <> 'done' or (made is not null and served is not null and serve_temp is not null)),
  foreign key (site_id, recipe_id, version) references food_production.recipes deferrable initially deferred,
  foreign key (site_id, assignee_id) references food_production.employees deferrable initially deferred
);

create table food_production.purchase_orders (
  site_id uuid not null, seq bigint generated always as identity,
  id text not null, no text not null, supplier_id text not null, due_day date not null, lines jsonb not null,
  status text not null check (status in ('draft', 'approved', 'received', 'paid', 'cancelled')),
  created_by text not null, approved_by text, received_by text, received_day date, quality_ok boolean, note text, paid_by text,
  primary key (site_id, id), unique (site_id, no),
  -- Баталсан, хүлээн авсан, төлсөн хүн тусдаа
  check (received_by <> approved_by), check (paid_by <> approved_by), check (paid_by <> received_by),
  foreign key (site_id, supplier_id) references food_production.suppliers deferrable initially deferred
);
create table food_production.stock_moves (
  site_id uuid not null, seq bigint generated always as identity,
  id text not null, at timestamptz not null, day date not null, type text not null check (type in ('receipt', 'issue', 'return', 'count', 'waste')),
  ingredient_id text not null, qty numeric not null, unit_cost numeric not null, expiry date, order_id text, purchase_id text, reason text, by text not null,
  primary key (site_id, id),
  foreign key (site_id, ingredient_id) references food_production.ingredients deferrable initially deferred,
  foreign key (site_id, order_id) references food_production.production_orders deferrable initially deferred,
  foreign key (site_id, purchase_id) references food_production.purchase_orders deferrable initially deferred
);
create table food_production.stock_counts (
  site_id uuid not null references food_production.sites (id), seq bigint generated always as identity,
  id text not null, day date not null, by text not null, lines jsonb not null,
  primary key (site_id, id)
);

create table food_production.temperature_points (
  site_id uuid not null references food_production.sites (id), seq bigint generated always as identity,
  id text not null, name text not null, min numeric, max numeric not null, source text not null,
  primary key (site_id, id)
);
create table food_production.temperature_logs (
  site_id uuid not null, seq bigint generated always as identity,
  id text not null, at timestamptz not null, day date not null, point_id text not null, temp numeric not null, ok boolean not null, action text, by text not null,
  primary key (site_id, id), check (ok or action is not null),
  foreign key (site_id, point_id) references food_production.temperature_points deferrable initially deferred
);
create table food_production.food_samples (
  site_id uuid not null, seq bigint generated always as identity,
  id text not null, order_id text not null, taken_day date not null, grams numeric not null, keep_until date not null, discarded_day date, by text not null,
  primary key (site_id, id), unique (site_id, order_id), check (discarded_day > keep_until),
  foreign key (site_id, order_id) references food_production.production_orders deferrable initially deferred
);
create table food_production.duty_logs (
  site_id uuid not null references food_production.sites (id), seq bigint generated always as identity,
  id text not null, duty_id text not null, day date not null, evidence text not null, by text not null,
  primary key (site_id, id)
);
create table food_production.contracts (
  site_id uuid not null references food_production.sites (id), seq bigint generated always as identity,
  id text not null, name text not null, party text not null, "from" date not null, "to" date not null check ("to" >= "from"),
  primary key (site_id, id)
);
create table food_production.self_checks (
  site_id uuid not null references food_production.sites (id), seq bigint generated always as identity,
  id text not null, day date not null, by text not null, answers jsonb not null,
  primary key (site_id, id)
);
create table food_production.audit_log (
  site_id uuid not null references food_production.sites (id), seq bigint generated always as identity primary key,
  at timestamptz not null, by text not null, text text not null
);
create index audit_log_site on food_production.audit_log (site_id, seq desc);

/* Бүртгэл засахгүй, устгахгүй */
create function food_production.keep_records() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception '% хүснэгтийн бүртгэлийг өөрчлөхгүй', tg_table_name;
end $$;
do $$ declare t text; begin
  foreach t in array array['stock_moves', 'stock_counts', 'temperature_logs', 'duty_logs', 'self_checks', 'audit_log'] loop
    execute format('create trigger keep_records before update or delete on food_production.%I for each row execute function food_production.keep_records()', t);
  end loop;
end $$;

/* Батлагдсан картын агуулга хэвээр: зөвхөн төлөв нь архив болно */
create function food_production.keep_approved_recipe() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.status <> 'draft' and (tg_op = 'DELETE' or (to_jsonb(new) - 'status') <> (to_jsonb(old) - 'status') or new.status = 'draft') then
    raise exception 'Батлагдсан картыг өөрчлөхгүй';
  end if;
  return case tg_op when 'DELETE' then old else new end;
end $$;
create trigger keep_approved_recipe before update or delete on food_production.recipes for each row execute function food_production.keep_approved_recipe();

create function food_production.site_tables() returns text[] language sql immutable set search_path = '' as $$
  select array['positions', 'position_access', 'employees', 'employee_certs', 'shifts', 'suppliers', 'ingredients', 'recipes', 'menu_plans',
    'production_orders', 'purchase_orders', 'stock_moves', 'stock_counts', 'temperature_points', 'temperature_logs', 'food_samples',
    'duty_logs', 'contracts', 'self_checks', 'audit_log']
$$;

/* Байршлын бүх өгөгдөл. Түүхийн сүүлийн 500 мөр. */
create function public.food_production_load_site(p_site uuid) returns jsonb language plpgsql stable set search_path = '' as $$
declare t text; rows jsonb; data jsonb := '{}'; site food_production.sites;
begin
  select * into strict site from food_production.sites where id = p_site;
  foreach t in array food_production.site_tables() loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x) - ''site_id'' - ''seq'' order by x.seq), ''[]'') from (select * from food_production.%I where site_id = $1 order by seq desc %s) x',
      t, case t when 'audit_log' then 'limit 500' else '' end) into rows using p_site;
    data := data || jsonb_build_object(t, rows);
  end loop;
  return jsonb_build_object('version', site.version, 'settings', site.settings, 'tables', data);
end $$;

/* Нэг командын бүх өөрчлөлтийг нэг дор хадгална. Хооронд нь өөр хүн хадгалсан бол null буцаана. */
create function public.food_production_save_site(p_site uuid, p_version bigint, p_settings jsonb, p_changes jsonb) returns bigint language plpgsql set search_path = '' as $$
declare t text; change jsonb; cols text; vals text; sets text; keys text; result bigint;
begin
  update food_production.sites set version = version + 1, settings = coalesce(p_settings, settings) where id = p_site and version = p_version returning version into result;
  if result is null then return null; end if;
  for t, change in select * from jsonb_each(p_changes) loop
    if not t = any (food_production.site_tables()) then raise exception 'Танихгүй хүснэгт: %', t; end if;
    select string_agg(quote_ident(a.attname), ', '), string_agg('r.' || quote_ident(a.attname), ', '), string_agg(format('%1$I = excluded.%1$I', a.attname), ', ')
      into cols, vals, sets from pg_catalog.pg_attribute a
      where a.attrelid = format('food_production.%I', t)::regclass and a.attnum > 0 and not a.attisdropped and a.attname not in ('site_id', 'seq');
    select string_agg(quote_ident(a.attname), ', ') into keys from pg_catalog.pg_index i join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
      where i.indrelid = format('food_production.%I', t)::regclass and i.indisprimary;
    if change ? 'remove' then
      execute format('delete from food_production.%I x using jsonb_array_elements($2) k where x.site_id = $1 and to_jsonb(x) @> k', t) using p_site, change -> 'remove';
    end if;
    if change ? 'put' then
      execute format('insert into food_production.%1$I (site_id, %2$s) select $1, %3$s from jsonb_array_elements($2) with ordinality e(v, n), jsonb_populate_record(null::food_production.%1$I, e.v) r order by e.n %4$s',
        t, cols, vals, case when keys = 'seq' then '' else format('on conflict (%s) do update set %s', keys, sets) end) using p_site, change -> 'put';
    end if;
  end loop;
  return result;
end $$;

/* Нэвтрэлт */
create function public.food_production_login(p_user uuid) returns jsonb language sql stable set search_path = '' as $$
  select to_jsonb(l) || jsonb_build_object('slug', s.slug) from food_production.logins l join food_production.sites s on s.id = l.site_id where l.user_id = p_user
$$;
create function public.food_production_logins(p_site uuid) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(l) order by l.created_at), '[]') from food_production.logins l where l.site_id = p_site
$$;
create function public.food_production_add_login(p_user uuid, p_site uuid, p_employee text, p_username text) returns void language sql set search_path = '' as $$
  insert into food_production.logins (user_id, site_id, employee_id, username) values (p_user, p_site, p_employee, p_username)
$$;
create function public.food_production_remove_login(p_user uuid) returns void language sql set search_path = '' as $$
  delete from food_production.logins where user_id = p_user
$$;
create function public.food_production_password_changed(p_user uuid) returns void language sql set search_path = '' as $$
  update food_production.logins set must_change = false where user_id = p_user
$$;

/* Эрх: зөвхөн service_role. Зөвхөн энд үүсгэсэн объектууд. */
do $$ declare t text; f regprocedure; begin
  foreach t in array food_production.site_tables() || array['sites', 'logins'] loop
    execute format('alter table food_production.%I enable row level security', t);
  end loop;
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p where p.pronamespace = 'food_production'::regnamespace
      or (p.pronamespace = 'public'::regnamespace and p.proname like 'food\_production\_%') loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
revoke all on schema food_production from public;
grant usage on schema food_production to service_role;
grant select, insert, update, delete on all tables in schema food_production to service_role;
grant usage on all sequences in schema food_production to service_role;
