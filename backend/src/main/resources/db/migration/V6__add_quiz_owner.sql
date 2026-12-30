-- Who owns a quiz (ADR 0010). None for one made before login, or by a guest while login is not
-- required. No cascade: the module of the quizzes deletes them when the account is deleted.
ALTER TABLE quiz ADD COLUMN owner_id uuid REFERENCES account (id);
CREATE INDEX quiz_owner_id ON quiz (owner_id);
