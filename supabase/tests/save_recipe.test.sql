-- Run with `supabase test db` against a local database. Rolls back.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
SELECT plan(46);

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-4000-8000-0000000000a2', 'save-test-a@example.test'),
  ('00000000-0000-4000-8000-0000000000b2', 'save-test-b@example.test');

INSERT INTO recipes (id, title, user_id) VALUES
  ('00000000-0000-4000-8000-000000000021', 'zz-save Shared', NULL),
  ('00000000-0000-4000-8000-000000000022', 'zz-save Other', '00000000-0000-4000-8000-0000000000b2');
INSERT INTO recipe_ingredients (recipe_id, ingredient_name) VALUES
  ('00000000-0000-4000-8000-000000000021', 'zz-shared salt'),
  ('00000000-0000-4000-8000-000000000022', 'zz-other salt');
INSERT INTO recipe_instructions (recipe_id, step_number, instruction) VALUES
  ('00000000-0000-4000-8000-000000000021', 1, 'zz-shared step'),
  ('00000000-0000-4000-8000-000000000022', 1, 'zz-other step');

-- A valid recipe, with some of its fields replaced.
CREATE FUNCTION pg_temp.input(changes JSONB DEFAULT '{}') RETURNS JSONB LANGUAGE sql AS $$
  SELECT '{
    "title": "zz-save Mine", "description": "d", "image_url": "", "prep_time": 1,
    "cook_time": 2, "servings": 3, "difficulty": "Medium", "cuisine_type": "",
    "ingredients": [
      {"ingredient_name": "zz-pepper", "quantity": 1.5, "unit": "tsp", "notes": "black"},
      {"ingredient_name": "zz-egg", "quantity": 2, "unit": "pieces"}
    ],
    "instructions": [{"instruction": "Second to none"}, {"instruction": "Another"}]
  }'::jsonb || changes
$$;
CREATE FUNCTION pg_temp.my_recipe() RETURNS UUID LANGUAGE sql AS $$
  SELECT id FROM recipes WHERE user_id = '00000000-0000-4000-8000-0000000000a2'
$$;
-- Everything in one recipe, to compare before and after.
CREATE FUNCTION pg_temp.contents(recipe UUID) RETURNS JSONB LANGUAGE sql AS $$
  SELECT jsonb_build_object(
    'recipe', (SELECT to_jsonb(r) FROM recipes r WHERE r.id = recipe),
    'ingredients', (SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id) FROM recipe_ingredients i WHERE i.recipe_id = recipe),
    'instructions', (SELECT jsonb_agg(to_jsonb(s) ORDER BY s.step_number) FROM recipe_instructions s WHERE s.recipe_id = recipe)
  )
$$;
CREATE TEMP TABLE before_change (id UUID, contents JSONB);
INSERT INTO before_change
SELECT id, pg_temp.contents(id) FROM recipes
WHERE id IN ('00000000-0000-4000-8000-000000000021', '00000000-0000-4000-8000-000000000022');
GRANT ALL ON before_change TO authenticated;

SELECT is(
  (SELECT prosecdef FROM pg_proc WHERE proname = 'save_recipe'), false,
  'save_recipe runs as the caller'
);
SELECT is(
  (SELECT proconfig FROM pg_proc WHERE proname = 'save_recipe'), ARRAY['search_path=""'],
  'save_recipe has a fixed search_path'
);

-- Signed out
SET LOCAL ROLE anon;
SET LOCAL request.jwt.claims = '{"role":"anon"}';
SELECT throws_ok(
  $$SELECT save_recipe('{}'::jsonb)$$, '42501', 'permission denied for function save_recipe',
  'a signed-out visitor cannot call save_recipe'
);
SELECT throws_ok(
  $$INSERT INTO recipe_ingredients (recipe_id, ingredient_name)
    VALUES ('00000000-0000-4000-8000-000000000021', 'x')$$, '42501', NULL,
  'a signed-out visitor cannot add an ingredient'
);
SELECT throws_ok(
  $$INSERT INTO recipe_instructions (recipe_id, step_number, instruction)
    VALUES ('00000000-0000-4000-8000-000000000021', 2, 'x')$$, '42501', NULL,
  'a signed-out visitor cannot add a step'
);

-- A signed-in role without a user
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"role":"authenticated"}';
SELECT throws_ok(
  $$SELECT save_recipe(pg_temp.input())$$, '42501', 'You must be signed in to save a recipe.',
  'a request without a user is refused'
);

-- Owner: add
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a2","role":"authenticated"}';
SELECT is(
  save_recipe(pg_temp.input(
    '{"user_id": "00000000-0000-4000-8000-0000000000b2", "id": "00000000-0000-4000-8000-000000000099"}'
  )) -> 'recipe' ->> 'user_id',
  '00000000-0000-4000-8000-0000000000a2',
  'the owner is the caller, whatever the input says'
);
SELECT is(
  (SELECT count(*) FROM recipes WHERE id = '00000000-0000-4000-8000-000000000099'), 1::bigint,
  'a new recipe gets the id in the input'
);
SELECT results_eq(
  $$SELECT ingredient_name, quantity, unit, notes FROM recipe_ingredients
    WHERE recipe_id = pg_temp.my_recipe() ORDER BY ingredient_name$$,
  $$VALUES ('zz-egg', 2.00, 'pieces', ''), ('zz-pepper', 1.50, 'tsp', 'black')$$,
  'ingredients are saved with the recipe'
);
SELECT results_eq(
  $$SELECT step_number, instruction FROM recipe_instructions
    WHERE recipe_id = pg_temp.my_recipe() ORDER BY step_number$$,
  $$VALUES (1, 'Second to none'), (2, 'Another')$$,
  'steps are numbered in the order given'
);

-- Owner: edit
SELECT is(
  save_recipe(
    pg_temp.input('{"title": "zz-save Edited", "ingredients": [{"ingredient_name": "zz-egg", "quantity": 4, "unit": "pieces"}], "instructions": [{"instruction": "Another"}, {"instruction": "Second to none"}]}'),
    pg_temp.my_recipe()
  ) #- '{recipe,updated_at}',
  pg_temp.contents(pg_temp.my_recipe()) #- '{recipe,updated_at}',
  'an edit returns what is now stored'
);
SELECT results_eq(
  $$SELECT r.title, i.ingredient_name, i.quantity FROM recipes r
    JOIN recipe_ingredients i ON i.recipe_id = r.id WHERE r.id = pg_temp.my_recipe()$$,
  $$VALUES ('zz-save Edited', 'zz-egg', 4.00)$$,
  'an edit replaces the fields and ingredients'
);
SELECT results_eq(
  $$SELECT step_number, instruction FROM recipe_instructions
    WHERE recipe_id = pg_temp.my_recipe() ORDER BY step_number$$,
  $$VALUES (1, 'Another'), (2, 'Second to none')$$,
  'an edit stores the new step order'
);

-- All or nothing
INSERT INTO before_change VALUES (pg_temp.my_recipe(), pg_temp.contents(pg_temp.my_recipe()));
CREATE FUNCTION pg_temp.refuses(changes JSONB, code TEXT, description TEXT) RETURNS SETOF TEXT LANGUAGE sql AS $$
  SELECT throws_ok(
    format('SELECT save_recipe(pg_temp.input(%L), pg_temp.my_recipe())', changes), code, NULL, description
  )
$$;
SELECT pg_temp.refuses(
  jsonb_build_object('title', 'zz-half', 'instructions', jsonb_build_array(
    '{"instruction": "fine"}'::jsonb, jsonb_build_object('instruction', repeat('x', 2001)))),
  '23514', 'a step that is too long is refused'
);
SELECT is(
  pg_temp.contents(pg_temp.my_recipe()),
  (SELECT contents FROM before_change WHERE id = pg_temp.my_recipe()),
  'a failure at the last step leaves the recipe, its ingredients and its steps as they were'
);
SELECT throws_ok(
  $$SELECT save_recipe(pg_temp.input('{"title": "zz-half", "instructions": [{"instruction": " "}]}'))$$,
  '23514', NULL, 'a blank step is refused'
);
SELECT is(
  (SELECT count(*) FROM recipes WHERE title = 'zz-half'), 0::bigint,
  'a failed add leaves no recipe behind'
);

-- Limits
SELECT pg_temp.refuses('{"title": " "}', '22023', 'a blank title is refused');
SELECT pg_temp.refuses(jsonb_build_object('title', repeat('x', 256)), '22023', 'a long title is refused');
SELECT pg_temp.refuses('{"servings": 0}', '22023', 'zero servings are refused');
SELECT pg_temp.refuses('{"cook_time": -1}', '22023', 'a negative time is refused');
SELECT pg_temp.refuses('{"difficulty": null}', '22023', 'a missing difficulty is refused');
SELECT pg_temp.refuses('{"ingredients": null}', '22023', 'a missing ingredient list is refused');
SELECT pg_temp.refuses('{"instructions": null}', '22023', 'a missing step list is refused');
SELECT pg_temp.refuses(
  jsonb_build_object('ingredients', (
    SELECT jsonb_agg('{"ingredient_name": "x", "quantity": 1, "unit": "g"}'::jsonb) FROM generate_series(1, 101))),
  '22023', 'more than 100 ingredients are refused'
);
SELECT pg_temp.refuses(
  jsonb_build_object('instructions', (
    SELECT jsonb_agg('{"instruction": "x"}'::jsonb) FROM generate_series(1, 101))),
  '22023', 'more than 100 steps are refused'
);
SELECT pg_temp.refuses(
  jsonb_build_object('ingredients', jsonb_build_array(jsonb_build_object(
    'ingredient_name', repeat('x', 256), 'quantity', 1, 'unit', 'g'))),
  '23514', 'a long ingredient name is refused'
);
SELECT pg_temp.refuses('{"ingredients": [{"ingredient_name": "x", "quantity": 0, "unit": "g"}]}', '22023', 'a zero quantity is refused');
SELECT pg_temp.refuses('{"ingredients": [{"ingredient_name": "x", "quantity": "NaN", "unit": "g"}]}', '23514', 'a quantity that is not a number is refused');
SELECT pg_temp.refuses('{"ingredients": [{"ingredient_name": "x", "quantity": 1, "unit": ""}]}', '22023', 'a missing unit is refused');
SELECT lives_ok(
  $$SELECT save_recipe(pg_temp.input('{"ingredients": [], "instructions": []}'), pg_temp.my_recipe())$$,
  'a recipe can be saved without ingredients and steps'
);

-- Recipes of others, and shared recipes
SELECT throws_ok(
  $$SELECT save_recipe(pg_temp.input(), '00000000-0000-4000-8000-000000000021')$$,
  '42501', 'This recipe is gone, or it is not yours to change.', 'a shared recipe cannot be saved'
);
SELECT throws_ok(
  $$SELECT save_recipe(pg_temp.input(), '00000000-0000-4000-8000-000000000022')$$,
  '42501', 'This recipe is gone, or it is not yours to change.', 'another user''s recipe cannot be saved'
);
SELECT throws_ok(
  $$INSERT INTO recipe_ingredients (recipe_id, ingredient_name)
    VALUES ('00000000-0000-4000-8000-000000000021', 'x')$$, '42501', NULL,
  'an ingredient cannot be added to a shared recipe'
);
SELECT throws_ok(
  $$INSERT INTO recipe_ingredients (recipe_id, ingredient_name)
    VALUES ('00000000-0000-4000-8000-000000000022', 'x')$$, '42501', NULL,
  'an ingredient cannot be added to another user''s recipe'
);
SELECT throws_ok(
  $$INSERT INTO recipe_instructions (recipe_id, step_number, instruction)
    VALUES ('00000000-0000-4000-8000-000000000021', 2, 'x')$$, '42501', NULL,
  'a step cannot be added to a shared recipe'
);
SELECT throws_ok(
  $$INSERT INTO recipe_instructions (recipe_id, step_number, instruction)
    VALUES ('00000000-0000-4000-8000-000000000022', 2, 'x')$$, '42501', NULL,
  'a step cannot be added to another user''s recipe'
);

-- Row level security skips rows here instead of raising an error.
UPDATE recipe_ingredients SET notes = 'changed' WHERE recipe_id <> pg_temp.my_recipe();
UPDATE recipe_instructions SET instruction = 'changed' WHERE recipe_id <> pg_temp.my_recipe();
DELETE FROM recipe_ingredients WHERE recipe_id <> pg_temp.my_recipe();
DELETE FROM recipe_instructions WHERE recipe_id <> pg_temp.my_recipe();

INSERT INTO recipe_ingredients (recipe_id, ingredient_name) VALUES (pg_temp.my_recipe(), 'zz-mine');
INSERT INTO recipe_instructions (recipe_id, step_number, instruction) VALUES (pg_temp.my_recipe(), 1, 'zz-mine');
SELECT throws_ok(
  $$UPDATE recipe_ingredients SET recipe_id = '00000000-0000-4000-8000-000000000021'
    WHERE ingredient_name = 'zz-mine'$$, '42501', NULL,
  'an ingredient cannot be moved to a shared recipe'
);
SELECT throws_ok(
  $$UPDATE recipe_instructions SET recipe_id = '00000000-0000-4000-8000-000000000022'
    WHERE instruction = 'zz-mine'$$, '42501', NULL,
  'a step cannot be moved to another user''s recipe'
);
SELECT throws_ok(
  $$UPDATE recipe_ingredients SET notes = repeat('x', 501) WHERE ingredient_name = 'zz-mine'$$,
  '23514', NULL, 'the table refuses long notes without save_recipe too'
);

-- Adding with an id, as the app does, and again because the answer was lost
SELECT save_recipe(pg_temp.input('{"id": "00000000-0000-4000-8000-000000000031", "title": "zz-save Once"}')) IS NULL AS failed \gset
SELECT lives_ok(
  $$SELECT save_recipe(pg_temp.input('{"id": "00000000-0000-4000-8000-000000000031", "title": "zz-save Once, edited"}'))$$,
  'the same recipe can be added again'
);
SELECT is(
  (SELECT array_agg(title) FROM recipes WHERE title LIKE 'zz-save Once%'),
  ARRAY['zz-save Once, edited'], 'it is there once, as it was last sent'
);
SELECT is(
  (SELECT count(*)::int FROM recipe_ingredients WHERE recipe_id = '00000000-0000-4000-8000-000000000031'),
  2, 'its ingredients are there once'
);
SELECT throws_ok(
  $$SELECT save_recipe(pg_temp.input('{"id": "00000000-0000-4000-8000-000000000022"}'))$$,
  '23505', NULL, 'the id of another user''s recipe cannot be used'
);

RESET ROLE;
SELECT is(
  pg_temp.contents('00000000-0000-4000-8000-000000000021'),
  (SELECT contents FROM before_change WHERE id = '00000000-0000-4000-8000-000000000021'),
  'the shared recipe is unchanged'
);
SELECT is(
  pg_temp.contents('00000000-0000-4000-8000-000000000022'),
  (SELECT contents FROM before_change WHERE id = '00000000-0000-4000-8000-000000000022'),
  'the other user''s recipe is unchanged'
);

SELECT * FROM finish();
ROLLBACK;
