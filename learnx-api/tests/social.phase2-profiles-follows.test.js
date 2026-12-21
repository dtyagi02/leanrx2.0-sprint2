import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { closePgPool, getPgPool } from '../src/config/postgres.js';
import { ROLES } from '../src/modules/identity/identity.constants.js';
import { createAuthenticatedAgent } from './helpers/authTestHelper.js';
import { clearPgUsers, createPgUser } from './helpers/pgIdentityTestHelper.js';

describe('Social Phase 2: Student Profiles & Follows Integration', () => {
  let app;

  beforeAll(() => {
    app = createApp();
  });

  beforeEach(async () => {
    await clearPgUsers();
  });

  afterAll(async () => {
    await closePgPool();
  });

  describe('Authentication & Authorization', () => {
    it('rejects unauthenticated access to social profile and follow endpoints with 401', async () => {
      const dummyId = '65f1a2b3c4d5e6f7a8b9c0d1';

      const checks = await Promise.all([
        request(app).get('/api/social/profiles/me'),
        request(app).patch('/api/social/profiles/me').send({ name: 'New' }),
        request(app).get('/api/social/profiles/search'),
        request(app).get(`/api/social/profiles/${dummyId}`),
        request(app).post(`/api/social/follows/${dummyId}`),
        request(app).delete(`/api/social/follows/${dummyId}`),
        request(app).get(`/api/social/follows/${dummyId}/followers`),
        request(app).get(`/api/social/follows/${dummyId}/following`),
      ]);

      for (const res of checks) {
        expect(res.status).toBe(401);
      }
    });

    it('forbids ADMIN accounts from all /api/social/* endpoints with 403', async () => {
      const { agent: adminAgent } = await createAuthenticatedAgent(app, {
        username: 'social_admin',
        name: 'Admin User',
        role: ROLES.ADMIN,
      });
      const student = await createPgUser({
        username: 'target_stud',
        name: 'Target Student',
        role: ROLES.STUDENT,
      });

      const checks = await Promise.all([
        adminAgent.get('/api/social/profiles/me'),
        adminAgent.patch('/api/social/profiles/me').send({ name: 'Tampered' }),
        adminAgent.get('/api/social/profiles/search'),
        adminAgent.get(`/api/social/profiles/${student.legacyMongoId}`),
        adminAgent.post(`/api/social/follows/${student.legacyMongoId}`),
        adminAgent.delete(`/api/social/follows/${student.legacyMongoId}`),
        adminAgent.get(`/api/social/follows/${student.legacyMongoId}/followers`),
        adminAgent.get(`/api/social/follows/${student.legacyMongoId}/following`),
      ]);

      for (const res of checks) {
        expect(res.status).toBe(403);
      }
    });

    it('blocks blocked STUDENT accounts from social endpoints with 403', async () => {
      const { agent: studentAgent, user } = await createAuthenticatedAgent(app, {
        username: 'blocked_social_student',
        name: 'Blocked Student',
        role: ROLES.STUDENT,
      });

      const pool = getPgPool();
      await pool.query('UPDATE users SET blocked = TRUE WHERE id = $1::uuid', [user.pgId]);

      const meRes = await studentAgent.get('/api/social/profiles/me');
      expect(meRes.status).toBe(403);

      // requireAuth clears learnx_token on blocked 403, so replay returns 401; a fresh blocked session on follows gets 403
      const replayRes = await studentAgent.post('/api/social/follows/65f1a2b3c4d5e6f7a8b9c0d1');
      expect(replayRes.status).toBe(401);

      const { agent: secondBlockedAgent, user: secondUser } = await createAuthenticatedAgent(app, {
        username: 'blocked_social_student_2',
        name: 'Blocked Student 2',
        role: ROLES.STUDENT,
      });
      await pool.query('UPDATE users SET blocked = TRUE WHERE id = $1::uuid', [secondUser.pgId]);
      const followRes = await secondBlockedAgent.post('/api/social/follows/65f1a2b3c4d5e6f7a8b9c0d1');
      expect(followRes.status).toBe(403);
    });
  });

  describe('Student Profiles & Discovery Search', () => {
    it('returns sanitized own profile and supports editing name and bio while keeping username immutable', async () => {
      const { agent: studentAgent, user } = await createAuthenticatedAgent(app, {
        username: 'alice_dev',
        name: 'Alice Dev',
        role: ROLES.STUDENT,
      });

      const getRes = await studentAgent.get('/api/social/profiles/me');
      expect(getRes.status).toBe(200);
      expect(getRes.body).toEqual({
        id: user.legacyMongoId,
        username: 'alice_dev',
        name: 'Alice Dev',
        bio: '',
        role: ROLES.STUDENT,
        followersCount: 0,
        followingCount: 0,
        postsCount: 0,
        isOwnProfile: true,
        isFollowing: false,
        createdAt: expect.any(String),
      });
      expect(getRes.body.passwordHash).toBeUndefined();
      expect(getRes.body.password_hash).toBeUndefined();
      expect(getRes.body.tokenVersion).toBeUndefined();
      expect(getRes.body.blocked).toBeUndefined();

      const patchRes = await studentAgent.patch('/api/social/profiles/me').send({
        name: '  Alice Updated  ',
        bio: '  Learning algorithms & React.  ',
      });
      expect(patchRes.status).toBe(200);
      expect(patchRes.body.name).toBe('Alice Updated');
      expect(patchRes.body.bio).toBe('Learning algorithms & React.');
      expect(patchRes.body.username).toBe('alice_dev');

      // Rejects immutable/unknown fields and invalid lengths
      const usernameTamperRes = await studentAgent
        .patch('/api/social/profiles/me')
        .send({ username: 'hacked_name' });
      expect(usernameTamperRes.status).toBe(400);

      const emptyBodyRes = await studentAgent.patch('/api/social/profiles/me').send({});
      expect(emptyBodyRes.status).toBe(400);

      const longBioRes = await studentAgent
        .patch('/api/social/profiles/me')
        .send({ bio: 'x'.repeat(301) });
      expect(longBioRes.status).toBe(400);
    });

    it('excludes ADMIN and blocked students from public profile lookup and discovery search, and paginates deterministically', async () => {
      const { agent: viewerAgent } = await createAuthenticatedAgent(app, {
        username: 'viewer_stu',
        name: 'Viewer Student',
        role: ROLES.STUDENT,
      });

      const adminUser = await createPgUser({
        username: 'search_admin_hidden',
        name: 'Search Admin',
        role: ROLES.ADMIN,
      });
      const blockedUser = await createPgUser({
        username: 'search_blocked_hidden',
        name: 'Search Blocked',
        role: ROLES.STUDENT,
      });
      await getPgPool().query('UPDATE users SET blocked = TRUE WHERE id = $1::uuid', [blockedUser.pgId]);

      const peerA = await createPgUser({ username: 'peer_alpha', name: 'Peer Alpha', role: ROLES.STUDENT });
      const peerB = await createPgUser({ username: 'peer_beta', name: 'Peer Beta', role: ROLES.STUDENT });
      const peerC = await createPgUser({ username: 'peer_gamma', name: 'Peer Gamma', role: ROLES.STUDENT });

      expect((await viewerAgent.get(`/api/social/profiles/${adminUser.legacyMongoId}`)).status).toBe(404);
      expect((await viewerAgent.get(`/api/social/profiles/${blockedUser.legacyMongoId}`)).status).toBe(404);
      expect((await viewerAgent.get('/api/social/profiles/not-an-objectid')).status).toBe(400);
      expect((await viewerAgent.get('/api/social/profiles/65f1a2b3c4d5e6f7a8b9c0ff')).status).toBe(404);

      const peerProfileRes = await viewerAgent.get(`/api/social/profiles/${peerA.legacyMongoId}`);
      expect(peerProfileRes.status).toBe(200);
      expect(peerProfileRes.body.id).toBe(peerA.legacyMongoId);
      expect(peerProfileRes.body.isOwnProfile).toBe(false);
      expect(peerProfileRes.body.isFollowing).toBe(false);

      const page1 = await viewerAgent.get('/api/social/profiles/search?q=peer_&limit=2');
      expect(page1.status).toBe(200);
      expect(page1.body.items.map((item) => item.username)).toEqual(['peer_alpha', 'peer_beta']);
      expect(page1.body.hasNextPage).toBe(true);
      expect(typeof page1.body.nextCursor).toBe('string');

      const page2 = await viewerAgent.get(
        `/api/social/profiles/search?q=peer_&limit=2&cursor=${encodeURIComponent(page1.body.nextCursor)}`
      );
      expect(page2.status).toBe(200);
      expect(page2.body.items.map((item) => item.username)).toEqual(['peer_gamma']);
      expect(page2.body.hasNextPage).toBe(false);
      expect(page2.body.nextCursor).toBeNull();

      const adminSearch = await viewerAgent.get('/api/social/profiles/search?q=search_');
      expect(adminSearch.status).toBe(200);
      expect(adminSearch.body.items).toEqual([]);

      const badCursor = await viewerAgent.get('/api/social/profiles/search?cursor=invalid-cursor');
      expect(badCursor.status).toBe(400);

      // Clean unused reference warning
      expect(peerB.id).toBeTruthy();
      expect(peerC.id).toBeTruthy();
    });
  });

  describe('Follows, Unfollows, Concurrency & Keyset Pagination', () => {
    it('supports follow/unfollow, concurrent duplicate follow idempotency, self-follow rejection, and inactive target 404', async () => {
      const { agent: aliceAgent, user: alice } = await createAuthenticatedAgent(app, {
        username: 'follow_alice',
        name: 'Alice',
        role: ROLES.STUDENT,
      });
      const bob = await createPgUser({
        username: 'follow_bob',
        name: 'Bob',
        role: ROLES.STUDENT,
      });
      const adminTarget = await createPgUser({
        username: 'follow_admin',
        name: 'Admin Target',
        role: ROLES.ADMIN,
      });

      const selfRes = await aliceAgent.post(`/api/social/follows/${alice.legacyMongoId}`);
      expect(selfRes.status).toBe(400);

      const adminTargetRes = await aliceAgent.post(`/api/social/follows/${adminTarget.legacyMongoId}`);
      expect(adminTargetRes.status).toBe(404);

      const [firstFollow, duplicateFollow] = await Promise.all([
        aliceAgent.post(`/api/social/follows/${bob.legacyMongoId}`),
        aliceAgent.post(`/api/social/follows/${bob.legacyMongoId}`),
      ]);

      expect(firstFollow.status).toBe(200);
      expect(duplicateFollow.status).toBe(200);
      expect(firstFollow.body).toEqual({
        followingStudentId: bob.legacyMongoId,
        following: true,
        followersCount: 1,
        followingCount: 0,
      });
      expect(duplicateFollow.body).toEqual(firstFollow.body);

      const rowCountRes = await getPgPool().query(
        'SELECT COUNT(*)::int AS count FROM student_follows WHERE follower_id = $1::uuid AND following_id = $2::uuid',
        [alice.pgId, bob.pgId]
      );
      expect(rowCountRes.rows[0].count).toBe(1);

      const bobProfile = await aliceAgent.get(`/api/social/profiles/${bob.legacyMongoId}`);
      expect(bobProfile.body.isFollowing).toBe(true);
      expect(bobProfile.body.followersCount).toBe(1);

      const unfollow1 = await aliceAgent.delete(`/api/social/follows/${bob.legacyMongoId}`);
      const unfollow2 = await aliceAgent.delete(`/api/social/follows/${bob.legacyMongoId}`);
      expect(unfollow1.status).toBe(200);
      expect(unfollow2.status).toBe(200);
      expect(unfollow1.body).toEqual({
        followingStudentId: bob.legacyMongoId,
        following: false,
        followersCount: 0,
        followingCount: 0,
      });
    });

    it('paginates followers and following deterministically under identical timestamps and excludes blocked peers', async () => {
      const { agent: viewerAgent } = await createAuthenticatedAgent(app, {
        username: 'conn_viewer',
        name: 'Conn Viewer',
        role: ROLES.STUDENT,
      });
      const target = await createPgUser({
        username: 'conn_target',
        name: 'Conn Target',
        role: ROLES.STUDENT,
      });
      const f1 = await createPgUser({ username: 'follower_1', name: 'Follower 1', role: ROLES.STUDENT });
      const f2 = await createPgUser({ username: 'follower_2', name: 'Follower 2', role: ROLES.STUDENT });
      const f3 = await createPgUser({ username: 'follower_3', name: 'Follower 3', role: ROLES.STUDENT });
      const blockedFollower = await createPgUser({
        username: 'follower_blocked',
        name: 'Follower Blocked',
        role: ROLES.STUDENT,
      });

      const pool = getPgPool();
      const tiedTimestamp = '2026-12-20T10:00:00.000Z';
      for (const follower of [f1, f2, f3, blockedFollower]) {
        await pool.query(
          'INSERT INTO student_follows (follower_id, following_id, created_at) VALUES ($1::uuid, $2::uuid, $3::timestamptz)',
          [follower.pgId, target.pgId, tiedTimestamp]
        );
      }
      await pool.query('UPDATE users SET blocked = TRUE WHERE id = $1::uuid', [blockedFollower.pgId]);

      // Target follows f1 so following list is non-empty too
      await pool.query(
        'INSERT INTO student_follows (follower_id, following_id) VALUES ($1::uuid, $2::uuid)',
        [target.pgId, f1.pgId]
      );

      const page1 = await viewerAgent.get(
        `/api/social/follows/${target.legacyMongoId}/followers?limit=2`
      );
      expect(page1.status).toBe(200);
      expect(page1.body.items).toHaveLength(2);
      expect(page1.body.hasNextPage).toBe(true);

      const page2 = await viewerAgent.get(
        `/api/social/follows/${target.legacyMongoId}/followers?limit=2&cursor=${encodeURIComponent(page1.body.nextCursor)}`
      );
      expect(page2.status).toBe(200);
      expect(page2.body.items).toHaveLength(1);
      expect(page2.body.hasNextPage).toBe(false);

      const combinedIds = [...page1.body.items, ...page2.body.items].map((item) => item.id);
      expect(new Set(combinedIds).size).toBe(3);
      expect(combinedIds).not.toContain(blockedFollower.legacyMongoId);

      const followingRes = await viewerAgent.get(
        `/api/social/follows/${target.legacyMongoId}/following`
      );
      expect(followingRes.status).toBe(200);
      expect(followingRes.body.items.map((item) => item.id)).toEqual([f1.legacyMongoId]);

      const badCursorRes = await viewerAgent.get(
        `/api/social/follows/${target.legacyMongoId}/followers?cursor=bad`
      );
      expect(badCursorRes.status).toBe(400);
    });
  });

  describe('Database Integrity Constraints & Social Write Rate Limiting', () => {
    it('enforces self-follow, duplicate follow, and bio length constraints directly in PostgreSQL', async () => {
      const s1 = await createPgUser({ username: 'db_s1', role: ROLES.STUDENT });
      const s2 = await createPgUser({ username: 'db_s2', role: ROLES.STUDENT });
      const pool = getPgPool();

      await expect(
        pool.query('INSERT INTO student_follows (follower_id, following_id) VALUES ($1::uuid, $1::uuid)', [
          s1.pgId,
        ])
      ).rejects.toMatchObject({ code: '23514' });

      await pool.query(
        'INSERT INTO student_follows (follower_id, following_id) VALUES ($1::uuid, $2::uuid)',
        [s1.pgId, s2.pgId]
      );
      await expect(
        pool.query('INSERT INTO student_follows (follower_id, following_id) VALUES ($1::uuid, $2::uuid)', [
          s1.pgId,
          s2.pgId,
        ])
      ).rejects.toMatchObject({ code: '23505' });

      await expect(
        pool.query('UPDATE users SET bio = $1 WHERE id = $2::uuid', ['a'.repeat(301), s1.pgId])
      ).rejects.toThrow();
    });

    it('returns 429 when social write rate limit is exceeded', async () => {
      const limitedApp = createApp({ socialWriteRateLimitMax: 2 });
      const { agent } = await createAuthenticatedAgent(limitedApp, {
        username: 'rate_limit_stu',
        role: ROLES.STUDENT,
      });

      const r1 = await agent.patch('/api/social/profiles/me').send({ bio: 'First' });
      const r2 = await agent.patch('/api/social/profiles/me').send({ bio: 'Second' });
      const r3 = await agent.patch('/api/social/profiles/me').send({ bio: 'Third' });

      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      expect(r3.status).toBe(429);
    });
  });
});
