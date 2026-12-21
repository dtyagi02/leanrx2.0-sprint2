import { conflict, forbidden, notFound } from '../../utils/ApiError.js';
import { allocateTransitionalMongoId, getExternalEntityId } from '../../utils/pgRepositoryUtils.js';
import { withPgTransaction } from '../../utils/postgresTransaction.js';
import { ROLES } from '../identity/identity.constants.js';
import { identityRepository } from '../identity/identity.repository.js';
import { progressRepository } from '../progress/progress.repository.js';
import { toSubjectResponse } from '../subjects/subject.mapper.js';
import { subjectRepository } from '../subjects/subject.repository.js';
import { topicRepository } from '../topics/topic.repository.js';
import { toEnrollmentBaseResponse } from './enrollment.mapper.js';
import { enrollmentRepository } from './enrollment.repository.js';

export function computeSubjectProgressPercent(completedTopicsCount, totalTopicsCount) {
  if (!totalTopicsCount || totalTopicsCount <= 0) return 0;
  return Math.round((completedTopicsCount / totalTopicsCount) * 100);
}

async function enrichEnrollments(pgEnrollments, studentPgId) {
  if (pgEnrollments.length === 0) return [];

  const subjectPgIds = [...new Set(pgEnrollments.map((item) => item.subjectId))];

  const [pgSubjects, pgTopics, completedCountBySubject] = await Promise.all([
    subjectRepository.findManyByIds(subjectPgIds),
    topicRepository.list({ subjectIds: subjectPgIds }),
    progressRepository.countCompletedByStudentAndSubjects(studentPgId, subjectPgIds),
  ]);

  const subjectByExternalId = new Map(
    pgSubjects.map((s) => {
      const resp = toSubjectResponse(s);
      return [resp.id, resp];
    })
  );

  const topicCountBySubject = new Map();
  for (const topic of pgTopics) {
    const sid = topic.subjectLegacyMongoId || topic.subjectId;
    topicCountBySubject.set(sid, (topicCountBySubject.get(sid) || 0) + 1);
  }

  return pgEnrollments.map((pgEnrollment) => {
    const plain = toEnrollmentBaseResponse(pgEnrollment);
    const totalTopicsCount = topicCountBySubject.get(plain.subjectId) || 0;
    const completedTopicsCount = completedCountBySubject.get(plain.subjectId) || 0;
    return {
      ...plain,
      subject: subjectByExternalId.get(plain.subjectId) || null,
      totalTopicsCount,
      completedTopicsCount,
      progressPercent: computeSubjectProgressPercent(completedTopicsCount, totalTopicsCount),
    };
  });
}

export async function enrollStudent(studentExternalId, subjectExternalId) {
  const [student, subject] = await Promise.all([
    identityRepository.findByLegacyMongoId(studentExternalId),
    subjectRepository.findByLegacyMongoId(subjectExternalId),
  ]);

  if (!student) {
    throw notFound('Student account not found');
  }
  if (student.role !== ROLES.STUDENT) {
    throw forbidden('Only student accounts can enroll in subjects');
  }
  if (student.blocked) {
    throw forbidden('access denied from the admin');
  }
  if (!subject) {
    throw notFound(`Subject ${subjectExternalId} not found`);
  }

  const enrollment = await withPgTransaction(async (client) => {
    const currentSubject = await subjectRepository.findByIdForShare(subject.id, {
      executor: client,
    });
    if (!currentSubject) {
      throw notFound(`Subject ${subjectExternalId} not found`);
    }
    if (currentSubject.isArchived) {
      throw conflict('Cannot enroll in an archived subject');
    }

    const existing = await enrollmentRepository.findByStudentAndSubject(student.id, subject.id, {
      executor: client,
    });
    if (existing) {
      throw conflict('Student is already enrolled in this subject');
    }

    return enrollmentRepository.createEnrollment(
      {
        studentId: student.id,
        subjectId: subject.id,
        legacyMongoId: allocateTransitionalMongoId(),
      },
      { executor: client }
    );
  });

  const [enriched] = await enrichEnrollments([enrollment], student.id);
  return enriched;
}

export async function listStudentEnrollments(studentExternalId) {
  const student = await identityRepository.findByLegacyMongoId(studentExternalId);
  if (!student) {
    return [];
  }
  const enrollments = await enrollmentRepository.findByStudentId(student.id);
  return enrichEnrollments(enrollments, student.id);
}

export async function getStudentEnrollmentById(studentExternalId, enrollmentExternalId) {
  const enrollment = await enrollmentRepository.findByLegacyMongoId(enrollmentExternalId);
  if (!enrollment) {
    throw notFound(`Enrollment ${enrollmentExternalId} not found`);
  }
  const ownerExternalId = enrollment.studentLegacyMongoId || enrollment.studentId;
  if (String(ownerExternalId) !== String(studentExternalId)) {
    throw forbidden('You do not have permission to view this enrollment');
  }
  const [enriched] = await enrichEnrollments([enrollment], enrollment.studentId);
  return enriched;
}

export async function checkStudentEnrollment(studentExternalId, subjectExternalId) {
  const [student, subject] = await Promise.all([
    identityRepository.findByLegacyMongoId(studentExternalId),
    subjectRepository.findByLegacyMongoId(subjectExternalId),
  ]);

  if (!subject) {
    throw notFound(`Subject ${subjectExternalId} not found`);
  }
  if (!student) {
    return { enrolled: false, enrollment: null };
  }

  const enrollment = await enrollmentRepository.findByStudentAndSubject(student.id, subject.id);
  if (!enrollment) {
    return { enrolled: false, enrollment: null };
  }

  const [enriched] = await enrichEnrollments([enrollment], student.id);
  return { enrolled: true, enrollment: enriched };
}

export async function listSubjectEnrollmentsForAdmin(subjectExternalId) {
  const subject = await subjectRepository.findByLegacyMongoId(subjectExternalId);
  if (!subject) {
    throw notFound(`Subject ${subjectExternalId} not found`);
  }

  const [enrollments, topics, completedByStudent] = await Promise.all([
    enrollmentRepository.findBySubjectIdWithStudents(subject.id),
    topicRepository.list({ subjectId: subject.id }),
    progressRepository.countCompletedTopicsByStudentForSubject(subject.id),
  ]);

  const totalTopicsCount = topics.length;

  return enrollments.map((row) => {
    const base = toEnrollmentBaseResponse(row);
    const completedTopicsCount = completedByStudent.get(base.studentId) || 0;

    return {
      id: base.id,
      studentId: base.studentId,
      subjectId: base.subjectId,
      status: base.status,
      enrolledAt: base.enrolledAt,
      completedAt: base.completedAt,
      student: row.student || null,
      completedTopicsCount,
      totalTopicsCount,
      progressPercent: computeSubjectProgressPercent(completedTopicsCount, totalTopicsCount),
    };
  });
}
