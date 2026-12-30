-- The built-in type "Listen and answer".
INSERT INTO question_type (id, name, design, design_key, format, created_at, built_in) VALUES
    ('82d5acdf-f82c-44ff-b99f-14a6cc9a1ab5', 'Listen and answer',
     '{"rows":[[{"id":"a1","blocks":[{"id":"b1","block":"text"}]}],[{"id":"a2","blocks":[{"id":"b2","block":"media","kind":"sound"}]}],[{"id":"a3","blocks":[{"id":"b3","block":"field"}]}]],"asks":[{"id":"k1","do":"type","blocks":["b3"]}]}',
     '67df7dd20c7542728fa69d538ef553112bbbc738db8a15566006286759486ba9',
     2, '2026-12-30T00:00:16Z', true);
