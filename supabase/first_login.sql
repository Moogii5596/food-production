-- Шинэ байршил ба анхны менежерийг холбоно. Нэг л удаа, SQL Editor дээр ажиллуулна.
-- Өмнө нь: Authentication → Users → Add user → Create new user (Auto Confirm User).
-- Доорх хоёр утгыг солино. Энэ файлд бодит имэйл бичиж commit хийхгүй.
with site as (
  insert into public.sites (slug, name) values ('camp', 'Кемп') returning id
)
insert into public.logins (user_id, site_id, employee_id, username, must_change)
select u.id, site.id, gen_random_uuid()::text, u.email, false
from auth.users u, site where u.email = 'ТАНЫ-ИМЭЙЛ'
returning username;
