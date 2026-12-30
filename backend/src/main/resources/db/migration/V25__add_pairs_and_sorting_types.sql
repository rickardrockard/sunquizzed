-- The built-in types "Make pairs" and "Sort into groups".
INSERT INTO question_type (id, name, design, design_key, format, created_at, built_in) VALUES
    ('d82a8edc-3885-496b-83fa-496eb8167181', 'Make pairs',
     '{"rows":[[{"id":"a1","blocks":[{"id":"b1","block":"text"}]}],[{"id":"a2","blocks":[{"id":"b2","block":"text"},{"id":"b3","block":"text"},{"id":"b4","block":"text"}]},{"id":"a3","blocks":[{"id":"b5","block":"text"},{"id":"b6","block":"text"},{"id":"b7","block":"text"}]}]],"asks":[{"id":"k1","do":"drag","blocks":["b5","b6","b7"],"to":["b2","b3","b4"]}]}',
     '4ca91d4e7e276c35a8545de2d9130232ad9716e740024e950922e65a049ed5a0',
     2, '2026-12-30T00:00:14Z', true),
    ('ce04529c-84e7-40cf-80e6-fc73316a634a', 'Sort into groups',
     '{"rows":[[{"id":"a1","blocks":[{"id":"b1","block":"text"}]}],[{"id":"a2","blocks":[{"id":"b2","block":"text"}]},{"id":"a3","blocks":[{"id":"b3","block":"text"}]}],[{"id":"a4","blocks":[{"id":"b4","block":"text"},{"id":"b5","block":"text"},{"id":"b6","block":"text"},{"id":"b7","block":"text"}]}]],"asks":[{"id":"k1","do":"drag","blocks":["b4","b5","b6","b7"],"to":["a2","a3"]}]}',
     '1aaa3d55594f954a06158155eba2dfd4eeadd7e08b6deefe82412ecf711a434a',
     2, '2026-12-30T00:00:15Z', true);
