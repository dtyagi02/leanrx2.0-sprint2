import { describe, it, expect } from 'vitest';
import {
  levelForScore,
  calculateTopicTrend,
  isTopicReviewDue,
  resolvePrerequisites,
  calculatePrerequisiteGaps,
  calculateTopicPriority,
  buildRecommendationReasons,
  pickTargetedResource,
  buildRepairPlan,
  calculateTopicMastery,
  pickRecommendedTopic,
  analyseProgress,
  MASTERY_THRESHOLDS,
  REVIEW_DUE_DAYS,
} from './learningPathService.js';

describe('Adaptive Learning Path Service', () => {
  // Sample curriculum topics
  const sampleTopics = [
    { id: 't1', order: 1, name: 'Variables & Data Types', subjectId: 'java', prerequisites: 'None' },
    { id: 't2', order: 2, name: 'Methods & Control Flow', subjectId: 'java', prerequisites: 'Variables & Data Types' },
    { id: 't3', order: 3, name: 'OOP Fundamentals', subjectId: 'java', prerequisites: 'Methods & Control Flow' },
    { id: 't4', order: 4, name: 'Inheritance & Abstract Classes', subjectId: 'java', prerequisites: 'OOP Fundamentals' },
    { id: 't5', order: 5, name: 'Polymorphism & Interfaces', subjectId: 'java', prerequisites: 'OOP Fundamentals, Inheritance & Abstract Classes' },
    { id: 't6', order: 6, name: 'Collections & Generics', subjectId: 'java', prerequisites: 'Polymorphism & Interfaces' },
  ];

  const sampleResources = [
    { id: 'res-t3', topicId: 't3', title: 'Deep Dive: OOP in Java', type: 'Article', estimatedMinutes: 20, url: 'https://learnx.test/oop' },
    { id: 'res-t5', topicId: 't5', title: 'Mastering Polymorphism', type: 'Video', estimatedMinutes: 15, url: 'https://learnx.test/poly' },
  ];

  // SCENARIO 1: No quiz history
  it('Scenario 1: handles no quiz history cleanly with no fabricated data', () => {
    const report = analyseProgress(sampleTopics, []);
    expect(report.hasAttempts).toBe(false);
    expect(report.attempts).toHaveLength(0);
    expect(report.accuracy).toBe(0);
    expect(report.masteredCount).toBe(0);
    expect(report.notStarted).toHaveLength(sampleTopics.length);
    expect(report.weak).toHaveLength(0);
    expect(report.developing).toHaveLength(0);
    expect(report.strong).toHaveLength(0);
    expect(report.subjectMastered).toBe(false);
    // Every topic is unassessed
    report.topics.forEach((t) => {
      expect(t.score).toBeNull();
      expect(t.level).toBe('Not started');
      expect(t.trend.trend).toBe('not_started');
    });
    // First topic in sequence is suggested as starting point
    expect(report.next.id).toBe('t1');
    expect(report.reasons[0]).toContain('not been assessed yet');
  });

  // SCENARIO 2: One weak topic
  it('Scenario 2: identifies a single weak topic and recommends it', () => {
    const attempts = [
      {
        id: 'att-1',
        date: '2026-09-01T10:00:00Z',
        topicScores: [
          { topicId: 't1', score: 90, correct: 9, total: 10 },
          { topicId: 't2', score: 40, correct: 4, total: 10 },
        ],
      },
    ];

    const report = analyseProgress(sampleTopics, attempts);
    expect(report.weak).toHaveLength(1);
    expect(report.weak[0].id).toBe('t2');
    expect(report.next.id).toBe('t2');
    expect(report.next.score).toBe(40);
    expect(report.next.level).toBe('Needs attention');
    expect(report.repairPlan.length).toBeGreaterThanOrEqual(4);
  });

  // SCENARIO 3: Multiple weak topics prioritized by severity
  it('Scenario 3: prioritizes multiple weak topics by mastery gap and prerequisite impact rather than sequence', () => {
    const attempts = [
      {
        id: 'att-1',
        date: '2026-09-01T10:00:00Z',
        topicScores: [
          { topicId: 't1', score: 50, correct: 5, total: 10 }, // Gap: 30
          { topicId: 't2', score: 20, correct: 2, total: 10 }, // Gap: 60 (larger gap)
        ],
      },
    ];

    const report = analyseProgress(sampleTopics, attempts);
    expect(report.next.id).toBe('t2'); // t2 has much larger gap (60 vs 30)
    expect(report.next.priorityScore).toBeGreaterThan(report.topics.find((t) => t.id === 't1').priorityScore);
  });

  // SCENARIO 4: Mastered topic before weak topic
  it('Scenario 4: does not restart curriculum or re-require mastered topics preceding a weak topic', () => {
    const attempts = [
      {
        id: 'att-1',
        date: '2026-09-01T10:00:00Z',
        topicScores: [
          { topicId: 't1', score: 100, correct: 10, total: 10 },
          { topicId: 't2', score: 95, correct: 9, total: 10 },
          { topicId: 't3', score: 30, correct: 3, total: 10 },
        ],
      },
    ];

    const report = analyseProgress(sampleTopics, attempts);
    expect(report.next.id).toBe('t3');
    // Mastered topics remain strong and are not in repair route
    const t1 = report.topics.find((t) => t.id === 't1');
    const t2 = report.topics.find((t) => t.id === 't2');
    expect(t1.level).toBe('Strong');
    expect(t2.level).toBe('Strong');
    expect(report.strong.map((t) => t.id)).toEqual(['t1', 't2']);
  });

  // SCENARIO 5: Prerequisite gap (Topic 5 weak, Topic 3 developing, Topic 4 mastered)
  it('Scenario 5: prerequisite-aware repair embeds developing prerequisite Topic 3 into repair route without repeating mastered Topic 4', () => {
    const attempts = [
      {
        id: 'att-1',
        date: '2026-09-01T10:00:00Z',
        topicScores: [
          { topicId: 't1', score: 100, correct: 10, total: 10 },
          { topicId: 't2', score: 100, correct: 10, total: 10 },
          { topicId: 't3', score: 70, correct: 7, total: 10 }, // Prereq for t5, Developing
          { topicId: 't4', score: 100, correct: 10, total: 10 }, // Prereq for t5, Mastered
          { topicId: 't5', score: 20, correct: 2, total: 10 }, // Target focus
          { topicId: 't6', score: 100, correct: 10, total: 10 },
        ],
      },
    ];

    const report = analyseProgress(sampleTopics, attempts, [], { resources: sampleResources });
    expect(report.next.id).toBe('t5');

    // Topic 5's prerequisite analysis
    const prereqGaps = report.next.prerequisiteGaps;
    const prereqMastered = report.next.prerequisitesMastered;

    expect(prereqGaps.map((p) => p.id)).toContain('t3'); // t3 is a gap
    expect(prereqGaps.map((p) => p.id)).not.toContain('t4'); // t4 is mastered
    expect(prereqMastered.map((p) => p.id)).toContain('t4'); // t4 is mastered

    // Repair plan step 1 targets t3
    expect(report.repairPlan[0].type).toBe('prerequisite');
    expect(report.repairPlan[0].label).toContain('OOP Fundamentals');
    expect(report.repairPlan[0].label).toContain('70%');
  });

  // SCENARIO 6: Topic with no prerequisites
  it('Scenario 6: correctly handles topics with no prerequisites', () => {
    const t1 = sampleTopics[0];
    const prereqs = resolvePrerequisites(t1, sampleTopics);
    expect(prereqs).toHaveLength(0);

    const gaps = calculatePrerequisiteGaps(t1, [{ ...t1, score: 30, level: 'Needs attention' }]);
    expect(gaps.total).toBe(0);
    expect(gaps.gaps).toHaveLength(0);
  });

  // SCENARIO 7: Improving trend (40% -> 55% -> 72% -> 84%)
  it('Scenario 7: detects improving trend across historical attempts', () => {
    const history = [
      { score: 40, date: '2026-09-01T10:00:00Z' },
      { score: 55, date: '2026-09-02T10:00:00Z' },
      { score: 72, date: '2026-09-03T10:00:00Z' },
      { score: 84, date: '2026-09-04T10:00:00Z' },
    ];
    const trend = calculateTopicTrend(history);
    expect(trend.trend).toBe('improving');
    expect(trend.direction).toBe('up');
    expect(trend.symbol).toBe('↑');
  });

  // SCENARIO 8: Declining trend (90% -> 87% -> 82% -> 79%)
  it('Scenario 8: detects declining trend and increases urgency', () => {
    const history = [
      { score: 90, date: '2026-09-01T10:00:00Z' },
      { score: 87, date: '2026-09-02T10:00:00Z' },
      { score: 82, date: '2026-09-03T10:00:00Z' },
      { score: 79, date: '2026-09-04T10:00:00Z' },
    ];
    const trend = calculateTopicTrend(history);
    expect(trend.trend).toBe('declining');
    expect(trend.direction).toBe('down');
    expect(trend.symbol).toBe('↓');
  });

  // SCENARIO 9: Stable trend
  it('Scenario 9: detects stable trend when scores hover within margin', () => {
    const history = [
      { score: 72, date: '2026-09-01T10:00:00Z' },
      { score: 74, date: '2026-09-02T10:00:00Z' },
      { score: 73, date: '2026-09-03T10:00:00Z' },
    ];
    const trend = calculateTopicTrend(history);
    expect(trend.trend).toBe('stable');
    expect(trend.direction).toBe('stable');
    expect(trend.symbol).toBe('→');
  });

  // SCENARIO 10: Review-due topic (mastered > 14 days ago)
  it('Scenario 10: flags previously mastered topic as Review Due after 14 days', () => {
    const fixedNow = new Date('2026-09-20T12:00:00Z');
    const assessed15DaysAgo = '2026-09-05T12:00:00Z';
    const assessed5DaysAgo = '2026-09-15T12:00:00Z';

    const isDue = isTopicReviewDue({ level: 'Strong' }, assessed15DaysAgo, fixedNow, 14);
    const notDue = isTopicReviewDue({ level: 'Strong' }, assessed5DaysAgo, fixedNow, 14);

    expect(isDue).toBe(true);
    expect(notDue).toBe(false);

    // In full analysis
    const attempts = [
      {
        id: 'att-old',
        date: assessed15DaysAgo,
        topicScores: [
          { topicId: 't1', score: 95, correct: 10, total: 10 },
        ],
      },
    ];

    const report = analyseProgress(sampleTopics.slice(0, 2), attempts, [], { now: fixedNow });
    expect(report.reviewDue).toHaveLength(1);
    expect(report.reviewDue[0].id).toBe('t1');
    expect(report.reviewDue[0].isReviewDue).toBe(true);
  });

  // SCENARIO 11: All topics mastered (Subject Mastered)
  it('Scenario 11: correctly flags subjectMastered when all topics are Strong', () => {
    const attempts = [
      {
        id: 'att-all',
        date: '2026-09-01T10:00:00Z',
        topicScores: sampleTopics.map((t) => ({ topicId: t.id, score: 90, correct: 9, total: 10 })),
      },
    ];

    const report = analyseProgress(sampleTopics, attempts, [{ id: 'java', name: 'Java' }]);
    expect(report.subjectMastered).toBe(true);
    expect(report.strong).toHaveLength(sampleTopics.length);
    expect(report.weak).toHaveLength(0);
    expect(report.developing).toHaveLength(0);
    expect(report.overallMastery).toBe(100);
  });

  // SCENARIO 12: Resource available for topic
  it('Scenario 12: attaches matching targeted resource to recommendation', () => {
    const attempts = [
      {
        id: 'att-1',
        date: '2026-09-01T10:00:00Z',
        topicScores: [{ topicId: 't5', score: 30, correct: 3, total: 10 }],
      },
    ];

    const report = analyseProgress(sampleTopics, attempts, [], { resources: sampleResources });
    expect(report.recommendedResource).not.toBeNull();
    expect(report.recommendedResource.id).toBe('res-t5');
    expect(report.recommendedResource.title).toBe('Mastering Polymorphism');
  });

  // SCENARIO 13: Resource unavailable (graceful fallback)
  it('Scenario 13: provides a graceful fallback when no explicit resource exists for a topic', () => {
    const fallback = pickTargetedResource({ id: 't99', name: 'Microservices' }, []);
    expect(fallback).not.toBeNull();
    expect(fallback.isFallback).toBe(true);
    expect(fallback.title).toContain('Microservices Core Concepts');
    expect(fallback.url).toBe('/student/topics/t99');
  });

  // SCENARIO 14: Path Repair 4-step sequence
  it('Scenario 14: generates an actionable 4-step repair plan with proper actions', () => {
    const topic = { id: 't5', name: 'Polymorphism' };
    const plan = buildRepairPlan(topic, [], { title: 'Polymorphism Video', url: 'https://video.test' });

    expect(plan).toHaveLength(4);
    expect(plan[0].type).toBe('review');
    expect(plan[1].type).toBe('resource');
    expect(plan[2].type).toBe('practice');
    expect(plan[3].type).toBe('reassess');
    expect(plan[3].link).toBe('/student/quiz/t5');
  });

  // SCENARIO 15: Skip with Confidence
  it('Scenario 15: identifies upcoming mastered topics for Skip with Confidence', () => {
    const attempts = [
      {
        id: 'att-1',
        date: '2026-09-01T10:00:00Z',
        topicScores: [
          { topicId: 't1', score: 100, correct: 10, total: 10 },
          { topicId: 't2', score: 40, correct: 4, total: 10 }, // Focus topic
          { topicId: 't3', score: 90, correct: 9, total: 10 }, // Ahead topic 1
          { topicId: 't4', score: 95, correct: 9, total: 10 }, // Ahead topic 2
        ],
      },
    ];

    const report = analyseProgress(sampleTopics, attempts);
    expect(report.next.id).toBe('t2');
    expect(report.aheadTopics.map((t) => t.id)).toEqual(['t3', 't4']);
  });

  // SCENARIO 16: Reassessment updating path
  it('Scenario 16: updates recommendation and route when student reassesses and improves', () => {
    const initialAttempts = [
      {
        id: 'att-1',
        date: '2026-09-01T10:00:00Z',
        topicScores: [
          { topicId: 't1', score: 100, correct: 10, total: 10 },
          { topicId: 't2', score: 40, correct: 4, total: 10 },
          { topicId: 't3', score: 50, correct: 5, total: 10 },
        ],
      },
    ];

    const report1 = analyseProgress(sampleTopics, initialAttempts);
    expect(report1.next.id).toBe('t2'); // t2 is weaker (40 vs 50)

    // Student retakes t2 and masters it (90%)
    const updatedAttempts = [
      ...initialAttempts,
      {
        id: 'att-2',
        date: '2026-09-02T10:00:00Z',
        topicScores: [{ topicId: 't2', score: 90, correct: 9, total: 10 }],
      },
    ];

    const report2 = analyseProgress(sampleTopics, updatedAttempts);
    expect(report2.topics.find((t) => t.id === 't2').level).toBe('Strong');
    expect(report2.next.id).toBe('t3'); // Path adapted: now t3 is the next priority
  });

  // SCENARIO 17: CRITICAL TEST CASE (100%, 100%, 70%, 100%, 20%, 100%)
  it('Scenario 17: CRITICAL CASE - Topic 5 (20%) MUST beat Topic 3 (70%) despite sequence', () => {
    const attempts = [
      {
        id: 'att-critical',
        date: '2026-09-05T12:00:00Z',
        topicScores: [
          { topicId: 't1', score: 100, correct: 10, total: 10 },
          { topicId: 't2', score: 100, correct: 10, total: 10 },
          { topicId: 't3', score: 70, correct: 7, total: 10 },
          { topicId: 't4', score: 100, correct: 10, total: 10 },
          { topicId: 't5', score: 20, correct: 2, total: 10 },
          { topicId: 't6', score: 100, correct: 10, total: 10 },
        ],
      },
    ];

    const report = analyseProgress(sampleTopics, attempts);

    const t3 = report.topics.find((t) => t.id === 't3');
    const t5 = report.topics.find((t) => t.id === 't5');

    // Mastery state classifications
    expect(t3.level).toBe('Developing');
    expect(t5.level).toBe('Needs attention');

    // Topic 5 has 60pt gap vs Topic 3 10pt gap
    expect(MASTERY_THRESHOLDS.strong - t5.score).toBe(60);
    expect(MASTERY_THRESHOLDS.strong - t3.score).toBe(10);

    // Topic 5 priority MUST be substantially higher than Topic 3
    expect(t5.priorityScore).toBeGreaterThan(t3.priorityScore);

    // Primary recommendation MUST be Topic 5, NOT Topic 3!
    expect(report.next.id).toBe('t5');
    expect(report.focusTopic.id).toBe('t5');

    // Explainable reasons reflect the data accurately
    expect(report.reasons.some((r) => r.includes('20%'))).toBe(true);
    expect(report.reasons.some((r) => r.includes('60 points below'))).toBe(true);
    expect(report.reasons.some((r) => r.includes('largest mastery gap'))).toBe(true);

    // Mastered topics (t1, t2, t4, t6) are NOT forced into remediation
    expect(report.strong.map((t) => t.id).sort()).toEqual(['t1', 't2', 't4', 't6'].sort());
  });
});
