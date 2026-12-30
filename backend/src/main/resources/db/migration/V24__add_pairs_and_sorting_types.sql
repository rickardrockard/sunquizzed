-- The built-in types "Match pairs" and "Sort into groups".
INSERT INTO question_type (id, name, design, design_key, format, created_at, built_in) VALUES
    ('e4b7c1a3-92d5-4f08-b6e7-3a1c5d8f0b24', 'Match pairs',
     '{"rows":[[{"id":"a1","blocks":[{"id":"b1","block":"text"}]}],[{"id":"a2","blocks":[{"id":"b2","block":"text"},{"id":"b3","block":"text"},{"id":"b4","block":"text"}]},{"id":"a3","blocks":[{"id":"b5","block":"text"},{"id":"b6","block":"text"},{"id":"b7","block":"text"}]}]],"asks":[{"id":"k1","do":"drag","blocks":["b5","b6","b7"],"to":["b2","b3","b4"]}]}',
     '4ca91d4e7e276c35a8545de2d9130232ad9716e740024e950922e65a049ed5a0',
     2, '2026-12-30T00:00:14Z', true),
    ('8d3f6a92-5c1b-4e7d-a2f4-6b9e0c3d7a15', 'Sort into groups',
     '{"rows":[[{"id":"a1","blocks":[{"id":"b1","block":"text"}]}],[{"id":"a2","blocks":[{"id":"b2","block":"text"}]},{"id":"a3","blocks":[{"id":"b3","block":"text"}]}],[{"id":"a4","blocks":[{"id":"b4","block":"text"},{"id":"b5","block":"text"},{"id":"b6","block":"text"},{"id":"b7","block":"text"}]}]],"asks":[{"id":"k1","do":"drag","blocks":["b4","b5","b6","b7"],"to":["a2","a3"]}]}',
     '1aaa3d55594f954a06158155eba2dfd4eeadd7e08b6deefe82412ecf711a434a',
     2, '2026-12-30T00:00:15Z', true);
