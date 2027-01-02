-- Migration: let the app retry adding a recipe without adding it twice.
--
-- save_recipe now accepts an id for a new recipe, as p_recipe -> 'id'. If the
-- answer to a save is lost, the app sends the same id again. A recipe of the
-- caller that already has this id is then replaced instead of added once more.
-- Without an id nothing changes, and the old function ignores it, so this can be
-- applied before or after the app that sends it.
--
-- The rest of the function is the same as in
-- 20261231040000_save_recipe_with_ingredients_and_steps.sql.

CREATE OR REPLACE FUNCTION public.save_recipe(p_recipe JSONB, p_recipe_id UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  caller CONSTANT UUID := auth.uid();
  input RECORD;
  target UUID := p_recipe_id;
  new_id UUID;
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

  IF target IS NULL THEN
    new_id := coalesce((p_recipe ->> 'id')::uuid, gen_random_uuid());
    -- Added before, but the answer never reached the app.
    SELECT r.id INTO target
    FROM public.recipes r
    WHERE r.id = new_id AND r.user_id = caller;
  END IF;

  IF target IS NULL THEN
    INSERT INTO public.recipes (
      id, user_id, title, description, image_url, prep_time, cook_time, servings,
      difficulty, cuisine_type
    ) VALUES (
      new_id, caller, input.title, input.description, coalesce(input.image_url, ''),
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
    WHERE r.id = target AND r.user_id = caller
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
