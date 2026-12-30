-- Migration: Speed up match_recipes_to_pantry
--
-- Same signature, return type and results as before. The previous version built
-- the missing-ingredient JSON for every recipe and sorted every ingredient row
-- before returning one page. This version:
--   1. matches each distinct ingredient name against the pantry once,
--   2. scores recipes from integer counts,
--   3. builds the JSON only for the recipes on the requested page.
--
-- recipe_id is now the final tie-break. Recipes with the same percentage and
-- title previously came back in arbitrary order, so pages could overlap.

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
  WITH pantry AS (
    -- A name held more than once counts once per pantry row, as it always has.
    SELECT LOWER(i.name) AS name, COUNT(*)::INT AS copies
    FROM ingredients i
    WHERE i.user_id = match_recipes_to_pantry.user_id
    GROUP BY LOWER(i.name)
  ),
  matched_names AS MATERIALIZED (
    SELECT names.ingredient_name, pantry.copies
    FROM (SELECT DISTINCT ri.ingredient_name FROM recipe_ingredients ri) names
    JOIN pantry ON pantry.name = LOWER(names.ingredient_name)
  ),
  scores AS (
    SELECT
      ri.recipe_id AS id,
      ROUND(
        COALESCE(SUM(mn.copies), 0)::NUMERIC / SUM(COALESCE(mn.copies, 1)) * 100,
        2
      ) AS percentage,
      COUNT(*) - COUNT(mn.copies) AS missing_count
    FROM recipe_ingredients ri
    LEFT JOIN matched_names mn ON mn.ingredient_name = ri.ingredient_name
    GROUP BY ri.recipe_id
  ),
  page AS (
    SELECT r.id, r.title, scores.percentage
    FROM scores
    JOIN recipes r ON r.id = scores.id
    WHERE scores.percentage >= min_match_percentage
      AND (max_missing_ingredients IS NULL OR scores.missing_count <= max_missing_ingredients)
    ORDER BY scores.percentage DESC, r.title, r.id
    LIMIT limit_count OFFSET offset_count
  )
  SELECT page.id, page.title, page.percentage, COALESCE(missing.names, '[]'::jsonb)
  FROM page
  CROSS JOIN LATERAL (
    -- NOT IN is null-safe here (ingredient_name is NOT NULL) and is hashed once
    -- for the whole page. ctid keeps the names in stored order; recipe_ingredients
    -- has no position column.
    SELECT JSONB_AGG(ri.ingredient_name ORDER BY ri.ctid) AS names
    FROM recipe_ingredients ri
    WHERE ri.recipe_id = page.id
      AND ri.ingredient_name NOT IN (SELECT mn.ingredient_name FROM matched_names mn)
  ) missing
  ORDER BY page.percentage DESC, page.title, page.id;
END;
$$;
