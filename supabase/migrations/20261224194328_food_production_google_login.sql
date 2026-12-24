-- Нэвтрэлт: Google. Баталгаажсан имэйл нь идэвхтэй ажилтны имэйлтэй таарвал орно.
-- `food_production.logins` ба түүний функцүүд (нууц үгийн хувилбар) цаашид ашиглагдахгүй, хоосон.

-- Шинэ байршлын анхны менежер. Лавлах үүссэний дараа ажилтны бүртгэлээс л шалгана.
alter table food_production.sites add column owner_email text;

-- Нэг хаягаар хоёр хүн нэвтрэхгүй
create unique index employees_live_email on food_production.employees (site_id, lower(email)) where status <> 'TERMINATED';

create function public.food_production_find_employee(p_email text) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('siteId', x.site_id, 'employeeId', x.employee_id)), '[]') from (
    select e.site_id, e.id as employee_id from food_production.employees e where lower(e.email) = lower(p_email) and e.status = 'ACTIVE'
    union all
    select s.id, s.id::text from food_production.sites s where s.settings is null and lower(s.owner_email) = lower(p_email)
  ) x
$$;
revoke execute on function public.food_production_find_employee(text) from public, anon, authenticated;
grant execute on function public.food_production_find_employee(text) to service_role;
