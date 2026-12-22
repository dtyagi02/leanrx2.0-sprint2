import { expect, test } from '@playwright/test';
import { createRunToken, importApiModule, resolveValidatedE2eEnvironment } from './helpers/e2eInfra.mjs';
import {
  API_BASE_URL,
  DEFAULT_ORIGIN,
  apiLogin,
  apiLoginDesignatedModerator,
  createStudentFixture,
  openReportDetailInQueue,
  signInModeratorInBrowser,
  signInStudentInBrowser,
} from './helpers/socialE2eHelpers.mjs';

test.describe('Phase 8.3: Queue, Report Lifecycle, Hide/Restore/Remove & Parent Thread Moderation (A5, A6, A7, A8)', () => {
  test.beforeAll(() => {
    process.env.NODE_ENV = 'test';
    process.env.PG_TEST_DATABASE = resolveValidatedE2eEnvironment(process.env);
  });

  test.afterAll(async () => {
    const { closePgPool } = await importApiModule('config/postgres.js');
    await closePgPool();
  });

  test('covers queue filters, report lifecycle (PENDING -> UNDER_REVIEW -> DISMISSED, PENDING -> RESOLVED_ACTION_TAKEN), terminal lock, stale 409 guard, and direct moderation report independence (A5, A6)', async ({
    browser,
    request,
  }) => {
    const tok = createRunToken('p83_life');
    const author = await createStudentFixture({ prefix: 'p83_la', name: 'Lifecycle Author' });
    const rep1 = await createStudentFixture({ prefix: 'p83_lr1', name: 'Lifecycle Rep1' });
    const rep2 = await createStudentFixture({ prefix: 'p83_lr2', name: 'Lifecycle Rep2' });

    const { cookies: authorCookies } = await apiLogin(request, {
      username: author.username,
      password: author.password,
    });
    const { cookies: rep1Cookies } = await apiLogin(request, {
      username: rep1.username,
      password: rep1.password,
    });
    const { cookies: rep2Cookies } = await apiLogin(request, {
      username: rep2.username,
      password: rep2.password,
    });
    const { cookies: modCookies } = await apiLoginDesignatedModerator(request);

    // Distinct fixtures for distinct paths
    const postLifecycle = await (
      await request.post(`${API_BASE_URL}/api/social/posts`, {
        data: { scope: 'GENERAL', title: `Lifecycle Post ${tok}`, body: `Lifecycle body ${tok}` },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: authorCookies },
      })
    ).json();

    const postDirect = await (
      await request.post(`${API_BASE_URL}/api/social/posts`, {
        data: { scope: 'GENERAL', title: `Direct Mod Post ${tok}`, body: `Direct body ${tok}` },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: authorCookies },
      })
    ).json();

    const commentDismiss = await (
      await request.post(`${API_BASE_URL}/api/social/posts/${postLifecycle.id}/comments`, {
        data: { body: `Dismissable comment ${tok}` },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: authorCookies },
      })
    ).json();

    // Create R1 & R2 against postLifecycle
    const r1 = await (
      await request.post(`${API_BASE_URL}/api/social/reports`, {
        data: { targetType: 'POST', targetId: postLifecycle.id, reason: 'SPAM', details: `R1 ${tok}` },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: rep1Cookies },
      })
    ).json();
    const r2 = await (
      await request.post(`${API_BASE_URL}/api/social/reports`, {
        data: {
          targetType: 'POST',
          targetId: postLifecycle.id,
          reason: 'HARASSMENT',
          details: `R2 ${tok}`,
        },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: rep2Cookies },
      })
    ).json();

    // Create R3 against commentDismiss
    const r3 = await (
      await request.post(`${API_BASE_URL}/api/social/reports`, {
        data: {
          targetType: 'COMMENT',
          targetId: commentDismiss.id,
          reason: 'OFF_TOPIC',
          details: `R3 ${tok}`,
        },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: rep1Cookies },
      })
    ).json();

    // Create R4 & R5 against postDirect
    const r4 = await (
      await request.post(`${API_BASE_URL}/api/social/reports`, {
        data: {
          targetType: 'POST',
          targetId: postDirect.id,
          reason: 'MISINFORMATION',
          details: `R4 ${tok}`,
        },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: rep1Cookies },
      })
    ).json();
    const r5 = await (
      await request.post(`${API_BASE_URL}/api/social/reports`, {
        data: {
          targetType: 'POST',
          targetId: postDirect.id,
          reason: 'INAPPROPRIATE_CONTENT',
          details: `R5 ${tok}`,
        },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: rep2Cookies },
      })
    ).json();

    const modSession = await signInModeratorInBrowser(browser, { route: '/admin/moderation' });
    const { page: modPage, monitor: modMonitor } = modSession;

    try {
      await expect(modPage.getByRole('heading', { level: 1, name: 'Social Moderation' })).toBeVisible();

      // 1. Queue filters & empty filter state + multiple independent reports visible
      await expect(modPage.locator('.card', { hasText: `Report ${r1.id}` }).first()).toBeVisible();
      await expect(modPage.locator('.card', { hasText: `Report ${r2.id}` }).first()).toBeVisible();

      await modPage.locator('#mod-status-filter').selectOption('PENDING');
      await modPage.locator('#mod-target-filter').selectOption('COMMENT');
      await modPage.locator('#mod-reason-filter').selectOption('OFF_TOPIC');
      await modPage.getByRole('button', { name: 'Apply Filters' }).click();
      await expect(modPage.locator('.card', { hasText: `Report ${r3.id}` }).first()).toBeVisible();
      await expect(modPage.locator('.card', { hasText: `Report ${r1.id}` })).toHaveCount(0);

      // Impossible date range shows EmptyState cleanly
      await modPage.locator('#mod-from-filter').fill('1999-01-01');
      await modPage.locator('#mod-to-filter').fill('1999-01-02');
      await modPage.getByRole('button', { name: 'Apply Filters' }).click();
      await expect(modPage.getByRole('heading', { name: 'No reports match your filters' })).toBeVisible();

      await modPage.getByRole('button', { name: 'Clear Filters' }).click();
      await expect(modPage.locator('.card', { hasText: `Report ${r3.id}` }).first()).toBeVisible();

      // 2. R3: PENDING -> UNDER_REVIEW -> validation on empty note -> DISMISSED -> closed UI + 409 API
      const r3Modal = await openReportDetailInQueue(modPage, r3.id);
      await expect(r3Modal.getByText('COMMENT', { exact: true }).first()).toBeVisible();
      await expect(r3Modal.getByText(commentDismiss.body)).toBeVisible();
      await expect(r3Modal.getByText(`@${rep1.username}`).first()).toBeVisible();

      await r3Modal.getByRole('button', { name: 'Mark Under Review' }).click();
      await expect(r3Modal.getByRole('status')).toContainText('Report updated to UNDER_REVIEW.');

      // Blank note rejected
      await r3Modal.getByRole('button', { name: 'Dismiss Report' }).click();
      await expect(r3Modal.getByRole('alert')).toHaveText(
        'Resolution note is required to dismiss a report.'
      );

      await r3Modal.getByLabel('Resolution note').fill(`Reviewed and dismissed ${tok}`);
      await r3Modal.getByRole('button', { name: 'Dismiss Report' }).click();
      await expect(r3Modal.getByRole('status')).toContainText('Report updated to DISMISSED.');
      await expect(
        r3Modal.getByText('This report is closed (DISMISSED). No further report transitions are permitted.')
      ).toBeVisible();
      await r3Modal.getByRole('button', { name: 'Close' }).click();

      // Terminal closed report rejects further transitions
      expect(
        (
          await request.patch(`${API_BASE_URL}/api/admin/moderation/reports/${r3.id}`, {
            data: { status: 'UNDER_REVIEW' },
            headers: { Origin: DEFAULT_ORIGIN, Cookie: modCookies },
          })
        ).status()
      ).toBe(409);

      // 3. R1: Direct PENDING -> RESOLVED_ACTION_TAKEN (HIDE_CONTENT) leaves R2 on same target PENDING
      const r1Modal = await openReportDetailInQueue(modPage, r1.id);
      await r1Modal.getByLabel('Resolution note').fill(`Hide via R1 ${tok}`);
      await r1Modal.getByLabel('Action when resolving report').selectOption('HIDE_CONTENT');
      await r1Modal.getByRole('button', { name: 'Resolve with Action' }).click();
      await expect(r1Modal.getByRole('status')).toContainText(
        'Report updated to RESOLVED_ACTION_TAKEN.'
      );
      await r1Modal.getByRole('button', { name: 'Close' }).click();

      // R2 must STILL remain PENDING!
      await expect(modPage.locator('.card', { hasText: `Report ${r2.id}` }).first()).toContainText(
        'PENDING'
      );

      // 4. Stale concurrent transition guard (409 in UI) & Direct Hide independence on postDirect (R4 & R5 stay open)
      const r4Modal = await openReportDetailInQueue(modPage, r4.id);

      // Concurrent moderator transitions R4 -> UNDER_REVIEW while modal still holds expectedReportStatus=PENDING
      expect(
        (
          await request.patch(`${API_BASE_URL}/api/admin/moderation/reports/${r4.id}`, {
            data: { status: 'UNDER_REVIEW', expectedReportStatus: 'PENDING' },
            headers: { Origin: DEFAULT_ORIGIN, Cookie: modCookies },
          })
        ).status()
      ).toBe(200);

      // Stale UI click hits 409 instead of silently overwriting
      await r4Modal.getByRole('button', { name: 'Mark Under Review' }).click();
      await expect(r4Modal.getByRole('alert')).toContainText(/Report status has changed/i);
      await r4Modal.getByRole('button', { name: 'Close' }).click();

      // Re-open R4 (now fresh UNDER_REVIEW), perform Direct Content Moderation -> HIDE_CONTENT
      const r4FreshModal = await openReportDetailInQueue(modPage, r4.id);
      await r4FreshModal.getByLabel('Moderation reason').fill(`Direct hide ${tok}`);
      await r4FreshModal.getByRole('button', { name: 'Hide Content' }).click();
      await expect(r4FreshModal.getByRole('status')).toContainText(
        'Open reports remain open until explicitly updated.'
      );
      await r4FreshModal.getByRole('button', { name: 'Close' }).click();

      // Both R4 (UNDER_REVIEW) and R5 (PENDING) retained their exact statuses!
      const r4State = await (
        await request.get(`${API_BASE_URL}/api/admin/moderation/reports/${r4.id}`, {
          headers: { Origin: DEFAULT_ORIGIN, Cookie: modCookies },
        })
      ).json();
      const r5State = await (
        await request.get(`${API_BASE_URL}/api/admin/moderation/reports/${r5.id}`, {
          headers: { Origin: DEFAULT_ORIGIN, Cookie: modCookies },
        })
      ).json();
      expect(r4State.status).toBe('UNDER_REVIEW');
      expect(r5State.status).toBe('PENDING');

      // Explicitly dismiss R4, verifying R5 STILL remains PENDING until explicitly updated
      const r4Explicit = await openReportDetailInQueue(modPage, r4.id);
      await r4Explicit.getByLabel('Resolution note').fill(`Handled separately ${tok}`);
      await r4Explicit.getByRole('button', { name: 'Dismiss Report' }).click();
      await expect(r4Explicit.getByRole('status')).toContainText('Report updated to DISMISSED.');
      await r4Explicit.getByRole('button', { name: 'Close' }).click();

      const r5StillPending = await (
        await request.get(`${API_BASE_URL}/api/admin/moderation/reports/${r5.id}`, {
          headers: { Origin: DEFAULT_ORIGIN, Cookie: modCookies },
        })
      ).json();
      expect(r5StillPending.status).toBe('PENDING');

      modMonitor.assertClean();
    } finally {
      await modSession.context.close();
    }
  });

  test('covers Hide -> Restore visibility propagation, Separate Permanent Removal, and Parent Comment Thread Removal without placeholders (A7, A8)', async ({
    browser,
    request,
  }) => {
    const tok = createRunToken('p83_act');
    const author = await createStudentFixture({ prefix: 'p83_aa', name: 'Mod Target Author' });
    const follower = await createStudentFixture({ prefix: 'p83_af', name: 'Mod Follower Viewer' });

    const { cookies: authorCookies } = await apiLogin(request, {
      username: author.username,
      password: author.password,
    });
    const { cookies: followerCookies } = await apiLogin(request, {
      username: follower.username,
      password: follower.password,
    });
    const { cookies: modCookies } = await apiLoginDesignatedModerator(request);

    expect(
      (
        await request.post(`${API_BASE_URL}/api/social/follows/${author.id}`, {
          headers: { Origin: DEFAULT_ORIGIN, Cookie: followerCookies },
        })
      ).status()
    ).toBe(200);

    // Separate posts: one for Hide/Restore, one for Permanent Removal, one hosting Parent Comment Thread
    const postHide = await (
      await request.post(`${API_BASE_URL}/api/social/posts`, {
        data: {
          scope: 'GENERAL',
          title: `HideRestore Post ${tok}`,
          body: `Visible before hide and after restore ${tok}`,
        },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: authorCookies },
      })
    ).json();

    const postRemove = await (
      await request.post(`${API_BASE_URL}/api/social/posts`, {
        data: {
          scope: 'GENERAL',
          title: `PermRemove Post ${tok}`,
          body: `Permanently removed content ${tok}`,
        },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: authorCookies },
      })
    ).json();

    const postThread = await (
      await request.post(`${API_BASE_URL}/api/social/posts`, {
        data: {
          scope: 'GENERAL',
          title: `Thread Host Post ${tok}`,
          body: `Post hosting comment thread moderation ${tok}`,
        },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: authorCookies },
      })
    ).json();

    // Thread structure: C_parent with 2 replies (R_one, R_two) + unrelated C_keep
    const parentComment = await (
      await request.post(`${API_BASE_URL}/api/social/posts/${postThread.id}/comments`, {
        data: { body: `Parent to remove ${tok}` },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: authorCookies },
      })
    ).json();
    const replyOne = await (
      await request.post(`${API_BASE_URL}/api/social/comments/${parentComment.id}/replies`, {
        data: { body: `Child reply one ${tok}` },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: followerCookies },
      })
    ).json();
    const replyTwo = await (
      await request.post(`${API_BASE_URL}/api/social/comments/${parentComment.id}/replies`, {
        data: { body: `Child reply two ${tok}` },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: authorCookies },
      })
    ).json();
    const siblingKeep = await (
      await request.post(`${API_BASE_URL}/api/social/posts/${postThread.id}/comments`, {
        data: { body: `Unrelated sibling kept ${tok}` },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: followerCookies },
      })
    ).json();

    // Reports against Hide/Restore post, Permanent Removal post, and Parent Comment
    const repHide = await (
      await request.post(`${API_BASE_URL}/api/social/reports`, {
        data: { targetType: 'POST', targetId: postHide.id, reason: 'SPAM', details: `HR ${tok}` },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: followerCookies },
      })
    ).json();
    const repRemove = await (
      await request.post(`${API_BASE_URL}/api/social/reports`, {
        data: {
          targetType: 'POST',
          targetId: postRemove.id,
          reason: 'HATE_SPEECH',
          details: `PR ${tok}`,
        },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: followerCookies },
      })
    ).json();
    const repThread = await (
      await request.post(`${API_BASE_URL}/api/social/reports`, {
        data: {
          targetType: 'COMMENT',
          targetId: parentComment.id,
          reason: 'HARASSMENT',
          details: `TH ${tok}`,
        },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: followerCookies },
      })
    ).json();

    const followerSession = await signInStudentInBrowser(browser, {
      username: follower.username,
      password: follower.password,
    });
    const modSession = await signInModeratorInBrowser(browser, { route: '/admin/moderation' });

    const { page: stuPage, monitor: stuMonitor } = followerSession;
    const { page: modPage, monitor: modMonitor } = modSession;

    try {
      // Initial baseline check for follower: author has 3 Posts visible
      await stuPage.goto(`/student/profile/${author.id}`);
      await expect(stuPage.locator('span', { hasText: '3 Posts' })).toBeVisible();

      // 1. HIDE_CONTENT via direct content moderation -> post vanishes everywhere & report remains PENDING
      const hideModal = await openReportDetailInQueue(modPage, repHide.id);
      await hideModal.getByLabel('Moderation reason').fill(`Hide temporarily ${tok}`);
      await hideModal.getByRole('button', { name: 'Hide Content' }).click();
      await expect(hideModal.getByRole('status')).toContainText('HIDE_CONTENT applied.');
      await hideModal.getByRole('button', { name: 'Close' }).click();
      await expect(modPage.locator('.card', { hasText: `Report ${repHide.id}` }).first()).toContainText(
        'PENDING'
      );

      // Follower verifies hidden post excluded from General, Following, Search, Author profile (postsCount=2), and PostDetail (404)
      await stuPage.getByRole('link', { name: 'Community', exact: true }).click();
      await expect(stuPage.getByText(postHide.title)).toHaveCount(0);
      await stuPage.getByRole('tab', { name: 'Following' }).click();
      await expect(stuPage.getByText(postHide.title)).toHaveCount(0);
      await stuPage.getByLabel('Search discussions').fill(postHide.title);
      await stuPage.getByRole('button', { name: 'Search' }).click();
      await expect(stuPage.getByRole('heading', { name: 'No matching posts' })).toBeVisible();

      await stuPage.goto(`/student/profile/${author.id}`);
      await expect(stuPage.locator('span', { hasText: '2 Posts' })).toBeVisible();
      await expect(stuPage.getByText(postHide.title)).toHaveCount(0);

      await stuPage.goto(`/student/posts/${postHide.id}`);
      await expect(stuPage.getByRole('heading', { level: 1, name: 'Post not found' })).toBeVisible();

      // 2. RESTORE_CONTENT -> visibility, counts, original title/body/author preserved + audit entry created
      const restoreModal = await openReportDetailInQueue(modPage, repHide.id);
      await restoreModal.getByLabel('Moderation reason').fill(`Restored after review ${tok}`);
      await restoreModal.getByRole('button', { name: 'Restore Content' }).click();
      await expect(restoreModal.getByRole('status')).toContainText('RESTORE_CONTENT applied.');
      await expect(restoreModal.getByText('RESTORE_CONTENT (HIDDEN → ACTIVE)')).toBeVisible();
      await restoreModal.getByRole('button', { name: 'Close' }).click();

      await stuPage.goto(`/student/profile/${author.id}`);
      await expect(stuPage.locator('span', { hasText: '3 Posts' })).toBeVisible();
      await expect(stuPage.getByText(postHide.title)).toBeVisible();
      await stuPage.goto(`/student/posts/${postHide.id}`);
      await expect(
        stuPage.getByRole('heading', { level: 1, name: postHide.title })
      ).toBeVisible();
      await expect(stuPage.getByText(postHide.body)).toBeVisible();

      // 3. Permanent post removal on separate postRemove -> confirmation dialog, vanished everywhere, non-restorable
      const removeModal = await openReportDetailInQueue(modPage, repRemove.id);
      await removeModal.getByLabel('Moderation reason').fill(`Permanent violation ${tok}`);
      await removeModal.getByRole('button', { name: 'Remove Content' }).click();
      await expect(
        removeModal.getByRole('region', { name: 'Confirm permanent content removal' })
      ).toBeVisible();
      await removeModal.getByRole('button', { name: 'Confirm Remove Content' }).click();

      await expect(removeModal.getByRole('status')).toContainText('REMOVE_CONTENT applied.');
      await expect(
        removeModal.getByText('Content status is permanently REMOVED and cannot be restored.')
      ).toBeVisible();
      await expect(removeModal.getByRole('button', { name: 'Restore Content' })).toHaveCount(0);
      await expect(removeModal.getByRole('button', { name: 'Hide Content' })).toHaveCount(0);
      await removeModal.getByRole('button', { name: 'Close' }).click();

      await stuPage.goto(`/student/profile/${author.id}`);
      await expect(stuPage.locator('span', { hasText: '2 Posts' })).toBeVisible();
      await expect(stuPage.getByText(postRemove.title)).toHaveCount(0);
      await stuPage.goto(`/student/posts/${postRemove.id}`);
      await expect(stuPage.getByRole('heading', { level: 1, name: 'Post not found' })).toBeVisible();

      // Direct API cannot restore, edit, like, or revive permanently removed post
      expect(
        (
          await request.patch(`${API_BASE_URL}/api/admin/moderation/posts/${postRemove.id}`, {
            data: { action: 'RESTORE_CONTENT', reason: 'Attempt revive' },
            headers: { Origin: DEFAULT_ORIGIN, Cookie: modCookies },
          })
        ).status()
      ).toBe(409);
      expect(
        (
          await request.patch(`${API_BASE_URL}/api/social/posts/${postRemove.id}`, {
            data: { title: 'Revive edit' },
            headers: { Origin: DEFAULT_ORIGIN, Cookie: authorCookies },
          })
        ).status()
      ).toBe(404);
      expect(
        (
          await request.put(`${API_BASE_URL}/api/social/posts/${postRemove.id}/like`, {
            headers: { Origin: DEFAULT_ORIGIN, Cookie: followerCookies },
          })
        ).status()
      ).toBe(404);

      // 4. Parent comment permanent removal hides C_parent + R_one + R_two without placeholders, keeps C_keep & leaves repThread open until explicitly updated
      const threadModal = await openReportDetailInQueue(modPage, repThread.id);
      await threadModal.getByLabel('Moderation reason').fill(`Remove abusive thread ${tok}`);
      await threadModal.getByRole('button', { name: 'Remove Content' }).click();
      await threadModal.getByRole('button', { name: 'Confirm Remove Content' }).click();
      await expect(threadModal.getByRole('status')).toContainText('REMOVE_CONTENT applied.');
      await expect(threadModal.getByText('REMOVE_CONTENT (ACTIVE → REMOVED)')).toBeVisible();
      await threadModal.getByRole('button', { name: 'Close' }).click();

      // Report stays PENDING until explicitly resolved/dismissed!
      await expect(
        modPage.locator('.card', { hasText: `Report ${repThread.id}` }).first()
      ).toContainText('PENDING');

      // Student visits PostDetail -> whole thread gone cleanly, zero placeholders, sibling kept, comments (1)
      await stuPage.goto(`/student/posts/${postThread.id}`);
      await expect(stuPage.getByRole('heading', { name: 'Comments (1)' })).toBeVisible();
      await expect(stuPage.getByText(parentComment.body)).toHaveCount(0);
      await expect(stuPage.getByText(replyOne.body)).toHaveCount(0);
      await expect(stuPage.getByText(replyTwo.body)).toHaveCount(0);
      await expect(stuPage.getByText(/\[deleted\]|\[removed\]/i)).toHaveCount(0);
      await expect(stuPage.locator('.card p', { hasText: siblingKeep.body })).toBeVisible();

      const apiComments = await (
        await request.get(`${API_BASE_URL}/api/social/posts/${postThread.id}/comments`, {
          headers: { Origin: DEFAULT_ORIGIN, Cookie: followerCookies },
        })
      ).json();
      expect(apiComments.items.map((c) => c.id)).toEqual([siblingKeep.id]);

      // Explicitly dismiss repThread after content removal (since target is already REMOVED)
      const closeThreadModal = await openReportDetailInQueue(modPage, repThread.id);
      await closeThreadModal
        .getByLabel('Resolution note')
        .fill(`Closed after parent thread removal ${tok}`);
      await closeThreadModal.getByRole('button', { name: 'Dismiss Report' }).click();
      await expect(closeThreadModal.getByRole('status')).toContainText('Report updated to DISMISSED.');
      await expect(closeThreadModal.getByText('DISMISS_REPORT (PENDING → DISMISSED)')).toBeVisible();
      await closeThreadModal.getByRole('button', { name: 'Close' }).click();

      stuMonitor.assertClean();
      modMonitor.assertClean();
    } finally {
      await followerSession.context.close();
      await modSession.context.close();
    }
  });
});
