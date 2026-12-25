-- Нөөцийн хоног: доод, дээд үлдэгдлийг цэсийн хэрэгцээнээс бодно. 0 бол хэмжээгээр. Зөвхөн нэмнэ.
alter table food_production.ingredients
  add column min_days int not null default 0,
  add column max_days int not null default 0,
  add constraint ingredients_reserve_days check ((min_days = 0 and max_days = 0) or (min_days >= 1 and max_days >= min_days and max_days <= 90));
