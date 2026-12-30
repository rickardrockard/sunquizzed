-- See docs/adr/0006-question-types-by-id.md. The format columns deliberately have no default: every
-- write states the format of the JSON that it stores.

CREATE TABLE question_type (
    id         uuid        PRIMARY KEY,
    name       text        NOT NULL,
    blocks     jsonb       NOT NULL,
    format     integer     NOT NULL CHECK (format = 1),
    created_at timestamptz NOT NULL
);

CREATE TABLE quiz (
    id         uuid        PRIMARY KEY,
    title      text        NOT NULL,
    version    integer     NOT NULL,
    updated_at timestamptz NOT NULL
);

CREATE TABLE question (
    id                 uuid    PRIMARY KEY,
    quiz_id            uuid    NOT NULL REFERENCES quiz (id) ON DELETE CASCADE,
    position           integer NOT NULL,
    type_id            uuid    NOT NULL REFERENCES question_type (id),
    time_limit_seconds integer NOT NULL,
    max_points         integer NOT NULL,
    block_values       jsonb   NOT NULL,
    format             integer NOT NULL CHECK (format = 1),
    -- Checked at commit, so that reordering may pass through equal positions.
    UNIQUE (quiz_id, position) DEFERRABLE INITIALLY DEFERRED
);

-- The built-in types, listed in the order of their creation times.
INSERT INTO question_type (id, name, blocks, format, created_at) VALUES
    ('0d7835a3-52f2-4291-9a76-09498e903d3f', 'Multiple choice',
     '{"content": [{"block": "text"}],
       "input": {"block": "choice", "multiple": true},
       "scoring": {"block": "choice-match"}}',
     1, '2026-12-27T00:00:00Z'),
    ('aa69e2f4-b35f-41c8-ab8b-4b4d17367812', 'True or false',
     '{"content": [{"block": "text"}],
       "input": {"block": "choice", "multiple": false,
                 "options": [{"id": "true", "text": "True"}, {"id": "false", "text": "False"}]},
       "scoring": {"block": "choice-match"}}',
     1, '2026-12-27T00:00:01Z');
