/**
 * Shared LearnX personalization and mastery thresholds aligned with
 * packages/shared/src/services/learningPathService.js.
 */
export const MASTERY_THRESHOLDS = Object.freeze({
  strong: 80,
  developing: 60,
});

export const REVIEW_DUE_DAYS = 14;

/**
 * Minimum quiz score (%) required to complete a topic that has quiz questions.
 */
export const PASSING_TOPIC_SCORE = MASTERY_THRESHOLDS.developing;
