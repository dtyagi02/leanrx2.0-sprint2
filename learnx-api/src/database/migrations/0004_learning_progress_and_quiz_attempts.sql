-- Up Migration
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM enrollments GROUP BY id, student_id, subject_id HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Pre-migration check failed: duplicate enrollment (id, student_id, subject_id) rows detected';
  END IF;
  IF EXISTS (
    SELECT 1 FROM resources GROUP BY id, topic_id HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Pre-migration check failed: duplicate resource (id, topic_id) rows detected';
  END IF;
  IF EXISTS (
    SELECT 1 FROM questions GROUP BY id, subject_id HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Pre-migration check failed: duplicate question (id, subject_id) rows detected';
  END IF;
END $$;

ALTER TABLE enrollments
  ADD CONSTRAINT uq_enrollments_id_student_subject UNIQUE (id, student_id, subject_id);

ALTER TABLE resources
  ADD CONSTRAINT uq_resources_id_topic UNIQUE (id, topic_id);

ALTER TABLE questions
  ADD CONSTRAINT uq_questions_id_subject UNIQUE (id, subject_id);

CREATE TYPE quiz_type AS ENUM ('SUBJECT', 'TOPIC');

CREATE TABLE lesson_progress (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_mongo_id VARCHAR(24) UNIQUE,
  student_id UUID NOT NULL,
  enrollment_id UUID NOT NULL,
  subject_id UUID NOT NULL,
  topic_id UUID NOT NULL,
  completed BOOLEAN NOT NULL DEFAULT FALSE,
  completed_at TIMESTAMPTZ,
  last_accessed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  best_quiz_score SMALLINT,
  last_quiz_score SMALLINT,
  quiz_passed BOOLEAN NOT NULL DEFAULT FALSE,
  last_quiz_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_lp_legacy_mongo_id_hex
    CHECK (legacy_mongo_id IS NULL OR legacy_mongo_id ~ '^[0-9a-f]{24}$'),
  CONSTRAINT chk_lp_best_quiz_score_range
    CHECK (best_quiz_score IS NULL OR best_quiz_score BETWEEN 0 AND 100),
  CONSTRAINT chk_lp_last_quiz_score_range
    CHECK (last_quiz_score IS NULL OR last_quiz_score BETWEEN 0 AND 100),
  CONSTRAINT uq_lesson_progress_student_topic UNIQUE (student_id, topic_id),
  CONSTRAINT uq_lesson_progress_id_topic UNIQUE (id, topic_id),
  CONSTRAINT fk_lp_enrollment_student_subject
    FOREIGN KEY (enrollment_id, student_id, subject_id)
    REFERENCES enrollments(id, student_id, subject_id) ON DELETE CASCADE,
  CONSTRAINT fk_lp_topic_subject
    FOREIGN KEY (topic_id, subject_id)
    REFERENCES topics(id, subject_id) ON DELETE CASCADE
);

CREATE INDEX idx_lesson_progress_student_subject ON lesson_progress (student_id, subject_id);
CREATE INDEX idx_lesson_progress_enrollment_completed ON lesson_progress (enrollment_id, completed);

CREATE TRIGGER trg_lesson_progress_set_updated_at
  BEFORE UPDATE ON lesson_progress
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

CREATE TABLE lesson_resource_completions (
  lesson_progress_id UUID NOT NULL,
  topic_id UUID NOT NULL,
  resource_id UUID NOT NULL,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (lesson_progress_id, resource_id),
  CONSTRAINT fk_lrc_progress_topic
    FOREIGN KEY (lesson_progress_id, topic_id)
    REFERENCES lesson_progress(id, topic_id) ON DELETE CASCADE,
  CONSTRAINT fk_lrc_resource_topic
    FOREIGN KEY (resource_id, topic_id)
    REFERENCES resources(id, topic_id) ON DELETE CASCADE
);

CREATE INDEX idx_lrc_resource_id ON lesson_resource_completions (resource_id);

CREATE TABLE quiz_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_mongo_id VARCHAR(24) UNIQUE,
  student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id UUID NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  topic_id UUID,
  original_topic_id VARCHAR(24),
  quiz_type quiz_type NOT NULL,
  score SMALLINT NOT NULL CHECK (score BETWEEN 0 AND 100),
  total INTEGER NOT NULL CHECK (total >= 1),
  correct_count INTEGER NOT NULL CHECK (correct_count >= 0),
  incorrect_count INTEGER NOT NULL CHECK (incorrect_count >= 0),
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_quiz_attempts_id_subject UNIQUE (id, subject_id),
  CONSTRAINT chk_qa_legacy_mongo_id_hex
    CHECK (legacy_mongo_id IS NULL OR legacy_mongo_id ~ '^[0-9a-f]{24}$'),
  CONSTRAINT chk_qa_original_topic_id_hex
    CHECK (original_topic_id IS NULL OR original_topic_id ~ '^[0-9a-f]{24}$'),
  CONSTRAINT chk_qa_type_topic_consistency
    CHECK (
      (quiz_type = 'SUBJECT' AND topic_id IS NULL AND original_topic_id IS NULL)
      OR (quiz_type = 'TOPIC' AND original_topic_id IS NOT NULL)
    ),
  CONSTRAINT fk_qa_topic_subject
    FOREIGN KEY (topic_id, subject_id)
    REFERENCES topics(id, subject_id) ON DELETE SET NULL (topic_id)
);

CREATE INDEX idx_qa_student_attempted ON quiz_attempts (student_id, attempted_at DESC, id DESC);
CREATE INDEX idx_qa_student_subject_attempted ON quiz_attempts (student_id, subject_id, attempted_at DESC, id DESC);
CREATE INDEX idx_qa_student_topic_attempted ON quiz_attempts (student_id, topic_id, attempted_at DESC, id DESC);
CREATE INDEX idx_qa_subject_attempted ON quiz_attempts (subject_id, attempted_at DESC);
CREATE INDEX idx_qa_topic_attempted ON quiz_attempts (topic_id, attempted_at DESC);
CREATE INDEX idx_qa_attempted ON quiz_attempts (attempted_at DESC, id DESC);

CREATE TABLE quiz_attempt_topic_scores (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id UUID NOT NULL,
  subject_id UUID NOT NULL,
  topic_id UUID,
  original_topic_id VARCHAR(24) NOT NULL CHECK (original_topic_id ~ '^[0-9a-f]{24}$'),
  correct INTEGER NOT NULL CHECK (correct >= 0),
  total INTEGER NOT NULL CHECK (total >= 1),
  score SMALLINT NOT NULL CHECK (score BETWEEN 0 AND 100),
  position INTEGER NOT NULL DEFAULT 0 CHECK (position >= 0),
  CONSTRAINT fk_qats_attempt_subject
    FOREIGN KEY (attempt_id, subject_id)
    REFERENCES quiz_attempts(id, subject_id) ON DELETE CASCADE,
  CONSTRAINT fk_qats_topic_subject
    FOREIGN KEY (topic_id, subject_id)
    REFERENCES topics(id, subject_id) ON DELETE SET NULL (topic_id)
);

CREATE INDEX idx_qats_attempt_position ON quiz_attempt_topic_scores (attempt_id, position ASC);
CREATE INDEX idx_qats_topic_id ON quiz_attempt_topic_scores (topic_id);

CREATE TABLE quiz_attempt_question_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id UUID NOT NULL,
  question_id UUID,
  original_question_id VARCHAR(24) NOT NULL CHECK (original_question_id ~ '^[0-9a-f]{24}$'),
  subject_id UUID NOT NULL,
  topic_id UUID,
  original_topic_id VARCHAR(24) NOT NULL CHECK (original_topic_id ~ '^[0-9a-f]{24}$'),
  question_text TEXT,
  options TEXT[] CHECK (options IS NULL OR cardinality(options) = 4),
  selected_answer SMALLINT NOT NULL CHECK (selected_answer BETWEEN -1 AND 3),
  correct_answer SMALLINT NOT NULL CHECK (correct_answer BETWEEN 0 AND 3),
  is_correct BOOLEAN NOT NULL,
  explanation VARCHAR(1000) NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0 CHECK (position >= 0),
  CONSTRAINT fk_qaqr_attempt_subject
    FOREIGN KEY (attempt_id, subject_id)
    REFERENCES quiz_attempts(id, subject_id) ON DELETE CASCADE,
  CONSTRAINT fk_qaqr_topic_subject
    FOREIGN KEY (topic_id, subject_id)
    REFERENCES topics(id, subject_id) ON DELETE SET NULL (topic_id),
  CONSTRAINT fk_qaqr_question_subject
    FOREIGN KEY (question_id, subject_id)
    REFERENCES questions(id, subject_id) ON DELETE SET NULL (question_id)
);

CREATE INDEX idx_qaqr_attempt_position ON quiz_attempt_question_results (attempt_id, position ASC);
CREATE INDEX idx_qaqr_question_id ON quiz_attempt_question_results (question_id);

-- Immutability guards: allow only FK ON DELETE SET NULL detachment of live topic_id / question_id
CREATE OR REPLACE FUNCTION prevent_quiz_attempts_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF (
    NEW.id IS NOT DISTINCT FROM OLD.id AND
    NEW.legacy_mongo_id IS NOT DISTINCT FROM OLD.legacy_mongo_id AND
    NEW.student_id IS NOT DISTINCT FROM OLD.student_id AND
    NEW.subject_id IS NOT DISTINCT FROM OLD.subject_id AND
    NEW.original_topic_id IS NOT DISTINCT FROM OLD.original_topic_id AND
    NEW.quiz_type IS NOT DISTINCT FROM OLD.quiz_type AND
    NEW.score IS NOT DISTINCT FROM OLD.score AND
    NEW.total IS NOT DISTINCT FROM OLD.total AND
    NEW.correct_count IS NOT DISTINCT FROM OLD.correct_count AND
    NEW.incorrect_count IS NOT DISTINCT FROM OLD.incorrect_count AND
    NEW.attempted_at IS NOT DISTINCT FROM OLD.attempted_at AND
    NEW.created_at IS NOT DISTINCT FROM OLD.created_at AND
    NEW.updated_at IS NOT DISTINCT FROM OLD.updated_at AND
    OLD.topic_id IS NOT NULL AND NEW.topic_id IS NULL
  ) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Historical quiz_attempts records are immutable';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_quiz_attempts_immutable
  BEFORE UPDATE ON quiz_attempts
  FOR EACH ROW
  EXECUTE FUNCTION prevent_quiz_attempts_mutation();

CREATE OR REPLACE FUNCTION prevent_quiz_attempt_topic_scores_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF (
    NEW.id IS NOT DISTINCT FROM OLD.id AND
    NEW.attempt_id IS NOT DISTINCT FROM OLD.attempt_id AND
    NEW.subject_id IS NOT DISTINCT FROM OLD.subject_id AND
    NEW.original_topic_id IS NOT DISTINCT FROM OLD.original_topic_id AND
    NEW.correct IS NOT DISTINCT FROM OLD.correct AND
    NEW.total IS NOT DISTINCT FROM OLD.total AND
    NEW.score IS NOT DISTINCT FROM OLD.score AND
    NEW.position IS NOT DISTINCT FROM OLD.position AND
    OLD.topic_id IS NOT NULL AND NEW.topic_id IS NULL
  ) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Historical quiz_attempt_topic_scores snapshots are immutable';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_quiz_attempt_topic_scores_immutable
  BEFORE UPDATE ON quiz_attempt_topic_scores
  FOR EACH ROW
  EXECUTE FUNCTION prevent_quiz_attempt_topic_scores_mutation();

CREATE OR REPLACE FUNCTION prevent_quiz_attempt_question_results_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF (
    NEW.id IS NOT DISTINCT FROM OLD.id AND
    NEW.attempt_id IS NOT DISTINCT FROM OLD.attempt_id AND
    NEW.original_question_id IS NOT DISTINCT FROM OLD.original_question_id AND
    NEW.subject_id IS NOT DISTINCT FROM OLD.subject_id AND
    NEW.original_topic_id IS NOT DISTINCT FROM OLD.original_topic_id AND
    NEW.question_text IS NOT DISTINCT FROM OLD.question_text AND
    NEW.options IS NOT DISTINCT FROM OLD.options AND
    NEW.selected_answer IS NOT DISTINCT FROM OLD.selected_answer AND
    NEW.correct_answer IS NOT DISTINCT FROM OLD.correct_answer AND
    NEW.is_correct IS NOT DISTINCT FROM OLD.is_correct AND
    NEW.explanation IS NOT DISTINCT FROM OLD.explanation AND
    NEW.position IS NOT DISTINCT FROM OLD.position AND
    (
      (OLD.question_id IS NOT NULL AND NEW.question_id IS NULL)
      OR (NEW.question_id IS NOT DISTINCT FROM OLD.question_id)
    ) AND
    (
      (OLD.topic_id IS NOT NULL AND NEW.topic_id IS NULL)
      OR (NEW.topic_id IS NOT DISTINCT FROM OLD.topic_id)
    ) AND
    (NEW.question_id IS DISTINCT FROM OLD.question_id OR NEW.topic_id IS DISTINCT FROM OLD.topic_id)
  ) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Historical quiz_attempt_question_results snapshots are immutable';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_quiz_attempt_question_results_immutable
  BEFORE UPDATE ON quiz_attempt_question_results
  FOR EACH ROW
  EXECUTE FUNCTION prevent_quiz_attempt_question_results_mutation();

-- Down Migration
DROP TRIGGER IF EXISTS trg_quiz_attempt_question_results_immutable ON quiz_attempt_question_results;
DROP FUNCTION IF EXISTS prevent_quiz_attempt_question_results_mutation();

DROP TRIGGER IF EXISTS trg_quiz_attempt_topic_scores_immutable ON quiz_attempt_topic_scores;
DROP FUNCTION IF EXISTS prevent_quiz_attempt_topic_scores_mutation();

DROP TRIGGER IF EXISTS trg_quiz_attempts_immutable ON quiz_attempts;
DROP FUNCTION IF EXISTS prevent_quiz_attempts_mutation();

DROP TABLE IF EXISTS quiz_attempt_question_results;
DROP TABLE IF EXISTS quiz_attempt_topic_scores;
DROP TABLE IF EXISTS quiz_attempts;
DROP TABLE IF EXISTS lesson_resource_completions;

DROP TRIGGER IF EXISTS trg_lesson_progress_set_updated_at ON lesson_progress;
DROP TABLE IF EXISTS lesson_progress;

DROP TYPE IF EXISTS quiz_type;

ALTER TABLE questions DROP CONSTRAINT IF EXISTS uq_questions_id_subject;
ALTER TABLE resources DROP CONSTRAINT IF EXISTS uq_resources_id_topic;
ALTER TABLE enrollments DROP CONSTRAINT IF EXISTS uq_enrollments_id_student_subject;
