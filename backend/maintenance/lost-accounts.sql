-- Accounts whose user Keycloak no longer has, left by a deletion that stopped half way. Lists them;
-- with "-v remove=yes" it removes them, with their quizzes and what is saved of their games as
-- ADR 0010 says. Run by psql in the database sunquizzed: see "A deletion that stopped half way" in
-- README.md.
\set ON_ERROR_STOP on

-- The accounts first, and Keycloak's users after: someone who registers in between is then not
-- taken for lost.
SELECT coalesce(string_agg(subject, ','), '') AS accounts FROM account \gset
\connect keycloak
SELECT string_agg(u.id, ',') AS users
  FROM user_entity u JOIN realm r ON r.id = u.realm_id WHERE r.name = 'sunquizzed' \gset
\connect sunquizzed
-- Not even the service account of the app: this is not the database that the accounts came from.
\if :{?users}
\else
  DO $$ BEGIN RAISE EXCEPTION 'Keycloak has no users in the realm sunquizzed: nothing is done'; END $$;
\endif

CREATE TEMPORARY TABLE lost AS
  SELECT id, subject, created_at FROM account
  WHERE subject = ANY (string_to_array(:'accounts', ','))
    AND subject <> ALL (string_to_array(:'users', ','));

SELECT subject, created_at,
       (SELECT count(*) FROM quiz WHERE owner_id = lost.id) AS quizzes,
       (SELECT count(*) FROM game WHERE host_id = lost.id) AS games_hosted,
       (SELECT count(*) FROM game_result WHERE account_id = lost.id) AS games_played
  FROM lost ORDER BY created_at;

-- Only the exact word: "-v remove=no" must not remove.
\set removing false
\if :{?remove}
  SELECT :'remove' = 'yes' AS removing \gset
\endif
\if :removing
  BEGIN;
  SELECT count(*) AS locked FROM (SELECT FROM account WHERE id IN (SELECT id FROM lost) FOR UPDATE) AS rows \gset
  SELECT pg_advisory_xact_lock(3, 0) AS waited \gset
  -- A running game that such an account is in goes whole: it is saved for a day at most.
  DELETE FROM saved_game WHERE EXISTS (SELECT FROM lost WHERE strpos(progress::text, lost.id::text) > 0);
  DELETE FROM quiz WHERE owner_id IN (SELECT id FROM lost);
  UPDATE game_result SET nickname = NULL, answers = NULL
    WHERE account_id IS NULL AND game_id IN (SELECT id FROM game WHERE host_id IN (SELECT id FROM lost));
  UPDATE game SET host_id = NULL WHERE host_id IN (SELECT id FROM lost);
  UPDATE game_result SET account_id = NULL, nickname = NULL, answers = NULL
    WHERE account_id IN (SELECT id FROM lost);
  DELETE FROM game WHERE host_id IS NULL AND NOT EXISTS
    (SELECT FROM game_result WHERE game_id = game.id AND account_id IS NOT NULL);
  DELETE FROM played_quiz WHERE NOT EXISTS (SELECT FROM game WHERE played_quiz_id = played_quiz.id);
  DELETE FROM account WHERE id IN (SELECT id FROM lost);
  COMMIT;
  \echo 'The accounts listed above are removed.'
\else
  \echo 'Nothing is removed. To remove the accounts listed above, run again with -v remove=yes.'
\endif
