import { MASTERY_THRESHOLDS, REVIEW_DUE_DAYS } from '../../config/learningRules.js';
import { notFound } from '../../utils/ApiError.js';
import { ROLES } from '../identity/identity.constants.js';
import { getExternalUserId } from '../identity/identity.mapper.js';
import { identityRepository } from '../identity/identity.repository.js';
import { ENROLLMENT_STATUSES } from '../enrollments/enrollment.constants.js';
import { enrollmentRepository } from '../enrollments/enrollment.repository.js';
import { computeSubjectProgressPercent } from '../enrollments/enrollment.service.js';
import { progressRepository } from '../progress/progress.repository.js';
import { toQuizAttemptResponse } from '../quizzes/quizAttempt.mapper.js';
import { quizAttemptRepository } from '../quizzes/quizAttempt.repository.js';
import { toResourceResponse } from '../resources/resource.mapper.js';
import { resourceRepository } from '../resources/resource.repository.js';
import { toSubjectResponse } from '../subjects/subject.mapper.js';
import { subjectRepository } from '../subjects/subject.repository.js';
import { toTopicResponse } from '../topics/topic.mapper.js';
import { topicRepository } from '../topics/topic.repository.js';

const MS_PER_DAY = 1000 * 60 * 60 * 24;

export function levelForScore(score) {
  if (score == null) return 'Not started';
  if (score >= MASTERY_THRESHOLDS.strong) return 'Strong';
  if (score >= MASTERY_THRESHOLDS.developing) return 'Developing';
  return 'Needs attention';
}

function compareAttemptChronological(a, b) {
  const diff = new Date(a.date || 0).getTime() - new Date(b.date || 0).getTime();
  if (diff !== 0) return diff;
  return String(a.id || '').localeCompare(String(b.id || ''));
}

export function extractTopicHistories(attempts = []) {
  const chronological = (attempts || []).slice().sort(compareAttemptChronological);
  const histories = {};

  for (const attempt of chronological) {
    for (const ts of attempt.topicScores || []) {
      const topicId = String(ts.topicId);
      if (!histories[topicId]) histories[topicId] = [];
      histories[topicId].push({
        score: Number(ts.score ?? 0),
        correct: Number(ts.correct ?? 0),
        total: Number(ts.total ?? 0),
        date: attempt.date || null,
        attemptId: String(attempt.id || ''),
      });
    }
  }
  return histories;
}

export function calculateTopicTrend(history = []) {
  if (!history || history.length === 0) {
    return { trend: 'not_started', label: 'No attempts yet', direction: 'neutral', symbol: '—' };
  }
  if (history.length === 1) {
    return { trend: 'single_attempt', label: 'Initial assessment', direction: 'neutral', symbol: '•' };
  }

  const scores = history.map((h) => h.score);
  const latest = scores[scores.length - 1];
  const previous = scores[scores.length - 2];
  const first = scores[0];
  const recentDiff = latest - previous;
  const overallDiff = latest - first;

  if (recentDiff >= 5 || (overallDiff >= 10 && recentDiff >= 0)) {
    return { trend: 'improving', label: 'Improving', direction: 'up', symbol: '↑' };
  }
  if (recentDiff <= -5 || (overallDiff <= -10 && recentDiff <= 0)) {
    return { trend: 'declining', label: 'Declining', direction: 'down', symbol: '↓' };
  }
  return { trend: 'stable', label: 'Stable', direction: 'stable', symbol: '→' };
}

export function computeReviewSchedule(level, lastAssessedDate, now = new Date(), thresholdDays = REVIEW_DUE_DAYS) {
  if (level !== 'Strong' || !lastAssessedDate) {
    return { isReviewDue: false, reviewDueAt: null };
  }
  const assessedTime = new Date(lastAssessedDate).getTime();
  if (Number.isNaN(assessedTime)) {
    return { isReviewDue: false, reviewDueAt: null };
  }
  const currentTime = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const reviewDueAt = new Date(assessedTime + thresholdDays * MS_PER_DAY).toISOString();
  const diffDays = (currentTime - assessedTime) / MS_PER_DAY;
  return {
    isReviewDue: diffDays >= thresholdDays,
    reviewDueAt,
  };
}

export function resolvePrerequisites(topic, allTopics = []) {
  if (!topic) return [];
  const rawPrereqs = topic.prerequisiteIds || topic.prerequisites;
  if (!rawPrereqs) return [];

  let tokens = [];
  if (Array.isArray(rawPrereqs)) {
    tokens = rawPrereqs.map((item) => (typeof item === 'object' && item !== null ? item.id || item.name : String(item)));
  } else if (typeof rawPrereqs === 'string') {
    if (rawPrereqs.trim().toLowerCase() === 'none') return [];
    tokens = rawPrereqs
      .split(/[,;]+/)
      .map((t) => t.trim())
      .filter((t) => t.length > 0 && t.toLowerCase() !== 'none');
  }

  const resolved = [];
  for (const token of tokens) {
    const tokenLower = token.toLowerCase();
    const match = allTopics.find(
      (candidate) =>
        candidate.id !== topic.id &&
        (String(candidate.id).toLowerCase() === tokenLower ||
          String(candidate.name).toLowerCase() === tokenLower)
    );
    if (match && !resolved.some((r) => r.id === match.id)) {
      resolved.push(match);
    }
  }
  return resolved;
}

export function calculatePrerequisiteGaps(topic, allTopicsWithMastery = []) {
  const prerequisites = resolvePrerequisites(topic, allTopicsWithMastery);
  const gaps = [];
  const mastered = [];

  for (const prereq of prerequisites) {
    const populated = allTopicsWithMastery.find((t) => t.id === prereq.id) || prereq;
    if (populated.level === 'Strong') {
      mastered.push(populated);
    } else {
      gaps.push(populated);
    }
  }
  return { gaps, mastered, total: prerequisites.length };
}

export function calculateTopicPriority(topic, allTopicsWithMastery = [], trends = {}) {
  let masteryGapPoints = 0;
  let prereqImpactPoints = 0;
  let trendPoints = 0;
  let recencyPoints = 0;
  let sequencePoints = 0;

  const currentScore = topic.score;
  const isAssessed = currentScore != null;
  const targetScore = MASTERY_THRESHOLDS.strong;

  if (!isAssessed) {
    masteryGapPoints = 18;
  } else if (currentScore < targetScore) {
    masteryGapPoints = Math.round(((targetScore - currentScore) / targetScore) * 40);
  }

  const prereqAnalysis = calculatePrerequisiteGaps(topic, allTopicsWithMastery);
  const isPrereqForOtherWeakTopic = allTopicsWithMastery.some((other) => {
    if (other.id === topic.id || other.level === 'Strong') return false;
    return resolvePrerequisites(other, allTopicsWithMastery).some((p) => p.id === topic.id);
  });

  if (isPrereqForOtherWeakTopic) {
    prereqImpactPoints += 20;
  } else if (prereqAnalysis.total > 0 && prereqAnalysis.gaps.length === 0) {
    prereqImpactPoints += 15;
  } else if (prereqAnalysis.gaps.length > 0) {
    prereqImpactPoints += 10;
  } else {
    prereqImpactPoints += 12;
  }
  prereqImpactPoints = Math.min(25, prereqImpactPoints);

  const trendInfo = trends[topic.id] || { trend: isAssessed ? 'single_attempt' : 'not_started' };
  if (trendInfo.trend === 'declining') {
    trendPoints = 15;
  } else if (trendInfo.trend === 'stable') {
    trendPoints = isAssessed && currentScore < targetScore ? 8 : 4;
  } else if (trendInfo.trend === 'single_attempt') {
    trendPoints = isAssessed && currentScore < targetScore ? 7 : 3;
  } else if (trendInfo.trend === 'improving') {
    trendPoints = 3;
  } else {
    trendPoints = 5;
  }

  if (topic.isReviewDue) {
    recencyPoints = 10;
  } else if (isAssessed && currentScore < targetScore) {
    recencyPoints = 5;
  }

  const orderIndex = Math.max(1, Number(topic.order) || 1);
  sequencePoints = Math.max(1, Math.round(10 - Math.min(9, orderIndex - 1)));

  if (topic.level === 'Strong' && !topic.isReviewDue) {
    masteryGapPoints = 0;
    prereqImpactPoints = 0;
    trendPoints = 0;
    recencyPoints = 0;
    sequencePoints = 1;
  }

  const score = Math.min(
    100,
    Math.max(0, masteryGapPoints + prereqImpactPoints + trendPoints + recencyPoints + sequencePoints)
  );

  return {
    score,
    breakdown: {
      masteryGap: masteryGapPoints,
      prerequisiteImpact: prereqImpactPoints,
      performanceTrend: trendPoints,
      recency: recencyPoints,
      curriculumSequence: sequencePoints,
    },
  };
}

function buildRecommendationReasons(topic, { allTopics = [], trendInfo, isLargestGap = false } = {}) {
  const reasons = [];
  if (!topic) return reasons;

  const prereqAnalysis = calculatePrerequisiteGaps(topic, allTopics);

  if (topic.isReviewDue) {
    reasons.push('Previously mastered concept has reached its review interval');
    reasons.push('A quick refresher keeps long-term retention high');
    return reasons;
  }

  if (topic.score == null) {
    reasons.push('This foundational topic has not been assessed yet');
    if (prereqAnalysis.gaps.length === 0) {
      reasons.push('Prerequisites are clear — ready for your first diagnostic quiz');
    }
    return reasons;
  }

  reasons.push(`Your current mastery is ${topic.score}%`);

  if (topic.score < MASTERY_THRESHOLDS.strong) {
    const gap = MASTERY_THRESHOLDS.strong - topic.score;
    reasons.push(`You are ${gap} points below the mastery target (${MASTERY_THRESHOLDS.strong}%)`);
  }

  if (isLargestGap) {
    reasons.push('This is the largest mastery gap in your curriculum route');
  }

  if (prereqAnalysis.gaps.length > 0) {
    const weakPrereqNames = prereqAnalysis.gaps.map((g) => `${g.name} (${g.score ?? 0}%)`).join(', ');
    reasons.push(`Prerequisite ${weakPrereqNames} needs reinforcement to unlock this topic`);
  } else if (prereqAnalysis.total > 0 && prereqAnalysis.mastered.length === prereqAnalysis.total) {
    reasons.push('All prerequisites are mastered — you are fully prepared to repair this gap');
  }

  if (trendInfo?.trend === 'declining') {
    reasons.push('Quiz performance shows a declining score trend requiring timely practice');
  } else if (trendInfo?.trend === 'improving') {
    reasons.push('Showing positive momentum — additional targeted practice can push this to mastery');
  }

  return reasons;
}

function latestScoresByTopic(attempts = []) {
  const latest = {};
  const newestFirst = (attempts || []).slice().sort((left, right) => compareAttemptChronological(right, left));

  for (const attempt of newestFirst) {
    for (const topicScore of attempt.topicScores || []) {
      const tid = String(topicScore.topicId);
      if (!latest[tid]) {
        latest[tid] = {
          ...topicScore,
          topicId: tid,
          date: attempt.date || null,
          attemptId: attempt.id,
        };
      }
    }
  }
  return latest;
}

export function analyseTopicsAndAttempts(topics = [], attempts = [], resources = [], now = new Date()) {
  const latest = latestScoresByTopic(attempts);
  const histories = extractTopicHistories(attempts);

  const topicsWithMastery = (topics || [])
    .slice()
    .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0))
    .map((topic) => {
      const tid = String(topic.id);
      const latestData = latest[tid];
      const score = latestData?.score ?? null;
      const history = histories[tid] || [];
      const trend = calculateTopicTrend(history);
      const level = levelForScore(score);
      const { isReviewDue, reviewDueAt } = computeReviewSchedule(level, latestData?.date, now);

      return {
        ...topic,
        id: tid,
        score,
        correct: latestData?.correct ?? 0,
        total: latestData?.total ?? 0,
        level,
        trend,
        history,
        lastAssessedDate: latestData?.date || null,
        isReviewDue,
        reviewDueAt,
      };
    });

  let largestGapTopicId = null;
  let maxGap = -1;
  for (const t of topicsWithMastery) {
    if (t.score != null && t.score < MASTERY_THRESHOLDS.strong) {
      const gap = MASTERY_THRESHOLDS.strong - t.score;
      if (gap > maxGap) {
        maxGap = gap;
        largestGapTopicId = t.id;
      }
    }
  }

  const trendsMap = Object.fromEntries(topicsWithMastery.map((t) => [t.id, t.trend]));
  const topicsWithPriority = topicsWithMastery.map((topic) => {
    const priority = calculateTopicPriority(topic, topicsWithMastery, trendsMap);
    const prereqAnalysis = calculatePrerequisiteGaps(topic, topicsWithMastery);
    const reasons = buildRecommendationReasons(topic, {
      allTopics: topicsWithMastery,
      trendInfo: topic.trend,
      isLargestGap: topic.id === largestGapTopicId,
    });
    const directResource =
      (resources || []).find((r) => String(r.topicId) === topic.id) || null;

    return {
      ...topic,
      priorityScore: priority.score,
      priorityBreakdown: priority.breakdown,
      prerequisiteGaps: prereqAnalysis.gaps.map((g) => ({ id: g.id, name: g.name, score: g.score })),
      prerequisitesMastered: prereqAnalysis.mastered.map((m) => ({ id: m.id, name: m.name, score: m.score })),
      reasons,
      recommendedResource: directResource,
    };
  });

  const weak = topicsWithPriority.filter((t) => t.level === 'Needs attention');
  const developing = topicsWithPriority.filter((t) => t.level === 'Developing');
  const strong = topicsWithPriority.filter((t) => t.level === 'Strong');
  const notStarted = topicsWithPriority.filter((t) => t.level === 'Not started');
  const reviewDue = topicsWithPriority.filter((t) => t.isReviewDue);

  const actionable = topicsWithPriority.filter((t) => t.level !== 'Strong' || t.isReviewDue);
  const next =
    actionable.length > 0
      ? actionable.slice().sort((a, b) => {
          const scoreDiff = (b.priorityScore ?? 0) - (a.priorityScore ?? 0);
          if (scoreDiff !== 0) return scoreDiff;
          return (Number(a.order) || 0) - (Number(b.order) || 0);
        })[0]
      : topicsWithPriority[topicsWithPriority.length - 1] || null;

  return {
    topics: topicsWithPriority,
    weak,
    developing,
    strong,
    notStarted,
    reviewDue,
    recommendations: actionable
      .slice()
      .sort((a, b) => (b.priorityScore ?? 0) - (a.priorityScore ?? 0))
      .slice(0, 5)
      .map((t) => ({
        topicId: t.id,
        subjectId: t.subjectId,
        name: t.name,
        level: t.level,
        priorityScore: t.priorityScore,
        isReviewDue: t.isReviewDue,
        reviewDueAt: t.reviewDueAt,
        reasons: t.reasons,
      })),
    recommendedTopic: next,
  };
}

/**
 * Computes complete student analytics scoped exclusively to `studentId`,
 * combining persisted Enrollments, LessonProgress, and QuizAttempts.
 */
export async function computeStudentAnalytics(studentId, { now = new Date() } = {}) {
  const student = await identityRepository.findByLegacyMongoId(studentId);
  if (!student || student.role !== ROLES.STUDENT) {
    throw notFound(`Student ${studentId} not found`);
  }

  const [enrollments, attemptQueryResult, progressDocs] = await Promise.all([
    enrollmentRepository.findByStudentId(student.id),
    quizAttemptRepository.queryAttempts({ studentId: student.id }),
    progressRepository.findByStudentId(student.id),
  ]);

  const attemptJson = attemptQueryResult.items.map(toQuizAttemptResponse);
  const enrolledSubjectPgIds = [...new Set(enrollments.map((e) => e.subjectId))];
  const enrolledSubjectExternalIds = enrollments.map(
    (e) => e.subjectLegacyMongoId || e.subjectId
  );
  const attemptSubjectIds = attemptJson.map((a) => a.subjectId);
  const allRelevantSubjectExternalIds = [
    ...new Set([...enrolledSubjectExternalIds, ...attemptSubjectIds].map(String)),
  ];

  const [pgSubjects, pgTopics] = await Promise.all([
    allRelevantSubjectExternalIds.length > 0
      ? subjectRepository.findManyByLegacyMongoIds(allRelevantSubjectExternalIds)
      : [],
    enrolledSubjectPgIds.length > 0
      ? topicRepository.list({ subjectIds: enrolledSubjectPgIds })
      : [],
  ]);

  const subjectById = new Map(
    pgSubjects.map((s) => {
      const resp = toSubjectResponse(s);
      return [resp.id, resp];
    })
  );
  const topicPgIds = pgTopics.map((t) => t.id);
  const pgResources =
    topicPgIds.length > 0 ? await resourceRepository.list({ topicIds: topicPgIds }) : [];

  const topicJson = pgTopics.map(toTopicResponse);
  const resourceJson = pgResources.map(toResourceResponse);

  const learningPath = analyseTopicsAndAttempts(topicJson, attemptJson, resourceJson, now);

  // Subject & Lesson completion metrics
  const completedTopicIds = new Set(
    progressDocs
      .filter((p) => p.completed)
      .map((p) => p.topicLegacyMongoId || p.topicId)
  );
  const totalTopicsCount = topicJson.length;
  const completedTopicsCount = topicJson.filter((t) => completedTopicIds.has(t.id)).length;
  const overallLearningProgress = computeSubjectProgressPercent(completedTopicsCount, totalTopicsCount);

  const completedSubjects = enrollments.filter((e) => e.status === ENROLLMENT_STATUSES.COMPLETED).length;
  const inProgressSubjects = enrollments.filter((e) => e.status === ENROLLMENT_STATUSES.IN_PROGRESS).length;

  // Quiz summary metrics (safe on 0 attempts)
  const totalQuizzesAttempted = attemptJson.length;
  const scoredAttempts = attemptJson.map((a) => a.score).filter((s) => typeof s === 'number');
  const averageQuizScore =
    scoredAttempts.length > 0
      ? Math.round(scoredAttempts.reduce((sum, val) => sum + val, 0) / scoredAttempts.length)
      : null;
  const bestQuizPerformance = scoredAttempts.length > 0 ? Math.max(...scoredAttempts) : null;
  const latestScore = totalQuizzesAttempted > 0 ? attemptJson[0].score : null;

  const attemptedSubjectNames = [...new Set(attemptJson.map((a) => a.subjectId).filter(Boolean))]
    .map((sid) => subjectById.get(sid)?.name)
    .filter(Boolean);

  const displayName = student.name && student.name.trim() ? student.name : student.username;

  return {
    studentSummary: {
      id: getExternalUserId(student),
      name: displayName,
      username: student.username,
      role: student.role,
      subjects: attemptedSubjectNames,
      attempts: totalQuizzesAttempted,
      accuracy: averageQuizScore,
      latestScore,
      blocked: Boolean(student.blocked),
    },
    enrollmentStats: {
      totalSubjectsEnrolled: enrollments.length,
      completedSubjects,
      inProgressSubjects,
      overallLearningProgress,
      completedTopicsCount,
      totalTopicsCount,
    },
    quizStats: {
      totalQuizzesAttempted,
      averageQuizScore,
      bestQuizPerformance,
      latestScore,
    },
    mastery: {
      strongTopics: learningPath.strong,
      developingTopics: learningPath.developing,
      weakTopics: learningPath.weak,
      notStartedTopics: learningPath.notStarted,
      reviewDueTopics: learningPath.reviewDue,
      topics: learningPath.topics,
      recommendations: learningPath.recommendations,
      recommendedTopic: learningPath.recommendedTopic,
    },
  };
}

