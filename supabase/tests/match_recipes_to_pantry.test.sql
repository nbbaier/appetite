-- Run with `supabase test db` against a local database. Rolls back.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
SELECT plan(14);

-- Unmatchable names keep these fixtures apart from any other recipes present.
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-4000-8000-0000000000a1', 'match-test-a@example.test'),
  ('00000000-0000-4000-8000-0000000000b1', 'match-test-b@example.test');

INSERT INTO recipes (id, title) VALUES
  ('00000000-0000-4000-8000-000000000001', 'zz-match Full'),
  ('00000000-0000-4000-8000-000000000002', 'zz-match Partial'),
  ('00000000-0000-4000-8000-000000000004', 'zz-match Tie'),
  ('00000000-0000-4000-8000-000000000003', 'zz-match Tie'),
  ('00000000-0000-4000-8000-000000000005', 'zz-match No ingredients');
INSERT INTO recipes (id, title, user_id) VALUES
  ('00000000-0000-4000-8000-000000000006', 'zz-own Recipe', '00000000-0000-4000-8000-0000000000b1');

INSERT INTO recipe_ingredients (recipe_id, ingredient_name) VALUES
  ('00000000-0000-4000-8000-000000000001', 'ZZ-Egg'),
  ('00000000-0000-4000-8000-000000000001', 'zz-flour'),
  ('00000000-0000-4000-8000-000000000002', 'zz-egg'),
  ('00000000-0000-4000-8000-000000000002', 'zz-Saffron'),
  ('00000000-0000-4000-8000-000000000002', 'zz-basil'),
  ('00000000-0000-4000-8000-000000000002', 'zz-Saffron'),
  ('00000000-0000-4000-8000-000000000003', 'zz-egg'),
  ('00000000-0000-4000-8000-000000000003', 'zz-milk'),
  ('00000000-0000-4000-8000-000000000004', 'zz-egg'),
  ('00000000-0000-4000-8000-000000000004', 'zz-milk'),
  ('00000000-0000-4000-8000-000000000006', 'zz-egg');

INSERT INTO ingredients (user_id, name) VALUES
  ('00000000-0000-4000-8000-0000000000a1', 'zz-EGG'),
  ('00000000-0000-4000-8000-0000000000a1', 'zz-Flour');

CREATE FUNCTION pg_temp.fixture_matches(
  owner UUID, min_pct NUMERIC, max_missing INT
) RETURNS TABLE (title TEXT, pct NUMERIC, missing JSONB) LANGUAGE sql AS $$
  SELECT recipe_title, match_percentage, missing_ingredients
  FROM match_recipes_to_pantry(owner, min_pct, max_missing, NULL, 0)
  WHERE recipe_title LIKE 'zz-match %'
$$;

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}';

SELECT results_eq(
  $$SELECT * FROM pg_temp.fixture_matches('00000000-0000-4000-8000-0000000000a1', 0, NULL)$$,
  $$VALUES
    ('zz-match Full', 100.00, '[]'::jsonb),
    ('zz-match Tie', 50.00, '["zz-milk"]'::jsonb),
    ('zz-match Tie', 50.00, '["zz-milk"]'::jsonb),
    ('zz-match Partial', 25.00, '["zz-basil", "zz-Saffron", "zz-Saffron"]'::jsonb)$$,
  'scores ignore case, list missing names in name order, and skip recipes without ingredients'
);

SELECT results_eq(
  $$SELECT recipe_id FROM match_recipes_to_pantry(
      '00000000-0000-4000-8000-0000000000a1', 0, NULL, NULL, 0)
    WHERE recipe_title = 'zz-match Tie'$$,
  $$VALUES ('00000000-0000-4000-8000-000000000003'::uuid),
           ('00000000-0000-4000-8000-000000000004'::uuid)$$,
  'equal percentage and title are ordered by recipe_id'
);

SELECT results_eq(
  $$SELECT title FROM pg_temp.fixture_matches('00000000-0000-4000-8000-0000000000a1', 50, NULL)$$,
  $$VALUES ('zz-match Full'), ('zz-match Tie'), ('zz-match Tie')$$,
  'min_match_percentage is inclusive'
);

SELECT results_eq(
  $$SELECT title FROM pg_temp.fixture_matches('00000000-0000-4000-8000-0000000000a1', 0, 1)$$,
  $$VALUES ('zz-match Full'), ('zz-match Tie'), ('zz-match Tie')$$,
  'max_missing_ingredients is inclusive'
);

SELECT results_eq(
  $$SELECT recipe_id FROM match_recipes_to_pantry(
      '00000000-0000-4000-8000-0000000000a1', 0, NULL, 3, 2)$$,
  $$SELECT recipe_id FROM match_recipes_to_pantry(
      '00000000-0000-4000-8000-0000000000a1', 0, NULL, 5, 0) OFFSET 2$$,
  'a page is the matching slice of the full order'
);

SELECT is_empty(
  $$SELECT * FROM match_recipes_to_pantry(
      '00000000-0000-4000-8000-0000000000a1', NULL, NULL, NULL, NULL)$$,
  'a null minimum matches nothing'
);

SELECT is_empty(
  $$SELECT * FROM pg_temp.fixture_matches('00000000-0000-4000-8000-0000000000b1', 1, NULL)$$,
  'another user''s empty pantry matches nothing'
);

SELECT results_eq(
  $$SELECT DISTINCT pct FROM pg_temp.fixture_matches(NULL, 0, NULL)$$,
  $$VALUES (0.00)$$,
  'a null user scores every recipe at zero'
);

INSERT INTO ingredients (user_id, name) VALUES
  ('00000000-0000-4000-8000-0000000000a1', 'zz-egg');

SELECT results_eq(
  $$SELECT title, pct FROM pg_temp.fixture_matches('00000000-0000-4000-8000-0000000000a1', 0, NULL)$$,
  $$VALUES ('zz-match Full', 100.00), ('zz-match Tie', 50.00),
           ('zz-match Tie', 50.00), ('zz-match Partial', 25.00)$$,
  'a duplicated pantry name does not raise the percentage'
);

INSERT INTO ingredients (user_id, name) VALUES
  ('00000000-0000-4000-8000-0000000000a1', 'fresh ZZ-MILK '),
  ('00000000-0000-4000-8000-0000000000a1', 'zz-saff');

SELECT results_eq(
  $$SELECT * FROM pg_temp.fixture_matches('00000000-0000-4000-8000-0000000000a1', 0, NULL)$$,
  $$VALUES
    ('zz-match Full', 100.00, '[]'::jsonb),
    ('zz-match Tie', 100.00, '[]'::jsonb),
    ('zz-match Tie', 100.00, '[]'::jsonb),
    ('zz-match Partial', 75.00, '["zz-basil"]'::jsonb)$$,
  'either name may contain the other'
);

INSERT INTO ingredients (user_id, name) VALUES
  ('00000000-0000-4000-8000-0000000000a1', 'zz-b_sil'),
  ('00000000-0000-4000-8000-0000000000a1', 'zz-%');

SELECT results_eq(
  $$SELECT missing FROM pg_temp.fixture_matches('00000000-0000-4000-8000-0000000000a1', 75, 1)
    WHERE title = 'zz-match Partial'$$,
  $$VALUES ('["zz-basil"]'::jsonb)$$,
  '% and _ in a name are not wildcards'
);

SELECT is(
  (SELECT count(*)::int FROM match_recipes_to_pantry(
      '00000000-0000-4000-8000-0000000000a1', 0, 0, NULL, 0)),
  (get_can_cook_summary(0) ->> 'total')::int,
  'as many recipes lack nothing as the dashboard counts'
);

SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000b1","role":"authenticated"}';

SELECT is_empty(
  $$SELECT * FROM pg_temp.fixture_matches('00000000-0000-4000-8000-0000000000a1', 1, NULL)$$,
  'row-level security hides another user''s pantry'
);

SELECT results_eq(
  $$SELECT recipe_title, missing_ingredients
    FROM match_recipes_to_pantry('00000000-0000-4000-8000-0000000000b1', 0, NULL, NULL, 0)
    WHERE recipe_title LIKE 'zz-own %'$$,
  $$VALUES ('zz-own Recipe', '["zz-egg"]'::jsonb)$$,
  'a user''s own recipe is matched too'
);

SELECT * FROM finish();
ROLLBACK;
