-- Хоол үйлдвэрлэлийн өгөгдөл. Хүснэгт бүр байршлаар (site) тусгаарлагдана.
-- Хөтөч эдгээрт шууд хандахгүй: RLS асаалттай, policy байхгүй. Зөвхөн `api` функц service_role-оор ажиллана.

create table public.sites (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{2,40}$'),
  name text not null,
  settings jsonb,
  version bigint not null default 0,
  created_at timestamptz not null default now()
);

/* Нэвтрэх эрх ба ажилтны холбоо */
create table public.logins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  site_id uuid not null references public.sites (id),
  employee_id text not null,
  username text not null,
  must_change boolean not null default true,
  created_at timestamptz not null default now(),
  unique (site_id, employee_id),
  unique (site_id, username)
);

create table public.positions (
  site_id uuid not null references public.sites (id), seq bigint generated always as identity,
  id text not null, name text not null, is_active boolean not null,
  primary key (site_id, id)
);
create table public.position_access (
  site_id uuid not null, seq bigint generated always as identity,
  position_id text not null, levels text[] not null check (levels <@ array['none', 'view', 'edit', 'approve']),
  primary key (site_id, position_id),
  foreign key (site_id, position_id) references public.positions deferrable initially deferred
);
create table public.employees (
  site_id uuid not null, seq bigint generated always as identity,
  id text not null, employee_code text not null, last_name text, first_name text not null, position_id text not null,
  phone text, extra_phones text[] not null, email text,
  status text not null check (status in ('ACTIVE', 'INACTIVE', 'TERMINATED')),
  terminated_at date, termination_reason text, termination_note text, rehired_from_id text,
  primary key (site_id, id),
  foreign key (site_id, position_id) references public.positions deferrable initially deferred,
  foreign key (site_id, rehired_from_id) references public.employees deferrable initially deferred
);
-- Ажиллаж байгаа хоёр хүн нэг кодтой байж болохгүй
create unique index employees_live_code on public.employees (site_id, employee_code) where status <> 'TERMINATED';

-- Зөвхөн дуусах огноо. Онош, хариу хадгалахгүй.
create table public.employee_certs (
  site_id uuid not null, seq bigint generated always as identity,
  employee_id text not null, medical date, tb date, training date,
  primary key (site_id, employee_id),
  foreign key (site_id, employee_id) references public.employees deferrable initially deferred
);
create table public.shifts (
  site_id uuid not null, seq bigint generated always as identity,
  id text not null, employee_id text not null, day date not null, kind text not null check (kind in ('morning', 'evening', 'long')),
  worked_hours numeric check (worked_hours between 0 and 16),
  primary key (site_id, id), unique (site_id, employee_id, day) deferrable initially deferred,
  foreign key (site_id, employee_id) references public.employees deferrable initially deferred
);

create table public.suppliers (
  site_id uuid not null references public.sites (id), seq bigint generated always as identity,
  id text not null, name text not null, phone text not null,
  primary key (site_id, id)
);
create table public.ingredients (
  site_id uuid not null references public.sites (id), seq bigint generated always as identity,
  id text not null, name text not null, "group" text not null, unit text not null check (unit in ('г', 'мл', 'ш')),
  yield_rate numeric not null check (yield_rate > 0 and yield_rate <= 1), price_per_base numeric not null check (price_per_base > 0),
  min_stock numeric not null check (min_stock >= 0), allergens text[] not null, supplier_id text, prices jsonb not null,
  primary key (site_id, id),
  foreign key (site_id, supplier_id) references public.suppliers deferrable initially deferred
);
create table public.recipes (
  site_id uuid not null references public.sites (id), seq bigint generated always as identity,
  id text not null, version int not null, status text not null check (status in ('draft', 'approved', 'archived')),
  name text not null, category text not null, serve text not null check (serve in ('soup', 'hot', 'cold')),
  items jsonb not null, method text not null, minutes numeric, kcal numeric, approved_by text, approved_at date,
  primary key (site_id, id, version)
);
create unique index recipes_one_approved on public.recipes (site_id, id) where status = 'approved';

create table public.menu_plans (
  site_id uuid not null references public.sites (id), seq bigint generated always as identity,
  week_start date not null check (extract(isodow from week_start) = 1),
  status text not null check (status in ('draft', 'approved')), items jsonb not null, approved_by text,
  primary key (site_id, week_start)
);
create table public.production_orders (
  site_id uuid not null, seq bigint generated always as identity,
  id text not null, menu_item_id text not null, day date not null, meal text not null, recipe_id text not null, version int not null,
  portions int not null check (portions > 0), norm jsonb not null, norm_cost numeric not null, assignee_id text,
  status text not null check (status in ('planned', 'started', 'done', 'cancelled')),
  made int, served int, waste_reason text, serve_temp numeric, temp_action text, done_by text,
  primary key (site_id, id), check (served <= made), check (status <> 'done' or (made is not null and served is not null and serve_temp is not null)),
  foreign key (site_id, recipe_id, version) references public.recipes deferrable initially deferred,
  foreign key (site_id, assignee_id) references public.employees deferrable initially deferred
);

create table public.purchase_orders (
  site_id uuid not null, seq bigint generated always as identity,
  id text not null, no text not null, supplier_id text not null, due_day date not null, lines jsonb not null,
  status text not null check (status in ('draft', 'approved', 'received', 'paid', 'cancelled')),
  created_by text not null, approved_by text, received_by text, received_day date, quality_ok boolean, note text, paid_by text,
  primary key (site_id, id), unique (site_id, no),
  -- Баталсан, хүлээн авсан, төлсөн хүн тусдаа
  check (received_by <> approved_by), check (paid_by <> approved_by), check (paid_by <> received_by),
  foreign key (site_id, supplier_id) references public.suppliers deferrable initially deferred
);
create table public.stock_moves (
  site_id uuid not null, seq bigint generated always as identity,
  id text not null, at timestamptz not null, day date not null, type text not null check (type in ('receipt', 'issue', 'return', 'count', 'waste')),
  ingredient_id text not null, qty numeric not null, unit_cost numeric not null, expiry date, order_id text, purchase_id text, reason text, by text not null,
  primary key (site_id, id),
  foreign key (site_id, ingredient_id) references public.ingredients deferrable initially deferred,
  foreign key (site_id, order_id) references public.production_orders deferrable initially deferred,
  foreign key (site_id, purchase_id) references public.purchase_orders deferrable initially deferred
);
create table public.stock_counts (
  site_id uuid not null references public.sites (id), seq bigint generated always as identity,
  id text not null, day date not null, by text not null, lines jsonb not null,
  primary key (site_id, id)
);

create table public.temperature_points (
  site_id uuid not null references public.sites (id), seq bigint generated always as identity,
  id text not null, name text not null, min numeric, max numeric not null, source text not null,
  primary key (site_id, id)
);
create table public.temperature_logs (
  site_id uuid not null, seq bigint generated always as identity,
  id text not null, at timestamptz not null, day date not null, point_id text not null, temp numeric not null, ok boolean not null, action text, by text not null,
  primary key (site_id, id), check (ok or action is not null),
  foreign key (site_id, point_id) references public.temperature_points deferrable initially deferred
);
create table public.food_samples (
  site_id uuid not null, seq bigint generated always as identity,
  id text not null, order_id text not null, taken_day date not null, grams numeric not null, keep_until date not null, discarded_day date, by text not null,
  primary key (site_id, id), unique (site_id, order_id), check (discarded_day > keep_until),
  foreign key (site_id, order_id) references public.production_orders deferrable initially deferred
);
create table public.duty_logs (
  site_id uuid not null references public.sites (id), seq bigint generated always as identity,
  id text not null, duty_id text not null, day date not null, evidence text not null, by text not null,
  primary key (site_id, id)
);
create table public.contracts (
  site_id uuid not null references public.sites (id), seq bigint generated always as identity,
  id text not null, name text not null, party text not null, "from" date not null, "to" date not null check ("to" >= "from"),
  primary key (site_id, id)
);
create table public.self_checks (
  site_id uuid not null references public.sites (id), seq bigint generated always as identity,
  id text not null, day date not null, by text not null, answers jsonb not null,
  primary key (site_id, id)
);
create table public.audit_log (
  site_id uuid not null references public.sites (id), seq bigint generated always as identity primary key,
  at timestamptz not null, by text not null, text text not null
);
create index audit_log_site on public.audit_log (site_id, seq desc);

/* Бүртгэл засахгүй, устгахгүй */
create function public.keep_records() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception '% хүснэгтийн бүртгэлийг өөрчлөхгүй', tg_table_name;
end $$;
do $$ declare t text; begin
  foreach t in array array['stock_moves', 'stock_counts', 'temperature_logs', 'duty_logs', 'self_checks', 'audit_log'] loop
    execute format('create trigger keep_records before update or delete on public.%I for each row execute function public.keep_records()', t);
  end loop;
end $$;

/* Батлагдсан картын агуулга хэвээр: зөвхөн төлөв нь архив болно */
create function public.keep_approved_recipe() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.status <> 'draft' and (tg_op = 'DELETE' or (to_jsonb(new) - 'status') <> (to_jsonb(old) - 'status') or new.status = 'draft') then
    raise exception 'Батлагдсан картыг өөрчлөхгүй';
  end if;
  return case tg_op when 'DELETE' then old else new end;
end $$;
create trigger keep_approved_recipe before update or delete on public.recipes for each row execute function public.keep_approved_recipe();

create function public.site_tables() returns text[] language sql immutable set search_path = '' as $$
  select array['positions', 'position_access', 'employees', 'employee_certs', 'shifts', 'suppliers', 'ingredients', 'recipes', 'menu_plans',
    'production_orders', 'purchase_orders', 'stock_moves', 'stock_counts', 'temperature_points', 'temperature_logs', 'food_samples',
    'duty_logs', 'contracts', 'self_checks', 'audit_log']
$$;

/* Байршлын бүх өгөгдөл. Түүхийн сүүлийн 500 мөр. */
create function public.load_site(p_site uuid) returns jsonb language plpgsql stable set search_path = '' as $$
declare t text; rows jsonb; data jsonb := '{}'; site public.sites;
begin
  select * into strict site from public.sites where id = p_site;
  foreach t in array public.site_tables() loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x) - ''site_id'' - ''seq'' order by x.seq), ''[]'') from (select * from public.%I where site_id = $1 order by seq desc %s) x',
      t, case t when 'audit_log' then 'limit 500' else '' end) into rows using p_site;
    data := data || jsonb_build_object(t, rows);
  end loop;
  return jsonb_build_object('version', site.version, 'settings', site.settings, 'tables', data);
end $$;

/* Нэг командын бүх өөрчлөлтийг нэг дор хадгална. Хооронд нь өөр хүн хадгалсан бол null буцаана. */
create function public.save_site(p_site uuid, p_version bigint, p_settings jsonb, p_changes jsonb) returns bigint language plpgsql set search_path = '' as $$
declare t text; change jsonb; cols text; vals text; sets text; keys text; result bigint;
begin
  update public.sites set version = version + 1, settings = coalesce(p_settings, settings) where id = p_site and version = p_version returning version into result;
  if result is null then return null; end if;
  for t, change in select * from jsonb_each(p_changes) loop
    if not t = any (public.site_tables()) then raise exception 'Танихгүй хүснэгт: %', t; end if;
    select string_agg(quote_ident(a.attname), ', '), string_agg('r.' || quote_ident(a.attname), ', '), string_agg(format('%1$I = excluded.%1$I', a.attname), ', ')
      into cols, vals, sets from pg_catalog.pg_attribute a
      where a.attrelid = format('public.%I', t)::regclass and a.attnum > 0 and not a.attisdropped and a.attname not in ('site_id', 'seq');
    select string_agg(quote_ident(a.attname), ', ') into keys from pg_catalog.pg_index i join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
      where i.indrelid = format('public.%I', t)::regclass and i.indisprimary;
    if change ? 'remove' then
      execute format('delete from public.%I x using jsonb_array_elements($2) k where x.site_id = $1 and to_jsonb(x) @> k', t) using p_site, change -> 'remove';
    end if;
    if change ? 'put' then
      execute format('insert into public.%1$I (site_id, %2$s) select $1, %3$s from jsonb_array_elements($2) with ordinality e(v, n), jsonb_populate_record(null::public.%1$I, e.v) r order by e.n %4$s',
        t, cols, vals, case when keys = 'seq' then '' else format('on conflict (%s) do update set %s', keys, sets) end) using p_site, change -> 'put';
    end if;
  end loop;
  return result;
end $$;

do $$ declare t text; begin
  foreach t in array public.site_tables() || array['sites', 'logins'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;
