-- Migration: send live updates for the tables the app subscribes to.
--
-- The pantry and shopping pages already listen for changes, but no table was in
-- the supabase_realtime publication, so nothing was ever sent. Row level
-- security still decides which inserted and updated rows a user receives.
--
-- The app filters on user_id or shopping_list_id. By default a delete event only
-- carries the primary key, so it would never match those filters. REPLICA
-- IDENTITY FULL makes the filter columns available. Delete events themselves
-- still contain nothing but the id of the deleted row.

DO $$
DECLARE
  live_table text;
BEGIN
  FOREACH live_table IN ARRAY ARRAY['ingredients', 'shopping_lists', 'shopping_list_items']
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = live_table
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', live_table);
    END IF;
    EXECUTE format('ALTER TABLE public.%I REPLICA IDENTITY FULL', live_table);
  END LOOP;
END;
$$;
