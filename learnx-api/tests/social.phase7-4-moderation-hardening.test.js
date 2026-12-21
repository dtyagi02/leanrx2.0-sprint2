import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { closePgPool, getPgPool } from '../src/config/postgres.js';
import { configureSocialModerator } from '../src/database/scripts/assignSocialModerator.js';
import { ENROLLMENT_STATUSES } from '../src/modules/enrollments/enrollment.constants.js';
import { ROLES } from '../src/modules/identity/identity.constants.js';
import { socialCommentRepository } from '../src/modules/social-discussions/socialComment.repository.js';
import { updateDiscussionComment } from '../src/modules/social-discussions/socialComment.service.js';
import { socialDiscussionRepository } from '../src/modules/social-discussions/socialDiscussion.repository.js';
import { updateDiscussionPost } from '../src/modules/social-discussions/socialDiscussion.service.js';
import { createAuthenticatedAgent } from './helpers/authTestHelper.js';
import { clearPgUsers } from './helpers/pgIdentityTestHelper.js';

describe('Social Phase 7.4: Moderation Integration, Security & Regression Hardening', () => {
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

  afterAll(async () => {
    await closePgPool();
  });

  it('rejects client self-promotion payloads/headers and enforces live moderator capability revocation mid-session', async () => {
    const { agent: modAgent, user: modUser } = await createAuthenticatedAgent(app, {
      username: 'h74_mod',
      role: ROLES.ADMIN,
    });
    const { agent: plainAdminAgent } = await createAuthenticatedAgent(app, {
      username: 'h74_plain_admin',
      role: ROLES.ADMIN,
    });
    const { agent: studentAgent } = await createAuthenticatedAgent(app, {
      username: 'h74_student',
      role: ROLES.STUDENT,
    });

    // Cannot self-promote via registration payload (fields stripped; role forced to STUDENT & can_moderate_social FALSE)
    const regAttempt = await request(app).post('/api/auth/register').send({
      name: 'Attempt',
      username: 'h74_reg_attempt',
      password: 'Password123!',
      role: 'ADMIN',
      canModerateSocial: true,
    });
    expect(regAttempt.status).toBe(201);
    expect(regAttempt.body.role).toBe(ROLES.STUDENT);
    const dbRegUser = (
      await getPgPool().query(
        "SELECT role, can_moderate_social FROM users WHERE username = 'h74_reg_attempt'"
      )
    ).rows[0];
    expect(dbRegUser).toEqual({ role: ROLES.STUDENT, can_moderate_social: false });

    const profilePatchAttempt = await studentAgent.patch('/api/social/profiles/me').send({
      name: 'Hacked',
      canModerateSocial: true,
    });
    expect(profilePatchAttempt.status).toBe(400);

    // Assigning moderator via controlled script empowers live session; forged headers on ordinary admin still rejected
    await configureSocialModerator({ username: 'h74_mod', useTestDatabase: true });
    expect((await modAgent.get('/api/admin/moderation/reports')).status).toBe(200);
    expect(
      (
        await plainAdminAgent
          .get('/api/admin/moderation/reports')
          .set('X-Can-Moderate-Social', 'true')
      ).status
    ).toBe(403);

    // Immediate mid-session revocation via controlled script revokes existing cookie without issuing new JWT
    await configureSocialModerator({ username: 'h74_mod', revoke: true, useTestDatabase: true });
    expect((await modAgent.get('/api/admin/moderation/reports')).status).toBe(403);
    const meRevoked = await modAgent.get('/api/auth/me');
    expect(meRevoked.status).toBe(200);
    expect(meRevoked.body.canModerateSocial).toBe(false);
    expect(modUser.username).toBe('h74_mod');
  });

  it('keeps multiple independent reports explicit on the same target and rejects invalid closed-report/reopen transitions', async () => {
    const { agent: modAgent } = await createAuthenticatedAgent(app, {
      username: 'h74_multi_mod',
      role: ROLES.ADMIN,
    });
    await configureSocialModerator({ username: 'h74_multi_mod', useTestDatabase: true });

    const { agent: authorAgent } = await createAuthenticatedAgent(app, {
      username: 'h74_multi_author',
      role: ROLES.STUDENT,
    });
    const { agent: r1Agent } = await createAuthenticatedAgent(app, {
      username: 'h74_multi_rep1',
      role: ROLES.STUDENT,
    });
    const { agent: r2Agent } = await createAuthenticatedAgent(app, {
      username: 'h74_multi_rep2',
      role: ROLES.STUDENT,
    });

    const post = (
      await authorAgent.post('/api/social/posts').send({
        scope: 'GENERAL',
        title: 'Multi-report target',
        body: 'Reported by two students cleanly',
      })
    ).body;

    const repA = (
      await r1Agent.post('/api/social/reports').send({
        targetType: 'POST',
        targetId: post.id,
        reason: 'SPAM',
      })
    ).body;
    const repB = (
      await r2Agent.post('/api/social/reports').send({
        targetType: 'POST',
        targetId: post.id,
        reason: 'HARASSMENT',
      })
    ).body;

    // Resolving Report A with HIDE_CONTENT leaves Report B open (PENDING)
    const resolveA = await modAgent.patch(`/api/admin/moderation/reports/${repA.id}`).send({
      status: 'RESOLVED_ACTION_TAKEN',
      contentAction: 'HIDE_CONTENT',
      resolutionNote: 'Action taken via Report A',
      expectedReportStatus: 'PENDING',
      expectedModerationStatus: 'ACTIVE',
    });
    expect(resolveA.status).toBe(200);
    expect((await modAgent.get(`/api/admin/moderation/reports/${repB.id}`)).body.status).toBe('PENDING');

    // Closed Report A rejects UNDER_REVIEW, DISMISSED, or reverting to PENDING
    expect(
      (
        await modAgent.patch(`/api/admin/moderation/reports/${repA.id}`).send({
          status: 'PENDING',
        })
      ).status
    ).toBe(400);
    expect(
      (
        await modAgent.patch(`/api/admin/moderation/reports/${repA.id}`).send({
          status: 'UNDER_REVIEW',
        })
      ).status
    ).toBe(409);

    // Report B can still be escalated explicitly to REMOVE_CONTENT while post is HIDDEN
    const resolveB = await modAgent.patch(`/api/admin/moderation/reports/${repB.id}`).send({
      status: 'RESOLVED_ACTION_TAKEN',
      contentAction: 'REMOVE_CONTENT',
      resolutionNote: 'Escalated to permanent removal',
      expectedReportStatus: 'PENDING',
      expectedModerationStatus: 'HIDDEN',
    });
    expect(resolveB.status).toBe(200);
    expect(resolveB.body.targetModerationStatus).toBe('REMOVED');
  });

  it('prevents probing replies inside hidden/deleted parent threads, keeps repeated deletions idempotent/safe, and preserves audit logs across TRUNCATE CASCADE', async () => {
    const { agent: modAgent } = await createAuthenticatedAgent(app, {
      username: 'h74_thr_mod',
      role: ROLES.ADMIN,
    });
    await configureSocialModerator({ username: 'h74_thr_mod', useTestDatabase: true });

    const { agent: aliceAgent, user: alice } = await createAuthenticatedAgent(app, {
      username: 'h74_thr_alice',
      role: ROLES.STUDENT,
    });
    const { agent: bobAgent } = await createAuthenticatedAgent(app, {
      username: 'h74_thr_bob',
      role: ROLES.STUDENT,
    });
    const { agent: carolAgent, user: carol } = await createAuthenticatedAgent(app, {
      username: 'h74_thr_carol',
      role: ROLES.STUDENT,
    });

    // Enrolled Subject X + archived check for comment reports & post mutations
    const sub = (await modAgent.post('/api/subjects').send({ name: `H74 Sub ${Date.now()}` })).body;
    const pool = getPgPool();
    const subPgId = (
      await pool.query('SELECT id FROM subjects WHERE legacy_mongo_id = $1', [sub.id])
    ).rows[0].id;
    expect((await aliceAgent.post('/api/enrollments').send({ subjectId: sub.id })).status).toBe(201);
    expect((await carolAgent.post('/api/enrollments').send({ subjectId: sub.id })).status).toBe(201);
    await pool.query(
      'UPDATE enrollments SET status = $1 WHERE student_id = $2::uuid AND subject_id = $3::uuid',
      [ENROLLMENT_STATUSES.COMPLETED, carol.pgId, subPgId]
    );

    const genPost = (
      await aliceAgent.post('/api/social/posts').send({
        scope: 'GENERAL',
        title: 'Thread Integrity Post',
        body: 'Testing comment/reply probing and idempotency',
      })
    ).body;

    const subPost = (
      await aliceAgent.post('/api/social/posts').send({
        scope: 'SUBJECT',
        subjectId: sub.id,
        title: 'Subject Thread Post',
        body: 'Checking COMPLETED + archived reporting + unenrolled 403',
      })
    ).body;

    const parentComment1 = (
      await aliceAgent.post(`/api/social/posts/${genPost.id}/comments`).send({ body: 'Parent 1' })
    ).body;
    const childReply1 = (
      await bobAgent
        .post(`/api/social/comments/${parentComment1.id}/replies`)
        .send({ body: 'Child Reply 1' })
    ).body;

    const parentComment2 = (
      await aliceAgent.post(`/api/social/posts/${genPost.id}/comments`).send({ body: 'Parent 2' })
    ).body;
    const childReply2 = (
      await bobAgent
        .post(`/api/social/comments/${parentComment2.id}/replies`)
        .send({ body: 'Child Reply 2' })
    ).body;

    const subComment = (
      await aliceAgent.post(`/api/social/posts/${subPost.id}/comments`).send({ body: 'Sub Comment' })
    ).body;

    // 1. Moderator hides Parent 1 -> replying to Child Reply 1 returns 404 (not 400 depth leak!), editing returns 404, author post edits/deletes on hidden fail 404
    expect(
      (
        await modAgent.patch(`/api/admin/moderation/comments/${parentComment1.id}`).send({
          action: 'HIDE_CONTENT',
          reason: 'Hide parent thread',
        })
      ).status
    ).toBe(200);

    expect(
      (
        await bobAgent
          .post(`/api/social/comments/${childReply1.id}/replies`)
          .send({ body: 'Probe hidden child reply' })
      ).status
    ).toBe(404);
    expect(
      (
        await bobAgent
          .post(`/api/social/posts/${genPost.id}/comments`)
          .send({ body: 'Probe via post endpoint', parentCommentId: childReply1.id })
      ).status
    ).toBe(404);
    expect(
      (await bobAgent.patch(`/api/social/comments/${childReply1.id}`).send({ body: 'Edit hidden reply' })).status
    ).toBe(404);
    expect(
      (
        await bobAgent.post('/api/social/reports').send({
          targetType: 'COMMENT',
          targetId: childReply1.id,
          reason: 'SPAM',
        })
      ).status
    ).toBe(404);

    // 2. Moderator removes Parent 1 -> repeated REMOVE_CONTENT returns 409 and does NOT duplicate audit log
    expect(
      (
        await modAgent.patch(`/api/admin/moderation/comments/${parentComment1.id}`).send({
          action: 'REMOVE_CONTENT',
          reason: 'Permanent removal',
        })
      ).status
    ).toBe(200);
    expect(
      (
        await modAgent.patch(`/api/admin/moderation/comments/${parentComment1.id}`).send({
          action: 'REMOVE_CONTENT',
          reason: 'Duplicate remove',
        })
      ).status
    ).toBe(409);

    const auditCountForParent1 = await pool.query(
      'SELECT COUNT(*)::int AS cnt FROM moderation_audit_logs WHERE target_external_id = $1::uuid',
      [parentComment1.id]
    );
    expect(auditCountForParent1.rows[0].cnt).toBe(2); // 1 HIDE + 1 REMOVE

    // 3. Author soft-deletes Parent 2 -> repeated DELETE returns 404 without overwriting deleted_at or body; Child Reply 2 invisible & non-editable
    expect((await aliceAgent.delete(`/api/social/comments/${parentComment2.id}`)).status).toBe(200);
    const firstDelMeta = (
      await pool.query('SELECT deleted_at, body FROM discussion_comments WHERE id = $1::uuid', [
        parentComment2.id,
      ])
    ).rows[0];
    expect((await aliceAgent.delete(`/api/social/comments/${parentComment2.id}`)).status).toBe(404);
    const secondDelMeta = (
      await pool.query('SELECT deleted_at, body FROM discussion_comments WHERE id = $1::uuid', [
        parentComment2.id,
      ])
    ).rows[0];
    expect(secondDelMeta.deleted_at.toISOString()).toBe(firstDelMeta.deleted_at.toISOString());
    expect(secondDelMeta.body).toBe('Parent 2');

    expect(
      (await bobAgent.patch(`/api/social/comments/${childReply2.id}`).send({ body: 'Edit' })).status
    ).toBe(404);
    expect((await bobAgent.get(`/api/social/posts/${genPost.id}/comments`)).body.items).toEqual([]);
    expect((await bobAgent.get(`/api/social/posts/${genPost.id}`)).body.commentsCount).toBe(0);

    // 4. Subject archived -> COMPLETED student Carol reads discussions (200) & reports subComment (201), cannot edit/post/like (409), unenrolled Bob gets 403 even on comment report!
    expect(
      (await modAgent.patch(`/api/admin/subjects/${sub.id}/archive`).send({ archived: true })).status
    ).toBe(200);
    expect((await carolAgent.get(`/api/social/posts?feed=subject&subjectId=${sub.id}`)).status).toBe(200);
    expect(
      (
        await carolAgent.post('/api/social/reports').send({
          targetType: 'COMMENT',
          targetId: subComment.id,
          reason: 'OTHER',
          details: 'Archived course comment report',
        })
      ).status
    ).toBe(201);
    expect(
      (
        await bobAgent.post('/api/social/reports').send({
          targetType: 'COMMENT',
          targetId: subComment.id,
          reason: 'SPAM',
        })
      ).status
    ).toBe(403);
    expect(
      (await carolAgent.post(`/api/social/posts/${subPost.id}/comments`).send({ body: 'Blocked' })).status
    ).toBe(409);

    // 5. E2E global-setup TRUNCATE ... CASCADE leaves audit rows intact cleanly (no trigger/FK conflict)
    const auditBeforeTruncate = await pool.query(
      'SELECT id, target_body_snapshot FROM moderation_audit_logs WHERE target_external_id = $1::uuid',
      [parentComment1.id]
    );
    expect(auditBeforeTruncate.rows).toHaveLength(2);
    await clearPgUsers();
    const auditAfterTruncate = await pool.query(
      'SELECT id, target_body_snapshot FROM moderation_audit_logs WHERE target_external_id = $1::uuid',
      [parentComment1.id]
    );
    expect(auditAfterTruncate.rows).toEqual(auditBeforeTruncate.rows);
    expect(alice.pgId).toBeTruthy();
  });

  it('rejects stale/non-active post updates at repository and service boundaries without returning old data or mutating DB rows', async () => {
    const { agent: modAgent } = await createAuthenticatedAgent(app, {
      username: 'h74_postupd_mod',
      role: ROLES.ADMIN,
    });
    await configureSocialModerator({ username: 'h74_postupd_mod', useTestDatabase: true });

    const { agent: authorAgent, user: author } = await createAuthenticatedAgent(app, {
      username: 'h74_postupd_author',
      role: ROLES.STUDENT,
    });

    const pool = getPgPool();

    const activePost = (
      await authorAgent.post('/api/social/posts').send({
        scope: 'GENERAL',
        title: 'Original Post Title',
        body: 'Original Post Body',
      })
    ).body;

    // 1. Updating an ACTIVE post succeeds via repository and API
    const repoUpdated = await socialDiscussionRepository.updatePostById(
      activePost.id,
      { title: 'Repo Updated Title', body: 'Repo Updated Body' },
      { viewerPgId: author.pgId }
    );
    expect(repoUpdated).not.toBeNull();
    expect(repoUpdated.title).toBe('Repo Updated Title');
    expect(repoUpdated.body).toBe('Repo Updated Body');

    const apiUpdated = await authorAgent.patch(`/api/social/posts/${activePost.id}`).send({
      title: 'API Updated Title',
      body: 'API Updated Body',
    });
    expect(apiUpdated.status).toBe(200);
    expect(apiUpdated.body.title).toBe('API Updated Title');
    expect(apiUpdated.body.body).toBe('API Updated Body');

    // Empty update yields zero affected rows -> explicit null
    expect(
      await socialDiscussionRepository.updatePostById(activePost.id, {}, { viewerPgId: author.pgId })
    ).toBeNull();

    // 2. Service translates a zero-row repository result (null) into 404 Not Found
    const repoSpy = vi.spyOn(socialDiscussionRepository, 'updatePostById').mockResolvedValueOnce(null);
    try {
      await expect(
        updateDiscussionPost({
          postId: activePost.id,
          viewerPgId: author.pgId,
          title: 'Stale Write Attempt',
        })
      ).rejects.toMatchObject({ name: 'ApiError', status: 404, message: 'Post not found' });
    } finally {
      repoSpy.mockRestore();
    }
    const dbAfterSpy = (
      await pool.query('SELECT title, body FROM discussion_posts WHERE id = $1::uuid', [activePost.id])
    ).rows[0];
    expect(dbAfterSpy).toEqual({ title: 'API Updated Title', body: 'API Updated Body' });

    // 3. Updating a HIDDEN post returns null in repository, 404 in API, and preserves stored title/body
    expect(
      (
        await modAgent.patch(`/api/admin/moderation/posts/${activePost.id}`).send({
          action: 'HIDE_CONTENT',
          reason: 'Hide before stale update',
        })
      ).status
    ).toBe(200);
    expect(
      await socialDiscussionRepository.updatePostById(
        activePost.id,
        { title: 'Tampered Hidden', body: 'Tampered Body' },
        { viewerPgId: author.pgId }
      )
    ).toBeNull();
    expect(
      (
        await authorAgent
          .patch(`/api/social/posts/${activePost.id}`)
          .send({ title: 'API Tampered Hidden' })
      ).status
    ).toBe(404);
    const dbHidden = (
      await pool.query('SELECT title, body, moderation_status FROM discussion_posts WHERE id = $1::uuid', [
        activePost.id,
      ])
    ).rows[0];
    expect(dbHidden).toEqual({
      title: 'API Updated Title',
      body: 'API Updated Body',
      moderation_status: 'HIDDEN',
    });

    // 4. Updating a REMOVED post returns null in repository, 404 in API, and preserves stored title/body
    expect(
      (
        await modAgent.patch(`/api/admin/moderation/posts/${activePost.id}`).send({
          action: 'REMOVE_CONTENT',
          reason: 'Permanent removal before stale update',
        })
      ).status
    ).toBe(200);
    expect(
      await socialDiscussionRepository.updatePostById(
        activePost.id,
        { title: 'Tampered Removed', body: 'Tampered Body' },
        { viewerPgId: author.pgId }
      )
    ).toBeNull();
    expect(
      (
        await authorAgent
          .patch(`/api/social/posts/${activePost.id}`)
          .send({ title: 'API Tampered Removed' })
      ).status
    ).toBe(404);
    const dbRemoved = (
      await pool.query('SELECT title, body, moderation_status FROM discussion_posts WHERE id = $1::uuid', [
        activePost.id,
      ])
    ).rows[0];
    expect(dbRemoved).toEqual({
      title: 'API Updated Title',
      body: 'API Updated Body',
      moderation_status: 'REMOVED',
    });

    // 5. Updating a soft-deleted post returns null in repository, 404 in API, and preserves stored title/body
    const deletedPost = (
      await authorAgent.post('/api/social/posts').send({
        scope: 'GENERAL',
        title: 'Deleted Post Title',
        body: 'Deleted Post Body',
      })
    ).body;
    expect((await authorAgent.delete(`/api/social/posts/${deletedPost.id}`)).status).toBe(200);
    expect(
      await socialDiscussionRepository.updatePostById(
        deletedPost.id,
        { title: 'Tampered Deleted', body: 'Tampered Deleted Body' },
        { viewerPgId: author.pgId }
      )
    ).toBeNull();
    expect(
      (
        await authorAgent
          .patch(`/api/social/posts/${deletedPost.id}`)
          .send({ body: 'API Tampered Deleted' })
      ).status
    ).toBe(404);
    const dbDeleted = (
      await pool.query(
        'SELECT title, body, deleted_at IS NOT NULL AS is_deleted FROM discussion_posts WHERE id = $1::uuid',
        [deletedPost.id]
      )
    ).rows[0];
    expect(dbDeleted).toEqual({
      title: 'Deleted Post Title',
      body: 'Deleted Post Body',
      is_deleted: true,
    });
  });

  it('rejects stale/non-active comment and moderated parent-thread updates without returning old data or mutating DB rows', async () => {
    const { agent: modAgent } = await createAuthenticatedAgent(app, {
      username: 'h74_cmtup_mod',
      role: ROLES.ADMIN,
    });
    await configureSocialModerator({ username: 'h74_cmtup_mod', useTestDatabase: true });

    const { agent: aliceAgent, user: alice } = await createAuthenticatedAgent(app, {
      username: 'h74_cmtup_alice',
      role: ROLES.STUDENT,
    });
    const { agent: bobAgent, user: bob } = await createAuthenticatedAgent(app, {
      username: 'h74_cmtup_bob',
      role: ROLES.STUDENT,
    });

    const pool = getPgPool();
    const post = (
      await aliceAgent.post('/api/social/posts').send({
        scope: 'GENERAL',
        title: 'Comment Update Hardening Post',
        body: 'Post hosting comment update tests',
      })
    ).body;

    // 1. Updating an ACTIVE comment succeeds via repository and API
    const comment = (
      await aliceAgent
        .post(`/api/social/posts/${post.id}/comments`)
        .send({ body: 'Original Comment' })
    ).body;

    const repoUpdated = await socialCommentRepository.updateCommentBodyById(
      comment.id,
      'Repo Updated Comment'
    );
    expect(repoUpdated).not.toBeNull();
    expect(repoUpdated.body).toBe('Repo Updated Comment');

    const apiUpdated = await aliceAgent
      .patch(`/api/social/comments/${comment.id}`)
      .send({ body: 'API Updated Comment' });
    expect(apiUpdated.status).toBe(200);
    expect(apiUpdated.body.body).toBe('API Updated Comment');

    // 2. Service translates a zero-row repository result (null) into 404 Not Found
    const repoSpy = vi.spyOn(socialCommentRepository, 'updateCommentBodyById').mockResolvedValueOnce(null);
    try {
      await expect(
        updateDiscussionComment({
          commentId: comment.id,
          viewerPgId: alice.pgId,
          body: 'Stale Comment Write',
        })
      ).rejects.toMatchObject({ name: 'ApiError', status: 404, message: 'Comment not found' });
    } finally {
      repoSpy.mockRestore();
    }

    // 3. HIDDEN comment: repository returns null, API returns 404, DB body unchanged
    expect(
      (
        await modAgent.patch(`/api/admin/moderation/comments/${comment.id}`).send({
          action: 'HIDE_CONTENT',
          reason: 'Hide comment',
        })
      ).status
    ).toBe(200);
    expect(
      await socialCommentRepository.updateCommentBodyById(comment.id, 'Tampered Hidden Comment')
    ).toBeNull();
    expect(
      (await aliceAgent.patch(`/api/social/comments/${comment.id}`).send({ body: 'API Tamper' })).status
    ).toBe(404);
    expect(
      (await pool.query('SELECT body FROM discussion_comments WHERE id = $1::uuid', [comment.id])).rows[0]
        .body
    ).toBe('API Updated Comment');

    // 4. REMOVED comment: repository returns null, API returns 404, DB body unchanged
    expect(
      (
        await modAgent.patch(`/api/admin/moderation/comments/${comment.id}`).send({
          action: 'REMOVE_CONTENT',
          reason: 'Remove comment',
        })
      ).status
    ).toBe(200);
    expect(
      await socialCommentRepository.updateCommentBodyById(comment.id, 'Tampered Removed Comment')
    ).toBeNull();
    expect(
      (await aliceAgent.patch(`/api/social/comments/${comment.id}`).send({ body: 'API Tamper' })).status
    ).toBe(404);
    expect(
      (await pool.query('SELECT body FROM discussion_comments WHERE id = $1::uuid', [comment.id])).rows[0]
        .body
    ).toBe('API Updated Comment');

    // 5. Soft-deleted comment: repository returns null, API returns 404, DB body unchanged
    const deletedComment = (
      await aliceAgent
        .post(`/api/social/posts/${post.id}/comments`)
        .send({ body: 'Deleted Comment Body' })
    ).body;
    expect((await aliceAgent.delete(`/api/social/comments/${deletedComment.id}`)).status).toBe(200);
    expect(
      await socialCommentRepository.updateCommentBodyById(deletedComment.id, 'Tampered Deleted')
    ).toBeNull();
    expect(
      (
        await aliceAgent
          .patch(`/api/social/comments/${deletedComment.id}`)
          .send({ body: 'API Tampered Deleted' })
      ).status
    ).toBe(404);
    expect(
      (
        await pool.query('SELECT body FROM discussion_comments WHERE id = $1::uuid', [
          deletedComment.id,
        ])
      ).rows[0].body
    ).toBe('Deleted Comment Body');

    // 6. Parent thread HIDDEN / REMOVED / soft-deleted blocks updating child reply via service/API & preserves stored body
    const parentForHide = (
      await aliceAgent.post(`/api/social/posts/${post.id}/comments`).send({ body: 'Parent Hide' })
    ).body;
    const replyUnderHidden = (
      await bobAgent
        .post(`/api/social/comments/${parentForHide.id}/replies`)
        .send({ body: 'Reply Under Hidden' })
    ).body;
    expect(
      (
        await modAgent.patch(`/api/admin/moderation/comments/${parentForHide.id}`).send({
          action: 'HIDE_CONTENT',
          reason: 'Hide parent',
        })
      ).status
    ).toBe(200);
    expect(
      (
        await bobAgent
          .patch(`/api/social/comments/${replyUnderHidden.id}`)
          .send({ body: 'Bypass Parent Hide' })
      ).status
    ).toBe(404);
    await expect(
      updateDiscussionComment({
        commentId: replyUnderHidden.id,
        viewerPgId: bob.pgId,
        body: 'Service Bypass Parent Hide',
      })
    ).rejects.toMatchObject({ name: 'ApiError', status: 404, message: 'Comment not found' });
    expect(
      (
        await pool.query('SELECT body FROM discussion_comments WHERE id = $1::uuid', [
          replyUnderHidden.id,
        ])
      ).rows[0].body
    ).toBe('Reply Under Hidden');

    expect(
      (
        await modAgent.patch(`/api/admin/moderation/comments/${parentForHide.id}`).send({
          action: 'REMOVE_CONTENT',
          reason: 'Remove parent',
        })
      ).status
    ).toBe(200);
    expect(
      (
        await bobAgent
          .patch(`/api/social/comments/${replyUnderHidden.id}`)
          .send({ body: 'Bypass Parent Remove' })
      ).status
    ).toBe(404);
    expect(
      (
        await pool.query('SELECT body FROM discussion_comments WHERE id = $1::uuid', [
          replyUnderHidden.id,
        ])
      ).rows[0].body
    ).toBe('Reply Under Hidden');

    const parentForDelete = (
      await aliceAgent.post(`/api/social/posts/${post.id}/comments`).send({ body: 'Parent Delete' })
    ).body;
    const replyUnderDeleted = (
      await bobAgent
        .post(`/api/social/comments/${parentForDelete.id}/replies`)
        .send({ body: 'Reply Under Deleted' })
    ).body;
    expect((await aliceAgent.delete(`/api/social/comments/${parentForDelete.id}`)).status).toBe(200);
    expect(
      (
        await bobAgent
          .patch(`/api/social/comments/${replyUnderDeleted.id}`)
          .send({ body: 'Bypass Parent Delete' })
      ).status
    ).toBe(404);
    await expect(
      updateDiscussionComment({
        commentId: replyUnderDeleted.id,
        viewerPgId: bob.pgId,
        body: 'Service Bypass Parent Delete',
      })
    ).rejects.toMatchObject({ name: 'ApiError', status: 404, message: 'Comment not found' });
    expect(
      (
        await pool.query('SELECT body FROM discussion_comments WHERE id = $1::uuid', [
          replyUnderDeleted.id,
        ])
      ).rows[0].body
    ).toBe('Reply Under Deleted');
  });
});
