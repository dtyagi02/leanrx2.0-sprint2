-- Up Migration
-- Phase 4.1: Harden historical quiz immutability & arbitrary deletion boundaries
-- 1. Restrict ON DELETE SET NULL pointer cleanup strictly to detached parent rows
--    (when the referenced topic or question row no longer exists) without fragile trigger-depth assumptions.
-- 2. Block direct arbitrary SQL DELETE on quiz_attempts, quiz_attempt_topic_scores, and
--    quiz_attempt_question_results while preserving intentional parent FK cascades
--    (e.g. subjects(id) ON DELETE CASCADE -> quiz_attempts -> child snapshot tables).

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
    OLD.topic_id IS NOT NULL AND
    NEW.topic_id IS NULL AND
    NOT EXISTS (SELECT 1 FROM topics WHERE id = OLD.topic_id)
  ) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Historical quiz_attempts records are immutable';
END;
$$ LANGUAGE plpgsql;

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
    OLD.topic_id IS NOT NULL AND
    NEW.topic_id IS NULL AND
    NOT EXISTS (SELECT 1 FROM topics WHERE id = OLD.topic_id)
  ) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Historical quiz_attempt_topic_scores snapshots are immutable';
END;
$$ LANGUAGE plpgsql;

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
      (
        OLD.question_id IS NOT NULL AND
        NEW.question_id IS NULL AND
        NOT EXISTS (SELECT 1 FROM questions WHERE id = OLD.question_id)
      )
      OR (NEW.question_id IS NOT DISTINCT FROM OLD.question_id)
    ) AND
    (
      (
        OLD.topic_id IS NOT NULL AND
        NEW.topic_id IS NULL AND
        NOT EXISTS (SELECT 1 FROM topics WHERE id = OLD.topic_id)
      )
      OR (NEW.topic_id IS NOT DISTINCT FROM OLD.topic_id)
    ) AND
    (NEW.question_id IS DISTINCT FROM OLD.question_id OR NEW.topic_id IS DISTINCT FROM OLD.topic_id)
  ) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Historical quiz_attempt_question_results snapshots are immutable';
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION prevent_quiz_attempts_delete()
RETURNS TRIGGER AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM subjects WHERE id = OLD.subject_id)
     OR NOT EXISTS (SELECT 1 FROM users WHERE id = OLD.student_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Historical quiz_attempts records cannot be deleted directly';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_quiz_attempts_no_arbitrary_delete
  BEFORE DELETE ON quiz_attempts
  FOR EACH ROW
  EXECUTE FUNCTION prevent_quiz_attempts_delete();

CREATE OR REPLACE FUNCTION prevent_quiz_attempt_topic_scores_delete()
RETURNS TRIGGER AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM quiz_attempts WHERE id = OLD.attempt_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Historical quiz_attempt_topic_scores snapshots cannot be deleted directly';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_quiz_attempt_topic_scores_no_arbitrary_delete
  BEFORE DELETE ON quiz_attempt_topic_scores
  FOR EACH ROW
  EXECUTE FUNCTION prevent_quiz_attempt_topic_scores_delete();

CREATE OR REPLACE FUNCTION prevent_quiz_attempt_question_results_delete()
RETURNS TRIGGER AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM quiz_attempts WHERE id = OLD.attempt_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Historical quiz_attempt_question_results snapshots cannot be deleted directly';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_quiz_attempt_question_results_no_arbitrary_delete
  BEFORE DELETE ON quiz_attempt_question_results
  FOR EACH ROW
  EXECUTE FUNCTION prevent_quiz_attempt_question_results_delete();

-- Down Migration
DROP TRIGGER IF EXISTS trg_quiz_attempt_question_results_no_arbitrary_delete ON quiz_attempt_question_results;
DROP FUNCTION IF EXISTS prevent_quiz_attempt_question_results_delete();

DROP TRIGGER IF EXISTS trg_quiz_attempt_topic_scores_no_arbitrary_delete ON quiz_attempt_topic_scores;
DROP FUNCTION IF EXISTS prevent_quiz_attempt_topic_scores_delete();

DROP TRIGGER IF EXISTS trg_quiz_attempts_no_arbitrary_delete ON quiz_attempts;
DROP FUNCTION IF EXISTS prevent_quiz_attempts_delete();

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
