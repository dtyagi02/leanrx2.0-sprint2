import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { closePgPool, getPgPool } from '../src/config/postgres.js';
import { ENROLLMENT_STATUSES } from '../src/modules/enrollments/enrollment.constants.js';
import { ROLES } from '../src/modules/identity/identity.constants.js';
import { createAuthenticatedAgent } from './helpers/authTestHelper.js';
import { clearPgUsers } from './helpers/pgIdentityTestHelper.js';

describe('Social Phase 6: Personalized Feeds, Search, Pagination & Profile PostsCount', () => {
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

  async function createSubjectAndEnroll(enrollmentsSpec = [], suffix = '') {
    const tag = suffix || `${Date.now()}_${Math.random().toString(16).slice(2, 6)}`;
    const { agent: adminAgent } = await createAuthenticatedAgent(app, {
      username: `p6_admin_${tag}`,
      role: ROLES.ADMIN,
    });
    const subRes = await adminAgent.post('/api/subjects').send({
      name: `Phase 6 Subject ${tag}`,
      description: 'Feed isolation course',
    });
    expect(subRes.status).toBe(201);
    const subject = subRes.body;

    const pool = getPgPool();
    const subjectPgId = (
      await pool.query('SELECT id FROM subjects WHERE legacy_mongo_id = $1', [subject.id])
    ).rows[0].id;

    for (const { agent, user, status } of enrollmentsSpec) {
      const enrollRes = await agent.post('/api/enrollments').send({ subjectId: subject.id });
      expect(enrollRes.status).toBe(201);
      if (status && status !== ENROLLMENT_STATUSES.ENROLLED) {
        await pool.query(
          'UPDATE enrollments SET status = $1 WHERE student_id = $2::uuid AND subject_id = $3::uuid',
          [status, user.pgId, subjectPgId]
        );
      }
    }

    return { adminAgent, subject, subjectPgId };
  }

  describe('Feed Modes, Privacy Isolation, Archived Access & Profile postsCount', () => {
    it('enforces general default, following isolation, completed enrollment, archived reads, and viewer-scoped postsCount without leakage', async () => {
      const { agent: aliceAgent, user: alice } = await createAuthenticatedAgent(app, {
        username: 'p6_alice',
        name: 'Alice Author',
        role: ROLES.STUDENT,
      });
      const { agent: bobAgent, user: bob } = await createAuthenticatedAgent(app, {
        username: 'p6_bob',
        name: 'Bob Unenrolled',
        role: ROLES.STUDENT,
      });
      const { agent: carolAgent, user: carol } = await createAuthenticatedAgent(app, {
        username: 'p6_carol',
        name: 'Carol Completed',
        role: ROLES.STUDENT,
      });
      const { agent: daveAgent, user: dave } = await createAuthenticatedAgent(app, {
        username: 'p6_dave',
        name: 'Dave Unfollowed',
        role: ROLES.STUDENT,
      });

      const { adminAgent, subject: subX } = await createSubjectAndEnroll(
        [
          { agent: aliceAgent, user: alice, status: ENROLLMENT_STATUSES.ENROLLED },
          { agent: carolAgent, user: carol, status: ENROLLMENT_STATUSES.COMPLETED },
          { agent: daveAgent, user: dave, status: ENROLLMENT_STATUSES.ENROLLED },
        ],
        'X'
      );
      const { subject: subY } = await createSubjectAndEnroll(
        [{ agent: bobAgent, user: bob, status: ENROLLMENT_STATUSES.ENROLLED }],
        'Y'
      );

      // Bob & Carol follow Alice (neither follows Dave)
      expect((await bobAgent.post(`/api/social/follows/${alice.id}`)).status).toBe(200);
      expect((await carolAgent.post(`/api/social/follows/${alice.id}`)).status).toBe(200);

      // Alice creates 1 GENERAL post + 2 SUBJECT X posts; Dave creates 1 GENERAL post
      const aliceGen = (
        await aliceAgent.post('/api/social/posts').send({
          scope: 'GENERAL',
          title: 'Alice Public Note',
          body: 'General tips for everyone',
        })
      ).body;
      const aliceSubj1 = (
        await aliceAgent.post('/api/social/posts').send({
          scope: 'SUBJECT',
          subjectId: subX.id,
          title: 'Subject X Secret 1',
          body: 'Enrolled only insight one',
        })
      ).body;
      const aliceSubj2 = (
        await aliceAgent.post('/api/social/posts').send({
          scope: 'SUBJECT',
          subjectId: subX.id,
          title: 'Subject X Secret 2',
          body: 'Enrolled only insight two',
        })
      ).body;
      const daveGen = (
        await daveAgent.post('/api/social/posts').send({
          scope: 'GENERAL',
          title: 'Dave Unfollowed Note',
          body: 'Should not appear in following feed',
        })
      ).body;

      // Default GET /api/social/posts -> general feed (GENERAL only, excludes SUBJECT X)
      const defaultFeed = await bobAgent.get('/api/social/posts');
      expect(defaultFeed.status).toBe(200);
      expect(defaultFeed.body.items.map((p) => p.id).sort()).toEqual([aliceGen.id, daveGen.id].sort());
      expect(defaultFeed.body.hasNextPage).toBe(false);
      expect(defaultFeed.body.nextCursor).toBeNull();
      expect(defaultFeed.body.items[0]).toMatchObject({
        scope: 'GENERAL',
        subjectId: null,
        likesCount: 0,
        commentsCount: 0,
        likedByMe: false,
      });

      // Following feed for unenrolled Bob: sees ONLY Alice's GENERAL post (limit=1 check proves zero metadata leakage!)
      const bobFollowing = await bobAgent.get('/api/social/posts?feed=following&limit=1');
      expect(bobFollowing.status).toBe(200);
      expect(bobFollowing.body.items.map((p) => p.id)).toEqual([aliceGen.id]);
      expect(bobFollowing.body.hasNextPage).toBe(false);
      expect(bobFollowing.body.nextCursor).toBeNull();

      // Following feed for COMPLETED Carol: sees Alice's GENERAL + both SUBJECT X posts, excludes Dave
      const carolFollowing = await carolAgent.get('/api/social/posts?feed=following');
      expect(carolFollowing.status).toBe(200);
      expect(carolFollowing.body.items.map((p) => p.id)).toEqual([
        aliceSubj2.id,
        aliceSubj1.id,
        aliceGen.id,
      ]);

      // Subject feed: Bob enrolled only in Y gets 403 on X; COMPLETED Carol gets 200 on X
      expect((await bobAgent.get(`/api/social/posts?feed=subject&subjectId=${subX.id}`)).status).toBe(
        403
      );
      expect((await bobAgent.get(`/api/social/posts?feed=subject&subjectId=${subY.id}`)).status).toBe(
        200
      );
      const carolSubj = await carolAgent.get(`/api/social/posts?feed=subject&subjectId=${subX.id}`);
      expect(carolSubj.status).toBe(200);
      expect(carolSubj.body.items.map((p) => p.id)).toEqual([aliceSubj2.id, aliceSubj1.id]);

      // Author feed & Profile postsCount privacy
      const bobViewingAlice = await bobAgent.get(`/api/social/posts?feed=author&authorId=${alice.id}`);
      expect(bobViewingAlice.status).toBe(200);
      expect(bobViewingAlice.body.items.map((p) => p.id)).toEqual([aliceGen.id]);

      const carolViewingAlice = await carolAgent.get(
        `/api/social/posts?feed=author&authorId=${alice.id}`
      );
      expect(carolViewingAlice.status).toBe(200);
      expect(carolViewingAlice.body.items.map((p) => p.id)).toEqual([
        aliceSubj2.id,
        aliceSubj1.id,
        aliceGen.id,
      ]);

      const bobProfileOfAlice = await bobAgent.get(`/api/social/profiles/${alice.id}`);
      expect(bobProfileOfAlice.status).toBe(200);
      expect(bobProfileOfAlice.body.postsCount).toBe(1);

      const carolProfileOfAlice = await carolAgent.get(`/api/social/profiles/${alice.id}`);
      expect(carolProfileOfAlice.status).toBe(200);
      expect(carolProfileOfAlice.body.postsCount).toBe(3);

      const aliceOwnProfile = await aliceAgent.get('/api/social/profiles/me');
      expect(aliceOwnProfile.status).toBe(200);
      expect(aliceOwnProfile.body.postsCount).toBe(3);

      // Archive Subject X -> COMPLETED Carol still reads X posts via subject, following, and author with isArchived: true
      expect(
        (await adminAgent.patch(`/api/admin/subjects/${subX.id}/archive`).send({ archived: true }))
          .status
      ).toBe(200);

      const archivedAuthorRes = await carolAgent.get(
        `/api/social/posts?feed=author&authorId=${alice.id}`
      );
      expect(archivedAuthorRes.status).toBe(200);
      const archivedPost = archivedAuthorRes.body.items.find((p) => p.id === aliceSubj1.id);
      expect(archivedPost.subject).toMatchObject({ id: subX.id, isArchived: true });

      const archivedFollowRes = await carolAgent.get('/api/social/posts?feed=following');
      expect(archivedFollowRes.status).toBe(200);
      expect(archivedFollowRes.body.items.map((p) => p.id)).toContain(aliceSubj1.id);
    });

    it('handles null-author posts, blocked/admin author exclusion, invalid params, and blocked/ADMIN viewers', async () => {
      const { agent: aliceAgent, user: alice } = await createAuthenticatedAgent(app, {
        username: 'p6_null_alice',
        role: ROLES.STUDENT,
      });
      const { agent: viewerAgent, user: viewer } = await createAuthenticatedAgent(app, {
        username: 'p6_null_viewer',
        role: ROLES.STUDENT,
      });
      const { agent: blockedAuthorAgent, user: blockedAuthor } = await createAuthenticatedAgent(app, {
        username: 'p6_blocked_author',
        role: ROLES.STUDENT,
      });
      const { adminAgent, subject } = await createSubjectAndEnroll(
        [
          { agent: aliceAgent, user: alice, status: ENROLLMENT_STATUSES.ENROLLED },
          { agent: viewerAgent, user: viewer, status: ENROLLMENT_STATUSES.ENROLLED },
        ],
        'NULL'
      );

      expect((await viewerAgent.post(`/api/social/follows/${alice.id}`)).status).toBe(200);
      expect((await viewerAgent.post(`/api/social/follows/${blockedAuthor.id}`)).status).toBe(200);

      const genPost = (
        await aliceAgent.post('/api/social/posts').send({
          scope: 'GENERAL',
          title: 'Orphaned General Post',
          body: 'Remains after author deletion',
        })
      ).body;
      const subjPost = (
        await aliceAgent.post('/api/social/posts').send({
          scope: 'SUBJECT',
          subjectId: subject.id,
          title: 'Orphaned Subject Post',
          body: 'Remains in enrolled subject',
        })
      ).body;
      await blockedAuthorAgent.post('/api/social/posts').send({
        scope: 'GENERAL',
        title: 'Blocked Author Post',
        body: 'Must disappear once blocked',
      });

      const pool = getPgPool();
      // Simulate ON DELETE SET NULL on Alice's user row by setting author_id = NULL directly
      await pool.query('UPDATE discussion_posts SET author_id = NULL WHERE id = ANY($1::uuid[])', [
        [genPost.id, subjPost.id],
      ]);
      // Block blockedAuthor & test ADMIN user target
      await pool.query('UPDATE users SET blocked = TRUE WHERE id = $1::uuid', [blockedAuthor.pgId]);
      const adminRow = (
        await pool.query("SELECT legacy_mongo_id FROM users WHERE role = 'ADMIN' LIMIT 1")
      ).rows[0];

      // Null-author posts preserved in general and subject feeds with author: null
      const genRes = await viewerAgent.get('/api/social/posts?feed=general');
      expect(genRes.status).toBe(200);
      expect(genRes.body.items).toHaveLength(1);
      expect(genRes.body.items[0]).toMatchObject({ id: genPost.id, author: null });

      const subjRes = await viewerAgent.get(`/api/social/posts?feed=subject&subjectId=${subject.id}`);
      expect(subjRes.status).toBe(200);
      expect(subjRes.body.items).toHaveLength(1);
      expect(subjRes.body.items[0]).toMatchObject({ id: subjPost.id, author: null });

      // Null-author & blocked-author excluded from following feed
      const followingRes = await viewerAgent.get('/api/social/posts?feed=following');
      expect(followingRes.status).toBe(200);
      expect(followingRes.body.items).toEqual([]);

      // Author target validation & 404 on missing / blocked / ADMIN
      expect((await viewerAgent.get('/api/social/posts?feed=author')).status).toBe(400);
      expect((await viewerAgent.get('/api/social/posts?feed=author&authorId=bad-id')).status).toBe(
        400
      );
      expect(
        (await viewerAgent.get(`/api/social/posts?feed=general&authorId=${alice.id}`)).status
      ).toBe(400);
      expect(
        (await viewerAgent.get(`/api/social/posts?feed=following&subjectId=${subject.id}`)).status
      ).toBe(400);
      expect(
        (await viewerAgent.get('/api/social/posts?feed=author&authorId=65f1a2b3c4d5e6f7a8b9c0ff'))
          .status
      ).toBe(404);
      expect(
        (await viewerAgent.get(`/api/social/posts?feed=author&authorId=${blockedAuthor.id}`)).status
      ).toBe(404);
      expect(
        (
          await viewerAgent.get(
            `/api/social/posts?feed=author&authorId=${adminRow.legacy_mongo_id}`
          )
        ).status
      ).toBe(404);

      // ADMIN viewer & blocked viewer rejected with 403
      expect((await adminAgent.get('/api/social/posts?feed=following')).status).toBe(403);
      await pool.query('UPDATE users SET blocked = TRUE WHERE id = $1::uuid', [viewer.pgId]);
      expect((await viewerAgent.get('/api/social/posts?feed=general')).status).toBe(403);
    });
  });

  describe('Keyword Search, Wildcard Escaping & SQL Parameterization', () => {
    it('supports trimmed and empty q, literal %, _, backslash escaping via ESCAPE E\'\\\\\', SQL injection safety, and privacy across modes', async () => {
      const { agent: aliceAgent, user: alice } = await createAuthenticatedAgent(app, {
        username: 'p6_search_alice',
        role: ROLES.STUDENT,
      });
      const { agent: bobAgent } = await createAuthenticatedAgent(app, {
        username: 'p6_search_bob',
        role: ROLES.STUDENT,
      });
      const { subject } = await createSubjectAndEnroll(
        [{ agent: aliceAgent, user: alice, status: ENROLLMENT_STATUSES.ENROLLED }],
        'SRCH'
      );

      expect((await bobAgent.post(`/api/social/follows/${alice.id}`)).status).toBe(200);

      const pctMatch = (
        await aliceAgent.post('/api/social/posts').send({
          scope: 'GENERAL',
          title: 'Scored 100% pass today',
          body: 'Literal percent test',
        })
      ).body;
      await aliceAgent.post('/api/social/posts').send({
        scope: 'GENERAL',
        title: 'Scored 1000 pass today',
        body: 'Should not match literal percent',
      });
      const underscoreMatch = (
        await aliceAgent.post('/api/social/posts').send({
          scope: 'GENERAL',
          title: 'Reviewing topic_1 guide',
          body: 'Literal underscore test',
        })
      ).body;
      await aliceAgent.post('/api/social/posts').send({
        scope: 'GENERAL',
        title: 'Reviewing topicX1 guide',
        body: 'Should not match underscore wildcard',
      });
      const backslashMatch = (
        await aliceAgent.post('/api/social/posts').send({
          scope: 'GENERAL',
          title: 'Windows path check',
          body: 'Check C:\\learnx\\docs folder',
        })
      ).body;
      await aliceAgent.post('/api/social/posts').send({
        scope: 'GENERAL',
        title: 'Other path check',
        body: 'Check C:XlearnxXdocs folder',
      });
      // Restricted subject post containing the same keyword
      const secretSubjMatch = (
        await aliceAgent.post('/api/social/posts').send({
          scope: 'SUBJECT',
          subjectId: subject.id,
          title: 'Private 100% pass secret',
          body: 'Inaccessible to Bob',
        })
      ).body;

      // Literal '%'
      const resPct = await bobAgent.get(
        `/api/social/posts?feed=following&q=${encodeURIComponent('  100%  ')}`
      );
      expect(resPct.status).toBe(200);
      expect(resPct.body.items.map((p) => p.id)).toEqual([pctMatch.id]);
      expect(resPct.body.items.map((p) => p.id)).not.toContain(secretSubjMatch.id);

      // Literal '_'
      const resUnder = await bobAgent.get(
        `/api/social/posts?feed=general&q=${encodeURIComponent('topic_1')}`
      );
      expect(resUnder.status).toBe(200);
      expect(resUnder.body.items.map((p) => p.id)).toEqual([underscoreMatch.id]);

      // Literal '\'
      const resSlash = await bobAgent.get(
        `/api/social/posts?feed=author&authorId=${alice.id}&q=${encodeURIComponent('C:\\learnx')}`
      );
      expect(resSlash.status).toBe(200);
      expect(resSlash.body.items.map((p) => p.id)).toEqual([backslashMatch.id]);

      // Enrolled Alice searching subject sees her own subject post; whitespace q acts unfiltered
      const resAliceSubj = await aliceAgent.get(
        `/api/social/posts?feed=subject&subjectId=${subject.id}&q=${encodeURIComponent('100%')}`
      );
      expect(resAliceSubj.status).toBe(200);
      expect(resAliceSubj.body.items.map((p) => p.id)).toEqual([secretSubjMatch.id]);

      const blankQ = await bobAgent.get(`/api/social/posts?feed=general&q=${encodeURIComponent('   ')}`);
      expect(blankQ.status).toBe(200);
      expect(blankQ.body.items).toHaveLength(6);

      // SQL injection payload treated strictly as parameterized string
      const sqli = await bobAgent.get(
        `/api/social/posts?feed=general&q=${encodeURIComponent("' OR 1=1 --")}`
      );
      expect(sqli.status).toBe(200);
      expect(sqli.body.items).toEqual([]);

      // Length > 100 rejected with 400
      const tooLong = await bobAgent.get(`/api/social/posts?q=${'a'.repeat(101)}`);
      expect(tooLong.status).toBe(400);
    });
  });

  describe('Keyset Pagination, Microsecond Precision, Concurrent Behavior & Zero N+1', () => {
    it('preserves microsecond precision, breaks identical timestamp ties by id DESC, handles late commits and soft deletes cleanly, and executes zero N+1 queries', async () => {
      const { agent: aliceAgent, user: alice } = await createAuthenticatedAgent(app, {
        username: 'p6_page_alice',
        role: ROLES.STUDENT,
      });
      const { agent: bobAgent } = await createAuthenticatedAgent(app, {
        username: 'p6_page_bob',
        role: ROLES.STUDENT,
      });
      expect((await bobAgent.post(`/api/social/follows/${alice.id}`)).status).toBe(200);

      // Malformed cursors fail cleanly with 400
      for (const bad of [
        'not-base64-json',
        Buffer.from(JSON.stringify({ createdAt: 'not-a-date', id: alice.pgId })).toString('base64url'),
        Buffer.from(JSON.stringify({ createdAt: '2026-12-01T10:00:00.000Z', id: 'bad-uuid' })).toString(
          'base64url'
        ),
        Buffer.from(JSON.stringify({ createdAt: '2026-12-01T10:00:00.000Z' })).toString('base64url'),
      ]) {
        expect((await bobAgent.get(`/api/social/posts?cursor=${encodeURIComponent(bad)}`)).status).toBe(
          400
        );
      }

      const pool = getPgPool();
      const postIds = [];
      for (let i = 0; i < 6; i += 1) {
        const res = await aliceAgent.post('/api/social/posts').send({
          scope: 'GENERAL',
          title: `Paged Post ${i}`,
          body: `Body ${i}`,
        });
        expect(res.status).toBe(201);
        postIds.push(res.body.id);
      }

      // Set 3 posts to microsecond-close timestamps & 3 posts to identical timestamp (UUID DESC tie-break)
      const tMicroHigh = '2026-12-10T12:00:00.123458Z';
      const tMicroMid = '2026-12-10T12:00:00.123457Z';
      const tMicroLow = '2026-12-10T12:00:00.123456Z';
      const tTie = '2026-12-10T11:00:00.000000Z';

      await pool.query('UPDATE discussion_posts SET created_at = $1::timestamptz WHERE id = $2::uuid', [
        tMicroHigh,
        postIds[0],
      ]);
      await pool.query('UPDATE discussion_posts SET created_at = $1::timestamptz WHERE id = $2::uuid', [
        tMicroMid,
        postIds[1],
      ]);
      await pool.query('UPDATE discussion_posts SET created_at = $1::timestamptz WHERE id = $2::uuid', [
        tMicroLow,
        postIds[2],
      ]);
      const tieGroup = [postIds[3], postIds[4], postIds[5]].sort((a, b) => b.localeCompare(a));
      await pool.query(
        'UPDATE discussion_posts SET created_at = $1::timestamptz WHERE id = ANY($2::uuid[])',
        [tTie, tieGroup]
      );

      const expectedOrder = [postIds[0], postIds[1], postIds[2], ...tieGroup];

      // Assert constant query count / zero N+1 queries during multi-item paginated read
      // (1 requireAuth user check + 1 single-query listPostsByFeed CTE)
      const querySpy = vi.spyOn(pool, 'query');
      const page1 = await bobAgent.get('/api/social/posts?feed=following&limit=2');
      expect(page1.status).toBe(200);
      const postFeedQueries = querySpy.mock.calls.filter(
        ([sql]) => typeof sql === 'string' && sql.includes('FROM page_posts')
      );
      expect(postFeedQueries).toHaveLength(1);
      expect(querySpy.mock.calls.length).toBeLessThanOrEqual(2);
      querySpy.mockRestore();

      expect(page1.body.items.map((p) => p.id)).toEqual(expectedOrder.slice(0, 2));
      expect(page1.body.hasNextPage).toBe(true);
      expect(page1.body.nextCursor).toBeTruthy();

      const page2 = await bobAgent.get(
        `/api/social/posts?feed=following&limit=2&cursor=${encodeURIComponent(page1.body.nextCursor)}`
      );
      expect(page2.status).toBe(200);
      expect(page2.body.items.map((p) => p.id)).toEqual(expectedOrder.slice(2, 4));
      expect(page2.body.hasNextPage).toBe(true);

      // Soft-delete Page 2's boundary item AND insert a newer post above Page 1
      expect((await aliceAgent.delete(`/api/social/posts/${expectedOrder[3]}`)).status).toBe(200);
      await pool.query(
        `
          INSERT INTO discussion_posts (author_id, scope, title, body, created_at)
          VALUES ($1::uuid, 'GENERAL', 'Newest Top Post', 'Above page 1 boundary', '2026-12-10T13:00:00.000000Z'::timestamptz)
        `,
        [alice.pgId]
      );

      const page3 = await bobAgent.get(
        `/api/social/posts?feed=following&limit=5&cursor=${encodeURIComponent(page2.body.nextCursor)}`
      );
      expect(page3.status).toBe(200);
      expect(page3.body.items.map((p) => p.id)).toEqual([
        expectedOrder[4],
        expectedOrder[5],
      ]);
      expect(page3.body.hasNextPage).toBe(false);
      expect(page3.body.nextCursor).toBeNull();
    });

    it('surfaces a late-committing uncommitted transaction with older created_at after COMMIT without duplicating or leaking newer top records', async () => {
      const { agent: aliceAgent, user: alice } = await createAuthenticatedAgent(app, {
        username: 'p6_late_tx_alice',
        role: ROLES.STUDENT,
      });
      const { agent: bobAgent } = await createAuthenticatedAgent(app, {
        username: 'p6_late_tx_bob',
        role: ROLES.STUDENT,
      });
      expect((await bobAgent.post(`/api/social/follows/${alice.id}`)).status).toBe(200);

      const pool = getPgPool();
      const postIds = [];
      for (let i = 0; i < 6; i += 1) {
        const res = await aliceAgent.post('/api/social/posts').send({
          scope: 'GENERAL',
          title: `Ordered Post ${i}`,
          body: `Ordered body ${i}`,
        });
        expect(res.status).toBe(201);
        postIds.push(res.body.id);
      }

      // Fix strictly descending timestamps so Page 1 = [0,1], Page 2 = [2,3], Page 3 = [4,5]
      const timestamps = [
        '2026-12-11T16:00:00.000000Z',
        '2026-12-11T15:00:00.000000Z',
        '2026-12-11T14:00:00.000000Z',
        '2026-12-11T13:00:00.000000Z',
        '2026-12-11T12:00:00.000000Z',
        '2026-12-11T11:00:00.000000Z',
      ];
      for (let i = 0; i < 6; i += 1) {
        await pool.query(
          'UPDATE discussion_posts SET created_at = $1::timestamptz WHERE id = $2::uuid',
          [timestamps[i], postIds[i]]
        );
      }

      const lateTxClient = await pool.connect();
      let txOpen = false;
      let lateOlderId = null;

      try {
        await lateTxClient.query('BEGIN');
        txOpen = true;

        // Strictly below Page 2's cursor boundary (13:00) and older than post[5] (11:00)
        const lateInsert = await lateTxClient.query(
          `
            INSERT INTO discussion_posts (author_id, scope, title, body, created_at)
            VALUES ($1::uuid, 'GENERAL', 'Uncommitted Older Post', 'Committed after Page 1 and Page 2', '2026-12-11T10:30:00.000000Z'::timestamptz)
            RETURNING id
          `,
          [alice.pgId]
        );
        lateOlderId = lateInsert.rows[0].id;

        // Transaction remains UNCOMMITTED while separate pool connections fetch Page 1 and Page 2
        const page1 = await bobAgent.get('/api/social/posts?feed=following&limit=2');
        expect(page1.status).toBe(200);
        expect(page1.body.items.map((p) => p.id)).toEqual([postIds[0], postIds[1]]);
        expect(page1.body.hasNextPage).toBe(true);
        expect(page1.body.nextCursor).toBeTruthy();

        // Insert a newer post above Page 1's cursor boundary on a committed connection
        const newerRes = await pool.query(
          `
            INSERT INTO discussion_posts (author_id, scope, title, body, created_at)
            VALUES ($1::uuid, 'GENERAL', 'Newer Above Boundary', 'Must not shift into Page 2 or Page 3', '2026-12-11T17:00:00.000000Z'::timestamptz)
            RETURNING id
          `,
          [alice.pgId]
        );
        const newerTopId = newerRes.rows[0].id;

        const page2 = await bobAgent.get(
          `/api/social/posts?feed=following&limit=2&cursor=${encodeURIComponent(page1.body.nextCursor)}`
        );
        expect(page2.status).toBe(200);
        expect(page2.body.items.map((p) => p.id)).toEqual([postIds[2], postIds[3]]);
        expect(page2.body.items.map((p) => p.id)).not.toContain(lateOlderId);
        expect(page2.body.items.map((p) => p.id)).not.toContain(newerTopId);
        expect(page2.body.hasNextPage).toBe(true);
        expect(page2.body.nextCursor).toBeTruthy();

        // Now commit the held transaction before requesting Page 3
        await lateTxClient.query('COMMIT');
        txOpen = false;

        const page3 = await bobAgent.get(
          `/api/social/posts?feed=following&limit=10&cursor=${encodeURIComponent(page2.body.nextCursor)}`
        );
        expect(page3.status).toBe(200);
        expect(page3.body.items.map((p) => p.id)).toEqual([postIds[4], postIds[5], lateOlderId]);
        expect(page3.body.items.map((p) => p.id)).not.toContain(newerTopId);
        expect(page3.body.hasNextPage).toBe(false);
        expect(page3.body.nextCursor).toBeNull();

        // Confirm zero duplicate records across all traversed pages
        const seenIds = [
          ...page1.body.items.map((p) => p.id),
          ...page2.body.items.map((p) => p.id),
          ...page3.body.items.map((p) => p.id),
        ];
        expect(new Set(seenIds).size).toBe(seenIds.length);
        expect(seenIds).toEqual([...postIds, lateOlderId]);
      } finally {
        if (txOpen) {
          await lateTxClient.query('ROLLBACK').catch(() => {});
        }
        lateTxClient.release();
      }
    });
  });
});
