-- Who may register, as the administrator chose it (ADR 0023): one row for PUBLIC_URL on https and
-- one for not. Without a row the mode is the default. Owned by the module of the accounts.
CREATE TABLE registration (
    https boolean PRIMARY KEY,
    mode  text    NOT NULL CHECK (mode IN ('open', 'approval', 'closed'))
);

-- A type without an owner is built in, or its maker's account is deleted. The administrator tells
-- them apart (ADR 0024). A later built-in type sets this when it is inserted.
ALTER TABLE question_type ADD COLUMN built_in boolean NOT NULL DEFAULT false;
UPDATE question_type SET built_in = true WHERE id IN (
    '0d7835a3-52f2-4291-9a76-09498e903d3f', 'aa69e2f4-b35f-41c8-ab8b-4b4d17367812',
    '5b0e8c1f-9d2a-4f67-8a34-c1e7b6d90f25', 'c4f2a9d6-3b71-4e58-9a0c-7d15e8b2f634',
    '5b0e6a41-9d2c-4f6e-b1a7-3c8d2e9f4a10', '7a3f1c58-2e94-4b07-9c6d-1f5a8b0d3e72',
    '9d4b2e07-6c1a-43f8-a5e2-8b7c0d1f6a35', 'e1c7a930-4f5b-4d26-8e1b-6a2f9c3d5b84',
    '3e9a6b12-8d45-4c7f-9a21-5f0b7c3e8d64', 'b84d1f07-2a6c-4e93-8c5a-91d7e0a4f23b');
