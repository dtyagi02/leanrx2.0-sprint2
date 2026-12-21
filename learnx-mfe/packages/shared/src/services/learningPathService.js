// ============================================================================
// Adaptive & Explainable Personalization Logic
//
// The curriculum defines the road. The student's performance determines
// which turn they should take.
//
// Core principles:
// 1. Mastery overrides sequence, but sequence influences recommendation.
// 2. Deterministic, predictable, unit-testable scoring (0-100).
// 3. Prerequisite-aware path repair: reinforce gaps without restarting curriculum.
// 4. Trend-aware: captures improving, declining, or stable trajectories.
// 5. Spaced recency: identifies previously mastered topics due for review.
// 6. Explainable: every recommendation provides truthful, data-backed reasons.
// ============================================================================

export const MASTERY_THRESHOLDS = { strong: 80, developing: 60 };
export const REVIEW_DUE_DAYS = 14;

/**
 * Classifies a score into a mastery level.
 * @param {number|null} score
 * @returns {'Not started'|'Needs attention'|'Developing'|'Strong'}
 */
export function levelForScore(score) {
  if (score == null) return 'Not started';
  if (score >= MASTERY_THRESHOLDS.strong) return 'Strong';
  if (score >= MASTERY_THRESHOLDS.developing) return 'Developing';
  return 'Needs attention';
}

/**
 * Extracts chronological quiz score history per topic.
 * @param {Array} attempts
 * @returns {Record<string, Array<{score: number, correct: number, total: number, date: string, attemptId: string}>>}
 */
export function extractTopicHistories(attempts = []) {
  const chronological = (attempts || []).slice().sort((a, b) => {
    const diff = new Date(a.date || 0).getTime() - new Date(b.date || 0).getTime();
    if (diff !== 0) return diff;
    return String(a.id || '').localeCompare(String(b.id || ''));
  });

  const histories = {};
  chronological.forEach((attempt) => {
    (attempt.topicScores || []).forEach((ts) => {
      const topicId = String(ts.topicId);
      if (!histories[topicId]) histories[topicId] = [];
      histories[topicId].push({
        score: Number(ts.score ?? 0),
        correct: Number(ts.correct ?? 0),
        total: Number(ts.total ?? 0),
        date: attempt.date || null,
        attemptId: String(attempt.id || ''),
      });
    });
  });

  return histories;
}

/**
 * Evaluates performance trend from a list of historical score attempts.
 * @param {Array<{score: number}>} history
 * @returns {{ trend: 'improving'|'declining'|'stable'|'single_attempt'|'not_started', label: string, direction: 'up'|'down'|'stable'|'neutral', symbol: string }}
 */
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

/**
 * Determines if a mastered topic is due for review.
 * @param {object} topicWithLevel
 * @param {string|null} lastAssessedDate
 * @param {Date} [now]
 * @param {number} [thresholdDays=14]
 * @returns {boolean}
 */
export function isTopicReviewDue(topicWithLevel, lastAssessedDate, now = new Date(), thresholdDays = REVIEW_DUE_DAYS) {
  if (!topicWithLevel || topicWithLevel.level !== 'Strong' || !lastAssessedDate) {
    return false;
  }
  const assessedTime = new Date(lastAssessedDate).getTime();
  if (Number.isNaN(assessedTime)) return false;

  const currentTime = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const diffDays = (currentTime - assessedTime) / (1000 * 60 * 60 * 24);
  return diffDays >= thresholdDays;
}

/**
 * Resolves prerequisite topics for a given topic.
 * Supports string lists ("Java Basics, OOP"), arrays of ids/names, or topic objects.
 * @param {object} topic
 * @param {Array} allTopics
 * @returns {Array} Resolved prerequisite topic objects
 */
export function resolvePrerequisites(topic, allTopics = []) {
  if (!topic) return [];
  const rawPrereqs = topic.prerequisiteIds || topic.prerequisites;
  if (!rawPrereqs) return [];

  let tokens = [];
  if (Array.isArray(rawPrereqs)) {
    tokens = rawPrereqs.map((item) => (typeof item === 'object' && item !== null ? (item.id || item.name) : String(item)));
  } else if (typeof rawPrereqs === 'string') {
    if (rawPrereqs.trim().toLowerCase() === 'none') return [];
    tokens = rawPrereqs
      .split(/[,;]+/)
      .map((t) => t.trim())
      .filter((t) => t.length > 0 && t.toLowerCase() !== 'none');
  }

  const resolved = [];
  tokens.forEach((token) => {
    const tokenLower = token.toLowerCase();
    const match = allTopics.find((candidate) => (
      candidate.id !== topic.id && (
        String(candidate.id).toLowerCase() === tokenLower ||
        String(candidate.name).toLowerCase() === tokenLower
      )
    ));
    if (match && !resolved.some((r) => r.id === match.id)) {
      resolved.push(match);
    }
  });

  return resolved;
}

/**
 * Analyzes prerequisite gaps for a topic.
 * @param {object} topic
 * @param {Array} allTopicsWithMastery
 * @returns {{ gaps: Array, mastered: Array, total: number }}
 */
export function calculatePrerequisiteGaps(topic, allTopicsWithMastery = []) {
  const prerequisites = resolvePrerequisites(topic, allTopicsWithMastery);
  const gaps = [];
  const mastered = [];

  prerequisites.forEach((prereq) => {
    const populated = allTopicsWithMastery.find((t) => t.id === prereq.id) || prereq;
    if (populated.level === 'Strong') {
      mastered.push(populated);
    } else {
      gaps.push(populated);
    }
  });

  return { gaps, mastered, total: prerequisites.length };
}

/**
 * Calculates a deterministic priority score (0-100) for a topic.
 *
 * Weighting distribution:
 * - Mastery Gap:          0–40
 * - Prerequisite Impact:  0–25
 * - Performance Trend:    0–15
 * - Recency / Review Due: 0–10
 * - Curriculum Sequence:  0–10
 *
 * @param {object} topic
 * @param {Array} allTopicsWithMastery
 * @param {Record<string, object>} trends
 * @param {Date} [now]
 * @returns {{ score: number, breakdown: object }}
 */
export function calculateTopicPriority(topic, allTopicsWithMastery = [], trends = {}, now = new Date()) {
  let masteryGapPoints = 0;
  let prereqImpactPoints = 0;
  let trendPoints = 0;
  let recencyPoints = 0;
  let sequencePoints = 0;

  const currentScore = topic.score;
  const isAssessed = currentScore != null;
  const targetScore = MASTERY_THRESHOLDS.strong; // 80

  // 1. Mastery Gap (0-40)
  if (!isAssessed) {
    // Unassessed topics need assessment: base gap points
    masteryGapPoints = 18;
  } else if (currentScore < targetScore) {
    const gap = targetScore - currentScore; // e.g. 80 - 20 = 60; 80 - 70 = 10
    // Linear scale: 60/80 * 40 = 30 points; 10/80 * 40 = 5 points
    masteryGapPoints = Math.round((gap / targetScore) * 40);
  } else {
    masteryGapPoints = 0;
  }

  // 2. Prerequisite Impact (0-25)
  const prereqAnalysis = calculatePrerequisiteGaps(topic, allTopicsWithMastery);
  // Check if any downstream weak/developing topic depends on this topic
  const isPrereqForOtherWeakTopic = allTopicsWithMastery.some((other) => {
    if (other.id === topic.id || other.level === 'Strong') return false;
    const otherPrereqs = resolvePrerequisites(other, allTopicsWithMastery);
    return otherPrereqs.some((p) => p.id === topic.id);
  });

  if (isPrereqForOtherWeakTopic) {
    // If THIS topic is weak and blocks another topic: critical bottleneck!
    prereqImpactPoints += 20;
  } else if (prereqAnalysis.total > 0 && prereqAnalysis.gaps.length === 0) {
    // All prerequisites mastered: topic is fully unlocked for focused study
    prereqImpactPoints += 15;
  } else if (prereqAnalysis.gaps.length > 0) {
    // Has unmastered prerequisites: needs prerequisite repair
    prereqImpactPoints += 10;
  } else {
    // No prerequisites required
    prereqImpactPoints += 12;
  }
  prereqImpactPoints = Math.min(25, prereqImpactPoints);

  // 3. Performance Trend (0-15)
  const trendInfo = trends[topic.id] || { trend: isAssessed ? 'single_attempt' : 'not_started' };
  if (trendInfo.trend === 'declining') {
    trendPoints = 15; // Urgent intervention needed
  } else if (trendInfo.trend === 'stable') {
    trendPoints = isAssessed && currentScore < targetScore ? 8 : 4;
  } else if (trendInfo.trend === 'single_attempt') {
    trendPoints = isAssessed && currentScore < targetScore ? 7 : 3;
  } else if (trendInfo.trend === 'improving') {
    trendPoints = 3; // Already improving
  } else {
    trendPoints = 5;
  }

  // 4. Recency & Review Due (0-10)
  if (topic.isReviewDue) {
    recencyPoints = 10;
  } else if (isAssessed && currentScore < targetScore) {
    recencyPoints = 5;
  } else {
    recencyPoints = 0;
  }

  // 5. Curriculum Sequence Influence (0-10)
  // Subtle tie-breaker that respects sequence without overriding mastery gap
  const orderIndex = Math.max(1, Number(topic.order) || 1);
  sequencePoints = Math.max(1, Math.round(10 - Math.min(9, orderIndex - 1)));

  // If topic is already mastered and not review-due, heavily diminish priority
  if (topic.level === 'Strong' && !topic.isReviewDue) {
    masteryGapPoints = 0;
    prereqImpactPoints = 0;
    trendPoints = 0;
    recencyPoints = 0;
    sequencePoints = 1;
  }

  const totalScore = Math.min(100, Math.max(0, masteryGapPoints + prereqImpactPoints + trendPoints + recencyPoints + sequencePoints));

  return {
    score: totalScore,
    breakdown: {
      masteryGap: masteryGapPoints,
      prerequisiteImpact: prereqImpactPoints,
      performanceTrend: trendPoints,
      recency: recencyPoints,
      curriculumSequence: sequencePoints,
    },
  };
}

/**
 * Builds truthful, explainable reasons for why a topic is recommended.
 * @param {object} topic
 * @param {object} context
 * @returns {string[]} Array of truthful reasons
 */
export function buildRecommendationReasons(topic, context = {}) {
  const reasons = [];
  if (!topic) return reasons;

  const { allTopics = [], trendInfo, isLargestGap = false } = context;
  const prereqAnalysis = calculatePrerequisiteGaps(topic, allTopics);

  if (topic.isReviewDue) {
    reasons.push('Previously mastered concept has reached its review interval');
    reasons.push('A quick refresher keeps long-term retention high');
    return reasons;
  }

  if (topic.score == null) {
    reasons.push('This foundational topic has not been assessed yet');
    if (prereqAnalysis.gaps.length === 0) {
      reasons.push('Prerequisites are clear \u2014 ready for your first diagnostic quiz');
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
    reasons.push('All prerequisites are mastered \u2014 you are fully prepared to repair this gap');
  }

  if (trendInfo?.trend === 'declining') {
    reasons.push('Quiz performance shows a declining score trend requiring timely practice');
  } else if (trendInfo?.trend === 'improving') {
    reasons.push('Showing positive momentum \u2014 additional targeted practice can push this to mastery');
  }

  return reasons;
}

/**
 * Selects the best resource for a topic or its gap.
 * @param {object} topic
 * @param {Array} resources
 * @param {Array} prerequisiteGaps
 * @returns {object|null}
 */
export function pickTargetedResource(topic, resources = [], prerequisiteGaps = []) {
  if (!topic) return null;
  const topicIdStr = String(topic.id);

  // 1. Direct match on the recommended topic
  const directMatch = (resources || []).find((r) => String(r.topicId) === topicIdStr);
  if (directMatch) return directMatch;

  // 2. If topic has an unmastered prerequisite, check if that prerequisite has a resource
  if (prerequisiteGaps && prerequisiteGaps.length > 0) {
    const prereqIdStr = String(prerequisiteGaps[0].id);
    const prereqResource = (resources || []).find((r) => String(r.topicId) === prereqIdStr);
    if (prereqResource) return prereqResource;
  }

  // 3. Sensible fallback resource structure (never broken links)
  return {
    id: `fallback-${topic.id}`,
    topicId: topic.id,
    title: `${topic.name} Core Concepts & Reference`,
    description: topic.description || `Targeted study guide to strengthen ${topic.name}.`,
    type: 'Documentation',
    url: `/student/topics/${topic.id}`,
    estimatedMinutes: topic.estimatedMinutes || 15,
    isFallback: true,
  };
}

/**
 * Builds the 4-step Path Repair plan.
 * Diagnose -> Learn -> Practice -> Reassess
 * @param {object} topic
 * @param {Array} prerequisiteGaps
 * @param {object|null} targetedResource
 * @returns {Array}
 */
export function buildRepairPlan(topic, prerequisiteGaps = [], targetedResource = null) {
  if (!topic) return [];

  const steps = [];

  // Step 1: Prerequisite reinforcement (if needed) or Review Fundamentals
  if (prerequisiteGaps.length > 0) {
    const primaryPrereq = prerequisiteGaps[0];
    steps.push({
      order: 1,
      type: 'prerequisite',
      title: 'Review prerequisite',
      topicName: primaryPrereq.name,
      label: `Reinforce prerequisite: ${primaryPrereq.name} (${primaryPrereq.score ?? 0}%)`,
      estimatedMinutes: 10,
      link: `/student/topics/${primaryPrereq.id}`,
      actionLabel: 'Review Prerequisite',
    });
  } else {
    steps.push({
      order: 1,
      type: 'review',
      title: 'Review fundamentals',
      topicName: topic.name,
      label: `Review ${topic.name} key concepts`,
      estimatedMinutes: 10,
      link: `/student/topics/${topic.id}`,
      actionLabel: 'Review Concepts',
    });
  }

  // Step 2: Learn from recommended resource
  const resourceTitle = targetedResource?.title || `${topic.name} Guide`;
  steps.push({
    order: 2,
    type: 'resource',
    title: 'Study targeted resource',
    topicName: topic.name,
    label: `Work through: ${resourceTitle}`,
    estimatedMinutes: targetedResource?.estimatedMinutes || 15,
    resource: targetedResource,
    link: targetedResource?.url?.startsWith('http') ? targetedResource.url : `/student/topics/${topic.id}`,
    isExternal: targetedResource?.url?.startsWith('http'),
    actionLabel: 'Open Resource',
  });

  // Step 3: Focused practice
  steps.push({
    order: 3,
    type: 'practice',
    title: 'Focused practice',
    topicName: topic.name,
    label: 'Practice key questions to solidify your understanding',
    estimatedMinutes: 10,
    link: `/student/topics/${topic.id}`,
    actionLabel: 'Practice Questions',
  });

  // Step 4: Reassess
  steps.push({
    order: 4,
    type: 'reassess',
    title: 'Reassess mastery',
    topicName: topic.name,
    label: 'Take a short quiz to confirm improvement and update your path',
    estimatedMinutes: 5,
    link: `/student/quiz/${topic.id}`,
    actionLabel: 'Take Quiz',
  });

  return steps;
}

/**
 * Backward-compatible helper for legacy step rendering.
 * @param {object} topic
 * @param {string} level
 * @returns {Array}
 */
export function buildStepsForTopic(topic, level) {
  if (level === 'Needs attention') {
    return [
      { type: 'review', label: `Review ${topic.name} fundamentals` },
      { type: 'resource', label: 'Work through the recommended resource' },
      { type: 'practice', label: 'Practice with a focused question set' },
      { type: 'reassess', label: 'Retake a short quiz to reassess mastery' },
    ];
  }
  if (level === 'Developing') {
    return [
      { type: 'resource', label: 'Review a targeted resource for this topic' },
      { type: 'practice', label: 'Try a few extra practice questions' },
      { type: 'reassess', label: 'Take another quiz to confirm progress' },
    ];
  }
  if (level === 'Strong') {
    return [
      { type: 'advance', label: 'Mastered - move on when you\u2019re ready' },
      { type: 'practice', label: 'Optional: try an advanced practice problem' },
    ];
  }
  return [{ type: 'start', label: `Start with ${topic.name}` }];
}

/**
 * Finds each topic's most recent score and timestamp.
 * @param {Array} attempts
 * @returns {Record<string, object>}
 */
function latestScoresByTopic(attempts) {
  const latest = {};
  const newestFirst = (attempts || []).slice().sort((left, right) => {
    const dateDifference = new Date(right.date || 0).getTime() - new Date(left.date || 0).getTime();
    if (dateDifference !== 0) return dateDifference;
    return String(right.id || '').localeCompare(String(left.id || ''));
  });

  newestFirst.forEach((attempt) => {
    (attempt.topicScores || []).forEach((topicScore) => {
      const tid = String(topicScore.topicId);
      if (!latest[tid]) {
        latest[tid] = {
          ...topicScore,
          topicId: tid,
          date: attempt.date || null,
          attemptId: attempt.id,
        };
      }
    });
  });

  return latest;
}

/**
 * Calculates topic mastery, attaching latest scores, history, trend, and recency.
 * @param {Array} topics
 * @param {Array} attempts
 * @param {Date} [now]
 * @returns {Array}
 */
export function calculateTopicMastery(topics = [], attempts = [], now = new Date()) {
  const latest = latestScoresByTopic(attempts);
  const histories = extractTopicHistories(attempts);

  return (topics || [])
    .slice()
    .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0))
    .map((topic) => {
      const tid = String(topic.id);
      const latestData = latest[tid];
      const score = latestData?.score ?? null;
      const history = histories[tid] || [];
      const trend = calculateTopicTrend(history);
      const level = levelForScore(score);
      const isReviewDue = isTopicReviewDue({ level }, latestData?.date, now);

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
      };
    });
}

/**
 * Picks the recommended next topic using deterministic priority scoring.
 * Mastery overrides sequence, but sequence influences recommendation.
 * @param {Array} topicsWithPriority
 * @returns {object|null}
 */
export function pickRecommendedTopic(topicsWithPriority = []) {
  if (!topicsWithPriority || topicsWithPriority.length === 0) return null;

  // Filter topics that are unmastered or review due
  const actionableTopics = topicsWithPriority.filter((t) => t.level !== 'Strong' || t.isReviewDue);

  if (actionableTopics.length === 0) {
    // Every topic is strong and up-to-date! Return the last topic or null
    return topicsWithPriority[topicsWithPriority.length - 1] || null;
  }

  // Sort descending by priority score; tie-break with curriculum order (lowest order wins)
  const sorted = actionableTopics.slice().sort((a, b) => {
    const scoreDiff = (b.priorityScore ?? 0) - (a.priorityScore ?? 0);
    if (scoreDiff !== 0) return scoreDiff;
    return (Number(a.order) || 0) - (Number(b.order) || 0);
  });

  return sorted[0];
}

/**
 * Calculates per-subject mastery and accuracy reports.
 * @param {Array} subjects
 * @param {Array} topicsWithMastery
 * @returns {Array}
 */
function calculateSubjectReports(subjects = [], topicsWithMastery = []) {
  return (subjects || []).map((subject) => {
    const subId = String(subject.id);
    const subjectTopics = topicsWithMastery.filter((t) => String(t.subjectId) === subId);
    const assessedTopics = subjectTopics.filter((t) => t.score != null);
    const answered = assessedTopics.reduce((sum, t) => sum + (t.total || 0), 0);
    const correct = assessedTopics.reduce((sum, t) => sum + (t.correct || 0), 0);

    return {
      ...subject,
      id: subId,
      topics: subjectTopics,
      assessedTopics: assessedTopics.length,
      topicCount: subjectTopics.length,
      coverage: subjectTopics.length ? Math.round((assessedTopics.length / subjectTopics.length) * 100) : 0,
      accuracy: answered ? Math.round((correct / answered) * 100) : null,
      mastered: subjectTopics.length > 0 && assessedTopics.length === subjectTopics.length
        && subjectTopics.every((t) => t.level === 'Strong'),
    };
  });
}

/**
 * Comprehensive learning path progress and recommendation analysis.
 * Deterministic, explainable, and testable.
 *
 * @param {Array} topics
 * @param {Array} attempts
 * @param {Array} [subjects=[]]
 * @param {object} [options={}]
 * @returns {object}
 */
export function analyseProgress(topics = [], attempts = [], subjects = [], options = {}) {
  const now = options.now instanceof Date ? options.now : (options.now ? new Date(options.now) : new Date());
  const resources = options.resources || [];

  const topicsWithMastery = calculateTopicMastery(topics, attempts, now);

  // Group by mastery states
  const weak = topicsWithMastery.filter((t) => t.level === 'Needs attention');
  const developing = topicsWithMastery.filter((t) => t.level === 'Developing');
  const strong = topicsWithMastery.filter((t) => t.level === 'Strong');
  const notStarted = topicsWithMastery.filter((t) => t.level === 'Not started');
  const reviewDue = topicsWithMastery.filter((t) => t.isReviewDue);

  // Find the largest mastery gap for explainability
  let largestGapTopicId = null;
  let maxGap = -1;
  topicsWithMastery.forEach((t) => {
    if (t.score != null && t.score < MASTERY_THRESHOLDS.strong) {
      const gap = MASTERY_THRESHOLDS.strong - t.score;
      if (gap > maxGap) {
        maxGap = gap;
        largestGapTopicId = t.id;
      }
    }
  });

  // Calculate priority for each topic
  const trendsMap = {};
  topicsWithMastery.forEach((t) => { trendsMap[t.id] = t.trend; });

  const topicsWithPriority = topicsWithMastery.map((topic) => {
    const priority = calculateTopicPriority(topic, topicsWithMastery, trendsMap, now);
    const prereqAnalysis = calculatePrerequisiteGaps(topic, topicsWithMastery);
    const reasons = buildRecommendationReasons(topic, {
      allTopics: topicsWithMastery,
      trendInfo: topic.trend,
      isLargestGap: topic.id === largestGapTopicId,
    });
    const targetedResource = pickTargetedResource(topic, resources, prereqAnalysis.gaps);
    const repairPlan = buildRepairPlan(topic, prereqAnalysis.gaps, targetedResource);

    return {
      ...topic,
      priorityScore: priority.score,
      priorityBreakdown: priority.breakdown,
      prerequisiteGaps: prereqAnalysis.gaps,
      prerequisitesMastered: prereqAnalysis.mastered,
      reasons,
      targetedResource,
      repairPlan,
    };
  });

  // Determine the primary recommendation
  const next = pickRecommendedTopic(topicsWithPriority);
  const steps = next ? (next.repairPlan?.map((s) => ({ type: s.type, label: s.label })) || buildStepsForTopic(next, next.level)) : [];

  // Identify "Skip with Confidence" topics:
  // Topics positioned AFTER the recommended topic that are already mastered
  let aheadTopics = [];
  if (next && next.level !== 'Strong') {
    const nextOrder = Number(next.order) || 0;
    aheadTopics = topicsWithPriority.filter((t) => (Number(t.order) || 0) > nextOrder && t.level === 'Strong');
  }

  // Calculate overall metrics
  const answered = topicsWithPriority.reduce((sum, topic) => sum + (topic.total || 0), 0);
  const correct = topicsWithPriority.reduce((sum, topic) => sum + (topic.correct || 0), 0);
  const accuracy = answered ? Math.round((correct / answered) * 100) : 0;
  const subjectReports = calculateSubjectReports(subjects, topicsWithPriority);

  const subjectMastered = subjects.length > 0
    ? subjectReports.every((subject) => subject.mastered)
    : topicsWithPriority.length > 0 && strong.length === topicsWithPriority.length;

  const masteredCount = strong.length;
  const totalCount = topicsWithPriority.length;
  const overallMastery = totalCount > 0 ? Math.round((masteredCount / totalCount) * 100) : 0;

  return {
    topics: topicsWithPriority,
    subjects: subjectReports,
    weak,
    developing,
    strong,
    notStarted,
    reviewDue,
    next,
    focusTopic: next,
    steps,
    repairPlan: next?.repairPlan || [],
    reasons: next?.reasons || [],
    recommendedResource: next?.targetedResource || null,
    aheadTopics,
    subjectMastered,
    attempts: attempts || [],
    accuracy,
    hasAttempts: (attempts || []).length > 0,
    overallMastery,
    masteredCount,
    totalCount,
  };
}
