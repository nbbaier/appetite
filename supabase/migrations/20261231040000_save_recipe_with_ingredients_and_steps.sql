-- Migration: let users save the ingredients and steps of their own recipes.
--
-- Until now both tables only had SELECT policies, so nobody could write to them
-- through the API. This adds:
--   1. insert, update and delete policies for recipes the caller owns,
--   2. size limits on both tables,
--   3. save_recipe, which saves a recipe with its ingredients and steps in one
--      transaction.
-- Nothing existing changes, so it can be applied before the app that uses it.

CREATE POLICY "Users can add ingredients to own recipes" ON public.recipe_ingredients
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.recipes r
    WHERE r.id = recipe_ingredients.recipe_id AND r.user_id = (SELECT auth.uid())
  ));

CREATE POLICY "Users can update ingredients of own recipes" ON public.recipe_ingredients
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.recipes r
    WHERE r.id = recipe_ingredients.recipe_id AND r.user_id = (SELECT auth.uid())
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.recipes r
    WHERE r.id = recipe_ingredients.recipe_id AND r.user_id = (SELECT auth.uid())
  ));

CREATE POLICY "Users can delete ingredients of own recipes" ON public.recipe_ingredients
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.recipes r
    WHERE r.id = recipe_ingredients.recipe_id AND r.user_id = (SELECT auth.uid())
  ));

CREATE POLICY "Users can add instructions to own recipes" ON public.recipe_instructions
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.recipes r
    WHERE r.id = recipe_instructions.recipe_id AND r.user_id = (SELECT auth.uid())
  ));

CREATE POLICY "Users can update instructions of own recipes" ON public.recipe_instructions
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.recipes r
    WHERE r.id = recipe_instructions.recipe_id AND r.user_id = (SELECT auth.uid())
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.recipes r
    WHERE r.id = recipe_instructions.recipe_id AND r.user_id = (SELECT auth.uid())
  ));

CREATE POLICY "Users can delete instructions of own recipes" ON public.recipe_instructions
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.recipes r
    WHERE r.id = recipe_instructions.recipe_id AND r.user_id = (SELECT auth.uid())
  ));

-- The limits match recipeInputSchema in src/lib/validation/schemas.ts. NOT VALID
-- checks new and changed rows only, so an unusual old row cannot block this.
-- [^[:space:]] means: at least one character that is not white space.
ALTER TABLE public.recipe_ingredients
  ADD CONSTRAINT recipe_ingredients_sizes CHECK (
    ingredient_name ~ '[^[:space:]]'
    AND char_length(ingredient_name) <= 255
    AND char_length(unit) <= 50
    AND char_length(notes) <= 500
    AND quantity BETWEEN 0 AND 99999.99
  ) NOT VALID;

ALTER TABLE public.recipe_instructions
  ADD CONSTRAINT recipe_instructions_sizes CHECK (
    instruction ~ '[^[:space:]]'
    AND char_length(instruction) <= 2000
  ) NOT VALID;

-- Saves a recipe with all its ingredients and steps, or changes nothing: any
-- error undoes the whole call. Without p_recipe_id it adds a recipe; with it, it
-- replaces that recipe's fields, ingredients and steps. Steps are numbered in
-- the order they are given. Runs as the caller, so row level security applies.
CREATE FUNCTION public.save_recipe(p_recipe JSONB, p_recipe_id UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  caller CONSTANT UUID := auth.uid();
  input RECORD;
  saved public.recipes;
BEGIN
  IF caller IS NULL THEN
    RAISE EXCEPTION 'You must be signed in to save a recipe.' USING ERRCODE = '42501';
  END IF;

  -- A missing list is an error, so that it can never empty a saved recipe.
  IF jsonb_typeof(p_recipe) IS DISTINCT FROM 'object'
    OR jsonb_typeof(p_recipe -> 'ingredients') IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_recipe -> 'instructions') IS DISTINCT FROM 'array'
  THEN
    RAISE EXCEPTION 'A recipe needs a list of ingredients and a list of steps.' USING ERRCODE = '22023';
  END IF;

  IF jsonb_array_length(p_recipe -> 'ingredients') > 100
    OR jsonb_array_length(p_recipe -> 'instructions') > 100
  THEN
    RAISE EXCEPTION 'A recipe can have at most 100 ingredients and 100 steps.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO input
  FROM jsonb_to_record(p_recipe) AS fields (
    title TEXT, description TEXT, image_url TEXT, prep_time INT, cook_time INT,
    servings INT, difficulty TEXT, cuisine_type TEXT
  );

  IF (
    input.title ~ '[^[:space:]]' AND char_length(input.title) <= 255
    AND input.description ~ '[^[:space:]]' AND char_length(input.description) <= 5000
    AND char_length(coalesce(input.image_url, '')) <= 2048
    AND input.prep_time BETWEEN 0 AND 525600
    AND input.cook_time BETWEEN 0 AND 525600
    AND input.servings BETWEEN 1 AND 1000
    AND input.difficulty IN ('Easy', 'Medium', 'Hard')
    AND char_length(coalesce(input.cuisine_type, '')) <= 100
  ) IS NOT TRUE THEN
    RAISE EXCEPTION 'A recipe field is missing, too long or out of range.' USING ERRCODE = '22023';
  END IF;

  IF p_recipe_id IS NULL THEN
    INSERT INTO public.recipes (
      user_id, title, description, image_url, prep_time, cook_time, servings,
      difficulty, cuisine_type
    ) VALUES (
      caller, input.title, input.description, coalesce(input.image_url, ''),
      input.prep_time, input.cook_time, input.servings, input.difficulty,
      coalesce(input.cuisine_type, '')
    )
    RETURNING * INTO saved;
  ELSE
    -- Also locks the row, so two saves of one recipe cannot mix their lists.
    UPDATE public.recipes r SET
      title = input.title,
      description = input.description,
      image_url = coalesce(input.image_url, ''),
      prep_time = input.prep_time,
      cook_time = input.cook_time,
      servings = input.servings,
      difficulty = input.difficulty,
      cuisine_type = coalesce(input.cuisine_type, '')
    WHERE r.id = p_recipe_id AND r.user_id = caller
    RETURNING r.* INTO saved;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'This recipe is gone, or it is not yours to change.' USING ERRCODE = '42501';
    END IF;

    DELETE FROM public.recipe_ingredients ri WHERE ri.recipe_id = saved.id;
    DELETE FROM public.recipe_instructions rs WHERE rs.recipe_id = saved.id;
  END IF;

  -- The table allows more here, because shared recipes may leave these out.
  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_recipe -> 'ingredients') AS item (quantity NUMERIC, unit TEXT)
    WHERE (item.quantity >= 0.01 AND item.unit ~ '[^[:space:]]') IS NOT TRUE
  ) THEN
    RAISE EXCEPTION 'Every ingredient needs a quantity and a unit.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.recipe_ingredients (recipe_id, ingredient_name, quantity, unit, notes)
  SELECT saved.id, item.ingredient_name, item.quantity, item.unit, coalesce(item.notes, '')
  FROM jsonb_to_recordset(p_recipe -> 'ingredients') AS item (
    ingredient_name TEXT, quantity NUMERIC, unit TEXT, notes TEXT
  );

  INSERT INTO public.recipe_instructions (recipe_id, step_number, instruction)
  SELECT saved.id, step.position, step.value ->> 'instruction'
  FROM jsonb_array_elements(p_recipe -> 'instructions') WITH ORDINALITY AS step (value, position);

  RETURN jsonb_build_object(
    'recipe', to_jsonb(saved),
    'ingredients', (
      SELECT coalesce(jsonb_agg(to_jsonb(ri) ORDER BY ri.ingredient_name), '[]'::jsonb)
      FROM public.recipe_ingredients ri
      WHERE ri.recipe_id = saved.id
    ),
    'instructions', (
      SELECT coalesce(jsonb_agg(to_jsonb(rs) ORDER BY rs.step_number), '[]'::jsonb)
      FROM public.recipe_instructions rs
      WHERE rs.recipe_id = saved.id
    )
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.save_recipe(JSONB, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_recipe(JSONB, UUID) TO authenticated;
