-- Migration: the Recipes page matches ingredient names like the dashboard does.
--
-- match_recipes_to_pantry needed the exact same name, so "Egg" in the pantry did
-- not cover "Eggs" in a recipe. It now uses the rule of get_can_cook_summary,
-- the recipe details and "Add to shopping list": ignoring case, either name
-- contains the other.
--
-- A pantry name held more than once no longer raises the percentage: it is the
-- share of a recipe's ingredients that the pantry covers.
--
-- Same signature, return type and order as before.

CREATE OR REPLACE FUNCTION public.match_recipes_to_pantry(
  user_id UUID,
  min_match_percentage NUMERIC DEFAULT 0,
  max_missing_ingredients INT DEFAULT NULL,
  limit_count INT DEFAULT 50,
  offset_count INT DEFAULT 0
)
RETURNS TABLE (
  recipe_id UUID,
  recipe_title TEXT,
  match_percentage NUMERIC,
  missing_ingredients JSONB
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  RETURN QUERY
  WITH pantry AS MATERIALIZED (
    -- The app trims pantry names when it reads them
    SELECT DISTINCT lower(btrim(i.name, E' \t\n\r\f\u000B\u00A0')) AS name
    FROM public.ingredients i
    WHERE i.user_id = match_recipes_to_pantry.user_id
  ),
  required AS MATERIALIZED (
    SELECT ri.recipe_id AS id, lower(ri.ingredient_name) AS name
    FROM public.recipe_ingredients ri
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
  scores AS (
    SELECT
      required.id,
      round(count(*) FILTER (WHERE missing.name IS NULL) * 100.0 / count(*), 2) AS percentage,
      count(missing.name) AS missing_count
    FROM required
    LEFT JOIN missing ON missing.name = required.name
    GROUP BY required.id
  ),
  page AS (
    SELECT r.id, r.title, scores.percentage
    FROM scores
    CROSS JOIN LATERAL (
      -- OFFSET 0 keeps this a primary-key lookup per remaining recipe. As a plain
      -- join, the planner scans the whole recipes table a second time.
      SELECT recipes.id, recipes.title
      FROM public.recipes
      WHERE recipes.id = scores.id
      OFFSET 0
    ) r
    WHERE scores.percentage >= min_match_percentage
      AND (max_missing_ingredients IS NULL OR scores.missing_count <= max_missing_ingredients)
    ORDER BY scores.percentage DESC, r.title, r.id
    LIMIT limit_count OFFSET offset_count
  )
  SELECT page.id, page.title, page.percentage, coalesce(lacking.names, '[]'::jsonb)
  FROM page
  CROSS JOIN LATERAL (
    SELECT jsonb_agg(ri.ingredient_name ORDER BY ri.ingredient_name) AS names
    FROM public.recipe_ingredients ri
    WHERE ri.recipe_id = page.id
      AND lower(ri.ingredient_name) IN (SELECT missing.name FROM missing)
  ) lacking
  ORDER BY page.percentage DESC, page.title, page.id;
END;
$$;
