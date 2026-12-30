-- A typed answer. The quiz lists texts that are accepted at once; the host rules on the others.
INSERT INTO question_type (id, name, blocks, format, created_at) VALUES
    ('c4f2a9d6-3b71-4e58-9a0c-7d15e8b2f634', 'Free text',
     '{"content": [{"block": "text"}],
       "input": {"block": "free-text"},
       "scoring": {"block": "text-match"}}',
     1, '2026-12-29T00:00:00Z');
