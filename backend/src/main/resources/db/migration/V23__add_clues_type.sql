-- The built-in type "Clues".
INSERT INTO question_type (id, name, design, design_key, format, created_at, built_in) VALUES
    ('c7e2a4b9-1d58-4f36-9a0e-5b8c3f6d2e71', 'Clues',
     '{"rows":[[{"id":"a1","blocks":[{"id":"b1","block":"text"},{"id":"b2","block":"text","step":2},{"id":"b3","block":"text","step":3},{"id":"b4","block":"text","step":4}]}],[{"id":"a2","blocks":[{"id":"b5","block":"field"}]}]],"asks":[{"id":"k1","do":"type","blocks":["b5"]}]}',
     '3b985a6f030f944993bb5148279c07d78a1d57203721874b7a34bc0293a1e2cd',
     2, '2026-12-30T00:00:13Z', true);
