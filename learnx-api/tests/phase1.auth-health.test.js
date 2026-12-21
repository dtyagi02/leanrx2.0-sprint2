import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { closePgPool } from '../src/config/postgres.js';
import { requireAuth, requireRole } from '../src/middleware/authMiddleware.js';
import { ROLES } from '../src/modules/identity/identity.constants.js';
import {
  clearPgUsers,
  findPgUserByExternalId,
  updatePgUserByExternalId,
} from './helpers/pgIdentityTestHelper.js';

function buildTestApp(options = {}) {
  return createApp({
    allowedOrigins: ['http://localhost:5000', 'http://localhost:5001', 'http://localhost:5002'],
    ...options,
    registerExtraRoutes(app) {
      app.get('/api/test/student-only', requireAuth, requireRole(ROLES.STUDENT), (req, res) => {
        res.json({ ok: true, userId: req.user.id });
      });
      app.get('/api/test/admin-only', requireAuth, requireRole(ROLES.ADMIN), (req, res) => {
        res.json({ ok: true, userId: req.user.id });
      });
    },
  });
}

describe('Phase 1: Health, Auth, RBAC, and Security Middleware', () => {
  let app;

  beforeAll(async () => {
    app = buildTestApp();
  });

  beforeEach(async () => {
    await clearPgUsers();
  });

  afterAll(async () => {
    await closePgPool();
  });

  describe('GET /api/health', () => {
    it('returns ok status, PostgreSQL database connection state, and security headers', async () => {
      const res = await request(app).get('/api/health');

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        status: 'ok',
        service: 'LearnX API',
        database: 'connected',
      });
      expect(res.headers['x-content-type-options']).toBe('nosniff');

      const readyRes = await request(app).get('/api/health/ready');
      expect(readyRes.status).toBe(200);
      expect(readyRes.body).toEqual({
        status: 'ready',
        service: 'LearnX API',
        databases: { postgres: 'connected' },
      });
    });
  });

  describe('POST /api/auth/register', () => {
    it('creates a STUDENT account with normalized username and never leaks passwordHash', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({ name: '  Ada Lovelace ', username: '  Ada_Lovelace ', password: 'Password123!' });

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        username: 'ada_lovelace',
        name: 'Ada Lovelace',
        role: 'STUDENT',
      });
      expect(typeof res.body.id).toBe('string');
      expect(res.body.passwordHash).toBeUndefined();

      const saved = await findPgUserByExternalId(res.body.id, { includePasswordHash: true });
      expect(saved).not.toBeNull();
      expect(saved.role).toBe('STUDENT');
      expect(saved.passwordHash).not.toBe('Password123!');
    });

    it('always assigns STUDENT role even if client passes role=ADMIN', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({ name: 'Mallory', username: 'mallory', password: 'Password123!', role: 'ADMIN' });

      expect(res.status).toBe(201);
      expect(res.body.role).toBe('STUDENT');
    });

    it('rejects duplicate usernames case-insensitively with 409 ApiError', async () => {
      await request(app)
        .post('/api/auth/register')
        .send({ name: 'User One', username: 'SameUser', password: 'Password123!' });

      const res = await request(app)
        .post('/api/auth/register')
        .send({ name: 'User Two', username: 'sameuser', password: 'Password123!' });

      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({
        status: 409,
        message: 'An account with that username already exists',
        fieldErrors: null,
      });
      expect(res.body.timestamp).toBeTruthy();
    });

    it('validates input fields and returns 400 ApiError with fieldErrors', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({ name: '', username: 'ab', password: '123' });

      expect(res.status).toBe(400);
      expect(res.body.status).toBe(400);
      expect(res.body.message).toBe('Validation failed');
      expect(res.body.fieldErrors).toHaveProperty('name');
      expect(res.body.fieldErrors).toHaveProperty('username');
      expect(res.body.fieldErrors).toHaveProperty('password');
    });
  });

  describe('POST /api/auth/login, GET /api/auth/me, POST /api/auth/logout', () => {
    it('logs in via httpOnly cookie, resolves /me, and logs out cleanly', async () => {
      await request(app)
        .post('/api/auth/register')
        .send({ name: 'Grace Hopper', username: 'grace', password: 'Password123!' });

      const agent = request.agent(app);
      const loginRes = await agent
        .post('/api/auth/login')
        .send({ username: 'GRACE', password: 'Password123!' });

      expect(loginRes.status).toBe(200);
      expect(loginRes.body).toMatchObject({
        username: 'grace',
        name: 'Grace Hopper',
        role: 'STUDENT',
      });
      const setCookie = loginRes.headers['set-cookie']?.join('; ') || '';
      expect(setCookie).toContain(`${env.COOKIE_NAME}=`);
      expect(setCookie).toContain('HttpOnly');

      const meRes = await agent.get('/api/auth/me');
      expect(meRes.status).toBe(200);
      expect(meRes.body.username).toBe('grace');

      const logoutRes = await agent.post('/api/auth/logout');
      expect(logoutRes.status).toBe(204);

      const afterLogout = await agent.get('/api/auth/me');
      expect(afterLogout.status).toBe(401);
    });

    it('rejects invalid credentials with 401', async () => {
      await request(app)
        .post('/api/auth/register')
        .send({ name: 'Grace', username: 'grace', password: 'Password123!' });

      const res = await request(app)
        .post('/api/auth/login')
        .send({ username: 'grace', password: 'WrongPassword' });

      expect(res.status).toBe(401);
      expect(res.body.message).toBe('Invalid credentials');
    });

    it('rejects a blocked user on login with 403', async () => {
      const reg = await request(app)
        .post('/api/auth/register')
        .send({ name: 'Blocked Student', username: 'blocked_user', password: 'Password123!' });

      await updatePgUserByExternalId(reg.body.id, { blocked: true });

      const res = await request(app)
        .post('/api/auth/login')
        .send({ username: 'blocked_user', password: 'Password123!' });

      expect(res.status).toBe(403);
      expect(res.body.message).toBe('access denied from the admin');
    });

    it('immediately blocks an already-authenticated session when blocked=true in DB', async () => {
      const reg = await request(app)
        .post('/api/auth/register')
        .send({ name: 'Active Student', username: 'active_user', password: 'Password123!' });

      const agent = request.agent(app);
      await agent.post('/api/auth/login').send({ username: 'active_user', password: 'Password123!' });

      expect((await agent.get('/api/auth/me')).status).toBe(200);

      await updatePgUserByExternalId(reg.body.id, { blocked: true, incrementTokenVersion: true });

      const blockedRes = await agent.get('/api/auth/me');
      expect(blockedRes.status).toBe(401);

      // Also verify when only blocked=true without tokenVersion increment
      const agent2 = request.agent(app);
      await updatePgUserByExternalId(reg.body.id, { blocked: false });
      await agent2.post('/api/auth/login').send({ username: 'active_user', password: 'Password123!' });
      await updatePgUserByExternalId(reg.body.id, { blocked: true });

      const directBlockRes = await agent2.get('/api/auth/me');
      expect(directBlockRes.status).toBe(403);
      expect(directBlockRes.body.message).toBe('access denied from the admin');
    });
  });

  describe('Role-based authorization & security hardening', () => {
    it('enforces STUDENT vs ADMIN role guards', async () => {
      const reg = await request(app)
        .post('/api/auth/register')
        .send({ name: 'Student User', username: 'stud1', password: 'Password123!' });

      const studentAgent = request.agent(app);
      await studentAgent.post('/api/auth/login').send({ username: 'stud1', password: 'Password123!' });

      expect((await studentAgent.get('/api/test/student-only')).status).toBe(200);
      expect((await studentAgent.get('/api/test/admin-only')).status).toBe(403);

      await updatePgUserByExternalId(reg.body.id, { role: ROLES.ADMIN });
      expect((await studentAgent.get('/api/test/admin-only')).status).toBe(200);
    });

    it('strips MongoDB operator keys to prevent NoSQL injection', async () => {
      await request(app)
        .post('/api/auth/register')
        .send({ name: 'Target', username: 'target', password: 'Password123!' });

      const res = await request(app)
        .post('/api/auth/login')
        .send({ username: { $ne: null }, password: 'Password123!' });

      expect(res.status).toBe(400);
      expect(res.body.message).toBe('Validation failed');
    });

    it('blocks cross-origin state-changing cookie requests from untrusted origins', async () => {
      await request(app)
        .post('/api/auth/register')
        .send({ name: 'CSRF Victim', username: 'victim', password: 'Password123!' });

      const agent = request.agent(app);
      await agent.post('/api/auth/login').send({ username: 'victim', password: 'Password123!' });

      const blocked = await agent
        .post('/api/auth/logout')
        .set('Origin', 'https://malicious.example.com');
      expect(blocked.status).toBe(403);

      const allowed = await agent
        .post('/api/auth/logout')
        .set('Origin', 'http://localhost:5002');
      expect(allowed.status).toBe(204);
    });

    it('rate limits excessive authentication attempts with 429', async () => {
      const strictApp = buildTestApp({ authRateLimitMax: 2 });

      await request(strictApp).post('/api/auth/login').send({ username: 'none', password: 'wrong' });
      await request(strictApp).post('/api/auth/login').send({ username: 'none', password: 'wrong' });
      const third = await request(strictApp).post('/api/auth/login').send({ username: 'none', password: 'wrong' });

      expect(third.status).toBe(429);
    });
  });
});
