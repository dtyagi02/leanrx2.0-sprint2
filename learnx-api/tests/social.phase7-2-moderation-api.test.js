import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { closePgPool, getPgPool } from '../src/config/postgres.js';
import { configureSocialModerator } from '../src/database/scripts/assignSocialModerator.js';
import { ENROLLMENT_STATUSES } from '../src/modules/enrollments/enrollment.constants.js';
import { ROLES } from '../src/modules/identity/identity.constants.js';
import { socialModerationRepository } from '../src/modules/social-moderation/socialModeration.repository.js';
import { createAuthenticatedAgent } from './helpers/authTestHelper.js';
import { clearPgUsers } from './helpers/pgIdentityTestHelper.js';

describe('Social Phase 7.2: Backend Moderation, Authorization & Visibility Enforcement', () => {
  let app;

  beforeAll(() => {
    app = createApp();
  });

  beforeEach(async () => {
    await getPgPool().query('TRUNCATE TABLE discussion_comments CASCADE');
    await getPgPool().query('TRUNCATE TABLE discussion_posts CASCADE');
    await getPgPool().query('TRUNCATE TABLE subjects CASCADE');
    await clearPgUsers();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await closePgPool();
  });

  async function assignModerator(username, options = {}) {
    return configureSocialModerator({
      username,
      useTestDatabase: true,
      ...options,
    });
  }

  async function createSubjectAndEnroll(adminAgent, enrollmentsSpec = [], suffix = 'M') {
    const sub = (
      await adminAgent.post('/api/subjects').send({
        name: `Moderation Subject ${suffix} ${Date.now()}`,
        description: 'Moderation privacy test course',
      })
    ).body;
    const pool = getPgPool();
    const subjectPgId = (
      await pool.query('SELECT id FROM subjects WHERE legacy_mongo_id = $1', [sub.id])
    ).rows[0].id;

    for (const { agent, user, status } of enrollmentsSpec) {
      expect((await agent.post('/api/enrollments').send({ subjectId: sub.id })).status).toBe(201);
      if (status && status !== ENROLLMENT_STATUSES.ENROLLED) {
        await pool.query(
          'UPDATE enrollments SET status = $1 WHERE student_id = $2::uuid AND subject_id = $3::uuid',
          [status, user.pgId, subjectPgId]
        );
      }
    }

    return { sub, subjectPgId };
  }

  describe('A. Moderator Setup Mechanism & Authorization Guard', () => {
    it('assigns single ADMIN moderator via controlled procedure and enforces live requireModerationCapability guards', async () => {
      const { agent: admin1Agent, user: admin1 } = await createAuthenticatedAgent(app, {
        username: 'mod_admin_1',
        role: ROLES.ADMIN,
      });
      const { agent: admin2Agent, user: admin2 } = await createAuthenticatedAgent(app, {
        username: 'mod_admin_2',
        role: ROLES.ADMIN,
      });
      const { agent: studentAgent, user: student } = await createAuthenticatedAgent(app, {
        username: 'mod_stu_1',
        role: ROLES.STUDENT,
      });

      // Controlled setup script rejects STUDENT and missing users
      await expect(assignModerator('mod_stu_1')).rejects.toThrow(/ADMIN/);
      await expect(assignModerator('no_such_admin')).rejects.toThrow(/does not exist/);

      // Plain ADMIN without can_moderate_social is rejected with 403
      expect((await admin1Agent.get('/api/admin/moderation/reports')).status).toBe(403);
      expect((await studentAgent.get('/api/admin/moderation/reports')).status).toBe(403);
      expect((await request(app).get('/api/admin/moderation/reports')).status).toBe(401);

      const mePlainAdmin = await admin1Agent.get('/api/auth/me');
      expect(mePlainAdmin.status).toBe(200);
      expect(mePlainAdmin.body.canModerateSocial).toBe(false);

      // Assign mod_admin_1 cleanly
      const assigned = await assignModerator('mod_admin_1');
      expect(assigned).toMatchObject({
        action: 'assigned',
        username: 'mod_admin_1',
        canModerateSocial: true,
      });

      // Live DB permission takes effect immediately on existing cookie (no re-login required)
      const meDesignated = await admin1Agent.get('/api/auth/me');
      expect(meDesignated.status).toBe(200);
      expect(meDesignated.body.canModerateSocial).toBe(true);
      expect((await admin1Agent.get('/api/admin/moderation/reports')).status).toBe(200);

      // Designated moderator STILL cannot access student-only /api/social/* routes
      expect((await admin1Agent.get('/api/social/posts')).status).toBe(403);
      expect(
        (
          await admin1Agent.post('/api/social/reports').send({
            targetType: 'POST',
            targetId: '11111111-1111-4111-8111-111111111111',
            reason: 'SPAM',
          })
        ).status
      ).toBe(403);

      // Cannot assign second moderator without explicit --transfer
      await expect(assignModerator('mod_admin_2')).rejects.toThrow(/already holds social moderation/);

      // Explicit transfer revokes admin1 and enables admin2 immediately using live DB state
      const transferred = await assignModerator('mod_admin_2', { transfer: true });
      expect(transferred).toMatchObject({
        action: 'transferred',
        username: 'mod_admin_2',
        previousModeratorUsername: 'mod_admin_1',
        canModerateSocial: true,
      });

      expect((await admin1Agent.get('/api/admin/moderation/reports')).status).toBe(403);
      expect((await admin2Agent.get('/api/admin/moderation/reports')).status).toBe(200);

      // Blocking moderator rejects access immediately
      await getPgPool().query('UPDATE users SET blocked = TRUE WHERE id = $1::uuid', [admin2.pgId]);
      expect((await admin2Agent.get('/api/admin/moderation/reports')).status).toBe(403);

      // Unblock and verify login exposes capability cleanly for ADMIN, never STUDENT
      await getPgPool().query('UPDATE users SET blocked = FALSE WHERE id = $1::uuid', [admin2.pgId]);
      const loginMod = await request(app)
        .post('/api/auth/login')
        .send({ username: 'mod_admin_2', password: 'Password123!' });
      expect(loginMod.status).toBe(200);
      expect(loginMod.body.canModerateSocial).toBe(true);

      const loginStudent = await request(app)
        .post('/api/auth/login')
        .send({ username: student.username, password: 'Password123!' });
      expect(loginStudent.status).toBe(200);
      expect(loginStudent.body.canModerateSocial).toBeUndefined();

      // Blocking student rejects /api/social/reports immediately
      await getPgPool().query('UPDATE users SET blocked = TRUE WHERE id = $1::uuid', [student.pgId]);
      expect(
        (
          await studentAgent.post('/api/social/reports').send({
            targetType: 'POST',
            targetId: '11111111-1111-4111-8111-111111111111',
            reason: 'SPAM',
          })
        ).status
      ).toBe(403);

      expect(admin1.username).toBe('mod_admin_1');
    });
  });

  describe('B. Student Report Submission, Validation, Privacy & Rate Limits', () => {
    it('enforces validation, self-report denial, duplicate open blocks, post-resolution reopen, privacy ordering, and rate limits', async () => {
      const { agent: modAgent } = await createAuthenticatedAgent(app, {
        username: 'rep2_mod',
        role: ROLES.ADMIN,
      });
      await assignModerator('rep2_mod');

      const { agent: aliceAgent, user: alice } = await createAuthenticatedAgent(app, {
        username: 'rep2_alice',
        role: ROLES.STUDENT,
      });
      const { agent: bobAgent, user: bob } = await createAuthenticatedAgent(app, {
        username: 'rep2_bob',
        role: ROLES.STUDENT,
      });
      const { agent: carolAgent } = await createAuthenticatedAgent(app, {
        username: 'rep2_carol',
        role: ROLES.STUDENT,
      });

      const { sub } = await createSubjectAndEnroll(modAgent, [
        { agent: aliceAgent, user: alice, status: ENROLLMENT_STATUSES.ENROLLED },
        { agent: bobAgent, user: bob, status: ENROLLMENT_STATUSES.COMPLETED },
      ]);

      const genPost = (
        await aliceAgent.post('/api/social/posts').send({
          scope: 'GENERAL',
          title: 'Reportable General Post',
          body: 'General body content',
        })
      ).body;

      const genComment = (
        await bobAgent.post(`/api/social/posts/${genPost.id}/comments`).send({
          body: 'Comment by Bob',
        })
      ).body;

      const subPost = (
        await aliceAgent.post('/api/social/posts').send({
          scope: 'SUBJECT',
          subjectId: sub.id,
          title: 'Subject Post',
          body: 'Private subject post body',
        })
      ).body;

      // Rejects invalid fields, forged reporter/status keys, invalid targetId/reason/details, nonexistent target, self-report
      expect((await request(app).post('/api/social/reports').send({})).status).toBe(401);
      expect(
        (
          await bobAgent.post('/api/social/reports').send({
            targetType: 'POST',
            targetId: genPost.id,
            reason: 'SPAM',
            reporterId: alice.id,
          })
        ).status
      ).toBe(400);
      expect(
        (
          await bobAgent.post('/api/social/reports').send({
            targetType: 'POST',
            targetId: genPost.id,
            reason: 'SPAM',
            status: 'RESOLVED_ACTION_TAKEN',
          })
        ).status
      ).toBe(400);
      expect(
        (
          await bobAgent.post('/api/social/reports').send({
            targetType: 'REPLY',
            targetId: genComment.id,
            reason: 'SPAM',
          })
        ).status
      ).toBe(400);
      expect(
        (
          await bobAgent.post('/api/social/reports').send({
            targetType: 'POST',
            targetId: genPost.id,
            reason: 'BAD_REASON',
          })
        ).status
      ).toBe(400);
      expect(
        (
          await bobAgent.post('/api/social/reports').send({
            targetType: 'POST',
            targetId: genPost.id,
            reason: 'OTHER',
            details: 'd'.repeat(1001),
          })
        ).status
      ).toBe(400);
      expect(
        (
          await bobAgent.post('/api/social/reports').send({
            targetType: 'POST',
            targetId: '11111111-1111-4111-8111-111111111111',
            reason: 'SPAM',
          })
        ).status
      ).toBe(404);
      expect(
        (
          await aliceAgent.post('/api/social/reports').send({
            targetType: 'POST',
            targetId: genPost.id,
            reason: 'SPAM',
          })
        ).status
      ).toBe(400);

      // Valid POST and COMMENT reports succeed (201) and leave content ACTIVE
      const r1 = await bobAgent.post('/api/social/reports').send({
        targetType: 'POST',
        targetId: genPost.id,
        reason: 'HARASSMENT',
        details: '  Abusive wording  ',
      });
      expect(r1.status).toBe(201);
      expect(r1.body).toMatchObject({
        targetType: 'POST',
        targetId: genPost.id,
        reason: 'HARASSMENT',
        status: 'PENDING',
      });
      expect(r1.body.reporterId).toBeUndefined();

      const rComment = await aliceAgent.post('/api/social/reports').send({
        targetType: 'COMMENT',
        targetId: genComment.id,
        reason: 'OFF_TOPIC',
      });
      expect(rComment.status).toBe(201);
      expect((await bobAgent.get(`/api/social/posts/${genPost.id}`)).status).toBe(200);

      // Duplicate open report -> 409
      expect(
        (
          await bobAgent.post('/api/social/reports').send({
            targetType: 'POST',
            targetId: genPost.id,
            reason: 'SPAM',
          })
        ).status
      ).toBe(409);

      // Dismissing report permits a fresh report by the same student
      expect(
        (
          await modAgent.patch(`/api/admin/moderation/reports/${r1.body.id}`).send({
            status: 'DISMISSED',
            resolutionNote: 'Reviewed and found acceptable',
          })
        ).status
      ).toBe(200);

      expect(
        (
          await bobAgent.post('/api/social/reports').send({
            targetType: 'POST',
            targetId: genPost.id,
            reason: 'MISINFORMATION',
          })
        ).status
      ).toBe(201);

      // Archived subject still allows enrolled student to report active subject post
      expect(
        (await modAgent.patch(`/api/admin/subjects/${sub.id}/archive`).send({ archived: true })).status
      ).toBe(200);
      expect(
        (
          await bobAgent.post('/api/social/reports').send({
            targetType: 'POST',
            targetId: subPost.id,
            reason: 'SPAM',
          })
        ).status
      ).toBe(201);

      // Hide subject post: enrolled Bob gets 404, unenrolled Carol STILL gets 403 (zero ID probing!)
      expect(
        (
          await modAgent.patch(`/api/admin/moderation/posts/${subPost.id}`).send({
            action: 'HIDE_CONTENT',
            reason: 'Hidden for review',
          })
        ).status
      ).toBe(200);

      expect(
        (
          await bobAgent.post('/api/social/reports').send({
            targetType: 'POST',
            targetId: subPost.id,
            reason: 'OTHER',
          })
        ).status
      ).toBe(404);
      expect(
        (
          await carolAgent.post('/api/social/reports').send({
            targetType: 'POST',
            targetId: subPost.id,
            reason: 'OTHER',
          })
        ).status
      ).toBe(403);

      // Rate limiting enforced cleanly (429) on tight socialWriteRateLimitMax
      const strictApp = createApp({ socialWriteRateLimitMax: 2 });
      const rlAgent = request.agent(strictApp);
      await rlAgent.post('/api/auth/login').send({
        username: 'rep2_carol',
        password: 'Password123!',
      });
      await rlAgent.post('/api/social/reports').send({
        targetType: 'POST',
        targetId: genPost.id,
        reason: 'SPAM',
      });
      await rlAgent.post('/api/social/reports').send({
        targetType: 'COMMENT',
        targetId: genComment.id,
        reason: 'SPAM',
      });
      const rlThird = await rlAgent.post('/api/social/reports').send({
        targetType: 'POST',
        targetId: genPost.id,
        reason: 'OTHER',
      });
      expect(rlThird.status).toBe(429);
    });
  });

  describe('C & D. Moderation Queue, Report Lifecycle, Content Actions, Audit Rollbacks & Concurrency', () => {
    it('supports filtered paginated queue, details, valid/invalid transitions, concurrent review/content safety, and atomic audit rollback', async () => {
      const { agent: modAgent } = await createAuthenticatedAgent(app, {
        username: 'q_mod',
        role: ROLES.ADMIN,
      });
      await assignModerator('q_mod');

      const { agent: aliceAgent, user: alice } = await createAuthenticatedAgent(app, {
        username: 'q_alice',
        role: ROLES.STUDENT,
      });
      const { agent: bobAgent } = await createAuthenticatedAgent(app, {
        username: 'q_bob',
        role: ROLES.STUDENT,
      });

      const post1 = (
        await aliceAgent.post('/api/social/posts').send({
          scope: 'GENERAL',
          title: 'Post One',
          body: 'Post one body',
        })
      ).body;
      const post2 = (
        await aliceAgent.post('/api/social/posts').send({
          scope: 'GENERAL',
          title: 'Post Two',
          body: 'Post two body',
        })
      ).body;
      const comment1 = (
        await aliceAgent.post(`/api/social/posts/${post1.id}/comments`).send({
          body: 'Parent comment to moderate',
        })
      ).body;
      const reply1 = (
        await bobAgent.post(`/api/social/comments/${comment1.id}/replies`).send({
          body: 'Child reply under moderated parent',
        })
      ).body;

      const rep1 = (
        await bobAgent.post('/api/social/reports').send({
          targetType: 'POST',
          targetId: post1.id,
          reason: 'SPAM',
          details: 'Spam detail 1',
        })
      ).body;
      const rep2 = (
        await bobAgent.post('/api/social/reports').send({
          targetType: 'COMMENT',
          targetId: comment1.id,
          reason: 'HARASSMENT',
          details: 'Comment detail 2',
        })
      ).body;
      const rep3 = (
        await bobAgent.post('/api/social/reports').send({
          targetType: 'POST',
          targetId: post2.id,
          reason: 'OFF_TOPIC',
        })
      ).body;

      // Paginated queue (limit=2) + filters + countsByStatus
      const page1 = await modAgent.get('/api/admin/moderation/reports?limit=2');
      expect(page1.status).toBe(200);
      expect(page1.body.items).toHaveLength(2);
      expect(page1.body.hasNextPage).toBe(true);
      expect(page1.body.countsByStatus.PENDING).toBe(3);

      const page2 = await modAgent.get(
        `/api/admin/moderation/reports?limit=2&cursor=${encodeURIComponent(page1.body.nextCursor)}`
      );
      expect(page2.status).toBe(200);
      expect(page2.body.items).toHaveLength(1);
      expect(page2.body.hasNextPage).toBe(false);

      const commentFiltered = await modAgent.get('/api/admin/moderation/reports?targetType=COMMENT');
      expect(commentFiltered.status).toBe(200);
      expect(commentFiltered.body.items).toHaveLength(1);
      expect(commentFiltered.body.items[0].id).toBe(rep2.id);

      const pendingFiltered = await modAgent.get('/api/admin/moderation/reports?status=PENDING&reason=SPAM');
      expect(pendingFiltered.status).toBe(200);
      expect(pendingFiltered.body.items).toHaveLength(1);
      expect(pendingFiltered.body.items[0].id).toBe(rep1.id);

      // Date range filter validation & execution
      expect(
        (await modAgent.get('/api/admin/moderation/reports?from=2026-12-31&to=2026-01-01')).status
      ).toBe(400);
      const todayIso = new Date().toISOString().slice(0, 10);
      const dateFiltered = await modAgent.get(
        `/api/admin/moderation/reports?from=${todayIso}&to=${todayIso}`
      );
      expect(dateFiltered.status).toBe(200);
      expect(dateFiltered.body.items).toHaveLength(3);

      // Report details omit sensitive user secrets and include target info
      const detail = await modAgent.get(`/api/admin/moderation/reports/${rep2.id}`);
      expect(detail.status).toBe(200);
      expect(detail.body.target).toMatchObject({
        id: comment1.id,
        type: 'COMMENT',
        body: 'Parent comment to moderate',
        parentPostId: post1.id,
      });
      expect(detail.body.reporter.passwordHash).toBeUndefined();

      // Invalid status transition payloads rejected
      expect(
        (
          await modAgent.patch(`/api/admin/moderation/reports/${rep1.id}`).send({
            status: 'DISMISSED',
            resolutionNote: '   ',
          })
        ).status
      ).toBe(400);
      expect(
        (
          await modAgent.patch(`/api/admin/moderation/reports/${rep1.id}`).send({
            status: 'DISMISSED',
            contentAction: 'HIDE_CONTENT',
            resolutionNote: 'Not allowed',
          })
        ).status
      ).toBe(400);
      expect(
        (
          await modAgent.patch(`/api/admin/moderation/reports/${rep1.id}`).send({
            status: 'RESOLVED_ACTION_TAKEN',
            contentAction: 'NONE',
            resolutionNote: 'Action missing',
          })
        ).status
      ).toBe(400);

      // Audit insert failure rolls back report update cleanly
      vi.spyOn(socialModerationRepository, 'insertAuditLog').mockRejectedValueOnce(
        new Error('Simulated report audit failure')
      );
      const rbReportRes = await modAgent.patch(`/api/admin/moderation/reports/${rep1.id}`).send({
        status: 'UNDER_REVIEW',
      });
      expect(rbReportRes.status).toBe(500);
      expect((await modAgent.get(`/api/admin/moderation/reports/${rep1.id}`)).body.status).toBe('PENDING');

      // Concurrent report transitions: exactly one UNDER_REVIEW succeeds (200), second returns 409
      const [cRev1, cRev2] = await Promise.all([
        modAgent.patch(`/api/admin/moderation/reports/${rep1.id}`).send({
          status: 'UNDER_REVIEW',
          expectedReportStatus: 'PENDING',
        }),
        modAgent.patch(`/api/admin/moderation/reports/${rep1.id}`).send({
          status: 'UNDER_REVIEW',
          expectedReportStatus: 'PENDING',
        }),
      ]);
      expect([cRev1.status, cRev2.status].sort()).toEqual([200, 409]);

      // Resolve rep1 with HIDE_CONTENT -> post1 hidden + 1 audit row created
      const resAction = await modAgent.patch(`/api/admin/moderation/reports/${rep1.id}`).send({
        status: 'RESOLVED_ACTION_TAKEN',
        contentAction: 'HIDE_CONTENT',
        resolutionNote: 'Hidden via report review',
        expectedReportStatus: 'UNDER_REVIEW',
        expectedModerationStatus: 'ACTIVE',
      });
      expect(resAction.status).toBe(200);
      expect(resAction.body.targetModerationStatus).toBe('HIDDEN');

      // Re-opening or modifying closed report is rejected with 409
      expect(
        (
          await modAgent.patch(`/api/admin/moderation/reports/${rep1.id}`).send({
            status: 'DISMISSED',
            resolutionNote: 'Too late',
          })
        ).status
      ).toBe(409);

      // Concurrent content moderation on post1 (RESTORE vs REMOVE) serializes cleanly without silent overwrite
      const [cModA, cModB] = await Promise.all([
        modAgent.patch(`/api/admin/moderation/posts/${post1.id}`).send({
          action: 'RESTORE_CONTENT',
          reason: 'Restore race test',
          expectedModerationStatus: 'HIDDEN',
        }),
        modAgent.patch(`/api/admin/moderation/posts/${post1.id}`).send({
          action: 'REMOVE_CONTENT',
          reason: 'Remove race test',
          expectedModerationStatus: 'HIDDEN',
        }),
      ]);
      expect([cModA.status, cModB.status].sort()).toEqual([200, 409]);

      // Direct content moderation (HIDE -> RESTORE -> REMOVE) on post2 DOES NOT auto-resolve rep3
      expect(
        (
          await modAgent.patch(`/api/admin/moderation/posts/${post2.id}`).send({
            action: 'HIDE_CONTENT',
            reason: 'Direct hide',
          })
        ).status
      ).toBe(200);
      expect((await modAgent.get(`/api/admin/moderation/reports/${rep3.id}`)).body.status).toBe('PENDING');

      expect(
        (
          await modAgent.patch(`/api/admin/moderation/posts/${post2.id}`).send({
            action: 'RESTORE_CONTENT',
            reason: 'False positive',
          })
        ).status
      ).toBe(200);

      // Simulated audit insert failure rolls back direct post moderation cleanly
      vi.spyOn(socialModerationRepository, 'insertAuditLog').mockRejectedValueOnce(
        new Error('Simulated content audit failure')
      );
      expect(
        (
          await modAgent.patch(`/api/admin/moderation/posts/${post2.id}`).send({
            action: 'REMOVE_CONTENT',
            reason: 'Should roll back',
          })
        ).status
      ).toBe(500);
      expect((await bobAgent.get(`/api/social/posts/${post2.id}`)).status).toBe(200);

      // Now remove post2 permanently -> restore rejected 409, rep3 STILL PENDING
      expect(
        (
          await modAgent.patch(`/api/admin/moderation/posts/${post2.id}`).send({
            action: 'REMOVE_CONTENT',
            reason: 'Confirmed removal',
          })
        ).status
      ).toBe(200);
      expect(
        (
          await modAgent.patch(`/api/admin/moderation/posts/${post2.id}`).send({
            action: 'RESTORE_CONTENT',
            reason: 'Cannot restore terminal removal',
          })
        ).status
      ).toBe(409);
      expect((await modAgent.get(`/api/admin/moderation/reports/${rep3.id}`)).body.status).toBe('PENDING');

      // Comment moderation: HIDE -> RESTORE -> REMOVE (cascades REMOVED to child reply1 via DB trigger)
      expect(
        (
          await modAgent.patch(`/api/admin/moderation/comments/${comment1.id}`).send({
            action: 'HIDE_CONTENT',
            reason: 'Hide comment test',
          })
        ).status
      ).toBe(200);
      expect(
        (
          await modAgent.patch(`/api/admin/moderation/comments/${comment1.id}`).send({
            action: 'RESTORE_CONTENT',
            reason: 'Restore comment test',
          })
        ).status
      ).toBe(200);
      expect(
        (
          await modAgent.patch(`/api/admin/moderation/comments/${comment1.id}`).send({
            action: 'REMOVE_CONTENT',
            reason: 'Permanent thread removal',
          })
        ).status
      ).toBe(200);

      const commentRows = await getPgPool().query(
        'SELECT id, moderation_status, body, deleted_at FROM discussion_comments WHERE id = ANY($1::uuid[])',
        [[comment1.id, reply1.id]]
      );
      expect(commentRows.rows).toHaveLength(2);
      for (const row of commentRows.rows) {
        expect(row.moderation_status).toBe('REMOVED');
        expect(row.deleted_at).toBeNull();
        expect(row.body).not.toMatch(/\[deleted\]|\[removed\]/i);
      }

      // Audit logs endpoint reflects exact atomic records with chronological cursor pagination
      const auditPage1 = await modAgent.get('/api/admin/moderation/audit-logs?limit=2');
      expect(auditPage1.status).toBe(200);
      expect(auditPage1.body.items).toHaveLength(2);
      expect(auditPage1.body.hasNextPage).toBe(true);
      expect(auditPage1.body.items[0].moderatorUsernameSnapshot).toBe('q_mod');

      const auditPage2 = await modAgent.get(
        `/api/admin/moderation/audit-logs?limit=2&cursor=${encodeURIComponent(auditPage1.body.nextCursor)}`
      );
      expect(auditPage2.status).toBe(200);
      expect(auditPage2.body.items).toHaveLength(2);
      const page1Ids = new Set(auditPage1.body.items.map((i) => i.id));
      for (const item of auditPage2.body.items) {
        expect(page1Ids.has(item.id)).toBe(false);
      }

      // Moderation write rate limiter returns 429 cleanly
      const strictModApp = createApp({ moderationWriteRateLimitMax: 1 });
      const strictModAgent = request.agent(strictModApp);
      await strictModAgent.post('/api/auth/login').send({
        username: 'q_mod',
        password: 'Password123!',
      });
      await strictModAgent.patch(`/api/admin/moderation/reports/${rep3.id}`).send({
        status: 'UNDER_REVIEW',
      });
      const modRateLimited = await strictModAgent.patch(`/api/admin/moderation/reports/${rep3.id}`).send({
        status: 'DISMISSED',
        resolutionNote: 'Rate limit test',
      });
      expect(modRateLimited.status).toBe(429);
      expect(alice.pgId).toBeTruthy();
    });
  });

  describe('E. Cross-Endpoint Visibility Enforcement & GraphQL Isolation', () => {
    it('prevents hidden and removed posts and comments from leaking via feeds, search, pagination, profiles, likes, comments, or GraphQL', async () => {
      const { agent: modAgent } = await createAuthenticatedAgent(app, {
        username: 'vis_mod',
        role: ROLES.ADMIN,
      });
      await assignModerator('vis_mod');

      const { agent: aliceAgent, user: alice } = await createAuthenticatedAgent(app, {
        username: 'vis_alice',
        role: ROLES.STUDENT,
      });
      const { agent: bobAgent, user: bob } = await createAuthenticatedAgent(app, {
        username: 'vis_bob',
        role: ROLES.STUDENT,
      });
      const { agent: carolAgent } = await createAuthenticatedAgent(app, {
        username: 'vis_carol',
        role: ROLES.STUDENT,
      });

      // Bob follows Alice
      expect((await bobAgent.post(`/api/social/follows/${alice.id}`)).status).toBe(200);

      const { sub } = await createSubjectAndEnroll(modAgent, [
        { agent: aliceAgent, user: alice, status: ENROLLMENT_STATUSES.ENROLLED },
        { agent: bobAgent, user: bob, status: ENROLLMENT_STATUSES.ENROLLED },
      ]);

      // Create 3 posts: pVisibleGen, pHiddenGen, pRemovedSubj
      const pVisibleGen = (
        await aliceAgent.post('/api/social/posts').send({
          scope: 'GENERAL',
          title: 'Visible KeywordAlpha Post',
          body: 'Visible comment host',
        })
      ).body;
      const pHiddenGen = (
        await aliceAgent.post('/api/social/posts').send({
          scope: 'GENERAL',
          title: 'Hidden KeywordAlpha Post',
          body: 'Should vanish everywhere',
        })
      ).body;
      const pRemovedSubj = (
        await aliceAgent.post('/api/social/posts').send({
          scope: 'SUBJECT',
          subjectId: sub.id,
          title: 'Removed Subject KeywordAlpha Post',
          body: 'Subject content to remove',
        })
      ).body;

      // Likes & comments before moderation
      expect((await bobAgent.put(`/api/social/posts/${pHiddenGen.id}/like`)).status).toBe(200);
      expect((await bobAgent.put(`/api/social/posts/${pRemovedSubj.id}/like`)).status).toBe(200);

      const cActive = (
        await aliceAgent.post(`/api/social/posts/${pVisibleGen.id}/comments`).send({
          body: 'Visible parent comment',
        })
      ).body;
      const cHiddenParent = (
        await aliceAgent.post(`/api/social/posts/${pVisibleGen.id}/comments`).send({
          body: 'Hidden parent comment',
        })
      ).body;
      const rUnderHidden = (
        await bobAgent.post(`/api/social/comments/${cHiddenParent.id}/replies`).send({
          body: 'Reply under hidden parent must not leak',
        })
      ).body;
      const cRemovedParent = (
        await aliceAgent.post(`/api/social/posts/${pVisibleGen.id}/comments`).send({
          body: 'Removed parent comment',
        })
      ).body;
      const rUnderRemoved = (
        await bobAgent.post(`/api/social/comments/${cRemovedParent.id}/replies`).send({
          body: 'Reply under removed parent must not leak',
        })
      ).body;
      const rUnderActive = (
        await bobAgent.post(`/api/social/comments/${cActive.id}/replies`).send({
          body: 'Hidden single reply under active parent',
        })
      ).body;

      // Moderate pHiddenGen (HIDE), pRemovedSubj (REMOVE), cHiddenParent (HIDE), cRemovedParent (REMOVE), rUnderActive (HIDE)
      expect(
        (
          await modAgent.patch(`/api/admin/moderation/posts/${pHiddenGen.id}`).send({
            action: 'HIDE_CONTENT',
            reason: 'Moderation hide',
          })
        ).status
      ).toBe(200);
      expect(
        (
          await modAgent.patch(`/api/admin/moderation/posts/${pRemovedSubj.id}`).send({
            action: 'REMOVE_CONTENT',
            reason: 'Moderation remove',
          })
        ).status
      ).toBe(200);
      expect(
        (
          await modAgent.patch(`/api/admin/moderation/comments/${cHiddenParent.id}`).send({
            action: 'HIDE_CONTENT',
            reason: 'Hide parent thread',
          })
        ).status
      ).toBe(200);
      expect(
        (
          await modAgent.patch(`/api/admin/moderation/comments/${cRemovedParent.id}`).send({
            action: 'REMOVE_CONTENT',
            reason: 'Remove parent thread',
          })
        ).status
      ).toBe(200);
      expect(
        (
          await modAgent.patch(`/api/admin/moderation/comments/${rUnderActive.id}`).send({
            action: 'HIDE_CONTENT',
            reason: 'Hide single reply',
          })
        ).status
      ).toBe(200);

      // 1. All feed modes & search exclude hidden/removed posts cleanly (before LIMIT + 1)
      const genFeed = await bobAgent.get('/api/social/posts?feed=general&limit=1');
      expect(genFeed.status).toBe(200);
      expect(genFeed.body.items.map((p) => p.id)).toEqual([pVisibleGen.id]);
      expect(genFeed.body.hasNextPage).toBe(false);
      expect(genFeed.body.nextCursor).toBeNull();
      expect(genFeed.body.items[0].moderationStatus).toBeUndefined();

      const followingFeed = await bobAgent.get('/api/social/posts?feed=following&q=KeywordAlpha');
      expect(followingFeed.status).toBe(200);
      expect(followingFeed.body.items.map((p) => p.id)).toEqual([pVisibleGen.id]);

      const subjectFeed = await bobAgent.get(`/api/social/posts?feed=subject&subjectId=${sub.id}`);
      expect(subjectFeed.status).toBe(200);
      expect(subjectFeed.body.items).toEqual([]);

      const authorFeed = await bobAgent.get(`/api/social/posts?feed=author&authorId=${alice.id}`);
      expect(authorFeed.status).toBe(200);
      expect(authorFeed.body.items.map((p) => p.id)).toEqual([pVisibleGen.id]);

      // 2. Direct post access, likes, and comments reject hidden/removed posts & enforce enrollment first
      expect((await aliceAgent.get(`/api/social/posts/${pHiddenGen.id}`)).status).toBe(404);
      expect((await aliceAgent.get(`/api/social/posts/${pRemovedSubj.id}`)).status).toBe(404);
      expect((await carolAgent.get(`/api/social/posts/${pRemovedSubj.id}`)).status).toBe(403);

      expect((await bobAgent.put(`/api/social/posts/${pHiddenGen.id}/like`)).status).toBe(404);
      expect((await bobAgent.delete(`/api/social/posts/${pHiddenGen.id}/like`)).status).toBe(404);
      expect((await carolAgent.delete(`/api/social/posts/${pRemovedSubj.id}/like`)).status).toBe(403);
      expect((await bobAgent.delete(`/api/social/posts/${pRemovedSubj.id}/like`)).status).toBe(404);
      expect((await bobAgent.get(`/api/social/posts/${pHiddenGen.id}/comments`)).status).toBe(404);
      expect(
        (
          await bobAgent.post(`/api/social/posts/${pHiddenGen.id}/comments`).send({ body: 'Blocked' })
        ).status
      ).toBe(404);

      // 3. Profile postsCount (own & peer) and post search exclude hidden and removed posts
      expect((await aliceAgent.get('/api/social/profiles/me')).body.postsCount).toBe(1);
      expect((await bobAgent.get(`/api/social/profiles/${alice.id}`)).body.postsCount).toBe(1);
      const postSearchRes = await bobAgent.get('/api/social/posts?feed=general&q=KeywordAlpha');
      expect(postSearchRes.status).toBe(200);
      expect(postSearchRes.body.items.map((p) => p.id)).toEqual([pVisibleGen.id]);

      // 4. Visible post comments exclude hidden/removed parents AND replies under hidden/removed parents + hidden single reply
      const postDetail = await bobAgent.get(`/api/social/posts/${pVisibleGen.id}`);
      expect(postDetail.status).toBe(200);
      expect(postDetail.body.commentsCount).toBe(1);

      const commentsList = await bobAgent.get(`/api/social/posts/${pVisibleGen.id}/comments`);
      expect(commentsList.status).toBe(200);
      expect(commentsList.body.items).toHaveLength(1);
      expect(commentsList.body.items[0].id).toBe(cActive.id);
      expect(commentsList.body.items[0].replies).toEqual([]);

      // Direct operations on hidden/removed comments or replies under hidden/removed parents fail 404
      expect(
        (
          await bobAgent.post(`/api/social/comments/${cHiddenParent.id}/replies`).send({ body: 'x' })
        ).status
      ).toBe(404);
      expect(
        (await bobAgent.patch(`/api/social/comments/${rUnderHidden.id}`).send({ body: 'edit' }))
          .status
      ).toBe(404);
      expect((await bobAgent.delete(`/api/social/comments/${rUnderRemoved.id}`)).status).toBe(404);

      // 5. Restoring hidden post and hidden parent comment restores visibility & counts cleanly
      expect(
        (
          await modAgent.patch(`/api/admin/moderation/posts/${pHiddenGen.id}`).send({
            action: 'RESTORE_CONTENT',
            reason: 'Restored',
          })
        ).status
      ).toBe(200);
      expect(
        (
          await modAgent.patch(`/api/admin/moderation/comments/${cHiddenParent.id}`).send({
            action: 'RESTORE_CONTENT',
            reason: 'Restored',
          })
        ).status
      ).toBe(200);

      expect((await bobAgent.get('/api/social/posts?feed=general')).body.items).toHaveLength(2);
      expect((await bobAgent.get(`/api/social/profiles/${alice.id}`)).body.postsCount).toBe(2);
      const refreshedDetail = await bobAgent.get(`/api/social/posts/${pVisibleGen.id}`);
      expect(refreshedDetail.body.commentsCount).toBe(3);

      // 6. GraphQL studentWorkspace stays strictly LMS-scoped and never exposes social/moderation data
      const gqlRes = await bobAgent.post('/api/graphql').send({
        query: '{ studentWorkspace { subjects { id name } enrollments { subjectId status } } }',
      });
      expect(gqlRes.status).toBe(200);
      expect(gqlRes.body.data.studentWorkspace.enrollments).toHaveLength(1);

      const gqlProbe = await bobAgent.post('/api/graphql').send({
        query: '{ studentWorkspace { canModerateSocial } }',
      });
      expect(gqlProbe.status).toBe(400);
      expect(gqlProbe.body.errors[0].extensions.code).toBe('GRAPHQL_VALIDATION_FAILED');
    });
  });
});
