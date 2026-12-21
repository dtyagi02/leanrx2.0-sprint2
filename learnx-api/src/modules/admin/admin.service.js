import { notFound } from '../../utils/ApiError.js';
import { computeStudentAnalytics } from '../analytics/analytics.service.js';
import { ROLES } from '../identity/identity.constants.js';
import { getExternalUserId } from '../identity/identity.mapper.js';
import { identityRepository } from '../identity/identity.repository.js';
import { enrollmentRepository } from '../enrollments/enrollment.repository.js';
import { listStudentEnrollments } from '../enrollments/enrollment.service.js';
import { getAllStudentProgress } from '../progress/progress.service.js';
import { toQuizAttemptResponse } from '../quizzes/quizAttempt.mapper.js';
import { quizAttemptRepository } from '../quizzes/quizAttempt.repository.js';
import { queryQuizAttempts } from '../quizzes/quizAttempt.service.js';
import { toSubjectResponse } from '../subjects/subject.mapper.js';
import { subjectRepository } from '../subjects/subject.repository.js';
import { toTopicResponse } from '../topics/topic.mapper.js';
import { topicRepository } from '../topics/topic.repository.js';

async function findStudentAccountOrThrow(studentId) {
  const student = await identityRepository.findByLegacyMongoId(studentId);
  if (!student || student.role !== ROLES.STUDENT) {
    throw notFound(`Student ${studentId} not found`);
  }
  return student;
}

function displayNameFor(user) {
  return user.name && user.name.trim() ? user.name : user.username;
}

/**
 * Lightweight student roster matching AdminStudentController.listSummary,
 * backed by a single PostgreSQL aggregation query (no N+1 queries).
 */
export async function listStudentsForAdmin() {
  const [students, statsByStudentId] = await Promise.all([
    identityRepository.listStudents(),
    quizAttemptRepository.aggregateCountsByStudent(),
  ]);

  return students.map((student) => {
    const externalId = getExternalUserId(student);
    const stats = statsByStudentId.get(externalId) || { attempts: 0, accuracy: null };
    return {
      id: externalId,
      name: displayNameFor(student),
      username: student.username,
      role: student.role,
      subjects: [],
      attempts: stats.attempts,
      accuracy: stats.accuracy,
      latestScore: null,
      blocked: Boolean(student.blocked),
    };
  });
}

/**
 * Aggregate metrics matching AdminStudentMetrics(activeStudents, averageAccuracy).
 */
export async function getAdminStudentMetrics() {
  return quizAttemptRepository.aggregateStudentMetrics();
}

/**
 * Full student detail for admin oversight: preserves StudentSummary keys while
 * attaching enrollment, progress, and learning performance analytics.
 */
export async function getStudentDetailForAdmin(studentId) {
  const [analytics, enrollments, progress] = await Promise.all([
    computeStudentAnalytics(studentId),
    listStudentEnrollments(studentId),
    getAllStudentProgress(studentId),
  ]);

  return {
    ...analytics.studentSummary,
    enrollments,
    progress,
    enrollmentStats: analytics.enrollmentStats,
    quizStats: analytics.quizStats,
    mastery: analytics.mastery,
  };
}

export async function getStudentEnrollmentsForAdmin(studentId) {
  await findStudentAccountOrThrow(studentId);
  return listStudentEnrollments(studentId);
}

export async function getStudentProgressForAdmin(studentId) {
  await findStudentAccountOrThrow(studentId);
  return getAllStudentProgress(studentId);
}

export async function getStudentQuizAttemptsForAdmin(studentId, query = {}) {
  await findStudentAccountOrThrow(studentId);
  return queryQuizAttempts({ ...query, studentId });
}

export async function getStudentQuizAttemptByIdForAdmin(studentId, attemptId) {
  await findStudentAccountOrThrow(studentId);
  const attempt = await quizAttemptRepository.findByLegacyMongoId(attemptId);
  const ownerExternalId = attempt ? attempt.studentLegacyMongoId || attempt.studentId : null;
  if (!attempt || String(ownerExternalId) !== String(studentId)) {
    throw notFound(`Quiz attempt ${attemptId} not found for student ${studentId}`);
  }
  return toQuizAttemptResponse(attempt);
}

export async function setStudentBlockedStatus(studentId, blocked) {
  await findStudentAccountOrThrow(studentId);
  await identityRepository.setBlockedStatusByLegacyMongoId(studentId, blocked);

  const analytics = await computeStudentAnalytics(studentId);
  return analytics.studentSummary;
}

export async function getAdminQuizAttemptById(attemptId) {
  const attempt = await quizAttemptRepository.findByLegacyMongoId(attemptId);
  if (!attempt) {
    throw notFound(`Quiz attempt ${attemptId} not found`);
  }
  return toQuizAttemptResponse(attempt);
}

/**
 * Platform-wide administrative reports aggregated directly in PostgreSQL.
 */
export async function getAdminReports() {
  const [
    totalStudents,
    metrics,
    subjectResult,
    pgTopics,
    enrollmentAgg,
    attemptBySubject,
    attemptByTopic,
    totalAttempts,
  ] = await Promise.all([
    identityRepository.countStudents(),
    getAdminStudentMetrics(),
    subjectRepository.list(),
    topicRepository.list(),
    enrollmentRepository.aggregateCountsBySubject(),
    quizAttemptRepository.aggregateBySubject(),
    quizAttemptRepository.aggregateByTopic(),
    quizAttemptRepository.countAll(),
  ]);

  const subjects = subjectResult.items.map(toSubjectResponse);
  const topics = pgTopics.map(toTopicResponse);

  const enrollBySubject = new Map(enrollmentAgg.map((r) => [String(r.subjectId), r]));

  const totalEnrollments = enrollmentAgg.reduce((sum, r) => sum + r.enrolledCount, 0);
  const completedEnrollments = enrollmentAgg.reduce((sum, r) => sum + r.completedCount, 0);

  const subjectReports = subjects.map((subject) => {
    const enroll = enrollBySubject.get(subject.id) || { enrolledCount: 0, completedCount: 0 };
    const attempt = attemptBySubject.get(subject.id) || { attemptCount: 0, averageScore: null };
    return {
      subjectId: subject.id,
      name: subject.name,
      difficulty: subject.difficulty,
      enrolledCount: enroll.enrolledCount,
      completedCount: enroll.completedCount,
      attemptCount: attempt.attemptCount,
      averageScore: attempt.averageScore == null ? null : Math.round(attempt.averageScore),
    };
  });

  const topicReports = topics.map((topic) => {
    const stats = attemptByTopic.get(topic.id) || {
      attemptCount: 0,
      averageScore: null,
      needsAttentionCount: 0,
    };
    return {
      topicId: topic.id,
      subjectId: String(topic.subjectId),
      name: topic.name,
      attemptCount: stats.attemptCount,
      averageScore: stats.averageScore == null ? null : Math.round(stats.averageScore),
      needsAttentionCount: stats.needsAttentionCount,
    };
  });

  return {
    summary: {
      totalStudents,
      activeStudents: metrics.activeStudents,
      totalAttempts,
      averageAccuracy: metrics.averageAccuracy,
      totalEnrollments,
      completedEnrollments,
    },
    subjects: subjectReports,
    topics: topicReports,
  };
}
