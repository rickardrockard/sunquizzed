-- The built-in type "Place on a scale".
INSERT INTO question_type (id, name, design, design_key, format, created_at, built_in) VALUES
    ('a1f5c8d2-6b3e-4a97-8c41-2d9e7f0b5a16', 'Place on a scale',
     '{"rows":[[{"id":"a1","blocks":[{"id":"b1","block":"text"}]}],[{"id":"a2","blocks":[{"id":"b2","block":"scale","min":0.0,"max":100.0},{"id":"b3","block":"text"},{"id":"b4","block":"text"},{"id":"b5","block":"text"}]}]],"asks":[{"id":"k1","do":"place","blocks":["b3","b4","b5"],"rule":"near","on":"b2"}]}',
     'f7e238aac9a9bc9f95fef98e0276c2eddbe2219d1d2d5b48267ea7db42b45146',
     2, '2026-12-30T00:00:12Z', true);
