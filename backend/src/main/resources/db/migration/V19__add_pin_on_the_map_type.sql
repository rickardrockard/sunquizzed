-- The built-in type "Pin on the map", the last of the built-in layouts.
INSERT INTO question_type (id, name, design, design_key, format, created_at, built_in) VALUES
    ('6bb34e90-1363-486d-a292-ede9e9421bfa', 'Pin on the map',
     '{"rows":[[{"id":"a1","blocks":[{"id":"b1","block":"text"}]}],[{"id":"a2","blocks":[{"id":"b2","block":"map","view":{"west":-180.0,"south":-60.0,"east":180.0,"north":80.0},"layers":["borders"]}]}]],"asks":[{"id":"k1","do":"pin","blocks":["b2"]}]}',
     '5c1412e3273a3718a31984d7fabc15a64da95129fe1f63ac9531b29b9cc68f92',
     2, '2026-12-30T00:00:05Z', true);
