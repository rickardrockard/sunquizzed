-- Whether time matters (ADR 0014): the quiz's default, and a question's own, which is null while it
-- follows the quiz. Quizzes from before this keep the time bonus that all had. The default is
-- dropped again: every write states the value.
ALTER TABLE quiz ADD COLUMN timing text NOT NULL DEFAULT 'speed' CHECK (timing IN ('speed', 'limit', 'none'));
ALTER TABLE quiz ALTER COLUMN timing DROP DEFAULT;
ALTER TABLE question ADD COLUMN timing text CHECK (timing IN ('speed', 'limit', 'none'));
