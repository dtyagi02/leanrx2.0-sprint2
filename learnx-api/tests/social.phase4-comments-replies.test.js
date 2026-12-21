import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { closePgPool, getPgPool } from '../src/config/postgres.js';
import { ROLES } from '../src/modules/identity/identity.constants.js';
import { ENROLLMENT_STATUSES } from '../src/modules/enrollments/enrollment.constants.js';
import { createAuthenticatedAgent } from './helpers/authTestHelper.js';
import { clearPgUsers } from './helpers/pgIdentityTestHelper.js';

describe('Social Phase 4: Comments & One-Level Replies Integration', () => {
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

  describe('General Post Comments & 1-Level Replies Lifecycle', () => {
    it('supports creating, reading, replying, editing, soft-deleting, and placeholder rendering without nesting > 1', async () => {
      const { agent: aliceAgent, user: alice } = await createAuthenticatedAgent(app, {
        username: 'c_alice',
        name: 'Alice',
        role: ROLES.STUDENT,
      });
      const { agent: bobAgent, user: bob } = await createAuthenticatedAgent(app, {
        username: 'c_bob',
        name: 'Bob',
        role: ROLES.STUDENT,
      });

      const post = (
        await aliceAgent.post('/api/social/posts').send({
          scope: 'GENERAL',
          title: 'Phase 4 Post',
          body: 'Let us discuss SQL triggers.',
        })
      ).body;

      // Empty, overlong, and unknown-field validation
      expect(
        (await aliceAgent.post(`/api/social/posts/${post.id}/comments`).send({ body: '   ' })).status
      ).toBe(400);
      expect(
        (await aliceAgent.post(`/api/social/posts/${post.id}/comments`).send({ body: 'a'.repeat(2001) })).status
      ).toBe(400);
      expect(
        (
          await aliceAgent.post(`/api/social/posts/${post.id}/comments`).send({
            body: 'Spoofed',
            authorId: bob.id,
          })
        ).status
      ).toBe(400);
      expect((await aliceAgent.get('/api/social/posts/not-a-uuid/comments')).status).toBe(400);

      // Top-level Comment 1 by Alice & Comment 2 by Bob
      const c1 = await aliceAgent.post(`/api/social/posts/${post.id}/comments`).send({
        body: '  Top comment 1  ',
      });
      expect(c1.status).toBe(201);
      expect(c1.body).toMatchObject({
        postId: post.id,
        parentCommentId: null,
        body: 'Top comment 1',
        isDeleted: false,
        isAuthor: true,
        canReply: true,
        replies: [],
        author: { id: alice.id, username: 'c_alice' },
      });

      const c2 = await aliceAgent.post(`/api/social/posts/${post.id}/comments`).send({
        body: 'Top comment 2 (will be omitted when deleted without replies)',
      });
      expect(c2.status).toBe(201);

      // Bob replies to Comment 1 via POST /api/social/comments/:commentId/replies
      const r1 = await bobAgent.post(`/api/social/comments/${c1.body.id}/replies`).send({
        body: '  Reply 1.1 from Bob  ',
      });
      expect(r1.status).toBe(201);
      expect(r1.body).toMatchObject({
        postId: post.id,
        parentCommentId: c1.body.id,
        body: 'Reply 1.1 from Bob',
        isDeleted: false,
        isAuthor: true,
        canReply: false,
        author: { id: bob.id, username: 'c_bob' },
      });

      // Alice replies to Comment 1 as well
      const r2 = await aliceAgent.post(`/api/social/comments/${c1.body.id}/replies`).send({
        body: 'Reply 1.2 from Alice',
      });
      expect(r2.status).toBe(201);

      // Reply-to-reply rejected via BOTH routes
      const nestedViaReplyEndpoint = await aliceAgent
        .post(`/api/social/comments/${r1.body.id}/replies`)
        .send({ body: 'Nested attempt' });
      expect(nestedViaReplyEndpoint.status).toBe(400);
      expect(nestedViaReplyEndpoint.body.message).toMatch(/one level/i);

      const nestedViaCommentEndpoint = await aliceAgent
        .post(`/api/social/posts/${post.id}/comments`)
        .send({ body: 'Nested attempt 2', parentCommentId: r1.body.id });
      expect(nestedViaCommentEndpoint.status).toBe(400);

      // Post commentsCount updated accurately (4 active comments/replies)
      const postRes = await aliceAgent.get(`/api/social/posts/${post.id}`);
      expect(postRes.body.commentsCount).toBe(4);

      // Author-only edit enforcement on comment and reply
      expect(
        (await bobAgent.patch(`/api/social/comments/${c1.body.id}`).send({ body: 'Hijack' })).status
      ).toBe(403);
      expect(
        (await aliceAgent.patch(`/api/social/comments/${r1.body.id}`).send({ body: 'Hijack reply' })).status
      ).toBe(403);

      // Edit Comment 1 then delete Reply 1.1 while parent stays active
      const editedReply = await bobAgent
        .patch(`/api/social/comments/${r1.body.id}`)
        .send({ body: 'Updated Reply 1.1' });
      expect(editedReply.status).toBe(200);
      expect(editedReply.body.body).toBe('Updated Reply 1.1');

      expect((await bobAgent.delete(`/api/social/comments/${c1.body.id}`)).status).toBe(403);
      expect((await aliceAgent.delete(`/api/social/comments/${c2.body.id}`)).status).toBe(200);
      expect((await bobAgent.delete(`/api/social/comments/${r1.body.id}`)).status).toBe(200);

      const listBeforeParentDelete = await aliceAgent.get(`/api/social/posts/${post.id}/comments`);
      expect(listBeforeParentDelete.status).toBe(200);
      expect(listBeforeParentDelete.body.items).toHaveLength(1);
      expect(listBeforeParentDelete.body.items[0].replies.map((r) => r.body)).toEqual([
        'Reply 1.2 from Alice',
      ]);

      // Delete Comment 1 -> entire reply thread is soft-deleted and hidden without [deleted] placeholder
      expect((await aliceAgent.delete(`/api/social/comments/${c1.body.id}`)).status).toBe(200);

      // Deleted parent rejects edits, deletes, and new replies; remaining reply also hidden
      expect((await aliceAgent.patch(`/api/social/comments/${c1.body.id}`).send({ body: 'Nope' })).status).toBe(404);
      expect((await aliceAgent.delete(`/api/social/comments/${c1.body.id}`)).status).toBe(404);
      expect(
        (await aliceAgent.patch(`/api/social/comments/${r2.body.id}`).send({ body: 'Nope reply' })).status
      ).toBe(404);
      expect(
        (await bobAgent.post(`/api/social/comments/${c1.body.id}/replies`).send({ body: 'Reply after delete' })).status
      ).toBe(400);

      const listRes = await bobAgent.get(`/api/social/posts/${post.id}/comments`);
      expect(listRes.status).toBe(200);
      expect(listRes.body.items).toEqual([]);

      const postAfterThreadDelete = await aliceAgent.get(`/api/social/posts/${post.id}`);
      expect(postAfterThreadDelete.body.commentsCount).toBe(0);

      // DB rows retain soft-delete metadata and original bodies without placeholders for audit/investigation
      const dbRows = await getPgPool().query(
        'SELECT id, body, deleted_at, deleted_by FROM discussion_comments WHERE id = ANY($1::uuid[])',
        [[c1.body.id, r2.body.id]]
      );
      for (const row of dbRows.rows) {
        expect(row.deleted_at).not.toBeNull();
        expect(row.deleted_by).toBe(alice.pgId);
        expect(row.body).not.toBe('[deleted]');
      }
    });

    it('rejects new comments and replies on soft-deleted posts and cross-post parent comments', async () => {
      const { agent: aliceAgent } = await createAuthenticatedAgent(app, {
        username: 'c_delpost_alice',
        role: ROLES.STUDENT,
      });

      const post1 = (
        await aliceAgent.post('/api/social/posts').send({
          scope: 'GENERAL',
          title: 'Post 1',
          body: 'Body 1',
        })
      ).body;
      const post2 = (
        await aliceAgent.post('/api/social/posts').send({
          scope: 'GENERAL',
          title: 'Post 2',
          body: 'Body 2',
        })
      ).body;

      const commentOnPost1 = (
        await aliceAgent.post(`/api/social/posts/${post1.id}/comments`).send({ body: 'Comment on P1' })
      ).body;

      // Cross-post parentCommentId rejected
      const crossPostReply = await aliceAgent
        .post(`/api/social/posts/${post2.id}/comments`)
        .send({ body: 'Wrong post parent', parentCommentId: commentOnPost1.id });
      expect(crossPostReply.status).toBe(400);

      // Soft-delete Post 1 -> reading/commenting/replying returns 404
      expect((await aliceAgent.delete(`/api/social/posts/${post1.id}`)).status).toBe(200);
      expect((await aliceAgent.get(`/api/social/posts/${post1.id}/comments`)).status).toBe(404);
      expect(
        (await aliceAgent.post(`/api/social/posts/${post1.id}/comments`).send({ body: 'After delete' })).status
      ).toBe(404);
      expect(
        (await aliceAgent.post(`/api/social/comments/${commentOnPost1.id}/replies`).send({ body: 'Reply after post delete' })).status
      ).toBe(404);
    });
  });

  describe('Subject Discussion Comments Enrollment, RBAC & Archival Rules', () => {
    it('enforces enrollment isolation (A/D allowed, B/C 403), blocks ADMIN/blocked users, and keeps archived subjects read-only (409)', async () => {
      const { agent: adminAgent } = await createAuthenticatedAgent(app, {
        username: 'c_admin',
        role: ROLES.ADMIN,
      });
      const { agent: studentAAgent, user: studentA } = await createAuthenticatedAgent(app, {
        username: 'c_stu_a',
        role: ROLES.STUDENT,
      });
      const { agent: studentBAgent } = await createAuthenticatedAgent(app, {
        username: 'c_stu_b',
        role: ROLES.STUDENT,
      });
      const { agent: studentCAgent } = await createAuthenticatedAgent(app, {
        username: 'c_stu_c',
        role: ROLES.STUDENT,
      });
      const { agent: studentDAgent, user: studentD } = await createAuthenticatedAgent(app, {
        username: 'c_stu_d',
        role: ROLES.STUDENT,
      });

      const subX = (await adminAgent.post('/api/subjects').send({ name: 'Course X' })).body;
      const subY = (await adminAgent.post('/api/subjects').send({ name: 'Course Y' })).body;

      expect((await studentAAgent.post('/api/enrollments').send({ subjectId: subX.id })).status).toBe(201);
      expect((await studentCAgent.post('/api/enrollments').send({ subjectId: subY.id })).status).toBe(201);
      expect((await studentDAgent.post('/api/enrollments').send({ subjectId: subX.id })).status).toBe(201);
      await getPgPool().query(
        'UPDATE enrollments SET status = $1, completed_at = NOW() WHERE student_id = $2::uuid',
        [ENROLLMENT_STATUSES.COMPLETED, studentD.pgId]
      );

      const postX = (
        await studentAAgent.post('/api/social/posts').send({
          scope: 'SUBJECT',
          subjectId: subX.id,
          title: 'Course X Topic Thread',
          body: 'Discuss here',
        })
      ).body;

      const commentX = await studentAAgent.post(`/api/social/posts/${postX.id}/comments`).send({
        body: 'Comment by A',
      });
      expect(commentX.status).toBe(201);

      const replyD = await studentDAgent
        .post(`/api/social/comments/${commentX.body.id}/replies`)
        .send({ body: 'Reply by Completed Student D' });
      expect(replyD.status).toBe(201);

      expect((await studentDAgent.get(`/api/social/posts/${postX.id}/comments`)).status).toBe(200);

      // Unenrolled B and wrong-subject C get 403 on all endpoints
      for (const unauthStudent of [studentBAgent, studentCAgent]) {
        expect((await unauthStudent.get(`/api/social/posts/${postX.id}/comments`)).status).toBe(403);
        expect(
          (await unauthStudent.post(`/api/social/posts/${postX.id}/comments`).send({ body: 'No' })).status
        ).toBe(403);
        expect(
          (await unauthStudent.post(`/api/social/comments/${commentX.body.id}/replies`).send({ body: 'No' })).status
        ).toBe(403);
        expect(
          (await unauthStudent.patch(`/api/social/comments/${commentX.body.id}`).send({ body: 'No' })).status
        ).toBe(403);
        expect((await unauthStudent.delete(`/api/social/comments/${commentX.body.id}`)).status).toBe(403);
      }

      // Admin forbidden from student comment endpoints
      expect((await adminAgent.get(`/api/social/posts/${postX.id}/comments`)).status).toBe(403);
      expect((await adminAgent.post(`/api/social/posts/${postX.id}/comments`).send({ body: 'Admin' })).status).toBe(403);
      expect((await adminAgent.post(`/api/social/comments/${commentX.body.id}/replies`).send({ body: 'Admin' })).status).toBe(403);
      expect((await adminAgent.patch(`/api/social/comments/${commentX.body.id}`).send({ body: 'Admin' })).status).toBe(403);
      expect((await adminAgent.delete(`/api/social/comments/${commentX.body.id}`)).status).toBe(403);

      // Archive Subject X -> A & D retain read access (200), writes return 409, unenrolled B/C still 403
      expect(
        (await adminAgent.patch(`/api/admin/subjects/${subX.id}/archive`).send({ archived: true })).status
      ).toBe(200);

      const archivedRead = await studentAAgent.get(`/api/social/posts/${postX.id}/comments`);
      expect(archivedRead.status).toBe(200);
      expect(archivedRead.body.items[0].replies).toHaveLength(1);

      expect(
        (await studentAAgent.post(`/api/social/posts/${postX.id}/comments`).send({ body: 'Archived fail' })).status
      ).toBe(409);
      expect(
        (await studentAAgent.post(`/api/social/comments/${commentX.body.id}/replies`).send({ body: 'Archived reply fail' })).status
      ).toBe(409);
      expect(
        (await studentAAgent.patch(`/api/social/comments/${commentX.body.id}`).send({ body: 'Archived edit fail' })).status
      ).toBe(409);
      expect((await studentAAgent.delete(`/api/social/comments/${commentX.body.id}`)).status).toBe(409);

      expect((await studentBAgent.get(`/api/social/posts/${postX.id}/comments`)).status).toBe(403);
      expect(
        (await studentBAgent.post(`/api/social/comments/${commentX.body.id}/replies`).send({ body: 'No' })).status
      ).toBe(403);

      // Blocked student rejected cleanly with 403
      await getPgPool().query('UPDATE users SET blocked = TRUE WHERE id = $1::uuid', [studentA.pgId]);
      expect((await studentAAgent.get(`/api/social/posts/${postX.id}/comments`)).status).toBe(403);
    });
  });

  describe('Pagination, Batched Reply Loading (No N+1) & DB Constraints', () => {
    it('paginates deterministically with {createdAt, id} cursor in 2 batched comment queries and omits deleted childless comments cleanly', async () => {
      const { agent: aliceAgent } = await createAuthenticatedAgent(app, {
        username: 'c_page_alice',
        role: ROLES.STUDENT,
      });

      const post = (
        await aliceAgent.post('/api/social/posts').send({
          scope: 'GENERAL',
          title: 'Paginated Thread',
          body: 'Many comments here',
        })
      ).body;

      const createdComments = [];
      for (let i = 1; i <= 4; i += 1) {
        const res = await aliceAgent
          .post(`/api/social/posts/${post.id}/comments`)
          .send({ body: `Comment #${i}` });
        createdComments.push(res.body);
        await aliceAgent
          .post(`/api/social/comments/${res.body.id}/replies`)
          .send({ body: `Reply for #${i}` });
      }

      // Soft-delete Comment #2 -> hides Comment #2 and its reply thread completely without placeholders
      await aliceAgent.delete(`/api/social/comments/${createdComments[1].id}`);

      const pool = getPgPool();
      const querySpy = vi.spyOn(pool, 'query');

      const page1 = await aliceAgent.get(`/api/social/posts/${post.id}/comments?limit=2`);
      expect(page1.status).toBe(200);
      expect(page1.body.items).toHaveLength(2);
      expect(page1.body.hasNextPage).toBe(true);
      expect(page1.body.items.map((c) => c.body)).toEqual(['Comment #1', 'Comment #3']);
      expect(page1.body.items[0].replies).toHaveLength(1);

      // Verify batched loading (1 top-level query + 1 batched replies query on discussion_comments c, regardless of N)
      const commentTableQueries = querySpy.mock.calls.filter(([sql]) =>
        String(sql).includes('FROM discussion_comments c')
      );
      expect(commentTableQueries).toHaveLength(2);

      const page2 = await aliceAgent.get(
        `/api/social/posts/${post.id}/comments?limit=2&cursor=${encodeURIComponent(page1.body.nextCursor)}`
      );
      expect(page2.status).toBe(200);
      expect(page2.body.items.map((c) => c.body)).toEqual(['Comment #4']);
      expect(page2.body.hasNextPage).toBe(false);
      expect(page2.body.nextCursor).toBeNull();

      expect((await aliceAgent.get(`/api/social/posts/${post.id}/comments?cursor=bad`)).status).toBe(400);
    });

    it('enforces single reply depth, same-post FK, non-empty/max body length, and updated_at trigger directly in PostgreSQL', async () => {
      const { agent: aliceAgent, user: alice } = await createAuthenticatedAgent(app, {
        username: 'c_sql_alice',
        role: ROLES.STUDENT,
      });

      const postA = (
        await aliceAgent.post('/api/social/posts').send({
          scope: 'GENERAL',
          title: 'SQL Thread A',
          body: 'Body A',
        })
      ).body;
      const postB = (
        await aliceAgent.post('/api/social/posts').send({
          scope: 'GENERAL',
          title: 'SQL Thread B',
          body: 'Body B',
        })
      ).body;

      const pool = getPgPool();

      // Insert top-level comment & valid 1-level reply directly
      const top = (
        await pool.query(
          "INSERT INTO discussion_comments (post_id, author_id, body, created_at, updated_at) VALUES ($1::uuid, $2::uuid, 'Top', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z') RETURNING id, updated_at",
          [postA.id, alice.pgId]
        )
      ).rows[0];

      const reply = (
        await pool.query(
          "INSERT INTO discussion_comments (post_id, parent_comment_id, author_id, body) VALUES ($1::uuid, $2::uuid, $3::uuid, 'Reply') RETURNING id",
          [postA.id, top.id, alice.pgId]
        )
      ).rows[0];

      // Trigger rejects reply-to-reply (depth > 1)
      await expect(
        pool.query(
          "INSERT INTO discussion_comments (post_id, parent_comment_id, author_id, body) VALUES ($1::uuid, $2::uuid, $3::uuid, 'Nested Reply')",
          [postA.id, reply.id, alice.pgId]
        )
      ).rejects.toMatchObject({ code: '23514' });

      // Composite FK rejects cross-post parent_comment_id
      await expect(
        pool.query(
          "INSERT INTO discussion_comments (post_id, parent_comment_id, author_id, body) VALUES ($1::uuid, $2::uuid, $3::uuid, 'Cross post')",
          [postB.id, top.id, alice.pgId]
        )
      ).rejects.toMatchObject({ code: '23503' });

      // Check constraints reject whitespace body and oversized body
      await expect(
        pool.query(
          "INSERT INTO discussion_comments (post_id, author_id, body) VALUES ($1::uuid, $2::uuid, '   ')",
          [postA.id, alice.pgId]
        )
      ).rejects.toMatchObject({ code: '23514' });

      await expect(
        pool.query(
          'INSERT INTO discussion_comments (post_id, author_id, body) VALUES ($1::uuid, $2::uuid, $3)',
          [postA.id, alice.pgId, 'x'.repeat(2001)]
        )
      ).rejects.toMatchObject({ code: '22001' });

      // Trigger rejects mutating parent_comment_id or post_id on update
      await expect(
        pool.query('UPDATE discussion_comments SET parent_comment_id = NULL WHERE id = $1::uuid', [
          reply.id,
        ])
      ).rejects.toMatchObject({ code: '23514' });

      // set_updated_at updates updated_at on body update
      const updated = (
        await pool.query(
          "UPDATE discussion_comments SET body = 'Top Edited' WHERE id = $1::uuid RETURNING updated_at",
          [top.id]
        )
      ).rows[0];
      expect(new Date(updated.updated_at).getTime()).toBeGreaterThan(
        new Date(top.updated_at).getTime()
      );
    });
  });
});
