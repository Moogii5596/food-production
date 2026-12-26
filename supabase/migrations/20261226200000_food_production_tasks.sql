-- Ажлын хуваарь, гүйцэтгэл, жорын заавар. Зөвхөн нэмнэ, хуучин функц хэвээр ажиллана.
create table food_production.task_plans (
  site_id uuid not null references food_production.sites (id), seq bigint generated always as identity,
  id text not null, name text not null, guide text not null, position_id text, employee_id text,
  times jsonb not null check (jsonb_array_length(times) between 1 and 8), days jsonb not null check (jsonb_array_length(days) <= 7),
  every_days int not null check (every_days between 1 and 366), photo_ids jsonb not null default '[]' check (jsonb_array_length(photo_ids) <= 6),
  since date not null, until date,
  primary key (site_id, id), check ((position_id is null) <> (employee_id is null)),
  foreign key (site_id, position_id) references food_production.positions deferrable initially deferred,
  foreign key (site_id, employee_id) references food_production.employees deferrable initially deferred
);
/* Суурь ажилд мөр байхгүй байж болох тул `task_id` гадаад түлхүүргүй */
create table food_production.task_logs (
  site_id uuid not null references food_production.sites (id), seq bigint generated always as identity,
  id text not null, at timestamptz not null, day date not null, task_id text not null, time text not null check (time ~ '^[0-2][0-9]:[0-5][0-9]$'),
  done boolean not null, note text, by text not null,
  primary key (site_id, id), check (done or note is not null)
);
create trigger keep_records before update or delete on food_production.task_logs for each row execute function food_production.keep_records();
create table food_production.recipe_guides (
  site_id uuid not null references food_production.sites (id), seq bigint generated always as identity,
  recipe_id text not null, guide text not null check (guide ~ '^[a-z0-9-]{0,60}$'),
  primary key (site_id, recipe_id)
);

create or replace function food_production.site_tables() returns text[] language sql immutable set search_path = '' as $$
  select array['positions', 'position_access', 'employees', 'employee_certs', 'shifts', 'suppliers', 'ingredients', 'recipes', 'menu_plans', 'meal_counts',
    'production_orders', 'quality_checks', 'dish_temps', 'purchase_orders', 'supplier_docs', 'stock_moves', 'stock_counts', 'kitchen_slips', 'kitchen_moves', 'kitchen_counts', 'kitchen_days',
    'temperature_points', 'temperature_logs', 'food_samples',
    'duty_logs', 'contracts', 'self_checks', 'violations', 'health_checks', 'equipment', 'maintenance', 'supplies', 'supply_moves',
    'task_plans', 'task_logs', 'recipe_guides', 'audit_log']
$$;

/* Холбоогүй файлыг цэвэрлэхэд ажлын зааврын зургийг хэвээр үлдээнэ */
create or replace function public.food_production_save_file(p_site uuid, p_id text, p_by text, p_mime text, p_data text) returns text language plpgsql set search_path = '' as $$
begin
  delete from food_production.files f where f.site_id = p_site and f.at < now() - interval '1 day'
    and not exists (select 1 from food_production.dish_temps d where d.site_id = p_site and d.photo_id = f.id)
    and not exists (select 1 from food_production.supplier_docs d where d.site_id = p_site and d.file_ids ? f.id)
    and not exists (select 1 from food_production.task_plans t where t.site_id = p_site and t.photo_ids ? f.id);
  insert into food_production.files (site_id, id, by, mime, data) values (p_site, p_id, p_by, p_mime, decode(p_data, 'base64'));
  return p_id;
end $$;

/* Шинэ «Ажлын хуваарь» эрх: захирал, менежер тохируулна */
update food_production.position_access set levels = levels || case position_id
  when 'director' then 'approve' when 'production-manager' then 'approve'
  when 'head-chef' then 'view' when 'shift-lead' then 'view' when 'hygiene-officer' then 'view' else 'none' end where cardinality(levels) = 10;

do $$ declare t text; begin
  foreach t in array array['task_plans', 'task_logs', 'recipe_guides'] loop
    execute format('alter table food_production.%I enable row level security', t);
    execute format('grant select, insert, update, delete on food_production.%I to service_role', t);
  end loop;
end $$;
grant usage on all sequences in schema food_production to service_role;
