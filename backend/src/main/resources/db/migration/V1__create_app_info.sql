-- The primary key can only be true, so the table never holds more than one row.
CREATE TABLE app_info (
    id      boolean PRIMARY KEY DEFAULT true CHECK (id),
    message text    NOT NULL
);

INSERT INTO app_info (message) VALUES ('Welcome to Sunquizzed');
