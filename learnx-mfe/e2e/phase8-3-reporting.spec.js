import { expect, test } from '@playwright/test';
import { createRunToken, importApiModule, resolveValidatedE2eEnvironment } from './helpers/e2eInfra.mjs';
import {
  API_BASE_URL,
  DEFAULT_ORIGIN,
  apiLogin,
  apiLoginDesignatedModerator,
  createStudentFixture,
  createSubjectFixture,
  enrollStudentWithStatus,
  signInStudentInBrowser,
} from './helpers/socialE2eHelpers.mjs';

const EXPECTED_REPORT_REASONS = [
  'SPAM',
  'HARASSMENT',
  'HATE_SPEECH',
  'MISINFORMATION',
  'OFF_TOPIC',
  'INAPPROPRIATE_CONTENT',
  'OTHER',
];

test.describe('Phase 8.3: Student Reporting E2E (S12, S10, S11)', () => {
  test.beforeAll(() => {
    process.env.NODE_ENV = 'test';
    process.env.PG_TEST_DATABASE = resolveValidatedE2eEnvironment(process.env);
  });

  test.afterAll(async () => {
    const { closePgPool } = await importApiModule('config/postgres.js');
    await closePgPool();
  });

  test('covers reporting posts, comments, and replies via ReportDialog, 7 reasons, validation, duplicate 409, multi-reporter independence, self-report denial, blocked/unenrolled 403, and archived subject reporting', async ({
    browser,
    request,
  }) => {
    const tok = createRunToken('p83_rep');
    const author = await createStudentFixture({ prefix: 'p83_auth', name: 'Author Student' });
    const reporter1 = await createStudentFixture({ prefix: 'p83_rep1', name: 'Reporter One' });
    const reporter2 = await createStudentFixture({ prefix: 'p83_rep2', name: 'Reporter Two' });
    const outsider = await createStudentFixture({ prefix: 'p83_out', name: 'Unenrolled Outsider' });
    const blockedStudent = await createStudentFixture({
      prefix: 'p83_blk',
      name: 'Blocked Reporter',
      blocked: true,
    });

    const subject = await createSubjectFixture(request, { name: `Mod Subject ${tok}` });
    await enrollStudentWithStatus(request, { student: author, subject, status: 'ENROLLED' });
    await enrollStudentWithStatus(request, { student: reporter1, subject, status: 'COMPLETED' });

    const { cookies: authorCookies } = await apiLogin(request, {
      username: author.username,
      password: author.password,
    });
    const { cookies: rep1Cookies } = await apiLogin(request, {
      username: reporter1.username,
      password: reporter1.password,
    });
    const { cookies: outsiderCookies } = await apiLogin(request, {
      username: outsider.username,
      password: outsider.password,
    });
    const { cookies: modCookies } = await apiLoginDesignatedModerator(request);

    // Seed General post + Comment + 1-level Reply, plus a Subject post before archiving subject
    const genPost = await (
      await request.post(`${API_BASE_URL}/api/social/posts`, {
        data: {
          scope: 'GENERAL',
          title: `Reportable Post ${tok}`,
          body: `Peer discussion body ${tok}`,
        },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: authorCookies },
      })
    ).json();

    const parentComment = await (
      await request.post(`${API_BASE_URL}/api/social/posts/${genPost.id}/comments`, {
        data: { body: `Reportable Comment ${tok}` },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: authorCookies },
      })
    ).json();

    const childReply = await (
      await request.post(`${API_BASE_URL}/api/social/comments/${parentComment.id}/replies`, {
        data: { body: `Reportable Reply ${tok}` },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: authorCookies },
      })
    ).json();

    const archivedSubjectPost = await (
      await request.post(`${API_BASE_URL}/api/social/posts`, {
        data: {
          scope: 'SUBJECT',
          subjectId: subject.id,
          title: `Archived Subject Reportable ${tok}`,
          body: `Historical post eligible for reporting ${tok}`,
        },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: authorCookies },
      })
    ).json();

    // Unenrolled outsider denied reporting active subject post (403)
    expect(
      (
        await request.post(`${API_BASE_URL}/api/social/reports`, {
          data: {
            targetType: 'POST',
            targetId: archivedSubjectPost.id,
            reason: 'SPAM',
            details: `Outsider report ${tok}`,
          },
          headers: { Origin: DEFAULT_ORIGIN, Cookie: outsiderCookies },
        })
      ).status()
    ).toBe(403);

    // Blocked student denied login / reporting
    const blockedLogin = await request.post(`${API_BASE_URL}/api/auth/login`, {
      data: { username: blockedStudent.username, password: blockedStudent.password },
      headers: { Origin: DEFAULT_ORIGIN },
    });
    expect(blockedLogin.status()).toBe(403);

    // Unblocked -> sign in -> block mid-session -> verify reporting 403
    const { getPgPool } = await importApiModule('config/postgres.js');
    const pool = getPgPool();
    await pool.query('UPDATE users SET blocked = FALSE WHERE id = $1::uuid', [blockedStudent.pgId]);
    const { cookies: blockedCookies } = await apiLogin(request, {
      username: blockedStudent.username,
      password: blockedStudent.password,
    });
    await pool.query('UPDATE users SET blocked = TRUE WHERE id = $1::uuid', [blockedStudent.pgId]);
    expect(
      (
        await request.post(`${API_BASE_URL}/api/social/reports`, {
          data: {
            targetType: 'POST',
            targetId: genPost.id,
            reason: 'SPAM',
            details: `Blocked report ${tok}`,
          },
          headers: { Origin: DEFAULT_ORIGIN, Cookie: blockedCookies },
        })
      ).status()
    ).toBe(403);

    // Archive Subject now so later archived-subject reporting works through UI cleanly
    expect(
      (
        await request.patch(`${API_BASE_URL}/api/admin/subjects/${subject.id}/archive`, {
          data: { archived: true },
          headers: { Origin: DEFAULT_ORIGIN, Cookie: subject.adminCookies },
        })
      ).status()
    ).toBe(200);

    // Sign in separate browser contexts for Author, Reporter One, and Reporter Two
    const authorSession = await signInStudentInBrowser(browser, {
      username: author.username,
      password: author.password,
    });
    const rep1Session = await signInStudentInBrowser(browser, {
      username: reporter1.username,
      password: reporter1.password,
    });
    const rep2Session = await signInStudentInBrowser(browser, {
      username: reporter2.username,
      password: reporter2.password,
    });

    try {
      // 1. Author cannot report own post, comment, or reply in UI or API (400)
      await authorSession.page.goto(`/student/posts/${genPost.id}`);
      await expect(
        authorSession.page.getByRole('heading', { level: 1, name: genPost.title })
      ).toBeVisible();
      await expect(authorSession.page.getByRole('button', { name: 'Report' })).toHaveCount(0);
      expect(
        (
          await request.post(`${API_BASE_URL}/api/social/reports`, {
            data: { targetType: 'POST', targetId: genPost.id, reason: 'SPAM' },
            headers: { Origin: DEFAULT_ORIGIN, Cookie: authorCookies },
          })
        ).status()
      ).toBe(400);

      // 2. Reporter 1 opens ReportDialog on peer post, verifies all 7 reasons, validation, submits & sees post stay visible
      await rep1Session.page.goto(`/student/posts/${genPost.id}`);
      const rep1PostCard = rep1Session.page.locator('.card', { hasText: genPost.title }).first();
      await rep1PostCard.getByRole('button', { name: 'Report' }).click();

      const postDialog = rep1Session.page.getByRole('dialog');
      await expect(postDialog.getByRole('heading', { name: 'Report post' })).toBeVisible();

      const optionValues = await postDialog
        .getByLabel('Reason')
        .locator('option')
        .evaluateAll((opts) => opts.map((o) => o.value).filter(Boolean));
      expect(optionValues).toEqual(EXPECTED_REPORT_REASONS);

      // Missing reason validation rejects before API submit
      await postDialog.getByRole('button', { name: 'Submit Report' }).click();
      await expect(postDialog.getByRole('alert')).toHaveText('Please select a report reason.');

      // Too-long details rejected by API validation (1000+ chars)
      expect(
        (
          await request.post(`${API_BASE_URL}/api/social/reports`, {
            data: {
              targetType: 'POST',
              targetId: genPost.id,
              reason: 'SPAM',
              details: 'x'.repeat(1001),
            },
            headers: { Origin: DEFAULT_ORIGIN, Cookie: rep1Cookies },
          })
        ).status()
      ).toBe(400);

      // Submit valid post report
      const postReportDetails = `Harassment detail ${tok}`;
      await postDialog.getByLabel('Reason').selectOption('HARASSMENT');
      await postDialog.getByLabel('Additional details (optional)').fill(postReportDetails);
      await postDialog.getByRole('button', { name: 'Submit Report' }).click();

      await expect(postDialog.getByRole('status')).toContainText(
        'Report submitted. A moderator will review this post.'
      );
      await postDialog.getByRole('button', { name: 'Done' }).click();
      await expect(postDialog).toHaveCount(0);

      // Reported post remains ACTIVE & visible in Community feed (no auto-hide!)
      await rep1Session.page.getByRole('link', { name: 'Community', exact: true }).click();
      await expect(
        rep1Session.page.locator('.card', { hasText: genPost.title }).first()
      ).toBeVisible();

      // 3. Duplicate open report by Reporter 1 shows 409 error and does not create another row
      await rep1Session.page.goto(`/student/posts/${genPost.id}`);
      await rep1Session.page
        .locator('.card', { hasText: genPost.title })
        .first()
        .getByRole('button', { name: 'Report' })
        .click();
      const dupDialog = rep1Session.page.getByRole('dialog');
      await dupDialog.getByLabel('Reason').selectOption('SPAM');
      await dupDialog.getByRole('button', { name: 'Submit Report' }).click();
      await expect(dupDialog.getByRole('alert')).toContainText(/already reported this content/i);
      await dupDialog.getByRole('button', { name: 'Cancel' }).click();

      // 4. Reporter 2 independently reports the same post (201)
      await rep2Session.page.goto(`/student/posts/${genPost.id}`);
      await rep2Session.page
        .locator('.card', { hasText: genPost.title })
        .first()
        .getByRole('button', { name: 'Report' })
        .click();
      const rep2Dialog = rep2Session.page.getByRole('dialog');
      await rep2Dialog.getByLabel('Reason').selectOption('MISINFORMATION');
      await rep2Dialog
        .getByLabel('Additional details (optional)')
        .fill(`Second student report ${tok}`);
      await rep2Dialog.getByRole('button', { name: 'Submit Report' }).click();
      await expect(rep2Dialog.getByRole('status')).toContainText('Report submitted.');
      await rep2Dialog.getByRole('button', { name: 'Done' }).click();

      // 5. Reporter 1 reports peer parent comment and peer 1-level reply via ReportDialog
      const commentCard = rep1Session.page.locator('.card', { hasText: parentComment.body }).first();
      await commentCard.getByRole('button', { name: 'Report' }).first().click();
      const commentDialog = rep1Session.page.getByRole('dialog');
      await expect(commentDialog.getByRole('heading', { name: 'Report comment' })).toBeVisible();
      await commentDialog.getByLabel('Reason').selectOption('OFF_TOPIC');
      await commentDialog
        .getByLabel('Additional details (optional)')
        .fill(`Comment report ${tok}`);
      await commentDialog.getByRole('button', { name: 'Submit Report' }).click();
      await expect(commentDialog.getByRole('status')).toContainText(
        'Report submitted. A moderator will review this comment.'
      );
      await commentDialog.getByRole('button', { name: 'Done' }).click();

      const replyBox = commentCard.locator('[aria-label="Replies"] > div', {
        hasText: childReply.body,
      });
      await replyBox.getByRole('button', { name: 'Report' }).click();
      const replyDialog = rep1Session.page.getByRole('dialog');
      await replyDialog.getByLabel('Reason').selectOption('INAPPROPRIATE_CONTENT');
      await replyDialog
        .getByLabel('Additional details (optional)')
        .fill(`Reply report ${tok}`);
      await replyDialog.getByRole('button', { name: 'Submit Report' }).click();
      await expect(replyDialog.getByRole('status')).toContainText('Report submitted.');
      await replyDialog.getByRole('button', { name: 'Done' }).click();

      // 6. Previously enrolled student reports active post inside archived subject
      await rep1Session.page.goto(`/student/posts/${archivedSubjectPost.id}`);
      await expect(rep1Session.page.getByText('Archived · Read-only')).toBeVisible();
      await rep1Session.page
        .locator('.card', { hasText: archivedSubjectPost.title })
        .first()
        .getByRole('button', { name: 'Report' })
        .click();
      const archDialog = rep1Session.page.getByRole('dialog');
      await archDialog.getByLabel('Reason').selectOption('OTHER');
      await archDialog
        .getByLabel('Additional details (optional)')
        .fill(`Archived subject report ${tok}`);
      await archDialog.getByRole('button', { name: 'Submit Report' }).click();
      await expect(archDialog.getByRole('status')).toContainText('Report submitted.');
      await archDialog.getByRole('button', { name: 'Done' }).click();

      // 7. Verify all 5 reports persisted in moderation queue (2 post on genPost + comment + reply + archived subject)
      const queueJson = await (
        await request.get(`${API_BASE_URL}/api/admin/moderation/reports?limit=50`, {
          headers: { Origin: DEFAULT_ORIGIN, Cookie: modCookies },
        })
      ).json();
      const runReports = queueJson.items.filter((item) => item.details.includes(tok));
      expect(runReports).toHaveLength(5);
      expect(runReports.filter((r) => r.targetId === genPost.id)).toHaveLength(2);
      expect(runReports.filter((r) => r.targetId === parentComment.id)).toHaveLength(1);
      expect(runReports.filter((r) => r.targetId === childReply.id)).toHaveLength(1);
      expect(runReports.filter((r) => r.targetId === archivedSubjectPost.id)).toHaveLength(1);

      authorSession.monitor.assertClean();
      rep1Session.monitor.assertClean();
      rep2Session.monitor.assertClean();
    } finally {
      await authorSession.context.close();
      await rep1Session.context.close();
      await rep2Session.context.close();
    }
  });
});
