-- Types that hosts make (ADR 0018). Built-in types have no owner, and neither has a type whose
-- maker's account has been deleted: others use it.
ALTER TABLE question_type
    ADD COLUMN owner_id uuid REFERENCES account (id) ON DELETE SET NULL,
    ADD COLUMN hidden boolean NOT NULL DEFAULT false;
CREATE INDEX question_type_owner ON question_type (owner_id);

-- The same blocks and settings are the same type. jsonb writes equal values as the same text, and
-- the hash keeps a long list of options within what an index can hold.
CREATE UNIQUE INDEX question_type_blocks ON question_type (md5(blocks::text));
