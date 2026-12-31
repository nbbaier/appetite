-- Migration: Speed up match_recipes_to_pantry
--
-- Same signature, return type and results as before. The previous version looked
-- up ingredients recipe by recipe and built the missing-ingredient JSON for every
-- recipe before returning one page. This version:
--   1. scores all recipes from counts in one pass over recipe_ingredients,
--   2. looks up titles only for recipes that pass the filters,
--   3. builds the JSON only for the recipes on the requested page.
--
-- Two orders that used to depend on the query plan are now fixed: recipes with
-- the same percentage and title are ordered by recipe_id, so pages cannot
-- overlap, and missing ingredients are listed by name.

CREATE OR REPLACE FUNCTION match_recipes_to_pantry(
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
) LANGUAGE plpgsql AS $$
BEGIN
  RETURN QUERY
  WITH pantry AS MATERIALIZED (
    -- A name held more than once counts once per pantry row, as it always has.
    SELECT LOWER(i.name) AS name, COUNT(*)::INT AS copies
    FROM ingredients i
    WHERE i.user_id = match_recipes_to_pantry.user_id
    GROUP BY LOWER(i.name)
  ),
  scores AS (
    SELECT
      ri.recipe_id AS id,
      ROUND(
        COALESCE(SUM(pantry.copies), 0)::NUMERIC / SUM(COALESCE(pantry.copies, 1)) * 100,
        2
      ) AS percentage,
      COUNT(*) - COUNT(pantry.copies) AS missing_count
    FROM recipe_ingredients ri
    LEFT JOIN pantry ON pantry.name = LOWER(ri.ingredient_name)
    GROUP BY ri.recipe_id
  ),
  page AS (
    SELECT r.id, r.title, scores.percentage
    FROM scores
    CROSS JOIN LATERAL (
      -- OFFSET 0 keeps this a primary-key lookup per remaining recipe. As a plain
      -- join, the planner scans the whole recipes table a second time.
      SELECT recipes.id, recipes.title
      FROM recipes
      WHERE recipes.id = scores.id
      OFFSET 0
    ) r
    WHERE scores.percentage >= min_match_percentage
      AND (max_missing_ingredients IS NULL OR scores.missing_count <= max_missing_ingredients)
    ORDER BY scores.percentage DESC, r.title, r.id
    LIMIT limit_count OFFSET offset_count
  )
  SELECT page.id, page.title, page.percentage, COALESCE(missing.names, '[]'::jsonb)
  FROM page
  CROSS JOIN LATERAL (
    -- NOT IN is null-safe here: ingredients.name is NOT NULL.
    SELECT JSONB_AGG(ri.ingredient_name ORDER BY ri.ingredient_name) AS names
    FROM recipe_ingredients ri
    WHERE ri.recipe_id = page.id
      AND LOWER(ri.ingredient_name) NOT IN (SELECT pantry.name FROM pantry)
  ) missing
  ORDER BY page.percentage DESC, page.title, page.id;
END;
$$;
