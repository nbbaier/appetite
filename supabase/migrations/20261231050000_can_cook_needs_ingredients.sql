-- Migration: a recipe without ingredients no longer counts as one you can cook.
--
-- Same signature, return type and speed as before. The rule still matches
-- recipeService.getCanCook in src/lib/database.ts:
--   * a recipe counts when it has ingredients and every one of them matches some
--     pantry item: ignoring case, either name contains the other;
--   * strpos compares literally, so % and _ in a name are not wildcards;
--   * an empty name is contained in every name;
--   * an empty pantry matches nothing.

CREATE OR REPLACE FUNCTION public.get_can_cook_summary(recipe_limit INT DEFAULT 3)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH pantry AS MATERIALIZED (
    -- The app trims pantry names when it reads them
    SELECT DISTINCT lower(btrim(i.name, E' \t\n\r\f\u000B\u00A0')) AS name
    FROM public.ingredients i
    WHERE i.user_id = (SELECT auth.uid())
  ),
  candidate_recipes AS MATERIALIZED (
    SELECT r.id, r.created_at
    FROM public.recipes r
    WHERE (r.user_id IS NULL OR r.user_id = (SELECT auth.uid()))
      AND EXISTS (SELECT 1 FROM pantry)
  ),
  required AS MATERIALIZED (
    SELECT ri.recipe_id, lower(ri.ingredient_name) AS name
    FROM public.recipe_ingredients ri
    JOIN candidate_recipes c ON c.id = ri.recipe_id
  ),
  missing AS MATERIALIZED (
    SELECT names.name
    FROM (
      -- Identical names always match, so skip the pairwise comparison for them
      SELECT required.name FROM required
      EXCEPT
      SELECT pantry.name FROM pantry
    ) names
    WHERE NOT EXISTS (
      SELECT 1
      FROM pantry
      WHERE strpos(pantry.name, names.name) > 0
        OR strpos(names.name, pantry.name) > 0
    )
  ),
  can_cook AS MATERIALIZED (
    SELECT c.id, c.created_at
    FROM candidate_recipes c
    WHERE EXISTS (SELECT 1 FROM required WHERE required.recipe_id = c.id)
      AND NOT EXISTS (
        SELECT 1
        FROM required
        JOIN missing ON missing.name = required.name
        WHERE required.recipe_id = c.id
      )
  ),
  newest AS (
    SELECT r.*
    FROM public.recipes r
    WHERE r.id IN (
      SELECT can_cook.id
      FROM can_cook
      ORDER BY can_cook.created_at DESC, can_cook.id
      LIMIT recipe_limit
    )
  )
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM can_cook),
    'recipes', (
      SELECT coalesce(
        jsonb_agg(to_jsonb(newest) ORDER BY newest.created_at DESC, newest.id),
        '[]'::jsonb
      )
      FROM newest
    )
  );
$$;
