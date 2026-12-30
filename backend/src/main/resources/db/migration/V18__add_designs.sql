-- Questions and types with a design (ADR 0027, 0028), beside those of blocks. Each row is one of
-- the two kinds, and its format tells which.

ALTER TABLE question
    ADD COLUMN design jsonb,
    ALTER COLUMN type_id DROP NOT NULL,
    ALTER COLUMN block_values DROP NOT NULL,
    DROP CONSTRAINT question_format_check,
    ADD CONSTRAINT question_kind CHECK (
        (format = 1 AND design IS NULL AND type_id IS NOT NULL AND block_values IS NOT NULL)
        OR (format = 2 AND design IS NOT NULL AND type_id IS NULL AND block_values IS NULL));

-- design_key is the same for equal layouts; the application makes it.
ALTER TABLE question_type
    ADD COLUMN design jsonb,
    ADD COLUMN design_key text UNIQUE,
    ALTER COLUMN blocks DROP NOT NULL,
    DROP CONSTRAINT question_type_format_check,
    ADD CONSTRAINT question_type_kind CHECK (
        (format = 1 AND blocks IS NOT NULL AND design IS NULL AND design_key IS NULL)
        OR (format = 2 AND blocks IS NULL AND design IS NOT NULL AND design_key IS NOT NULL));

-- The built-in types. A test makes each again, which finds it by its key.
INSERT INTO question_type (id, name, design, design_key, format, created_at, built_in) VALUES
    ('7c1e5a90-3b64-4d2f-9e18-a05d6f2b8c31', 'True or false',
     '{"rows":[[{"id":"a1","blocks":[{"id":"b1","block":"text"}]}],[{"id":"a2","blocks":[{"id":"b2","block":"media"}]}],[{"id":"a3","blocks":[{"id":"b3","block":"text","text":"True"},{"id":"b4","block":"text","text":"False"}]}]],"asks":[{"id":"k1","do":"click","blocks":["b3","b4"],"pick":"one"}]}',
     'f1439a8979ed65425b9370bf9e662f5b6508bf38a2ca75372c25c6f417534ab7',
     2, '2026-12-30T00:00:01Z', true),
    ('d2f80b47-6a1c-4e95-8b73-1c9e4a7f5d62', 'Pick the right answer',
     '{"rows":[[{"id":"a1","blocks":[{"id":"b1","block":"text"}]}],[{"id":"a2","blocks":[{"id":"b2","block":"text"},{"id":"b3","block":"text"},{"id":"b4","block":"text"},{"id":"b5","block":"text"}]}]],"asks":[{"id":"k1","do":"click","blocks":["b2","b3","b4","b5"],"pick":"one"}]}',
     '0bb0d004d6f5ae1f671abf9bc286f79b866d79bff7ca084ea9c8cb03187bf3b6',
     2, '2026-12-30T00:00:02Z', true),
    ('4b96e3d8-0f52-47ac-a6c1-e83b7d15f9a0', 'Pick the right picture',
     '{"rows":[[{"id":"a1","blocks":[{"id":"b1","block":"text"}]}],[{"id":"a2","blocks":[{"id":"b2","block":"media"},{"id":"b3","block":"media"},{"id":"b4","block":"media"},{"id":"b5","block":"media"}]}]],"asks":[{"id":"k1","do":"click","blocks":["b2","b3","b4","b5"],"pick":"one"}]}',
     '6da7b8f1a10c21159379c47df48bf071223440e15992422ee875aebbf2dc4ffb',
     2, '2026-12-30T00:00:03Z', true),
    ('f05a7c26-91de-4b38-b4f7-52d8c06e3a19', 'Picture beside the answers',
     '{"rows":[[{"id":"a1","blocks":[{"id":"b1","block":"text"}]}],[{"id":"a2","blocks":[{"id":"b2","block":"media"}]},{"id":"a3","blocks":[{"id":"b3","block":"text"},{"id":"b4","block":"text"},{"id":"b5","block":"text"}]}]],"asks":[{"id":"k1","do":"click","blocks":["b3","b4","b5"],"pick":"one"}]}',
     '619ea2df26c9d2e764c317a60dc9bb077d46d82cd91cc96a62e1ee9deb082dfd',
     2, '2026-12-30T00:00:04Z', true);
