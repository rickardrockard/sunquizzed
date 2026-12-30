-- A choice where exactly one option is picked and correct, with options of each question's own.
INSERT INTO question_type (id, name, blocks, format, created_at) VALUES
    ('5b0e8c1f-9d2a-4f67-8a34-c1e7b6d90f25', 'Pick one',
     '{"content": [{"block": "text"}],
       "input": {"block": "choice", "multiple": false},
       "scoring": {"block": "choice-match"}}',
     1, '2026-12-28T00:00:00Z');
