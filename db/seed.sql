-- Maria menu. Prices in tiyin (2 500 000 = 25 000 so'm).
-- MXIK + package codes verified against tasnif.soliq.uz on 2026-12-07.
-- Coffee: 00901001001000000 "Молотый (порошкообразный) кофе", package 1891614
-- Bakery: 01905007001000000 "Мучные кондитерские изделия и пирожные (всех видов)", package 1437358 "шт."

INSERT INTO categories (name, sort_order) VALUES
  ('Coffee', 1),
  ('Bakery', 2)
ON CONFLICT (name) DO NOTHING;

INSERT INTO products (category_id, name, description, price, mxik, package_code, mxik_name, image_url)
SELECT c.id, p.name, p.description, p.price, p.mxik, p.package_code, p.mxik_name, p.image_url
FROM (VALUES
  ('Coffee', 'Espresso',        'Double shot, rich and short.',              1800000, '00901001001000000', '1891614', 'Молотый (порошкообразный) кофе', '/img/espresso.svg'),
  ('Coffee', 'Americano',       'Espresso with hot water, 300 ml.',          2200000, '00901001001000000', '1891614', 'Молотый (порошкообразный) кофе', '/img/americano.svg'),
  ('Coffee', 'Cappuccino',      'Espresso, steamed milk, thick foam.',       2800000, '00901001001000000', '1891614', 'Молотый (порошкообразный) кофе', '/img/cappuccino.svg'),
  ('Coffee', 'Latte',           'Espresso with lots of silky milk, 350 ml.', 3000000, '00901001001000000', '1891614', 'Молотый (порошкообразный) кофе', '/img/latte.svg'),
  ('Coffee', 'Flat White',      'Double ristretto, thin milk layer.',        3200000, '00901001001000000', '1891614', 'Молотый (порошкообразный) кофе', '/img/flat-white.svg'),
  ('Coffee', 'Raf Vanilla',     'Espresso whipped with cream and vanilla.',  3500000, '00901001001000000', '1891614', 'Молотый (порошкообразный) кофе', '/img/raf.svg'),
  ('Bakery', 'Butter Croissant','Flaky French-style croissant.',             1500000, '01905007001000000', '1437358', 'Мучные кондитерские изделия и пирожные (всех видов)', '/img/croissant.svg'),
  ('Bakery', 'Almond Croissant','Croissant with almond cream and flakes.',   2200000, '01905007001000000', '1437358', 'Мучные кондитерские изделия и пирожные (всех видов)', '/img/almond-croissant.svg'),
  ('Bakery', 'Cinnamon Roll',   'Soft roll with cinnamon and cream glaze.',  1800000, '01905007001000000', '1437358', 'Мучные кондитерские изделия и пирожные (всех видов)', '/img/cinnamon-roll.svg'),
  ('Bakery', 'Chocolate Muffin','Moist muffin with dark chocolate chips.',   1600000, '01905007001000000', '1437358', 'Мучные кондитерские изделия и пирожные (всех видов)', '/img/muffin.svg'),
  ('Bakery', 'New York Cheesecake','Classic baked cheesecake slice.',        3200000, '01905007001000000', '1437358', 'Мучные кондитерские изделия и пирожные (всех видов)', '/img/cheesecake.svg'),
  ('Bakery', 'Medovik',         'Layered honey cake slice.',                 2800000, '01905007001000000', '1437358', 'Мучные кондитерские изделия и пирожные (всех видов)', '/img/medovik.svg')
) AS p(category, name, description, price, mxik, package_code, mxik_name, image_url)
JOIN categories c ON c.name = p.category
-- NOT EXISTS instead of ON CONFLICT so re-running doesn't burn id sequence numbers
WHERE NOT EXISTS (SELECT 1 FROM products x WHERE x.name = p.name);
