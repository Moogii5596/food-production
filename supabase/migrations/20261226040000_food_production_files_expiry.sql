-- Зураг, PDF; нийлүүлэгчийн бичиг баримт; үйлдвэрлэсэн, дуусах хугацааны багц.
create table food_production.files (
  site_id uuid not null references food_production.sites (id), id text not null, at timestamptz not null default now(), by text not null,
  mime text not null check (mime in ('image/jpeg', 'application/pdf')), data bytea not null check (octet_length(data) <= 5000003),
  primary key (site_id, id)
);
-- Зураг, PDF аль хэдийн шахагдсан тул дахин шахахгүй
alter table food_production.files alter column data set storage external;
create trigger keep_records before update on food_production.files for each row execute function food_production.keep_records();

alter table food_production.dish_temps add column photo_id text,
  add foreign key (site_id, photo_id) references food_production.files deferrable initially deferred;

create table food_production.supplier_docs (
  site_id uuid not null, seq bigint generated always as identity,
  id text not null, at timestamptz not null, day date not null, supplier_id text not null, purchase_id text,
  kind text not null check (kind in ('contract', 'analysis', 'certificate', 'other')), note text, file_ids jsonb not null check (jsonb_array_length(file_ids) between 1 and 10),
  until date, by text not null, removed_day date, removed_by text,
  primary key (site_id, id), check ((removed_day is null) = (removed_by is null)),
  foreign key (site_id, supplier_id) references food_production.suppliers deferrable initially deferred,
  foreign key (site_id, purchase_id) references food_production.purchase_orders deferrable initially deferred
);
/* Нэмэхэд файлууд нь байх ёстой. Дараа нь зөвхөн «хүчингүй» гэж нэг удаа тэмдэглэнэ. */
create function food_production.keep_supplier_docs() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if exists (select 1 from jsonb_array_elements_text(new.file_ids) f where not exists (select 1 from food_production.files x where x.site_id = new.site_id and x.id = f)) then raise exception 'Файл олдсонгүй'; end if;
    return new;
  end if;
  if tg_op = 'DELETE' or old.removed_day is not null or (to_jsonb(new) - 'removed_day' - 'removed_by') <> (to_jsonb(old) - 'removed_day' - 'removed_by') then
    raise exception 'Нийлүүлэгчийн бичиг баримтыг өөрчлөхгүй';
  end if;
  return new;
end $$;
create trigger keep_supplier_docs before insert or update or delete on food_production.supplier_docs for each row execute function food_production.keep_supplier_docs();

alter table food_production.stock_moves add column made_day date, add constraint made_before_expiry check (made_day <= expiry);
alter table food_production.kitchen_moves add column expiry date, add column made_day date;

create or replace function food_production.site_tables() returns text[] language sql immutable set search_path = '' as $$
  select array['positions', 'position_access', 'employees', 'employee_certs', 'shifts', 'suppliers', 'ingredients', 'recipes', 'menu_plans',
    'production_orders', 'quality_checks', 'dish_temps', 'purchase_orders', 'supplier_docs', 'stock_moves', 'stock_counts', 'kitchen_slips', 'kitchen_moves', 'kitchen_counts', 'kitchen_days',
    'temperature_points', 'temperature_logs', 'food_samples',
    'duty_logs', 'contracts', 'self_checks', 'violations', 'health_checks', 'equipment', 'maintenance', 'supplies', 'supply_moves', 'audit_log']
$$;

/* Файл төлөвт орохгүй, тусад нь уншина. Бүртгэлд холбогдоогүй үлдсэнийг нэг хоногийн дараа цэвэрлэнэ. */
create function public.food_production_save_file(p_site uuid, p_id text, p_by text, p_mime text, p_data text) returns text language plpgsql set search_path = '' as $$
begin
  delete from food_production.files f where f.site_id = p_site and f.at < now() - interval '1 day'
    and not exists (select 1 from food_production.dish_temps d where d.site_id = p_site and d.photo_id = f.id)
    and not exists (select 1 from food_production.supplier_docs d where d.site_id = p_site and d.file_ids ? f.id);
  insert into food_production.files (site_id, id, by, mime, data) values (p_site, p_id, p_by, p_mime, decode(p_data, 'base64'));
  return p_id;
end $$;
create function public.food_production_read_file(p_site uuid, p_id text) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('mime', mime, 'data', translate(encode(data, 'base64'), E'\n', '')) from food_production.files where site_id = p_site and id = p_id
$$;

alter table food_production.files enable row level security;
alter table food_production.supplier_docs enable row level security;
grant select, insert, update, delete on food_production.files, food_production.supplier_docs to service_role;
grant usage on all sequences in schema food_production to service_role;
do $$ declare f text; begin
  foreach f in array array['public.food_production_save_file(uuid, text, text, text, text)', 'public.food_production_read_file(uuid, text)', 'food_production.keep_supplier_docs()'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
