-- A user who is administrator, beside the one of the environment (ADR 0031).
ALTER TABLE account ADD COLUMN administrator boolean NOT NULL DEFAULT false;
