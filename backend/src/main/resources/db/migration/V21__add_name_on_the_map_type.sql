-- The built-in type "Name on the map".
INSERT INTO question_type (id, name, design, design_key, format, created_at, built_in) VALUES
    ('597ea1de-b2e1-47f0-8bc0-26ff50c78802', 'Name on the map',
     '{"rows":[[{"id":"a1","blocks":[{"id":"b1","block":"text"}]}],[{"id":"a2","blocks":[{"id":"b2","block":"map","view":{"west":-180.0,"south":-60.0,"east":180.0,"north":80.0},"layers":["borders"]}]}]],"asks":[{"id":"k1","do":"name","blocks":["b2"]}]}',
     '07c2571b286179559e3504f78c144a15954c6ba862e06e0ffeb8c95fe4bcb2b3',
     2, '2026-12-30T00:00:06Z', true);
