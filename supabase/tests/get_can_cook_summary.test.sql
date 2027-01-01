-- Run with `supabase test db` against a local database. Rolls back.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
SELECT plan(3);

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-4000-8000-0000000000a3', 'cook-test-a@example.test');
-- Dated in the future, so they are the newest whatever else is present.
INSERT INTO recipes (id, title, user_id, created_at) VALUES
  ('00000000-0000-4000-8000-000000000031', 'zz-cook All', '00000000-0000-4000-8000-0000000000a3', '2999-01-04'),
  ('00000000-0000-4000-8000-000000000032', 'zz-cook Partly', '00000000-0000-4000-8000-0000000000a3', '2999-01-03'),
  ('00000000-0000-4000-8000-000000000033', 'zz-cook Own empty', '00000000-0000-4000-8000-0000000000a3', '2999-01-02'),
  ('00000000-0000-4000-8000-000000000034', 'zz-cook Shared empty', NULL, '2999-01-01');
INSERT INTO recipe_ingredients (recipe_id, ingredient_name) VALUES
  ('00000000-0000-4000-8000-000000000031', 'ZZ-Egg'),
  ('00000000-0000-4000-8000-000000000032', 'zz-egg'),
  ('00000000-0000-4000-8000-000000000032', 'zz-saffron');

CREATE FUNCTION pg_temp.fixtures_you_can_cook() RETURNS SETOF TEXT LANGUAGE sql AS $$
  SELECT recipe ->> 'title'
  FROM jsonb_array_elements(get_can_cook_summary(10) -> 'recipes') AS recipe
  WHERE recipe ->> 'title' LIKE 'zz-cook %'
$$;

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a3","role":"authenticated"}';

SELECT is(
  get_can_cook_summary(3), '{"total": 0, "recipes": []}'::jsonb, 'an empty pantry matches nothing'
);
INSERT INTO ingredients (user_id, name) VALUES ('00000000-0000-4000-8000-0000000000a3', 'large zz-egg');
SELECT results_eq(
  'SELECT * FROM pg_temp.fixtures_you_can_cook()', ARRAY['zz-cook All'],
  'only a recipe with ingredients, all of them in the pantry, counts'
);
SELECT is(
  (get_can_cook_summary(10) ->> 'total')::int,
  jsonb_array_length(get_can_cook_summary(100000) -> 'recipes'),
  'the total counts the same recipes as the list'
);

SELECT * FROM finish();
ROLLBACK;
