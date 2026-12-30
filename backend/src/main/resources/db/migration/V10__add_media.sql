-- Uploaded files (ADR 0016, 0017), their bytes in the media folder. A file has a row from before it is
-- stored until after it is removed, so that the application removes only what its database names.
CREATE TABLE media (
    name       text        PRIMARY KEY,
    -- Null once the account is deleted.
    owner_id   uuid        REFERENCES account (id) ON DELETE SET NULL,
    label      text        NOT NULL,
    bytes      bigint      NOT NULL,
    width      integer,
    height     integer,
    created_at timestamptz NOT NULL,
    -- False while the file is on its way into the folder.
    ready      boolean     NOT NULL DEFAULT false,
    -- Set when the last question that used the file is deleted, alone or with its quiz. The file is
    -- then removed as soon as no running game holds it. Nothing else removes an owner's file.
    doomed     boolean     NOT NULL DEFAULT false
);
CREATE INDEX media_owner ON media (owner_id);

-- Which questions use which files.
CREATE TABLE media_use (
    question_id uuid NOT NULL REFERENCES question (id) ON DELETE CASCADE,
    media       text NOT NULL REFERENCES media (name),
    PRIMARY KEY (question_id, media)
);
CREATE INDEX media_use_media ON media_use (media);

ALTER TABLE quiz ADD COLUMN playback text NOT NULL DEFAULT 'host' CHECK (playback IN ('host', 'players'));

-- Each built-in type again, with a file after the text. Types never change, so these are new ones.
INSERT INTO question_type (id, name, blocks, format, created_at) VALUES
    ('5b0e6a41-9d2c-4f6e-b1a7-3c8d2e9f4a10', 'Multiple choice with a file',
     '{"content": [{"block": "text"}, {"block": "media"}],
       "input": {"block": "choice", "multiple": true},
       "scoring": {"block": "choice-match"}}',
     1, '2026-12-29T00:00:01Z'),
    ('7a3f1c58-2e94-4b07-9c6d-1f5a8b0d3e72', 'True or false with a file',
     '{"content": [{"block": "text"}, {"block": "media"}],
       "input": {"block": "choice", "multiple": false,
                 "options": [{"id": "true", "text": "True"}, {"id": "false", "text": "False"}]},
       "scoring": {"block": "choice-match"}}',
     1, '2026-12-29T00:00:02Z'),
    ('9d4b2e07-6c1a-43f8-a5e2-8b7c0d1f6a35', 'Pick one with a file',
     '{"content": [{"block": "text"}, {"block": "media"}],
       "input": {"block": "choice", "multiple": false},
       "scoring": {"block": "choice-match"}}',
     1, '2026-12-29T00:00:03Z'),
    ('e1c7a930-4f5b-4d26-8e1b-6a2f9c3d5b84', 'Free text with a file',
     '{"content": [{"block": "text"}, {"block": "media"}],
       "input": {"block": "free-text"},
       "scoring": {"block": "text-match"}}',
     1, '2026-12-29T00:00:04Z');
