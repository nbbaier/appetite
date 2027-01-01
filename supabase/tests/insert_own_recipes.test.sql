-- Run with `supabase test db` against a local database. Rolls back.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
SELECT plan(5);

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-4000-8000-0000000000a1', 'insert-test-a@example.test'),
  ('00000000-0000-4000-8000-0000000000b1', 'insert-test-b@example.test');
INSERT INTO recipes (id, title) VALUES
  ('00000000-0000-4000-8000-000000000001', 'zz-insert Shared');

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}';

SELECT lives_ok(
  $$INSERT INTO recipes (title, user_id) VALUES ('zz-insert Own', '00000000-0000-4000-8000-0000000000a1')$$,
  'a user can add their own recipe'
);
SELECT throws_ok(
  $$INSERT INTO recipes (title) VALUES ('zz-insert No owner')$$, '42501', NULL,
  'a user cannot add a recipe without an owner'
);
SELECT throws_ok(
  $$INSERT INTO recipes (title, user_id) VALUES ('zz-insert Other', '00000000-0000-4000-8000-0000000000b1')$$,
  '42501', NULL,
  'a user cannot add a recipe for someone else'
);
SELECT throws_ok(
  $$UPDATE recipes SET user_id = NULL WHERE title = 'zz-insert Own'$$, '42501', NULL,
  'a user cannot give up ownership of a recipe'
);
SELECT results_eq(
  $$SELECT title FROM recipes WHERE title LIKE 'zz-insert %' ORDER BY title$$,
  $$VALUES ('zz-insert Own'), ('zz-insert Shared')$$,
  'a user still sees shared recipes and their own'
);

SELECT * FROM finish();
ROLLBACK;
