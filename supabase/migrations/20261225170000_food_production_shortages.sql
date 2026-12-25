-- Хоол дутуу орцтой эхэлсэн бол юу дутсан, яаж шийдсэнийг хадгална. Зөвхөн нэмнэ.
alter table food_production.production_orders
  add column shortages jsonb not null default '[]',
  add column short_note text,
  add constraint production_orders_short_note check (shortages = '[]' or short_note is not null);
