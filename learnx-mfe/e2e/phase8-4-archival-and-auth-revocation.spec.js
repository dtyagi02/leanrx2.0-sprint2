import { expect, test } from '@playwright/test';
import {
  createRunToken,
  getE2eIdentities,
  importApiModule,
  resolveValidatedE2eEnvironment,
} from './helpers/e2eInfra.mjs';
import {
  API_BASE_URL,
  DEFAULT_ORIGIN,
  apiLogin,
  apiLoginOrdinaryAdmin,
  createStudentFixture,
  createSubjectFixture,
  enrollStudentWithStatus,
  signInModeratorInBrowser,
  signInOrdinaryAdminInBrowser,
  signInStudentInBrowser,
} from './helpers/socialE2eHelpers.mjs';

test.describe('Phase 8.4: Admin Archival UI (A2), Moderator Student Isolation (A4) & Live Session Revocation (S14)', () => {
  test.beforeAll(() => {
    process.env.NODE_ENV = 'test';
    process.env.PG_TEST_DATABASE = resolveValidatedE2eEnvironment(process.env);
  });

  test.afterAll(async () => {
    const { closePgPool } = await importApiModule('config/postgres.js');
    await closePgPool();
  });

  test('covers Admin Subject delete 409 conflict -> Archive UI -> catalog hide & 409 mutations -> Unarchive UI -> catalog restore (A2)', async ({
    browser,
    request,
  }) => {
    const tok = createRunToken('p84_arch');
    const enrolledStu = await createStudentFixture({ prefix: 'p84_enr', name: 'Archival Enrolled' });
    const outsiderStu = await createStudentFixture({ prefix: 'p84_out', name: 'Archival Newcomer' });

    const subject = await createSubjectFixture(request, { name: `Archival UI ${tok}` });
    await enrollStudentWithStatus(request, { student: enrolledStu, subject, status: 'ENROLLED' });

    const { cookies: enrolledCookies } = await apiLogin(request, {
      username: enrolledStu.username,
      password: enrolledStu.password,
    });
    const { cookies: outsiderCookies } = await apiLogin(request, {
      username: outsiderStu.username,
      password: outsiderStu.password,
    });

    // Seed social discussion history on the subject so physical delete returns 409 Conflict
    const post = await (
      await request.post(`${API_BASE_URL}/api/social/posts`, {
        data: {
          scope: 'SUBJECT',
          subjectId: subject.id,
          title: `Subject History ${tok}`,
          body: `Prevents physical delete ${tok}`,
        },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: enrolledCookies },
      })
    ).json();

    const adminSession = await signInOrdinaryAdminInBrowser(browser, { route: '/admin/subjects' });
    const stuSession = await signInStudentInBrowser(browser, {
      username: enrolledStu.username,
      password: enrolledStu.password,
    });
    const publicCtx = await browser.newContext();
    const publicPage = await publicCtx.newPage();

    const { page: adminPage } = adminSession;
    const { page: stuPage } = stuSession;

    try {
      const subjectCard = adminPage.locator('.card', { hasText: subject.name }).first();
      await expect(subjectCard).toBeVisible();

      // 1. Attempt delete on subject with discussion history -> 409 alert + Archive Subject CTA
      adminPage.once('dialog', (dialog) => dialog.accept());
      await adminPage.getByRole('button', { name: `Delete ${subject.name}` }).click();

      const conflictAlert = adminPage.getByRole('alert');
      await expect(conflictAlert).toContainText(/discussion history|archive/i);
      await conflictAlert.getByRole('button', { name: 'Archive Subject' }).click();

      // 2. Confirm Archive via UI modal -> Archived badge visible
      const archiveDialog = adminPage.getByRole('dialog');
      await expect(archiveDialog.getByRole('heading', { name: 'Archive Subject' })).toBeVisible();
      await archiveDialog.getByRole('button', { name: 'Confirm Archive' }).click();
      await expect(archiveDialog).toHaveCount(0);
      await expect(subjectCard.getByText('Archived', { exact: true })).toBeVisible();

      // 3. Disappears from active public catalog (Host `/` & `/api/subjects`) and blocks new enrollments (409)
      await publicPage.goto('/');
      await publicPage.getByLabel('Search public courses').fill(subject.name);
      await expect(publicPage.locator('.lx-subject-card', { hasText: subject.name })).toHaveCount(0);

      expect(
        (
          await request.post(`${API_BASE_URL}/api/enrollments`, {
            data: { subjectId: subject.id },
            headers: { Origin: DEFAULT_ORIGIN, Cookie: outsiderCookies },
          })
        ).status()
      ).toBe(409);

      // 4. Enrolled student retains read-only discussion access while mutations return 409
      await stuPage.goto(`/student/subjects/${subject.id}/discussions`);
      await expect(stuPage.getByText(/Archived Subject \(Read-only\)/i)).toBeVisible();
      await expect(stuPage.locator('.card', { hasText: post.title }).first()).toBeVisible();
      expect(
        (
          await request.post(`${API_BASE_URL}/api/social/posts`, {
            data: { scope: 'SUBJECT', subjectId: subject.id, title: 'Blocked', body: 'Archived' },
            headers: { Origin: DEFAULT_ORIGIN, Cookie: enrolledCookies },
          })
        ).status()
      ).toBe(409);

      // 5. Unarchive via UI -> Archived badge removed, Host catalog restored, new enrollment succeeds (201)
      await adminPage.getByRole('button', { name: `Unarchive ${subject.name}` }).click();
      const unarchiveDialog = adminPage.getByRole('dialog');
      await expect(
        unarchiveDialog.getByRole('heading', { name: 'Unarchive Subject' })
      ).toBeVisible();
      await unarchiveDialog.getByRole('button', { name: 'Confirm Unarchive' }).click();
      await expect(unarchiveDialog).toHaveCount(0);
      await expect(subjectCard.getByText('Archived', { exact: true })).toHaveCount(0);

      await publicPage.reload();
      await publicPage.getByLabel('Search public courses').fill(subject.name);
      await expect(
        publicPage.locator('.lx-subject-card', { hasText: subject.name }).first()
      ).toBeVisible();

      expect(
        (
          await request.post(`${API_BASE_URL}/api/enrollments`, {
            data: { subjectId: subject.id },
            headers: { Origin: DEFAULT_ORIGIN, Cookie: outsiderCookies },
          })
        ).status()
      ).toBe(201);

      adminSession.monitor.assertClean();
      stuSession.monitor.assertClean();
    } finally {
      await adminSession.context.close();
      await stuSession.context.close();
      await publicCtx.close();
    }
  });

  test('covers designated moderator isolation on Student MFE routes (A4) and immediate live mid-session revocation for Moderator & Blocked Student (S14)', async ({
    browser,
    request,
  }) => {
    const tok = createRunToken('p84_rev');
    const { moderator } = getE2eIdentities();
    const { configureSocialModerator } = await importApiModule(
      'database/scripts/assignSocialModerator.js'
    );

    const liveStudent = await createStudentFixture({ prefix: 'p84_live', name: 'Live Block Target' });
    const peerStudent = await createStudentFixture({ prefix: 'p84_peer', name: 'Peer Active Student' });
    const { cookies: peerCookies } = await apiLogin(request, {
      username: peerStudent.username,
      password: peerStudent.password,
    });
    const peerPost = await (
      await request.post(`${API_BASE_URL}/api/social/posts`, {
        data: { scope: 'GENERAL', title: `Live Target ${tok}`, body: `Peer content ${tok}` },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: peerCookies },
      })
    ).json();

    const { cookies: adminCookies } = await apiLoginOrdinaryAdmin(request);
    const modSession = await signInModeratorInBrowser(browser, { route: '/admin/moderation' });
    const stuSession = await signInStudentInBrowser(browser, {
      username: liveStudent.username,
      password: liveStudent.password,
    });

    try {
      // --- Part 1: A4 Designated Moderator denied Student MFE UI & APIs while Admin moderation works ---
      const { page: modPage } = modSession;
      await expect(modPage.getByRole('heading', { level: 1, name: 'Social Moderation' })).toBeVisible();

      for (const studentPath of ['/student', '/student/community', '/student/profile']) {
        await modPage.goto(studentPath);
        await expect(modPage.getByRole('heading', { level: 1, name: 'Access denied' })).toBeVisible();
        await expect(
          modPage.getByRole('heading', { name: 'Student permissions required' })
        ).toBeVisible();
        await expect(modPage.getByRole('link', { name: 'Go to Admin Workspace' })).toBeVisible();
      }

      const modStudentApiStatuses = await modPage.evaluate(async () => {
        const [meSocial, postsSocial, repSocial] = await Promise.all([
          fetch('http://localhost:8080/api/social/profiles/me', { credentials: 'include' }).then((r) => r.status),
          fetch('http://localhost:8080/api/social/posts', { credentials: 'include' }).then((r) => r.status),
          fetch('http://localhost:8080/api/social/reports', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
          }).then((r) => r.status),
        ]);
        return { meSocial, postsSocial, repSocial };
      });
      expect(modStudentApiStatuses).toEqual({
        meSocial: 403,
        postsSocial: 403,
        repSocial: 403,
      });

      // Return to Admin moderation -> still works cleanly (200)
      await modPage.goto('/admin/moderation');
      await expect(modPage.getByRole('heading', { level: 1, name: 'Social Moderation' })).toBeVisible();

      // --- Part 2: S14 Live Moderator Revocation (stale JWT cannot preserve access) ---
      await configureSocialModerator({
        username: moderator.username,
        revoke: true,
        useTestDatabase: true,
      });

      const revokedStatuses = await modPage.evaluate(async () => {
        const [meJson, reportsStatus, auditStatus] = await Promise.all([
          fetch('http://localhost:8080/api/auth/me', { credentials: 'include' }).then((r) => r.json()),
          fetch('http://localhost:8080/api/admin/moderation/reports', { credentials: 'include' }).then((r) => r.status),
          fetch('http://localhost:8080/api/admin/moderation/audit-logs', { credentials: 'include' }).then((r) => r.status),
        ]);
        return { meJson, reportsStatus, auditStatus };
      });
      expect(revokedStatuses.meJson.canModerateSocial).toBe(false);
      expect(revokedStatuses.reportsStatus).toBe(403);
      expect(revokedStatuses.auditStatus).toBe(403);

      // Reload /admin/moderation without clearing cookies -> live revocation blocks UI & removes nav link
      await modPage.reload();
      await expect(
        modPage.getByText(/Designated Social Moderator permissions required/i)
      ).toBeVisible();
      await expect(modPage.getByRole('link', { name: 'Moderation', exact: true })).toHaveCount(0);

      // --- Part 3: S14 Live Blocked Student Revocation ---
      const { page: stuPage } = stuSession;
      await stuPage.getByRole('link', { name: 'Community', exact: true }).click();
      await expect(stuPage.locator('.card', { hasText: peerPost.title }).first()).toBeVisible();

      // Admin blocks student while browser session is active
      expect(
        (
          await request.patch(`${API_BASE_URL}/api/admin/students/${liveStudent.id}/block`, {
            data: { blocked: true },
            headers: { Origin: DEFAULT_ORIGIN, Cookie: adminCookies },
          })
        ).status()
      ).toBe(200);

      // Without logging out, student social & reporting requests immediately fail (403 -> cookie cleared -> 401/403)
      const blockedOps = await stuPage.evaluate(
        async ({ peerId, postId }) => {
          const rProfile = await fetch('http://localhost:8080/api/social/profiles/me', {
            credentials: 'include',
          });
          const rFeed = await fetch('http://localhost:8080/api/social/posts', {
            credentials: 'include',
          });
          const rFollow = await fetch(`http://localhost:8080/api/social/follows/${peerId}`, {
            method: 'POST',
            credentials: 'include',
          });
          const rPost = await fetch('http://localhost:8080/api/social/posts', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ scope: 'GENERAL', title: 'X', body: 'Y' }),
          });
          const rReport = await fetch('http://localhost:8080/api/social/reports', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ targetType: 'POST', targetId: postId, reason: 'SPAM' }),
          });
          return {
            profile: rProfile.status,
            feed: rFeed.status,
            follow: rFollow.status,
            post: rPost.status,
            report: rReport.status,
          };
        },
        { peerId: peerStudent.id, postId: peerPost.id }
      );
      expect(blockedOps.profile).toBe(401);
      expect(blockedOps.feed).toBe(401);
      expect(blockedOps.follow).toBe(401);
      expect(blockedOps.post).toBe(401);
      expect(blockedOps.report).toBe(401);

      // Browser reload lands on login screen with zero leaked community content
      await stuPage.reload();
      await expect(stuPage.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
      await expect(stuPage.getByText(peerPost.title)).toHaveCount(0);

      modSession.monitor.assertClean();
      stuSession.monitor.assertClean();
    } finally {
      // Restore designated moderator invariant so LearnX E2E fixture remains intact
      await configureSocialModerator({
        username: moderator.username,
        transfer: true,
        useTestDatabase: true,
      }).catch(() => {});
      await modSession.context.close();
      await stuSession.context.close();
    }
  });
});
