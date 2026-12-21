import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { closePgPool, getPgPool } from '../src/config/postgres.js';
import { ENROLLMENT_STATUSES } from '../src/modules/enrollments/enrollment.constants.js';
import { ROLES } from '../src/modules/identity/identity.constants.js';
import { subjectRepository } from '../src/modules/subjects/subject.repository.js';
import { createAuthenticatedAgent } from './helpers/authTestHelper.js';
import { clearPgUsers } from './helpers/pgIdentityTestHelper.js';

describe('Social Phase 5: Post Likes & Unlikes', () => {
  let app;

  beforeAll(() => {
    app = createApp();
  });

  beforeEach(async () => {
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

  async function setupSubjectWithEnrollments(enrollmentsSpec = [], nameSuffix = '') {
    const uniqueTag = `${Date.now()}_${Math.random().toString(16).slice(2, 6)}`;
    const { agent: adminAgent } = await createAuthenticatedAgent(app, {
      username: `p5_admin_${uniqueTag}`,
      role: ROLES.ADMIN,
    });

    const subjectRes = await adminAgent.post('/api/subjects').send({
      name: `Algorithms & Systems ${nameSuffix || uniqueTag}`,
      description: 'Core CS track',
    });
    expect(subjectRes.status).toBe(201);
    const subject = subjectRes.body;

    const pool = getPgPool();
    const subjectRow = (
      await pool.query('SELECT id FROM subjects WHERE legacy_mongo_id = $1', [subject.id])
    ).rows[0];

    for (const { agent, user, status } of enrollmentsSpec) {
      const enrollRes = await agent.post('/api/enrollments').send({ subjectId: subject.id });
      expect(enrollRes.status).toBe(201);
      if (status && status !== ENROLLMENT_STATUSES.ENROLLED) {
        await pool.query(
          'UPDATE enrollments SET status = $1 WHERE student_id = $2::uuid AND subject_id = $3::uuid',
          [status, user.pgId, subjectRow.id]
        );
      }
    }

    return { adminAgent, subject, subjectPgId: subjectRow.id };
  }

  describe('Like / Unlike Lifecycle, Idempotency & Multi-Viewer Hydration', () => {
    it('supports liking and unliking general posts, idempotent repeats, ignored spoofed userId, and viewer-specific likedByMe hydration', async () => {
      const { agent: aliceAgent, user: alice } = await createAuthenticatedAgent(app, {
        username: 'p5_alice',
        name: 'Alice',
        role: ROLES.STUDENT,
      });
      const { agent: bobAgent, user: bob } = await createAuthenticatedAgent(app, {
        username: 'p5_bob',
        name: 'Bob',
        role: ROLES.STUDENT,
      });

      const post1Res = await aliceAgent.post('/api/social/posts').send({
        scope: 'GENERAL',
        title: 'First General Post',
        body: 'Post one body',
      });
      expect(post1Res.status).toBe(201);
      expect(post1Res.body.likesCount).toBe(0);
      expect(post1Res.body.likedByMe).toBe(false);

      const post2Res = await bobAgent.post('/api/social/posts').send({
        scope: 'GENERAL',
        title: 'Second General Post',
        body: 'Post two body',
      });
      expect(post2Res.status).toBe(201);

      const post1Id = post1Res.body.id;
      const post2Id = post2Res.body.id;

      // Unliking before any like exists is a no-op 200
      const unlikeMissing = await aliceAgent.delete(`/api/social/posts/${post1Id}/like`);
      expect(unlikeMissing.status).toBe(200);
      expect(unlikeMissing.body).toEqual({
        postId: post1Id,
        liked: false,
        likesCount: 0,
        changed: false,
      });

      // Alice likes post1 (passing spoofed userId in body must be ignored)
      const aliceLike1 = await aliceAgent
        .put(`/api/social/posts/${post1Id}/like`)
        .send({ userId: bob.pgId, studentId: bob.id });
      expect(aliceLike1.status).toBe(200);
      expect(aliceLike1.body).toEqual({
        postId: post1Id,
        liked: true,
        likesCount: 1,
        changed: true,
      });

      // Repeat like by Alice is idempotent
      const aliceLikeRepeat = await aliceAgent.put(`/api/social/posts/${post1Id}/like`);
      expect(aliceLikeRepeat.status).toBe(200);
      expect(aliceLikeRepeat.body).toEqual({
        postId: post1Id,
        liked: true,
        likesCount: 1,
        changed: false,
      });

      // Bob likes post1 as well
      const bobLike1 = await bobAgent.put(`/api/social/posts/${post1Id}/like`);
      expect(bobLike1.status).toBe(200);
      expect(bobLike1.body).toEqual({
        postId: post1Id,
        liked: true,
        likesCount: 2,
        changed: true,
      });

      // Verify attribution in PostgreSQL (spoofed body ignored)
      const dbLikes = await getPgPool().query(
        'SELECT user_id FROM discussion_post_likes WHERE post_id = $1::uuid ORDER BY user_id ASC',
        [post1Id]
      );
      expect(dbLikes.rows.map((r) => r.user_id).sort()).toEqual([alice.pgId, bob.pgId].sort());

      // Feed hydration for Alice vs non-liker Carol
      const { agent: carolAgent } = await createAuthenticatedAgent(app, {
        username: 'p5_carol',
        name: 'Carol',
        role: ROLES.STUDENT,
      });

      const aliceFeed = await aliceAgent.get('/api/social/posts?scope=GENERAL');
      expect(aliceFeed.status).toBe(200);
      const alicePost1 = aliceFeed.body.items.find((p) => p.id === post1Id);
      const alicePost2 = aliceFeed.body.items.find((p) => p.id === post2Id);
      expect(alicePost1).toMatchObject({ likesCount: 2, likedByMe: true });
      expect(alicePost2).toMatchObject({ likesCount: 0, likedByMe: false });

      const carolFeed = await carolAgent.get('/api/social/posts?scope=GENERAL');
      expect(carolFeed.status).toBe(200);
      const carolPost1 = carolFeed.body.items.find((p) => p.id === post1Id);
      expect(carolPost1).toMatchObject({ likesCount: 2, likedByMe: false });

      // Detail endpoint preserves likedByMe and likesCount per viewer
      const aliceDetail = await aliceAgent.get(`/api/social/posts/${post1Id}`);
      expect(aliceDetail.status).toBe(200);
      expect(aliceDetail.body).toMatchObject({ likesCount: 2, likedByMe: true });

      const carolDetail = await carolAgent.get(`/api/social/posts/${post1Id}`);
      expect(carolDetail.status).toBe(200);
      expect(carolDetail.body).toMatchObject({ likesCount: 2, likedByMe: false });

      // Author edit preserves likesCount and likedByMe
      const editRes = await aliceAgent.patch(`/api/social/posts/${post1Id}`).send({
        title: 'First General Post (Edited)',
      });
      expect(editRes.status).toBe(200);
      expect(editRes.body).toMatchObject({
        title: 'First General Post (Edited)',
        likesCount: 2,
        likedByMe: true,
      });

      // Alice unlikes post1; repeat unlike is idempotent
      const aliceUnlike = await aliceAgent.delete(`/api/social/posts/${post1Id}/like`);
      expect(aliceUnlike.status).toBe(200);
      expect(aliceUnlike.body).toEqual({
        postId: post1Id,
        liked: false,
        likesCount: 1,
        changed: true,
      });

      const aliceUnlikeRepeat = await aliceAgent.delete(`/api/social/posts/${post1Id}/like`);
      expect(aliceUnlikeRepeat.status).toBe(200);
      expect(aliceUnlikeRepeat.body).toEqual({
        postId: post1Id,
        liked: false,
        likesCount: 1,
        changed: false,
      });

      const bobDetailAfter = await bobAgent.get(`/api/social/posts/${post1Id}`);
      expect(bobDetailAfter.status).toBe(200);
      expect(bobDetailAfter.body).toMatchObject({ likesCount: 1, likedByMe: true });

      const aliceDetailAfter = await aliceAgent.get(`/api/social/posts/${post1Id}`);
      expect(aliceDetailAfter.status).toBe(200);
      expect(aliceDetailAfter.body).toMatchObject({ likesCount: 1, likedByMe: false });
    });

    it('enforces RBAC, blocked user denial, enrollment statuses, archived subject read-only semantics, soft-delete 404, and UUID validation', async () => {
      const { agent: enrolledAgent, user: enrolledUser } = await createAuthenticatedAgent(app, {
        username: 'p5_enrolled',
        role: ROLES.STUDENT,
      });
      const { agent: inProgressAgent, user: inProgressUser } = await createAuthenticatedAgent(app, {
        username: 'p5_inprogress',
        role: ROLES.STUDENT,
      });
      const { agent: completedAgent, user: completedUser } = await createAuthenticatedAgent(app, {
        username: 'p5_completed',
        role: ROLES.STUDENT,
      });
      const { agent: unenrolledAgent } = await createAuthenticatedAgent(app, {
        username: 'p5_unenrolled',
        role: ROLES.STUDENT,
      });
      const { agent: wrongSubjAgent, user: wrongSubjUser } = await createAuthenticatedAgent(app, {
        username: 'p5_wrongsubj',
        role: ROLES.STUDENT,
      });
      const { agent: blockedAgent, user: blockedUser } = await createAuthenticatedAgent(app, {
        username: 'p5_blocked',
        role: ROLES.STUDENT,
      });

      const { adminAgent, subject } = await setupSubjectWithEnrollments([
        { agent: enrolledAgent, user: enrolledUser, status: ENROLLMENT_STATUSES.ENROLLED },
        { agent: inProgressAgent, user: inProgressUser, status: ENROLLMENT_STATUSES.IN_PROGRESS },
        { agent: completedAgent, user: completedUser, status: ENROLLMENT_STATUSES.COMPLETED },
      ]);

      // Enroll wrongSubjUser into a DIFFERENT subject
      const otherSubRes = await adminAgent.post('/api/subjects').send({ name: 'Other Subject' });
      expect(otherSubRes.status).toBe(201);
      await wrongSubjAgent.post('/api/enrollments').send({ subjectId: otherSubRes.body.id });
      expect(wrongSubjUser.id).toBeTruthy();

      const subjPostRes = await enrolledAgent.post('/api/social/posts').send({
        scope: 'SUBJECT',
        subjectId: subject.id,
        title: 'Subject Question',
        body: 'How do B-trees split?',
      });
      expect(subjPostRes.status).toBe(201);
      const subjPostId = subjPostRes.body.id;

      // 401 unauthenticated
      expect((await request(app).put(`/api/social/posts/${subjPostId}/like`)).status).toBe(401);
      expect((await request(app).delete(`/api/social/posts/${subjPostId}/like`)).status).toBe(401);

      // 400 invalid UUID
      expect((await enrolledAgent.put('/api/social/posts/not-a-uuid/like')).status).toBe(400);
      expect((await enrolledAgent.delete('/api/social/posts/not-a-uuid/like')).status).toBe(400);

      // 403 ADMIN
      expect((await adminAgent.put(`/api/social/posts/${subjPostId}/like`)).status).toBe(403);
      expect((await adminAgent.delete(`/api/social/posts/${subjPostId}/like`)).status).toBe(403);

      // Blocked student denied (requireAuth clears cookie on 403)
      await getPgPool().query('UPDATE users SET blocked = TRUE WHERE id = $1::uuid', [
        blockedUser.pgId,
      ]);
      const blockedPut = await blockedAgent.put(`/api/social/posts/${subjPostId}/like`);
      expect(blockedPut.status).toBe(403);

      // Unenrolled student B & wrong-subject student C forbidden on subject post
      expect((await unenrolledAgent.put(`/api/social/posts/${subjPostId}/like`)).status).toBe(403);
      expect((await unenrolledAgent.delete(`/api/social/posts/${subjPostId}/like`)).status).toBe(403);
      expect((await wrongSubjAgent.put(`/api/social/posts/${subjPostId}/like`)).status).toBe(403);

      // ENROLLED, IN_PROGRESS, and COMPLETED students all succeed
      const r1 = await enrolledAgent.put(`/api/social/posts/${subjPostId}/like`);
      expect(r1.status).toBe(200);
      expect(r1.body.likesCount).toBe(1);

      const r2 = await inProgressAgent.put(`/api/social/posts/${subjPostId}/like`);
      expect(r2.status).toBe(200);
      expect(r2.body.likesCount).toBe(2);

      const r3 = await completedAgent.put(`/api/social/posts/${subjPostId}/like`);
      expect(r3.status).toBe(200);
      expect(r3.body.likesCount).toBe(3);

      // COMPLETED student can unlike too while active
      const r3Unlike = await completedAgent.delete(`/api/social/posts/${subjPostId}/like`);
      expect(r3Unlike.status).toBe(200);
      expect(r3Unlike.body.likesCount).toBe(2);

      // Archive the subject -> reads keep hydrated likesCount & likedByMe, writes return 409
      const archiveRes = await adminAgent
        .patch(`/api/admin/subjects/${subject.id}/archive`)
        .send({ archived: true });
      expect(archiveRes.status).toBe(200);

      const archivedRead = await enrolledAgent.get(`/api/social/posts/${subjPostId}`);
      expect(archivedRead.status).toBe(200);
      expect(archivedRead.body).toMatchObject({ likesCount: 2, likedByMe: true });

      const archivedLikeAttempt = await completedAgent.put(`/api/social/posts/${subjPostId}/like`);
      expect(archivedLikeAttempt.status).toBe(409);

      const archivedUnlikeAttempt = await enrolledAgent.delete(
        `/api/social/posts/${subjPostId}/like`
      );
      expect(archivedUnlikeAttempt.status).toBe(409);

      // Soft-deleted general post returns 404 for like and unlike
      const genPost = await enrolledAgent.post('/api/social/posts').send({
        scope: 'GENERAL',
        title: 'Temp Post',
        body: 'Will be deleted',
      });
      await enrolledAgent.put(`/api/social/posts/${genPost.body.id}/like`);
      await enrolledAgent.delete(`/api/social/posts/${genPost.body.id}`);

      expect((await inProgressAgent.put(`/api/social/posts/${genPost.body.id}/like`)).status).toBe(
        404
      );
      expect((await enrolledAgent.delete(`/api/social/posts/${genPost.body.id}/like`)).status).toBe(
        404
      );
    });
  });

  describe('PostgreSQL Constraints, Cascades & Concurrency', () => {
    it('enforces composite PK uniqueness and ON DELETE CASCADE cleanup on post or user deletion', async () => {
      const { agent: aliceAgent, user: alice } = await createAuthenticatedAgent(app, {
        username: 'p5_pk_alice',
        role: ROLES.STUDENT,
      });
      const { agent: bobAgent, user: bob } = await createAuthenticatedAgent(app, {
        username: 'p5_pk_bob',
        role: ROLES.STUDENT,
      });

      const post1 = (
        await aliceAgent.post('/api/social/posts').send({
          scope: 'GENERAL',
          title: 'Cascade Post 1',
          body: 'Body 1',
        })
      ).body;
      const post2 = (
        await aliceAgent.post('/api/social/posts').send({
          scope: 'GENERAL',
          title: 'Cascade Post 2',
          body: 'Body 2',
        })
      ).body;

      await aliceAgent.put(`/api/social/posts/${post1.id}/like`);
      await bobAgent.put(`/api/social/posts/${post2.id}/like`);

      const pool = getPgPool();

      // Duplicate raw insert violates pk_discussion_post_likes (23505)
      await expect(
        pool.query('INSERT INTO discussion_post_likes (post_id, user_id) VALUES ($1::uuid, $2::uuid)', [
          post1.id,
          alice.pgId,
        ])
      ).rejects.toMatchObject({ code: '23505' });

      // Deleting post1 removes its like via ON DELETE CASCADE
      await pool.query('DELETE FROM discussion_posts WHERE id = $1::uuid', [post1.id]);
      const afterPostDelete = await pool.query(
        'SELECT COUNT(*)::int AS cnt FROM discussion_post_likes WHERE post_id = $1::uuid',
        [post1.id]
      );
      expect(afterPostDelete.rows[0].cnt).toBe(0);

      // Deleting user bob removes bob's remaining like on post2 via ON DELETE CASCADE
      await pool.query('DELETE FROM users WHERE id = $1::uuid', [bob.pgId]);
      const afterUserDelete = await pool.query(
        'SELECT COUNT(*)::int AS cnt FROM discussion_post_likes WHERE user_id = $1::uuid',
        [bob.pgId]
      );
      expect(afterUserDelete.rows[0].cnt).toBe(0);
    });

    it('handles simultaneous duplicate likes, simultaneous unlikes, and multi-student concurrent toggles deterministically', async () => {
      const students = [];
      for (let i = 0; i < 4; i += 1) {
        students.push(
          await createAuthenticatedAgent(app, {
            username: `p5_conc_${i}`,
            role: ROLES.STUDENT,
          })
        );
      }

      const post = (
        await students[0].agent.post('/api/social/posts').send({
          scope: 'GENERAL',
          title: 'Concurrency Target',
          body: 'Testing concurrent likes',
        })
      ).body;

      // Single student fires 5 concurrent PUT /like requests
      const dupLikes = await Promise.all(
        Array.from({ length: 5 }, () => students[0].agent.put(`/api/social/posts/${post.id}/like`))
      );
      for (const res of dupLikes) {
        expect(res.status).toBe(200);
        expect(res.body.liked).toBe(true);
      }

      const pool = getPgPool();
      const afterDupLike = await pool.query(
        'SELECT COUNT(*)::int AS cnt FROM discussion_post_likes WHERE post_id = $1::uuid',
        [post.id]
      );
      expect(afterDupLike.rows[0].cnt).toBe(1);

      // Single student fires 5 concurrent DELETE /like requests
      const dupUnlikes = await Promise.all(
        Array.from({ length: 5 }, () =>
          students[0].agent.delete(`/api/social/posts/${post.id}/like`)
        )
      );
      for (const res of dupUnlikes) {
        expect(res.status).toBe(200);
        expect(res.body.liked).toBe(false);
      }

      const afterDupUnlike = await pool.query(
        'SELECT COUNT(*)::int AS cnt FROM discussion_post_likes WHERE post_id = $1::uuid',
        [post.id]
      );
      expect(afterDupUnlike.rows[0].cnt).toBe(0);

      // Multi-student concurrent likes + one unlike after all like
      const multiLikes = await Promise.all(
        students.map(({ agent }) => agent.put(`/api/social/posts/${post.id}/like`))
      );
      multiLikes.forEach((res) => expect(res.status).toBe(200));

      const detailAll = await students[0].agent.get(`/api/social/posts/${post.id}`);
      expect(detailAll.body).toMatchObject({ likesCount: 4, likedByMe: true });

      const multiUnlikes = await Promise.all([
        students[1].agent.delete(`/api/social/posts/${post.id}/like`),
        students[3].agent.delete(`/api/social/posts/${post.id}/like`),
      ]);
      multiUnlikes.forEach((res) => expect(res.status).toBe(200));

      const detailHalf = await students[0].agent.get(`/api/social/posts/${post.id}`);
      expect(detailHalf.body).toMatchObject({ likesCount: 2, likedByMe: true });
      const detailRemoved = await students[1].agent.get(`/api/social/posts/${post.id}`);
      expect(detailRemoved.body).toMatchObject({ likesCount: 2, likedByMe: false });
    });

    it('serializes concurrent subject archival against post like and unlike via PostgreSQL row locks', async () => {
      function createDeferred() {
        let resolve;
        let reject;
        let settled = false;
        const promise = new Promise((res, rej) => {
          resolve = (val) => {
            if (!settled) {
              settled = true;
              res(val);
            }
          };
          reject = (err) => {
            if (!settled) {
              settled = true;
              rej(err);
            }
          };
        });
        return { promise, resolve, reject };
      }

      async function waitForWriterLockWait({ writerPid, archivePid, timeoutMs = 3000 }) {
        const pool = getPgPool();
        const deadline = Date.now() + timeoutMs;

        while (Date.now() < deadline) {
          const res = await pool.query(
            `
              SELECT
                pid,
                state,
                wait_event_type AS "waitEventType",
                pg_blocking_pids(pid) AS "blockingPids"
              FROM pg_stat_activity
              WHERE pid = $1::int
            `,
            [writerPid]
          );

          const session = res.rows[0];
          if (
            session &&
            session.state === 'active' &&
            session.waitEventType === 'Lock' &&
            Array.isArray(session.blockingPids) &&
            session.blockingPids.includes(archivePid)
          ) {
            return session;
          }

          await new Promise((r) => setTimeout(r, 10));
        }

        throw new Error(
          `Timed out waiting for PostgreSQL lock contention (writerPid=${writerPid}, archivePid=${archivePid})`
        );
      }

      async function runArchiveVsLikeBarrier({ runArchive, runLikeOp }) {
        const origSetArchivedById = subjectRepository.setArchivedById;
        const origFindByIdForShare = subjectRepository.findByIdForShare;

        const archiveLockHeld = createDeferred();
        const writerEnteredLock = createDeferred();
        const releaseArchiveCommit = createDeferred();

        let archivePid = null;
        let writerPid = null;

        vi.spyOn(subjectRepository, 'setArchivedById').mockImplementationOnce(async (...args) => {
          const options = args[2] || {};
          const pidRes = await options.executor.query('SELECT pg_backend_pid() AS pid');
          archivePid = pidRes.rows[0].pid;
          const result = await origSetArchivedById(...args);
          archiveLockHeld.resolve();
          await releaseArchiveCommit.promise;
          return result;
        });

        vi.spyOn(subjectRepository, 'findByIdForShare').mockImplementationOnce(async (...args) => {
          const options = args[1] || {};
          const pidRes = await options.executor.query('SELECT pg_backend_pid() AS pid');
          writerPid = pidRes.rows[0].pid;
          writerEnteredLock.resolve();
          return origFindByIdForShare(...args);
        });

        try {
          const archivePromise = Promise.resolve()
            .then(() => runArchive())
            .finally(() => {
              archiveLockHeld.reject(
                new Error('Archive settled before holding FOR UPDATE subject lock')
              );
            });

          await archiveLockHeld.promise;

          const writerPromise = Promise.resolve()
            .then(() => runLikeOp())
            .finally(() => {
              writerEnteredLock.reject(
                new Error('Writer settled before reaching FOR SHARE subject lock query')
              );
            });

          await writerEnteredLock.promise;

          expect(writerPid).toBeTruthy();
          expect(archivePid).toBeTruthy();
          expect(writerPid).not.toBe(archivePid);

          const lockObservation = await waitForWriterLockWait({ writerPid, archivePid });
          releaseArchiveCommit.resolve();

          const [archiveRes, writerRes] = await Promise.all([archivePromise, writerPromise]);
          return { archiveRes, writerRes, lockObservation };
        } finally {
          releaseArchiveCommit.resolve();
          vi.restoreAllMocks();
        }
      }

      // Scenario 1: Concurrent archive vs PUT /like
      const { agent: s1Agent, user: s1User } = await createAuthenticatedAgent(app, {
        username: 'p5_arch_like_s1',
        role: ROLES.STUDENT,
      });
      const setup1 = await setupSubjectWithEnrollments([
        { agent: s1Agent, user: s1User, status: ENROLLMENT_STATUSES.ENROLLED },
      ]);
      const subjPost1 = (
        await s1Agent.post('/api/social/posts').send({
          scope: 'SUBJECT',
          subjectId: setup1.subject.id,
          title: 'Archive Race Like',
          body: 'Testing archive vs like',
        })
      ).body;

      const likeRace = await runArchiveVsLikeBarrier({
        runArchive: () =>
          setup1.adminAgent
            .patch(`/api/admin/subjects/${setup1.subject.id}/archive`)
            .send({ archived: true }),
        runLikeOp: () => s1Agent.put(`/api/social/posts/${subjPost1.id}/like`),
      });
      expect(likeRace.lockObservation.waitEventType).toBe('Lock');
      expect(likeRace.archiveRes.status).toBe(200);
      expect(likeRace.writerRes.status).toBe(409);

      const dbCountAfterLikeRace = await getPgPool().query(
        'SELECT COUNT(*)::int AS cnt FROM discussion_post_likes WHERE post_id = $1::uuid',
        [subjPost1.id]
      );
      expect(dbCountAfterLikeRace.rows[0].cnt).toBe(0);

      // Scenario 2: Concurrent archive vs DELETE /like (when student already liked post)
      const { agent: s2Agent, user: s2User } = await createAuthenticatedAgent(app, {
        username: 'p5_arch_unlike_s2',
        role: ROLES.STUDENT,
      });
      const setup2 = await setupSubjectWithEnrollments([
        { agent: s2Agent, user: s2User, status: ENROLLMENT_STATUSES.ENROLLED },
      ]);
      const subjPost2 = (
        await s2Agent.post('/api/social/posts').send({
          scope: 'SUBJECT',
          subjectId: setup2.subject.id,
          title: 'Archive Race Unlike',
          body: 'Testing archive vs unlike',
        })
      ).body;
      expect((await s2Agent.put(`/api/social/posts/${subjPost2.id}/like`)).status).toBe(200);

      const unlikeRace = await runArchiveVsLikeBarrier({
        runArchive: () =>
          setup2.adminAgent
            .patch(`/api/admin/subjects/${setup2.subject.id}/archive`)
            .send({ archived: true }),
        runLikeOp: () => s2Agent.delete(`/api/social/posts/${subjPost2.id}/like`),
      });
      expect(unlikeRace.lockObservation.waitEventType).toBe('Lock');
      expect(unlikeRace.archiveRes.status).toBe(200);
      expect(unlikeRace.writerRes.status).toBe(409);

      const dbCountAfterUnlikeRace = await getPgPool().query(
        'SELECT COUNT(*)::int AS cnt FROM discussion_post_likes WHERE post_id = $1::uuid',
        [subjPost2.id]
      );
      expect(dbCountAfterUnlikeRace.rows[0].cnt).toBe(1);
    });
  });
});
