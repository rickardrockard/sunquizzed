-- The built-in type "Clues".
INSERT INTO question_type (id, name, design, design_key, format, created_at, built_in) VALUES
    ('84a175a1-edf5-4947-80e9-331dd3987e9d', 'Clues',
     '{"rows":[[{"id":"a1","blocks":[{"id":"b1","block":"text"},{"id":"b2","block":"text","step":2},{"id":"b3","block":"text","step":3}]}],[{"id":"a2","blocks":[{"id":"b4","block":"field"}]}]],"asks":[{"id":"k1","do":"type","blocks":["b4"]}]}',
     'c09e2f6c4bda22890882a4b9816145b8d7a1f4f93b312b149a79c3e7e7a490a2',
     2, '2026-12-30T00:00:13Z', true);
