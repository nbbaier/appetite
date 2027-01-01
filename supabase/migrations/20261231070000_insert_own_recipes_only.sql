-- Migration: signed-in users add recipes under their own account only.
--
-- Recipes without an owner are shown to everyone. They come from migrations and
-- the dashboard, which do not go through these policies.

DROP POLICY IF EXISTS "Users can insert own recipes or admin can insert predefined" ON public.recipes;

CREATE POLICY "Users can insert own recipes" ON public.recipes
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);
