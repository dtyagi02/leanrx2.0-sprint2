import { expect, test } from '@playwright/test';
import { getE2eIdentities, importApiModule, resolveValidatedE2eEnvironment } from './helpers/e2eInfra.mjs';
import {
  API_BASE_URL,
  DEFAULT_ORIGIN,
  attachRuntimeMonitors,
  signInModeratorInBrowser,
  signInOrdinaryAdminInBrowser,
  signInStudentInBrowser,
} from './helpers/socialE2eHelpers.mjs';

test.describe('Phase 8.3: Moderator vs Ordinary ADMIN & STUDENT Authorization (A3, A4)', () => {
  test.beforeAll(() => {
    process.env.NODE_ENV = 'test';
    process.env.PG_TEST_DATABASE = resolveValidatedE2eEnvironment(process.env);
  });

  test.afterAll(async () => {
    const { closePgPool } = await importApiModule('config/postgres.js');
    await closePgPool();
  });

  test('enforces ordinary ADMIN, STUDENT, and designated moderator separation across Admin MFE UI, routes, and all moderation/social APIs', async ({
    browser,
  }) => {
    const { student } = getE2eIdentities();
    const dummyUuid = '00000000-0000-4000-8000-000000000001';

    const studentSession = await signInStudentInBrowser(browser, {
      username: student.username,
      password: student.password,
    });
    const adminSession = await signInOrdinaryAdminInBrowser(browser);
    const modSession = await signInModeratorInBrowser(browser);

    try {
      // 1. Ordinary ADMIN: canModerateSocial=false, no Moderation nav, route denied, all moderation APIs 403
      const { page: adminPage } = adminSession;
      await expect(adminPage.getByRole('link', { name: 'Moderation', exact: true })).toHaveCount(0);

      const adminApiChecks = await adminPage.evaluate(async (id) => {
        const [meRes, qRes, dRes, pModRes, cModRes, audRes] = await Promise.all([
          fetch('http://localhost:8080/api/auth/me', { credentials: 'include' }).then((r) => r.json()),
          fetch('http://localhost:8080/api/admin/moderation/reports', { credentials: 'include' }).then((r) => r.status),
          fetch(`http://localhost:8080/api/admin/moderation/reports/${id}`, { credentials: 'include' }).then((r) => r.status),
          fetch(`http://localhost:8080/api/admin/moderation/posts/${id}`, {
            method: 'PATCH',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'HIDE_CONTENT', reason: 'Denied' }),
          }).then((r) => r.status),
          fetch(`http://localhost:8080/api/admin/moderation/comments/${id}`, {
            method: 'PATCH',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'HIDE_CONTENT', reason: 'Denied' }),
          }).then((r) => r.status),
          fetch('http://localhost:8080/api/admin/moderation/audit-logs', { credentials: 'include' }).then((r) => r.status),
        ]);
        return { meRes, qRes, dRes, pModRes, cModRes, audRes };
      }, dummyUuid);

      expect(adminApiChecks.meRes.role).toBe('ADMIN');
      expect(adminApiChecks.meRes.canModerateSocial).toBe(false);
      expect(adminApiChecks.qRes).toBe(403);
      expect(adminApiChecks.dRes).toBe(403);
      expect(adminApiChecks.pModRes).toBe(403);
      expect(adminApiChecks.cModRes).toBe(403);
      expect(adminApiChecks.audRes).toBe(403);

      await adminPage.goto('/admin/moderation');
      await expect(
        adminPage.getByText(/Designated Social Moderator permissions required/i)
      ).toBeVisible();

      // 2. STUDENT: denied /admin/moderation UI and all moderation APIs (403)
      const { page: studentPage } = studentSession;
      await expect(studentPage.getByRole('link', { name: 'Moderation', exact: true })).toHaveCount(0);

      const studentModChecks = await studentPage.evaluate(async (id) => {
        const [qRes, dRes, rPatchRes, pModRes, cModRes, audRes] = await Promise.all([
          fetch('http://localhost:8080/api/admin/moderation/reports', { credentials: 'include' }).then((r) => r.status),
          fetch(`http://localhost:8080/api/admin/moderation/reports/${id}`, { credentials: 'include' }).then((r) => r.status),
          fetch(`http://localhost:8080/api/admin/moderation/reports/${id}`, {
            method: 'PATCH',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'UNDER_REVIEW' }),
          }).then((r) => r.status),
          fetch(`http://localhost:8080/api/admin/moderation/posts/${id}`, {
            method: 'PATCH',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'HIDE_CONTENT', reason: 'Denied' }),
          }).then((r) => r.status),
          fetch(`http://localhost:8080/api/admin/moderation/comments/${id}`, {
            method: 'PATCH',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'HIDE_CONTENT', reason: 'Denied' }),
          }).then((r) => r.status),
          fetch('http://localhost:8080/api/admin/moderation/audit-logs', { credentials: 'include' }).then((r) => r.status),
        ]);
        return { qRes, dRes, rPatchRes, pModRes, cModRes, audRes };
      }, dummyUuid);

      expect(studentModChecks).toEqual({
        qRes: 403,
        dRes: 403,
        rPatchRes: 403,
        pModRes: 403,
        cModRes: 403,
        audRes: 403,
      });

      await studentPage.goto('/admin/moderation');
      await expect(studentPage.getByRole('heading', { name: 'Access denied' })).toBeVisible();

      // 3. Designated Moderator: Moderation nav visible, queue & audit tabs load 200, /api/social/* denied 403
      const { page: modPage } = modSession;
      await expect(modPage.getByRole('link', { name: 'Moderation', exact: true })).toBeVisible();
      await modPage.getByRole('link', { name: 'Moderation', exact: true }).click();
      await expect(modPage).toHaveURL(/\/admin\/moderation$/);
      await expect(modPage.getByRole('heading', { level: 1, name: 'Social Moderation' })).toBeVisible();

      const modApiChecks = await modPage.evaluate(async () => {
        const [meRes, qRes, audRes, socialProfileRes, socialPostsRes, socialReportRes] =
          await Promise.all([
            fetch('http://localhost:8080/api/auth/me', { credentials: 'include' }).then((r) => r.json()),
            fetch('http://localhost:8080/api/admin/moderation/reports', { credentials: 'include' }).then((r) => r.status),
            fetch('http://localhost:8080/api/admin/moderation/audit-logs', { credentials: 'include' }).then((r) => r.status),
            fetch('http://localhost:8080/api/social/profiles/me', { credentials: 'include' }).then((r) => r.status),
            fetch('http://localhost:8080/api/social/posts', { credentials: 'include' }).then((r) => r.status),
            fetch('http://localhost:8080/api/social/reports', {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({}),
            }).then((r) => r.status),
          ]);
        return { meRes, qRes, audRes, socialProfileRes, socialPostsRes, socialReportRes };
      });

      expect(modApiChecks.meRes.role).toBe('ADMIN');
      expect(modApiChecks.meRes.canModerateSocial).toBe(true);
      expect(modApiChecks.qRes).toBe(200);
      expect(modApiChecks.audRes).toBe(200);
      expect(modApiChecks.socialProfileRes).toBe(403);
      expect(modApiChecks.socialPostsRes).toBe(403);
      expect(modApiChecks.socialReportRes).toBe(403);

      studentSession.monitor.assertClean();
      adminSession.monitor.assertClean();
      modSession.monitor.assertClean();
    } finally {
      await studentSession.context.close();
      await adminSession.context.close();
      await modSession.context.close();
    }
  });
});
