import { expect, test } from '@playwright/test';
import {
  capturePgAuditBaseline,
  createRunToken,
  ensureE2eModeratorAndDemoFixtures,
  fetchRunAuditLogsViaApi,
  filterRunAuditLogs,
  getE2eIdentities,
  importApiModule,
  resolveValidatedE2eEnvironment,
} from './helpers/e2eInfra.mjs';
import {
  API_BASE_URL,
  DEFAULT_ORIGIN,
  apiLogin,
  apiLoginDesignatedModerator,
  createStudentFixture,
  openReportDetailInQueue,
  signInModeratorInBrowser,
} from './helpers/socialE2eHelpers.mjs';

test.describe('Phase 8.3: Read-Only Audit Logs UI & Immutable Correlation (A9)', () => {
  test.beforeAll(() => {
    process.env.NODE_ENV = 'test';
    process.env.PG_TEST_DATABASE = resolveValidatedE2eEnvironment(process.env);
  });

  test.afterAll(async () => {
    const { closePgPool } = await importApiModule('config/postgres.js');
    await closePgPool();
  });

  test('verifies Audit Logs UI filters, pagination, read-only rendering, exact run-token audit correlation without fabricating report-resolution events, and survival across mutable cleanup', async ({
    browser,
    request,
  }) => {
    const runToken = createRunToken('p83_audit');
    const padToken = createRunToken('p83_pad');
    const { moderator } = getE2eIdentities();
    const { getPgPool } = await importApiModule('config/postgres.js');
    const pool = getPgPool();

    const baselineIds = await capturePgAuditBaseline(pool);

    const author = await createStudentFixture({ prefix: 'p83_aua', name: 'Audit Author' });
    const reporter = await createStudentFixture({ prefix: 'p83_aur', name: 'Audit Reporter' });

    const { cookies: authorCookies } = await apiLogin(request, {
      username: author.username,
      password: author.password,
    });
    const { cookies: reporterCookies } = await apiLogin(request, {
      username: reporter.username,
      password: reporter.password,
    });
    const { cookies: modCookies } = await apiLoginDesignatedModerator(request);

    // Create >20 padding audit entries on a dedicated post so Audit Logs UI Load More pagination is genuinely exercised
    const padPost = await (
      await request.post(`${API_BASE_URL}/api/social/posts`, {
        data: { scope: 'GENERAL', title: `Pad Post ${padToken}`, body: `Pagination pad ${padToken}` },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: authorCookies },
      })
    ).json();

    for (let i = 1; i <= 11; i += 1) {
      await request.patch(`${API_BASE_URL}/api/admin/moderation/posts/${padPost.id}`, {
        data: { action: 'HIDE_CONTENT', reason: `Pad hide ${i} ${padToken}` },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: modCookies },
      });
      await request.patch(`${API_BASE_URL}/api/admin/moderation/posts/${padPost.id}`, {
        data: { action: 'RESTORE_CONTENT', reason: `Pad restore ${i} ${padToken}` },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: modCookies },
      });
    }

    // Create our primary run-token-tagged post and report
    const auditedPost = await (
      await request.post(`${API_BASE_URL}/api/social/posts`, {
        data: {
          scope: 'GENERAL',
          title: `Audited Target ${runToken}`,
          body: `Audited snapshot body ${runToken}`,
        },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: authorCookies },
      })
    ).json();

    const report = await (
      await request.post(`${API_BASE_URL}/api/social/reports`, {
        data: {
          targetType: 'POST',
          targetId: auditedPost.id,
          reason: 'SPAM',
          details: `Audit check report ${runToken}`,
        },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: reporterCookies },
      })
    ).json();

    const modSession = await signInModeratorInBrowser(browser, { route: '/admin/moderation' });
    const { page: modPage, monitor: modMonitor } = modSession;

    try {
      // 1. Perform MARK_UNDER_REVIEW + direct HIDE + RESTORE + explicit REMOVE via UI
      const modal = await openReportDetailInQueue(modPage, report.id);

      await modal.getByRole('button', { name: 'Mark Under Review' }).click();
      await expect(modal.getByRole('status')).toContainText('Report updated to UNDER_REVIEW.');

      await modal.getByLabel('Moderation reason').fill(`Audit hide ${runToken}`);
      await modal.getByRole('button', { name: 'Hide Content' }).click();
      await expect(modal.getByRole('status')).toContainText('HIDE_CONTENT applied.');

      await modal.getByLabel('Moderation reason').fill(`Audit restore ${runToken}`);
      await modal.getByRole('button', { name: 'Restore Content' }).click();
      await expect(modal.getByRole('status')).toContainText('RESTORE_CONTENT applied.');

      await modal.getByLabel('Resolution note').fill(`Final removal via report ${runToken}`);
      await modal.getByLabel('Action when resolving report').selectOption('REMOVE_CONTENT');
      await modal.getByRole('button', { name: 'Resolve with Action' }).click();
      await modal.getByRole('button', { name: 'Confirm Permanent Removal' }).click();
      await expect(modal.getByRole('status')).toContainText(
        'Report updated to RESOLVED_ACTION_TAKEN.'
      );
      await modal.getByRole('button', { name: 'Close' }).click();

      // 2. Switch to read-only Audit Logs tab -> inspect entries, filters, pagination, and absence of edit/delete buttons
      await modPage.getByRole('tab', { name: 'Audit Logs' }).click();
      await expect(
        modPage.locator('.card', { hasText: `Target: ${auditedPost.id}` }).first()
      ).toBeVisible();

      const auditEntryCard = modPage
        .locator('.card', { hasText: `Final removal via report ${runToken}` })
        .first();
      await expect(auditEntryCard).toContainText('REMOVE_CONTENT');
      await expect(auditEntryCard).toContainText(moderator.username);
      await expect(auditEntryCard).toContainText('ACTIVE → REMOVED');
      await expect(auditEntryCard).toContainText(`Audited Target ${runToken}`);

      // Strictly read-only: no Edit / Delete / Remove controls anywhere inside Audit Logs view
      await expect(modPage.getByRole('button', { name: /^Edit$|^Delete$|^Remove Content$/i })).toHaveCount(0);

      // Pagination works across >20 audit rows
      const loadMoreAuditBtn = modPage.getByRole('button', { name: 'Load more audit logs' });
      await expect(loadMoreAuditBtn).toBeVisible();
      await loadMoreAuditBtn.click();
      await expect(
        modPage.locator('.card', { hasText: `Pad hide 1 ${padToken}` }).first()
      ).toBeVisible();

      // Action & target filters work cleanly
      await modPage.locator('#audit-target-type').selectOption('POST');
      await modPage.locator('#audit-action').selectOption('MARK_UNDER_REVIEW');
      await modPage.getByRole('button', { name: 'Apply Audit Filters' }).click();
      await expect(
        modPage.locator('.card', { hasText: `Target: ${auditedPost.id}` }).first()
      ).toContainText('PENDING → UNDER_REVIEW');

      // 3. Correlate exact API audit entries across cursor pagination without global count assumptions
      const apiAuditSearch = await fetchRunAuditLogsViaApi({
        request,
        cookies: modCookies,
        baselineIds,
        runToken,
        pageLimit: 2,
        stopWhenFound: false,
      });
      expect(apiAuditSearch.pagesFetched).toBeGreaterThanOrEqual(2);
      expect(apiAuditSearch.items).toHaveLength(4);

      const actionsRecorded = apiAuditSearch.items.map((item) => item.action);
      expect(actionsRecorded.sort()).toEqual([
        'HIDE_CONTENT',
        'MARK_UNDER_REVIEW',
        'REMOVE_CONTENT',
        'RESTORE_CONTENT',
      ]);

      for (const entry of apiAuditSearch.items) {
        expect(baselineIds.has(entry.id)).toBe(false);
        expect(entry.targetExternalId).toBe(auditedPost.id);
        expect(entry.moderatorUsernameSnapshot).toBe(moderator.username);
      }

      // Direct content actions (HIDE_CONTENT / RESTORE_CONTENT) did NOT fabricate reportExternalId resolution events
      const directHideAudit = apiAuditSearch.items.find((e) => e.action === 'HIDE_CONTENT');
      const directRestoreAudit = apiAuditSearch.items.find((e) => e.action === 'RESTORE_CONTENT');
      expect(directHideAudit.reportExternalId).toBeNull();
      expect(directRestoreAudit.reportExternalId).toBeNull();

      // Clean filterRunAuditLogs invariant check
      expect(
        filterRunAuditLogs(apiAuditSearch.items, { baselineIds, runToken }).map((i) => i.id)
      ).toEqual(apiAuditSearch.items.map((i) => i.id));

      // 4. Audit entries survive mutable-table cleanup and remain queryable afterwards
      await ensureE2eModeratorAndDemoFixtures({ resetMutableData: true });
      const postCleanupCheck = await fetchRunAuditLogsViaApi({
        request,
        cookies: (await apiLoginDesignatedModerator(request)).cookies,
        baselineIds,
        runToken,
        pageLimit: 10,
        stopWhenFound: false,
      });
      expect(postCleanupCheck.items).toHaveLength(4);

      modMonitor.assertClean();
    } finally {
      await modSession.context.close();
    }
  });
});
