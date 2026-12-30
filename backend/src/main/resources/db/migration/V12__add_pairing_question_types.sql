-- Pairing two lists (ADR 0019), with and without a file.
INSERT INTO question_type (id, name, blocks, format, created_at) VALUES
    ('3e9a6b12-8d45-4c7f-9a21-5f0b7c3e8d64', 'Pairing',
     '{"content": [{"block": "text"}],
       "input": {"block": "pairing"},
       "scoring": {"block": "pair-match"}}',
     1, '2026-12-29T00:00:05Z'),
    ('b84d1f07-2a6c-4e93-8c5a-91d7e0a4f23b', 'Pairing with a file',
     '{"content": [{"block": "text"}, {"block": "media"}],
       "input": {"block": "pairing"},
       "scoring": {"block": "pair-match"}}',
     1, '2026-12-29T00:00:06Z');
