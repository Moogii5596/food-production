-- Шинэ байршил ба анхны менежерийг холбоно. Нэг л удаа.
-- Өмнө нь: Authentication → Users → Add user → Create new user, Auto Confirm User.
--   Имэйл: z0001@camp.food-production.invalid (бодит хаяг биш, зөвхөн нэвтрэх нэр)
-- Дараа нь апп руу «z0001» нэрээр нэвтэрнэ.
with site as (
  insert into food_production.sites (slug, name) values ('camp', 'Кемп') returning id
)
insert into food_production.logins (user_id, site_id, employee_id, username, must_change)
select u.id, site.id, gen_random_uuid()::text, 'z0001', false
from auth.users u, site where u.email = 'z0001@camp.food-production.invalid'
returning username;
