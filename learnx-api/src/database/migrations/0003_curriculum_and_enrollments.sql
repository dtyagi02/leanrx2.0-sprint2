-- Up Migration
CREATE TYPE difficulty_level AS ENUM ('Beginner', 'Intermediate', 'Advanced');
CREATE TYPE question_difficulty AS ENUM ('Easy', 'Medium', 'Hard');
CREATE TYPE resource_type AS ENUM ('Article', 'Video', 'Documentation', 'PDF', 'External Link');
CREATE TYPE enrollment_status AS ENUM ('ENROLLED', 'IN_PROGRESS', 'COMPLETED');

CREATE TABLE subjects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_mongo_id VARCHAR(24) UNIQUE,
  name VARCHAR(150) NOT NULL,
  description VARCHAR(1000) NOT NULL DEFAULT '',
  image TEXT,
  difficulty difficulty_level,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_subjects_legacy_mongo_id_hex
    CHECK (legacy_mongo_id IS NULL OR legacy_mongo_id ~ '^[0-9a-f]{24}$'),
  CONSTRAINT chk_subjects_name_non_empty
    CHECK (char_length(name) BETWEEN 1 AND 150)
);

CREATE UNIQUE INDEX uq_subjects_name_ci ON subjects (LOWER(name));
CREATE INDEX idx_subjects_difficulty ON subjects (difficulty);

CREATE TRIGGER trg_subjects_set_updated_at
  BEFORE UPDATE ON subjects
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

CREATE TABLE topics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_mongo_id VARCHAR(24) UNIQUE,
  subject_id UUID NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  name VARCHAR(150) NOT NULL,
  description VARCHAR(1000) NOT NULL DEFAULT '',
  order_index INTEGER NOT NULL DEFAULT 1,
  difficulty difficulty_level,
  estimated_minutes INTEGER,
  prerequisites VARCHAR(500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_topics_id_subject UNIQUE (id, subject_id),
  CONSTRAINT chk_topics_legacy_mongo_id_hex
    CHECK (legacy_mongo_id IS NULL OR legacy_mongo_id ~ '^[0-9a-f]{24}$'),
  CONSTRAINT chk_topics_name_non_empty
    CHECK (char_length(name) BETWEEN 1 AND 150),
  CONSTRAINT chk_topics_order_non_negative
    CHECK (order_index >= 0),
  CONSTRAINT chk_topics_estimated_minutes_range
    CHECK (estimated_minutes IS NULL OR estimated_minutes BETWEEN 1 AND 1440)
);

CREATE UNIQUE INDEX uq_topics_subject_name_ci ON topics (subject_id, LOWER(name));
CREATE INDEX idx_topics_subject_order ON topics (subject_id, order_index, created_at, id);

CREATE TRIGGER trg_topics_set_updated_at
  BEFORE UPDATE ON topics
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

CREATE TABLE topic_prerequisites (
  topic_id UUID NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  prerequisite_topic_id UUID NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (topic_id, prerequisite_topic_id),
  CONSTRAINT chk_topic_prerequisites_no_self_loop
    CHECK (topic_id <> prerequisite_topic_id)
);

CREATE INDEX idx_topic_prerequisites_prereq ON topic_prerequisites (prerequisite_topic_id);

CREATE TABLE questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_mongo_id VARCHAR(24) UNIQUE,
  subject_id UUID NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  topic_id UUID NOT NULL,
  question VARCHAR(1000) NOT NULL,
  options TEXT[] NOT NULL,
  correct_answer SMALLINT NOT NULL,
  explanation VARCHAR(1000) NOT NULL DEFAULT '',
  difficulty question_difficulty,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_questions_topic_subject
    FOREIGN KEY (topic_id, subject_id) REFERENCES topics(id, subject_id) ON DELETE CASCADE,
  CONSTRAINT chk_questions_legacy_mongo_id_hex
    CHECK (legacy_mongo_id IS NULL OR legacy_mongo_id ~ '^[0-9a-f]{24}$'),
  CONSTRAINT chk_questions_text_non_empty
    CHECK (char_length(question) BETWEEN 1 AND 1000),
  CONSTRAINT chk_questions_four_options
    CHECK (cardinality(options) = 4),
  CONSTRAINT chk_questions_correct_answer_range
    CHECK (correct_answer BETWEEN 0 AND 3)
);

CREATE INDEX idx_questions_topic_id ON questions (topic_id);
CREATE INDEX idx_questions_subject_topic ON questions (subject_id, topic_id);

CREATE TRIGGER trg_questions_set_updated_at
  BEFORE UPDATE ON questions
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

CREATE TABLE resources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_mongo_id VARCHAR(24) UNIQUE,
  topic_id UUID NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  title VARCHAR(200) NOT NULL,
  description VARCHAR(1000) NOT NULL DEFAULT '',
  type resource_type,
  url VARCHAR(2000) NOT NULL,
  estimated_minutes INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_resources_legacy_mongo_id_hex
    CHECK (legacy_mongo_id IS NULL OR legacy_mongo_id ~ '^[0-9a-f]{24}$'),
  CONSTRAINT chk_resources_title_non_empty
    CHECK (char_length(title) BETWEEN 1 AND 200),
  CONSTRAINT chk_resources_estimated_minutes_range
    CHECK (estimated_minutes IS NULL OR estimated_minutes BETWEEN 1 AND 1440)
);

CREATE UNIQUE INDEX uq_resources_topic_title_ci ON resources (topic_id, LOWER(title));
CREATE INDEX idx_resources_topic_id ON resources (topic_id);

CREATE TRIGGER trg_resources_set_updated_at
  BEFORE UPDATE ON resources
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

CREATE TABLE enrollments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_mongo_id VARCHAR(24) UNIQUE,
  student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id UUID NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  status enrollment_status NOT NULL DEFAULT 'ENROLLED',
  enrolled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_enrollments_student_subject UNIQUE (student_id, subject_id),
  CONSTRAINT chk_enrollments_legacy_mongo_id_hex
    CHECK (legacy_mongo_id IS NULL OR legacy_mongo_id ~ '^[0-9a-f]{24}$')
);

CREATE INDEX idx_enrollments_student_status ON enrollments (student_id, status);
CREATE INDEX idx_enrollments_subject_status ON enrollments (subject_id, status);

CREATE TRIGGER trg_enrollments_set_updated_at
  BEFORE UPDATE ON enrollments
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- Down Migration
DROP TRIGGER IF EXISTS trg_enrollments_set_updated_at ON enrollments;
DROP TABLE IF EXISTS enrollments;

DROP TRIGGER IF EXISTS trg_resources_set_updated_at ON resources;
DROP TABLE IF EXISTS resources;

DROP TRIGGER IF EXISTS trg_questions_set_updated_at ON questions;
DROP TABLE IF EXISTS questions;

DROP TABLE IF EXISTS topic_prerequisites;

DROP TRIGGER IF EXISTS trg_topics_set_updated_at ON topics;
DROP TABLE IF EXISTS topics;

DROP TRIGGER IF EXISTS trg_subjects_set_updated_at ON subjects;
DROP TABLE IF EXISTS subjects;

DROP TYPE IF EXISTS enrollment_status;
DROP TYPE IF EXISTS resource_type;
DROP TYPE IF EXISTS question_difficulty;
DROP TYPE IF EXISTS difficulty_level;
