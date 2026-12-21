import { describe, expect, it } from 'vitest';
import { ENROLLMENT_STATUSES } from '../src/modules/enrollments/enrollment.constants.js';
import { ROLES } from '../src/modules/identity/identity.constants.js';
import { allocateTransitionalMongoId as allocateFromIdentityService } from '../src/modules/identity/identity.service.js';
import { QUESTION_DIFFICULTIES } from '../src/modules/questions/question.constants.js';
import { QUIZ_TYPES } from '../src/modules/quizzes/quizAttempt.constants.js';
import { RESOURCE_TYPES } from '../src/modules/resources/resource.constants.js';
import { SUBJECT_DIFFICULTIES } from '../src/modules/subjects/subject.constants.js';
import { assertObjectId, isValidObjectId } from '../src/utils/objectId.js';
import { allocateTransitionalMongoId } from '../src/utils/pgRepositoryUtils.js';
import { isValidUuid } from '../src/utils/uuid.js';

describe('Phase 5A/5C: Dependency-Free Domain Constants & ObjectId Compatibility Helpers', () => {
  it('exports exact frozen domain constants cleanly without Mongoose models', () => {
    expect(ENROLLMENT_STATUSES).toEqual({
      ENROLLED: 'ENROLLED',
      IN_PROGRESS: 'IN_PROGRESS',
      COMPLETED: 'COMPLETED',
    });
    expect(Object.isFrozen(ENROLLMENT_STATUSES)).toBe(true);

    expect(SUBJECT_DIFFICULTIES).toEqual(['Beginner', 'Intermediate', 'Advanced']);
    expect(Object.isFrozen(SUBJECT_DIFFICULTIES)).toBe(true);

    expect(QUESTION_DIFFICULTIES).toEqual(['Easy', 'Medium', 'Hard']);
    expect(Object.isFrozen(QUESTION_DIFFICULTIES)).toBe(true);

    expect(RESOURCE_TYPES).toEqual([
      'Article',
      'Video',
      'Documentation',
      'PDF',
      'External Link',
    ]);
    expect(Object.isFrozen(RESOURCE_TYPES)).toBe(true);

    expect(ROLES).toEqual({ STUDENT: 'STUDENT', ADMIN: 'ADMIN' });
    expect(QUIZ_TYPES).toEqual({ SUBJECT: 'SUBJECT', TOPIC: 'TOPIC' });
  });

  it('generates unique lowercase 24-hex transitional IDs without Mongoose', () => {
    expect(allocateFromIdentityService).toBe(allocateTransitionalMongoId);

    const generated = new Set();
    for (let i = 0; i < 50; i += 1) {
      const id = allocateTransitionalMongoId();
      expect(id).toMatch(/^[0-9a-f]{24}$/);
      expect(isValidObjectId(id)).toBe(true);
      expect(assertObjectId(id, 'entityId')).toBe(id);
      expect(isValidUuid(id)).toBe(false);
      generated.add(id);
    }
    expect(generated.size).toBe(50);
  });

  it('validates 24-hex ObjectId strings with exact case and length strictness', () => {
    expect(isValidObjectId('000000000000000000000000')).toBe(true);
    expect(isValidObjectId('65f1a2b3c4d5e6f7a8b9c0d1')).toBe(true);
    expect(isValidObjectId('ffffffffffffffffffffffff')).toBe(true);

    // Reject uppercase hex, wrong lengths, non-hex characters, UUIDs, and non-strings
    expect(isValidObjectId('65F1A2B3C4D5E6F7A8B9C0D1')).toBe(false);
    expect(isValidObjectId('65f1a2b3c4d5e6f7a8b9c0d')).toBe(false);
    expect(isValidObjectId('65f1a2b3c4d5e6f7a8b9c0d12')).toBe(false);
    expect(isValidObjectId('abc123def456')).toBe(false);
    expect(isValidObjectId('65f1a2b3c4d5e6f7a8b9c0dz')).toBe(false);
    expect(isValidObjectId('550e8400-e29b-41d4-a716-446655440000')).toBe(false);
    expect(isValidObjectId('')).toBe(false);
    expect(isValidObjectId(null)).toBe(false);
    expect(isValidObjectId(undefined)).toBe(false);
    expect(isValidObjectId(123456)).toBe(false);

    expect(() => assertObjectId('65F1A2B3C4D5E6F7A8B9C0D1', 'subjectId')).toThrow(
      /Invalid subjectId: must be a valid ObjectId/
    );
  });
});
