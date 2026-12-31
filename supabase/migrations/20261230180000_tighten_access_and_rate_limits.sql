-- Private recipes: the original "Anyone can read recipes" policy was never
-- dropped, so it overrode "Read public or own recipes" (policies are ORed).
DROP POLICY IF EXISTS "Anyone can read recipes" ON recipes;

-- Ingredients and steps follow the visibility of their recipe. The subquery is
-- itself subject to the policies on recipes.
DROP POLICY IF EXISTS "Anyone can read recipe ingredients" ON recipe_ingredients;
CREATE POLICY "Read ingredients of visible recipes" ON recipe_ingredients
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM recipes WHERE recipes.id = recipe_ingredients.recipe_id));

DROP POLICY IF EXISTS "Anyone can read recipe instructions" ON recipe_instructions;
CREATE POLICY "Read instructions of visible recipes" ON recipe_instructions
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM recipes WHERE recipes.id = recipe_instructions.recipe_id));

-- Low stock: run as the caller so row level security applies, whatever user id
-- is passed in.
ALTER FUNCTION get_low_stock_ingredients(uuid) SECURITY INVOKER;
REVOKE EXECUTE ON FUNCTION get_low_stock_ingredients(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION get_low_stock_ingredients(uuid) TO authenticated;

-- Rate limits: only edge functions (service role) may touch the counters.
ALTER TABLE rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE rate_limits FROM PUBLIC, anon, authenticated;

-- Counts a request and reports whether it is within the limit for the current
-- minute. A single statement, so concurrent requests cannot slip past.
CREATE OR REPLACE FUNCTION consume_rate_limit(p_key text, p_limit integer)
RETURNS boolean
LANGUAGE sql
SET search_path = public
AS $$
  INSERT INTO rate_limits AS r (key, window_start, count)
  VALUES (p_key, date_trunc('minute', now()), 1)
  ON CONFLICT (key, window_start) DO UPDATE SET count = r.count + 1
  RETURNING r.count <= p_limit;
$$;
REVOKE EXECUTE ON FUNCTION consume_rate_limit(text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION consume_rate_limit(text, integer) TO service_role;
