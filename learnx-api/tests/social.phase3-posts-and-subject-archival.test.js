import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { closePgPool, getPgPool } from '../src/config/postgres.js';
import { ROLES } from '../src/modules/identity/identity.constants.js';
import { ENROLLMENT_STATUSES } from '../src/modules/enrollments/enrollment.constants.js';
import { subjectRepository } from '../src/modules/subjects/subject.repository.js';
import { createAuthenticatedAgent } from './helpers/authTestHelper.js';
import { clearPgUsers } from './helpers/pgIdentityTestHelper.js';

describe('Social Phase 3: Community Posts, Subject Discussions & Subject Archival', () => {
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

  describe('General Posts Lifecycle & Security', () => {
    it('supports general post creation, ignores spoofed author fields, retrieves deterministically, and enforces author-only edit and soft delete', async () => {
      const { agent: aliceAgent, user: alice } = await createAuthenticatedAgent(app, {
        username: 'p3_alice',
        name: 'Alice',
        role: ROLES.STUDENT,
      });
      const { agent: bobAgent, user: bob } = await createAuthenticatedAgent(app, {
        username: 'p3_bob',
        name: 'Bob',
        role: ROLES.STUDENT,
      });

      const invalidScope = await aliceAgent.post('/api/social/posts').send({
        scope: 'INVALID',
        title: 'Bad',
        body: 'Body',
      });
      expect(invalidScope.status).toBe(400);

      const generalWithSubject = await aliceAgent.post('/api/social/posts').send({
        scope: 'GENERAL',
        subjectId: '65f1a2b3c4d5e6f7a8b9c0d1',
        title: 'Bad',
        body: 'Body',
      });
      expect(generalWithSubject.status).toBe(400);

      const emptyTitle = await aliceAgent.post('/api/social/posts').send({
        scope: 'GENERAL',
        title: '   ',
        body: 'Valid body',
      });
      expect(emptyTitle.status).toBe(400);

      const longBody = await aliceAgent.post('/api/social/posts').send({
        scope: 'GENERAL',
        title: 'Valid title',
        body: 'x'.repeat(4001),
      });
      expect(longBody.status).toBe(400);

      const spoofRes = await aliceAgent.post('/api/social/posts').send({
        scope: 'GENERAL',
        authorId: bob.id,
        title: 'Spoof attempt',
        body: 'Should fail strict schema',
      });
      expect(spoofRes.status).toBe(400);

      const create1 = await aliceAgent.post('/api/social/posts').send({
        scope: 'GENERAL',
        title: '  Study Tips  ',
        body: '  Practice parameterized SQL queries daily.  ',
      });
      expect(create1.status).toBe(201);
      expect(create1.body).toMatchObject({
        scope: 'GENERAL',
        subjectId: null,
        subject: null,
        title: 'Study Tips',
        body: 'Practice parameterized SQL queries daily.',
        likesCount: 0,
        commentsCount: 0,
        likedByMe: false,
        isAuthor: true,
        author: {
          id: alice.id,
          username: 'p3_alice',
        },
      });

      const create2 = await bobAgent.post('/api/social/posts').send({
        scope: 'GENERAL',
        title: 'Second General Post',
        body: 'Hello community!',
      });
      expect(create2.status).toBe(201);

      const feedPage1 = await aliceAgent.get('/api/social/posts?feed=general&limit=1');
      expect(feedPage1.status).toBe(200);
      expect(feedPage1.body.items).toHaveLength(1);
      expect(feedPage1.body.items[0].id).toBe(create2.body.id);
      expect(feedPage1.body.items[0].isAuthor).toBe(false);
      expect(feedPage1.body.hasNextPage).toBe(true);

      const feedPage2 = await aliceAgent.get(
        `/api/social/posts?feed=general&limit=1&cursor=${encodeURIComponent(feedPage1.body.nextCursor)}`
      );
      expect(feedPage2.status).toBe(200);
      expect(feedPage2.body.items.map((p) => p.id)).toEqual([create1.body.id]);
      expect(feedPage2.body.hasNextPage).toBe(false);

      // Non-author cannot edit or delete
      expect(
        (await bobAgent.patch(`/api/social/posts/${create1.body.id}`).send({ title: 'Hacked' })).status
      ).toBe(403);
      expect((await bobAgent.delete(`/api/social/posts/${create1.body.id}`)).status).toBe(403);

      // Author edit
      const patchRes = await aliceAgent.patch(`/api/social/posts/${create1.body.id}`).send({
        title: 'Updated Study Tips',
        body: 'Updated SQL & React advice.',
      });
      expect(patchRes.status).toBe(200);
      expect(patchRes.body.title).toBe('Updated Study Tips');
      expect(patchRes.body.body).toBe('Updated SQL & React advice.');

      // Reject empty PATCH / unknown fields / invalid postId UUID
      expect((await aliceAgent.patch(`/api/social/posts/${create1.body.id}`).send({})).status).toBe(400);
      expect(
        (await aliceAgent.patch(`/api/social/posts/${create1.body.id}`).send({ scope: 'SUBJECT' })).status
      ).toBe(400);
      expect((await aliceAgent.get('/api/social/posts/not-a-uuid')).status).toBe(400);

      // Author soft delete preserves DB row and hides from active endpoints
      const delRes = await aliceAgent.delete(`/api/social/posts/${create1.body.id}`);
      expect(delRes.status).toBe(200);
      expect(delRes.body.deleted).toBe(true);

      expect((await aliceAgent.get(`/api/social/posts/${create1.body.id}`)).status).toBe(404);
      expect((await aliceAgent.patch(`/api/social/posts/${create1.body.id}`).send({ title: 'Nope' })).status).toBe(404);
      expect((await aliceAgent.delete(`/api/social/posts/${create1.body.id}`)).status).toBe(404);

      const feedAfterDelete = await aliceAgent.get('/api/social/posts?feed=general');
      expect(feedAfterDelete.body.items.map((p) => p.id)).toEqual([create2.body.id]);

      const dbRow = await getPgPool().query(
        'SELECT deleted_at, deleted_by FROM discussion_posts WHERE id = $1::uuid',
        [create1.body.id]
      );
      expect(dbRow.rows[0].deleted_at).not.toBeNull();
      expect(dbRow.rows[0].deleted_by).toBe(alice.pgId);
    });
  });

  describe('Subject Discussion Enrollment Isolation Matrix (A, B, C, D) & RBAC', () => {
    it('enforces enrollment on subject discussions, prevents probing deleted posts, blocks ADMIN, and isolates general feed', async () => {
      const { agent: adminAgent } = await createAuthenticatedAgent(app, {
        username: 'p3_admin',
        role: ROLES.ADMIN,
      });
      const { agent: studentAAgent, user: studentA } = await createAuthenticatedAgent(app, {
        username: 'p3_student_a',
        role: ROLES.STUDENT,
      });
      const { agent: studentBAgent } = await createAuthenticatedAgent(app, {
        username: 'p3_student_b',
        role: ROLES.STUDENT,
      });
      const { agent: studentCAgent } = await createAuthenticatedAgent(app, {
        username: 'p3_student_c',
        role: ROLES.STUDENT,
      });
      const { agent: studentDAgent, user: studentD } = await createAuthenticatedAgent(app, {
        username: 'p3_student_d',
        role: ROLES.STUDENT,
      });

      const subX = (await adminAgent.post('/api/subjects').send({ name: 'Subject X' })).body;
      const subY = (await adminAgent.post('/api/subjects').send({ name: 'Subject Y' })).body;

      // Enroll A in X, C in Y, D in X (then mark D COMPLETED)
      expect((await studentAAgent.post('/api/enrollments').send({ subjectId: subX.id })).status).toBe(201);
      expect((await studentCAgent.post('/api/enrollments').send({ subjectId: subY.id })).status).toBe(201);
      expect((await studentDAgent.post('/api/enrollments').send({ subjectId: subX.id })).status).toBe(201);

      await getPgPool().query(
        'UPDATE enrollments SET status = $1, completed_at = NOW() WHERE student_id = $2::uuid',
        [ENROLLMENT_STATUSES.COMPLETED, studentD.pgId]
      );

      // A and D create and read posts in Subject X
      const postA = await studentAAgent.post('/api/social/posts').send({
        scope: 'SUBJECT',
        subjectId: subX.id,
        title: 'Subject X Question from A',
        body: 'Help with Lesson 1',
      });
      expect(postA.status).toBe(201);
      expect(postA.body.subject).toMatchObject({ id: subX.id, name: 'Subject X', isArchived: false });

      const postD = await studentDAgent.post('/api/social/posts').send({
        scope: 'SUBJECT',
        subjectId: subX.id,
        title: 'Subject X Tip from Completed Student D',
        body: 'Review weak topics early.',
      });
      expect(postD.status).toBe(201);

      const feedForA = await studentAAgent.get(`/api/social/posts?feed=subject&subjectId=${subX.id}`);
      expect(feedForA.status).toBe(200);
      expect(feedForA.body.items.map((p) => p.id)).toEqual([postD.body.id, postA.body.id]);

      const feedForD = await studentDAgent.get(`/api/social/posts?feed=subject&subjectId=${subX.id}`);
      expect(feedForD.status).toBe(200);
      expect(feedForD.body.items).toHaveLength(2);

      // Subject X posts must NEVER appear in General community feed
      const generalFeed = await studentBAgent.get('/api/social/posts?feed=general');
      expect(generalFeed.status).toBe(200);
      expect(generalFeed.body.items).toEqual([]);

      // Unenrolled B and wrong-subject C get 403 across read, write, edit, and delete
      for (const unauthorizedAgent of [studentBAgent, studentCAgent]) {
        expect((await unauthorizedAgent.get(`/api/social/posts?feed=subject&subjectId=${subX.id}`)).status).toBe(403);
        expect(
          (
            await unauthorizedAgent.post('/api/social/posts').send({
              scope: 'SUBJECT',
              subjectId: subX.id,
              title: 'Unauthorized',
              body: 'Blocked',
            })
          ).status
        ).toBe(403);
        expect((await unauthorizedAgent.get(`/api/social/posts/${postA.body.id}`)).status).toBe(403);
        expect(
          (await unauthorizedAgent.patch(`/api/social/posts/${postA.body.id}`).send({ title: 'No' })).status
        ).toBe(403);
        expect((await unauthorizedAgent.delete(`/api/social/posts/${postA.body.id}`)).status).toBe(403);
      }

      // Soft-delete postA and verify enrollment check STILL runs BEFORE deleted-post 404 check
      expect((await studentAAgent.delete(`/api/social/posts/${postA.body.id}`)).status).toBe(200);
      expect((await studentBAgent.get(`/api/social/posts/${postA.body.id}`)).status).toBe(403);
      expect((await studentCAgent.get(`/api/social/posts/${postA.body.id}`)).status).toBe(403);
      expect((await studentDAgent.get(`/api/social/posts/${postA.body.id}`)).status).toBe(404);

      // Admin cannot use student social endpoints (403)
      expect((await adminAgent.get('/api/social/posts?feed=general')).status).toBe(403);
      expect((await adminAgent.get(`/api/social/posts/${postD.body.id}`)).status).toBe(403);

      // Missing subject on POST returns 404
      expect(
        (
          await studentAAgent.post('/api/social/posts').send({
            scope: 'SUBJECT',
            subjectId: '65f1a2b3c4d5e6f7a8b9c0ff',
            title: 'Missing',
            body: 'Body',
          })
        ).status
      ).toBe(404);

      // Blocked student rejected cleanly with 403
      await getPgPool().query('UPDATE users SET blocked = TRUE WHERE id = $1::uuid', [studentA.pgId]);
      expect((await studentAAgent.get('/api/social/posts?feed=general')).status).toBe(403);
    });
  });

  describe('Subject Archival, Catalog Visibility, Enrollment Blocking & Delete Guard', () => {
    it('archives/unarchives subjects, keeps historical discussions read-only for enrolled students, blocks new enrollments, and enforces ON DELETE RESTRICT 409', async () => {
      const { agent: adminAgent } = await createAuthenticatedAgent(app, {
        username: 'arch_admin',
        role: ROLES.ADMIN,
      });
      const { agent: enrolledAgent } = await createAuthenticatedAgent(app, {
        username: 'arch_enrolled',
        role: ROLES.STUDENT,
      });
      const { agent: unenrolledAgent } = await createAuthenticatedAgent(app, {
        username: 'arch_unenrolled',
        role: ROLES.STUDENT,
      });

      const subEmpty = (await adminAgent.post('/api/subjects').send({ name: 'Disposable Course' })).body;
      const subWithPosts = (await adminAgent.post('/api/subjects').send({ name: 'Persistent Course' })).body;

      // Deleting subject without discussions still succeeds (204)
      expect((await adminAgent.delete(`/api/subjects/${subEmpty.id}`)).status).toBe(204);

      // Enroll student & create discussion post in Persistent Course
      expect((await enrolledAgent.post('/api/enrollments').send({ subjectId: subWithPosts.id })).status).toBe(201);
      const post = (
        await enrolledAgent.post('/api/social/posts').send({
          scope: 'SUBJECT',
          subjectId: subWithPosts.id,
          title: 'Week 1 Discussion',
          body: 'Initial thread before archival',
        })
      ).body;

      // Deleting subject WITH discussion history returns 409 and preserves post
      const deleteConflict = await adminAgent.delete(`/api/subjects/${subWithPosts.id}`);
      expect(deleteConflict.status).toBe(409);
      expect(deleteConflict.body.message).toMatch(/archive/i);

      // Student cannot archive a subject
      expect(
        (await enrolledAgent.patch(`/api/admin/subjects/${subWithPosts.id}/archive`).send({ archived: true })).status
      ).toBe(403);

      // Admin archives subject
      const archiveRes = await adminAgent
        .patch(`/api/admin/subjects/${subWithPosts.id}/archive`)
        .send({ archived: true });
      expect(archiveRes.status).toBe(200);
      expect(archiveRes.body.isArchived).toBe(true);
      expect(archiveRes.body.archivedAt).toEqual(expect.any(String));

      // Public catalog excludes archived subject; admin subject list still includes it
      const publicCatalog = await request(app).get('/api/subjects');
      expect(publicCatalog.status).toBe(200);
      expect(publicCatalog.body.map((s) => s.id)).not.toContain(subWithPosts.id);

      const adminCatalog = await adminAgent.get('/api/admin/subjects');
      expect(adminCatalog.status).toBe(200);
      expect(adminCatalog.body.find((s) => s.id === subWithPosts.id)?.isArchived).toBe(true);

      // Existing enrollment remains intact
      const myEnrollments = await enrolledAgent.get('/api/enrollments/me');
      expect(myEnrollments.status).toBe(200);
      expect(myEnrollments.body.map((e) => e.subjectId)).toContain(subWithPosts.id);

      // New enrollment into archived subject fails with 409
      const blockedEnroll = await unenrolledAgent
        .post('/api/enrollments')
        .send({ subjectId: subWithPosts.id });
      expect(blockedEnroll.status).toBe(409);

      // Enrolled student still reads historical subject feed & single post (200)
      const archivedFeed = await enrolledAgent.get(
        `/api/social/posts?feed=subject&subjectId=${subWithPosts.id}`
      );
      expect(archivedFeed.status).toBe(200);
      expect(archivedFeed.body.items[0].subject.isArchived).toBe(true);
      expect((await enrolledAgent.get(`/api/social/posts/${post.id}`)).status).toBe(200);

      // Mutations inside archived subject fail with 409
      expect(
        (
          await enrolledAgent.post('/api/social/posts').send({
            scope: 'SUBJECT',
            subjectId: subWithPosts.id,
            title: 'Should Fail',
            body: 'Archived subject',
          })
        ).status
      ).toBe(409);
      expect(
        (await enrolledAgent.patch(`/api/social/posts/${post.id}`).send({ title: 'Edit Fail' })).status
      ).toBe(409);
      expect((await enrolledAgent.delete(`/api/social/posts/${post.id}`)).status).toBe(409);

      // Unenrolled student STILL receives 403 on archived subject discussions & posts
      expect(
        (await unenrolledAgent.get(`/api/social/posts?feed=subject&subjectId=${subWithPosts.id}`)).status
      ).toBe(403);
      expect((await unenrolledAgent.get(`/api/social/posts/${post.id}`)).status).toBe(403);

      // Admin unarchives subject -> timestamp cleared & writes reopen
      const unarchiveRes = await adminAgent
        .patch(`/api/admin/subjects/${subWithPosts.id}/archive`)
        .send({ archived: false });
      expect(unarchiveRes.status).toBe(200);
      expect(unarchiveRes.body.isArchived).toBe(false);
      expect(unarchiveRes.body.archivedAt).toBeNull();

      const reopenedEdit = await enrolledAgent
        .patch(`/api/social/posts/${post.id}`)
        .send({ title: 'Reopened Edit' });
      expect(reopenedEdit.status).toBe(200);
    });

    it('does not convert unrelated foreign-key violations into discussion-history 409 conflicts', async () => {
      const pool = getPgPool();
      const fkErr = Object.assign(new Error('unrelated fk error'), {
        code: '23503',
        table: 'some_other_table',
        constraint: 'some_other_table_fkey',
      });
      const spy = vi.spyOn(pool, 'query').mockRejectedValueOnce(fkErr);

      await expect(
        subjectRepository.deleteById('00000000-0000-4000-8000-000000000001')
      ).rejects.toBe(fkErr);

      spy.mockRestore();
    });
  });

  describe('Database Constraints & Updated Timestamp Triggers (0007)', () => {
    it('enforces scope/subject consistency, non-empty/max lengths, archive consistency, RESTRICT FK, and set_updated_at trigger directly in SQL', async () => {
      const { agent: adminAgent } = await createAuthenticatedAgent(app, {
        username: 'sql_admin',
        role: ROLES.ADMIN,
      });
      const { user: student } = await createAuthenticatedAgent(app, {
        username: 'sql_student',
        role: ROLES.STUDENT,
      });
      const sub = (await adminAgent.post('/api/subjects').send({ name: 'SQL Checks' })).body;
      const pool = getPgPool();
      const subRow = (await pool.query('SELECT id FROM subjects WHERE legacy_mongo_id = $1', [sub.id]))
        .rows[0];

      // GENERAL cannot have subject_id
      await expect(
        pool.query(
          "INSERT INTO discussion_posts (author_id, scope, subject_id, title, body) VALUES ($1::uuid, 'GENERAL', $2::uuid, 'Title', 'Body')",
          [student.pgId, subRow.id]
        )
      ).rejects.toMatchObject({ code: '23514' });

      // SUBJECT must have subject_id
      await expect(
        pool.query(
          "INSERT INTO discussion_posts (author_id, scope, subject_id, title, body) VALUES ($1::uuid, 'SUBJECT', NULL, 'Title', 'Body')",
          [student.pgId]
        )
      ).rejects.toMatchObject({ code: '23514' });

      // Blank title or body rejected
      await expect(
        pool.query(
          "INSERT INTO discussion_posts (author_id, scope, title, body) VALUES ($1::uuid, 'GENERAL', '   ', 'Body')",
          [student.pgId]
        )
      ).rejects.toMatchObject({ code: '23514' });

      await expect(
        pool.query(
          "INSERT INTO discussion_posts (author_id, scope, title, body) VALUES ($1::uuid, 'GENERAL', 'Title', '   ')",
          [student.pgId]
        )
      ).rejects.toMatchObject({ code: '23514' });

      // Exceeding VARCHAR lengths rejected
      await expect(
        pool.query(
          "INSERT INTO discussion_posts (author_id, scope, title, body) VALUES ($1::uuid, 'GENERAL', $2, 'Body')",
          [student.pgId, 't'.repeat(181)]
        )
      ).rejects.toMatchObject({ code: '22001' });

      // Subject archival consistency constraint
      await expect(
        pool.query('UPDATE subjects SET is_archived = TRUE, archived_at = NULL WHERE id = $1::uuid', [
          subRow.id,
        ])
      ).rejects.toMatchObject({ code: '23514' });
      await expect(
        pool.query('UPDATE subjects SET is_archived = FALSE, archived_at = NOW() WHERE id = $1::uuid', [
          subRow.id,
        ])
      ).rejects.toMatchObject({ code: '23514' });

      // Insert valid post referencing subject -> direct DELETE FROM subjects fails with 23001 (ON DELETE RESTRICT)
      const inserted = await pool.query(
        "INSERT INTO discussion_posts (author_id, scope, subject_id, title, body, created_at, updated_at) VALUES ($1::uuid, 'SUBJECT', $2::uuid, 'Initial', 'Body', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z') RETURNING id, updated_at",
        [student.pgId, subRow.id]
      );
      await expect(
        pool.query('DELETE FROM subjects WHERE id = $1::uuid', [subRow.id])
      ).rejects.toMatchObject({ code: '23001' });

      // Updating post updates updated_at via trigger
      const updated = await pool.query(
        "UPDATE discussion_posts SET title = 'Edited Title' WHERE id = $1::uuid RETURNING updated_at",
        [inserted.rows[0].id]
      );
      expect(new Date(updated.rows[0].updated_at).getTime()).toBeGreaterThan(
        new Date(inserted.rows[0].updated_at).getTime()
      );
    });
  });

  describe('Archive Concurrency & PostgreSQL Row-Level Serialization', () => {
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
              wait_event AS "waitEvent",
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

        await new Promise((resolve) => setTimeout(resolve, 10));
      }

      throw new Error(
        `Timed out after ${timeoutMs}ms waiting for PostgreSQL lock contention (writerPid=${writerPid}, archivePid=${archivePid})`
      );
    }

    async function runArchiveVsWriterBarrier({ lockMethodName, runArchive, runWriter }) {
      const origSetArchivedById = subjectRepository.setArchivedById;
      const origLockReader = subjectRepository[lockMethodName];

      const archiveLockHeld = createDeferred();
      const writerEnteredLock = createDeferred();
      const releaseArchiveCommit = createDeferred();

      let archivePid = null;
      let writerPid = null;
      let archivePromise = null;
      let writerPromise = null;

      vi.spyOn(subjectRepository, 'setArchivedById').mockImplementationOnce(async (...args) => {
        const options = args[2] || {};
        const pidRes = await options.executor.query('SELECT pg_backend_pid() AS pid');
        archivePid = pidRes.rows[0].pid;
        const result = await origSetArchivedById(...args);
        archiveLockHeld.resolve();
        await releaseArchiveCommit.promise;
        return result;
      });

      vi.spyOn(subjectRepository, lockMethodName).mockImplementationOnce(async (...args) => {
        const options = args[1] || {};
        const pidRes = await options.executor.query('SELECT pg_backend_pid() AS pid');
        writerPid = pidRes.rows[0].pid;
        writerEnteredLock.resolve();
        return origLockReader(...args);
      });

      try {
        archivePromise = Promise.resolve()
          .then(() => runArchive())
          .finally(() => {
            archiveLockHeld.reject(
              new Error('Archive request settled before holding FOR UPDATE subject lock')
            );
          });

        await archiveLockHeld.promise;

        writerPromise = Promise.resolve()
          .then(() => runWriter())
          .finally(() => {
            writerEnteredLock.reject(
              new Error('Writer request settled before reaching FOR SHARE lock query')
            );
          });

        await writerEnteredLock.promise;

        if (!writerPid || !archivePid || writerPid === archivePid) {
          throw new Error(
            `Expected distinct PostgreSQL backend PIDs (writerPid=${writerPid}, archivePid=${archivePid})`
          );
        }

        const lockObservation = await waitForWriterLockWait({ writerPid, archivePid });
        releaseArchiveCommit.resolve();

        const [archiveRes, writerRes] = await Promise.all([archivePromise, writerPromise]);
        return {
          archiveRes,
          writerRes,
          lockObservation: {
            archivePid,
            writerPid,
            waitEventType: lockObservation.waitEventType,
            waitEvent: lockObservation.waitEvent,
            blockingPids: lockObservation.blockingPids,
          },
        };
      } finally {
        releaseArchiveCommit.resolve();
        await Promise.allSettled([archivePromise, writerPromise].filter(Boolean));
        vi.restoreAllMocks();
      }
    }

    it('serializes concurrent archive and discussion creation so archive wins with 409', async () => {
      const { agent: adminAgent } = await createAuthenticatedAgent(app, {
        username: 'conc_create_admin',
        role: ROLES.ADMIN,
      });
      const { agent: studentAgent } = await createAuthenticatedAgent(app, {
        username: 'conc_create_stu',
        role: ROLES.STUDENT,
      });

      const sub = (await adminAgent.post('/api/subjects').send({ name: 'Concurrent Create Sub' })).body;
      expect((await studentAgent.post('/api/enrollments').send({ subjectId: sub.id })).status).toBe(201);

      const { archiveRes, writerRes, lockObservation } = await runArchiveVsWriterBarrier({
        lockMethodName: 'findByLegacyMongoIdForShare',
        runArchive: () => adminAgent.patch(`/api/admin/subjects/${sub.id}/archive`).send({ archived: true }),
        runWriter: () =>
          studentAgent.post('/api/social/posts').send({
            scope: 'SUBJECT',
            subjectId: sub.id,
            title: 'Race Post',
            body: 'Should fail once archive commits',
          }),
      });

      expect(lockObservation.writerPid).not.toBe(lockObservation.archivePid);
      expect(lockObservation.waitEventType).toBe('Lock');
      expect(lockObservation.blockingPids).toContain(lockObservation.archivePid);
      expect(archiveRes.status).toBe(200);
      expect(archiveRes.body.isArchived).toBe(true);
      expect(writerRes.status).toBe(409);

      const subRow = (
        await getPgPool().query(
          'SELECT is_archived FROM subjects WHERE legacy_mongo_id = $1',
          [sub.id]
        )
      ).rows[0];
      expect(subRow.is_archived).toBe(true);

      const countRes = await getPgPool().query(
        `
          SELECT COUNT(*)::int AS count
          FROM discussion_posts dp
          INNER JOIN subjects s ON s.id = dp.subject_id
          WHERE s.legacy_mongo_id = $1
        `,
        [sub.id]
      );
      expect(countRes.rows[0].count).toBe(0);
    });

    it('serializes concurrent archive and discussion editing so archive wins with 409', async () => {
      const { agent: adminAgent } = await createAuthenticatedAgent(app, {
        username: 'conc_edit_admin',
        role: ROLES.ADMIN,
      });
      const { agent: studentAgent } = await createAuthenticatedAgent(app, {
        username: 'conc_edit_stu',
        role: ROLES.STUDENT,
      });

      const sub = (await adminAgent.post('/api/subjects').send({ name: 'Concurrent Edit Sub' })).body;
      expect((await studentAgent.post('/api/enrollments').send({ subjectId: sub.id })).status).toBe(201);
      const post = (
        await studentAgent.post('/api/social/posts').send({
          scope: 'SUBJECT',
          subjectId: sub.id,
          title: 'Original Immutable Title',
          body: 'Original Immutable Body',
        })
      ).body;

      const { archiveRes, writerRes, lockObservation } = await runArchiveVsWriterBarrier({
        lockMethodName: 'findByIdForShare',
        runArchive: () => adminAgent.patch(`/api/admin/subjects/${sub.id}/archive`).send({ archived: true }),
        runWriter: () =>
          studentAgent.patch(`/api/social/posts/${post.id}`).send({
            title: 'Concurrent Tampered Title',
            body: 'Concurrent Tampered Body',
          }),
      });

      expect(lockObservation.writerPid).not.toBe(lockObservation.archivePid);
      expect(lockObservation.waitEventType).toBe('Lock');
      expect(lockObservation.blockingPids).toContain(lockObservation.archivePid);
      expect(archiveRes.status).toBe(200);
      expect(writerRes.status).toBe(409);

      const subRow = (
        await getPgPool().query(
          'SELECT is_archived FROM subjects WHERE legacy_mongo_id = $1',
          [sub.id]
        )
      ).rows[0];
      expect(subRow.is_archived).toBe(true);

      const rowRes = await getPgPool().query(
        'SELECT title, body FROM discussion_posts WHERE id = $1::uuid',
        [post.id]
      );
      expect(rowRes.rows[0]).toEqual({
        title: 'Original Immutable Title',
        body: 'Original Immutable Body',
      });
    });

    it('serializes concurrent archive and discussion deletion so archive wins with 409', async () => {
      const { agent: adminAgent } = await createAuthenticatedAgent(app, {
        username: 'conc_del_admin',
        role: ROLES.ADMIN,
      });
      const { agent: studentAgent } = await createAuthenticatedAgent(app, {
        username: 'conc_del_stu',
        role: ROLES.STUDENT,
      });

      const sub = (await adminAgent.post('/api/subjects').send({ name: 'Concurrent Delete Sub' })).body;
      expect((await studentAgent.post('/api/enrollments').send({ subjectId: sub.id })).status).toBe(201);
      const post = (
        await studentAgent.post('/api/social/posts').send({
          scope: 'SUBJECT',
          subjectId: sub.id,
          title: 'Preserved Post',
          body: 'Should not be soft-deleted after archive wins',
        })
      ).body;

      const { archiveRes, writerRes, lockObservation } = await runArchiveVsWriterBarrier({
        lockMethodName: 'findByIdForShare',
        runArchive: () => adminAgent.patch(`/api/admin/subjects/${sub.id}/archive`).send({ archived: true }),
        runWriter: () => studentAgent.delete(`/api/social/posts/${post.id}`),
      });

      expect(lockObservation.writerPid).not.toBe(lockObservation.archivePid);
      expect(lockObservation.waitEventType).toBe('Lock');
      expect(lockObservation.blockingPids).toContain(lockObservation.archivePid);
      expect(archiveRes.status).toBe(200);
      expect(writerRes.status).toBe(409);

      const subRow = (
        await getPgPool().query(
          'SELECT is_archived FROM subjects WHERE legacy_mongo_id = $1',
          [sub.id]
        )
      ).rows[0];
      expect(subRow.is_archived).toBe(true);

      const rowRes = await getPgPool().query(
        'SELECT deleted_at, deleted_by FROM discussion_posts WHERE id = $1::uuid',
        [post.id]
      );
      expect(rowRes.rows[0]).toEqual({
        deleted_at: null,
        deleted_by: null,
      });
    });

    it('serializes concurrent archive and enrollment creation so archive wins with 409', async () => {
      const { agent: adminAgent } = await createAuthenticatedAgent(app, {
        username: 'conc_enroll_admin',
        role: ROLES.ADMIN,
      });
      const { agent: studentAgent, user: student } = await createAuthenticatedAgent(app, {
        username: 'conc_enroll_stu',
        role: ROLES.STUDENT,
      });

      const sub = (await adminAgent.post('/api/subjects').send({ name: 'Concurrent Enroll Sub' })).body;

      const { archiveRes, writerRes, lockObservation } = await runArchiveVsWriterBarrier({
        lockMethodName: 'findByIdForShare',
        runArchive: () => adminAgent.patch(`/api/admin/subjects/${sub.id}/archive`).send({ archived: true }),
        runWriter: () => studentAgent.post('/api/enrollments').send({ subjectId: sub.id }),
      });

      expect(lockObservation.writerPid).not.toBe(lockObservation.archivePid);
      expect(lockObservation.waitEventType).toBe('Lock');
      expect(lockObservation.blockingPids).toContain(lockObservation.archivePid);
      expect(archiveRes.status).toBe(200);
      expect(archiveRes.body.isArchived).toBe(true);
      expect(writerRes.status).toBe(409);

      const subRow = (
        await getPgPool().query(
          'SELECT is_archived FROM subjects WHERE legacy_mongo_id = $1',
          [sub.id]
        )
      ).rows[0];
      expect(subRow.is_archived).toBe(true);

      const countRes = await getPgPool().query(
        `
          SELECT COUNT(*)::int AS count
          FROM enrollments e
          INNER JOIN subjects s ON s.id = e.subject_id
          WHERE e.student_id = $1::uuid
            AND s.legacy_mongo_id = $2
        `,
        [student.pgId, sub.id]
      );
      expect(countRes.rows[0].count).toBe(0);
    });

    it('handles unbarriered simultaneous Promise.all archival, discussion writes, and enrollments without deadlocks or post-archive leaks', async () => {
      const { agent: adminAgent } = await createAuthenticatedAgent(app, {
        username: 'burst_admin',
        role: ROLES.ADMIN,
      });
      const { agent: enrolledAgent } = await createAuthenticatedAgent(app, {
        username: 'burst_enrolled',
        role: ROLES.STUDENT,
      });
      const { agent: newcomerAgent, user: newcomer } = await createAuthenticatedAgent(app, {
        username: 'burst_newcomer',
        role: ROLES.STUDENT,
      });

      const sub = (await adminAgent.post('/api/subjects').send({ name: 'Burst Race Sub' })).body;
      expect((await enrolledAgent.post('/api/enrollments').send({ subjectId: sub.id })).status).toBe(201);

      const editTarget = (
        await enrolledAgent.post('/api/social/posts').send({
          scope: 'SUBJECT',
          subjectId: sub.id,
          title: 'Initial Burst Edit',
          body: 'Initial body',
        })
      ).body;
      const deleteTarget = (
        await enrolledAgent.post('/api/social/posts').send({
          scope: 'SUBJECT',
          subjectId: sub.id,
          title: 'Initial Burst Delete',
          body: 'Initial body',
        })
      ).body;

      const [archiveRes, createRes, editRes, deleteRes, enrollRes] = await Promise.all([
        adminAgent.patch(`/api/admin/subjects/${sub.id}/archive`).send({ archived: true }),
        enrolledAgent.post('/api/social/posts').send({
          scope: 'SUBJECT',
          subjectId: sub.id,
          title: 'Burst Created Post',
          body: 'Body',
        }),
        enrolledAgent.patch(`/api/social/posts/${editTarget.id}`).send({ title: 'Burst Updated' }),
        enrolledAgent.delete(`/api/social/posts/${deleteTarget.id}`),
        newcomerAgent.post('/api/enrollments').send({ subjectId: sub.id }),
      ]);

      expect(archiveRes.status).toBe(200);
      expect([201, 409]).toContain(createRes.status);
      expect([200, 409]).toContain(editRes.status);
      expect([200, 409]).toContain(deleteRes.status);
      expect([201, 409]).toContain(enrollRes.status);

      const subRow = (
        await getPgPool().query(
          'SELECT id, is_archived, archived_at FROM subjects WHERE legacy_mongo_id = $1',
          [sub.id]
        )
      ).rows[0];
      expect(subRow.is_archived).toBe(true);
      expect(subRow.archived_at).not.toBeNull();

      // Any enrollment/write that lost the lock must not exist in DB; any that won must precede or occur before archive release.
      const newcomerEnrollment = await getPgPool().query(
        'SELECT enrolled_at FROM enrollments WHERE student_id = $1::uuid AND subject_id = $2::uuid',
        [newcomer.pgId, subRow.id]
      );
      if (enrollRes.status === 409) {
        expect(newcomerEnrollment.rows).toHaveLength(0);
      } else {
        expect(newcomerEnrollment.rows).toHaveLength(1);
      }

      if (createRes.status === 409) {
        const createdRows = await getPgPool().query(
          "SELECT 1 FROM discussion_posts WHERE subject_id = $1::uuid AND title = 'Burst Created Post'",
          [subRow.id]
        );
        expect(createdRows.rows).toHaveLength(0);
      }

      if (deleteRes.status === 409) {
        const deletedRow = await getPgPool().query(
          'SELECT deleted_at FROM discussion_posts WHERE id = $1::uuid',
          [deleteTarget.id]
        );
        expect(deletedRow.rows[0].deleted_at).toBeNull();
      }
    });
  });
});
