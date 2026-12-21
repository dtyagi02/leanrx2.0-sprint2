// ============================================================================
// Data model reference.
//
// This file has no real code in it - it's a map of the "shapes" every
// service in this app works with, matching the PostgreSQL entities and API
// contracts in the Node.js/Express backend (`learnx-api`).
// ============================================================================

/**
 * @typedef {Object} Subject                // table: subject
 * @property {string} id
 * @property {string} name
 * @property {string} description
 * @property {string} image                 // thumbnail url
 */

/**
 * @typedef {Object} Topic                  // table: topic
 * @property {string} id
 * @property {string} subjectId              // FK -> Subject.id
 * @property {string} name
 * @property {string} description
 * @property {number} order                  // position within the subject
 * @property {'Beginner'|'Intermediate'|'Advanced'} difficulty
 * @property {number} estimatedMinutes
 * @property {string} prerequisites          // short free-text note for now
 */

/**
 * @typedef {Object} Question               // table: question
 * @property {string} id
 * @property {string} subjectId              // FK -> Subject.id
 * @property {string} topicId                // FK -> Topic.id
 * @property {string} question
 * @property {string[]} options              // exactly 4 answer choices
 * @property {number} correctAnswer          // index into options
 * @property {string} explanation            // shown after the quiz
 * @property {'Easy'|'Medium'|'Hard'} difficulty
 */

/**
 * @typedef {Object} Resource                // table: resource
 * @property {string} id
 * @property {string} topicId                // FK -> Topic.id
 * @property {string} title
 * @property {string} description
 * @property {'Article'|'Video'|'Documentation'|'PDF'|'External Link'} type
 * @property {string} url
 * @property {number} estimatedMinutes
 */

/**
 * A single quiz attempt, recorded whenever a student submits a quiz.
 * @typedef {Object} QuizAttempt             // table: quiz_attempt
 * @property {string} id
 * @property {string} studentId
 * @property {number} score                  // 0-100
 * @property {number} total                  // number of questions
 * @property {string} subjectId
 * @property {string|null} topicId
 * @property {'SUBJECT'|'TOPIC'} quizType
 * @property {{topicId: string, correct: number, total: number, score: number}[]} topicScores
 * @property {string} date                   // ISO timestamp
 */

/**
 * Derived, not stored directly - calculated from QuizAttempt history.
 * @typedef {Object} StudentProgress         // table: student_progress
 * @property {string} studentId
 * @property {string} subjectId
 * @property {string} topicId
 * @property {number|null} score
 * @property {'Not started'|'Needs attention'|'Developing'|'Strong'} status
 */

/**
 * One recommended action in a student's personalized path.
 * @typedef {Object} LearningPathStep        // table: learning_path_step
 * @property {string} topicId
 * @property {'review'|'practice'|'advance'|'reassess'} type
 * @property {string} reason                 // human-readable explanation
 * @property {number} order
 */

export {};
