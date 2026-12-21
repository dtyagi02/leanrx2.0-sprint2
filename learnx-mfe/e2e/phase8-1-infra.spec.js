import { expect, test } from '@playwright/test';
import {
  EXPECTED_APPLIED_MIGRATIONS,
  assertConnectedTestDatabase,
  assertSafeE2eDatabaseTarget,
  capturePgAuditBaseline,
  createRunToken,
  ensureE2eModeratorAndDemoFixtures,
  filterRunAuditLogs,
  getE2eIdentities,
  importApiModule,
  verifyModeratorFixtureInvariants,
} from './helpers/e2eInfra.mjs';

function attachInfraMonitors(page) {
  const pageErrors = [];
  const serverErrors = [];
  const remoteEntriesLoaded = new Set();

  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('response', (res) => {
    const url = res.url();
    if (url.includes('remoteEntry.js') && res.status() === 200) {
      remoteEntriesLoaded.add(url);
    }
    if (res.status() >= 500) {
      serverErrors.push(`${res.status()} ${url}`);
    }
  });

  return {
    pageErrors,
    serverErrors,
    remoteEntriesLoaded,
    assertClean() {
      expect(pageErrors, `Unexpected page errors: ${pageErrors.join('; ')}`).toEqual([]);
      expect(serverErrors, `Unexpected 5xx responses: ${serverErrors.join('; ')}`).toEqual([]);
    },
  };
}

test.describe.serial('Phase 8.1: E2E Infrastructure, Database Safety & Fixture Hardening', () => {
  test.beforeAll(() => {
    process.env.NODE_ENV = 'test';
    process.env.PG_TEST_DATABASE = process.env.PG_TEST_DATABASE || 'learnx_test';
  });

  test.afterAll(async () => {
    const { closePgPool } = await importApiModule('config/postgres.js');
    await closePgPool();
  });

  test('validates dedicated test DB safety, migration readiness, idempotent moderator fixture, and audit-log isolation across cleanup', async ({
    request,
  }) => {
    // 1. Unsafe database configurations fail loudly before any connection or truncation
    expect(() =>
      assertSafeE2eDatabaseTarget({
        nodeEnv: 'production',
        pgDatabase: 'learnx',
        pgTestDatabase: 'learnx_test',
      })
    ).toThrow(/production/i);
    expect(() =>
      assertSafeE2eDatabaseTarget({
        nodeEnv: 'test',
        pgDatabase: 'learnx',
        pgTestDatabase: 'learnx',
      })
    ).toThrow(/development database/i);
    expect(() =>
      assertSafeE2eDatabaseTarget({
        nodeEnv: 'test',
        pgDatabase: 'learnx',
        pgTestDatabase: '',
      })
    ).toThrow(/PG_TEST_DATABASE/i);
    expect(() =>
      assertSafeE2eDatabaseTarget({
        nodeEnv: 'test',
        pgDatabase: 'learnx',
        pgTestDatabase: 'learnx_prod',
      })
    ).toThrow(/production-named/i);
    expect(() =>
      assertSafeE2eDatabaseTarget({
        nodeEnv: 'test',
        pgDatabase: 'custom_db',
        pgTestDatabase: 'custom_db',
      })
    ).toThrow(/development database/i);
    expect(
      assertSafeE2eDatabaseTarget({
        nodeEnv: 'test',
        pgDatabase: 'learnx',
        pgTestDatabase: 'learnx_test',
      })
    ).toBe('learnx_test');

    // 2. Verify connected PG pool targets learnx_test with all 0001-0010 migrations applied
    const { getPgPool } = await importApiModule('config/postgres.js');
    const { getMigrationStatus } = await importApiModule('database/scripts/migrate.js');
    const pool = getPgPool();
    const expectedDb = process.env.PG_TEST_DATABASE || 'learnx_test';
    await assertConnectedTestDatabase(pool, expectedDb);

    const migrationStatus = await getMigrationStatus({ useTestDatabase: true });
    expect(migrationStatus.database).toBe(expectedDb);
    expect(migrationStatus.pending).toEqual([]);
    for (const migrationName of EXPECTED_APPLIED_MIGRATIONS) {
      expect(migrationStatus.applied.map((m) => m.name)).toContain(migrationName);
    }

    // 3. Repeated fixture setup is idempotent and preserves single designated moderator + non-moderator admin
    const identities = getE2eIdentities();
    const runOne = await ensureE2eModeratorAndDemoFixtures({ resetMutableData: false });
    const runTwo = await ensureE2eModeratorAndDemoFixtures({ resetMutableData: false });
    expect(runOne.verification.designated.id).toBe(runTwo.verification.designated.id);
    expect(runTwo.verification.designated.username).toBe(identities.moderator.username);
    expect(runTwo.verification.ordinaryAdmin.username).toBe(identities.admin.username);
    expect(runTwo.verification.ordinaryAdmin.canModerateSocial).toBe(false);
    await verifyModeratorFixtureInvariants(
      pool,
      identities.moderator.username,
      identities.admin.username
    );

    // 4. Audit-log baseline capture & per-run isolation survive mutable-table cleanup and DB immutability triggers remain intact
    const runToken = createRunToken('infra_audit');
    const baselineIds = await capturePgAuditBaseline(pool);

    const studentLoginRes = await request.post('http://127.0.0.1:8080/api/auth/login', {
      data: { username: identities.student.username, password: identities.student.password },
      headers: { Origin: 'http://localhost:5000' },
    });
    expect(studentLoginRes.status()).toBe(200);
    const studentCookies = studentLoginRes.headers()['set-cookie'];

    const probePostRes = await request.post('http://127.0.0.1:8080/api/social/posts', {
      data: {
        scope: 'GENERAL',
        title: `Infra Probe ${runToken}`,
        body: `Validating append-only audit isolation ${runToken}`,
      },
      headers: { Origin: 'http://localhost:5000', Cookie: studentCookies },
    });
    expect(probePostRes.status()).toBe(201);
    const probePost = await probePostRes.json();

    const modLoginRes = await request.post('http://127.0.0.1:8080/api/auth/login', {
      data: { username: identities.moderator.username, password: identities.moderator.password },
      headers: { Origin: 'http://localhost:5000' },
    });
    expect(modLoginRes.status()).toBe(200);
    const modCookies = modLoginRes.headers()['set-cookie'];

    const modHideRes = await request.patch(
      `http://127.0.0.1:8080/api/admin/moderation/posts/${probePost.id}`,
      {
        data: { action: 'HIDE_CONTENT', reason: `Infra audit check ${runToken}` },
        headers: { Origin: 'http://localhost:5000', Cookie: modCookies },
      }
    );
    expect(modHideRes.status()).toBe(200);

    const apiAuditRes = await request.get('http://127.0.0.1:8080/api/admin/moderation/audit-logs?limit=50', {
      headers: { Origin: 'http://localhost:5000', Cookie: modCookies },
    });
    expect(apiAuditRes.status()).toBe(200);
    const apiAuditJson = await apiAuditRes.json();
    const matchedApiLogs = filterRunAuditLogs(apiAuditJson.items, { baselineIds, runToken });
    expect(matchedApiLogs).toHaveLength(1);
    expect(matchedApiLogs[0].targetExternalId).toBe(probePost.id);

    // Immutability triggers remain active (UPDATE/DELETE/TRUNCATE fail with 42501)
    await expect(
      pool.query('DELETE FROM moderation_audit_logs WHERE id = $1::uuid', [matchedApiLogs[0].id])
    ).rejects.toMatchObject({ code: '42501' });

    // Simulate E2E clean reset -> audit row created by this run survives cleanly
    await ensureE2eModeratorAndDemoFixtures({ resetMutableData: true });
    const survivedRow = await pool.query(
      'SELECT id, reason, target_external_id AS "targetExternalId" FROM moderation_audit_logs WHERE id = $1::uuid',
      [matchedApiLogs[0].id]
    );
    expect(survivedRow.rows).toHaveLength(1);
    expect(survivedRow.rows[0].targetExternalId).toBe(probePost.id);
    expect(survivedRow.rows[0].reason).toContain(runToken);
  });

  test('verifies backend health/readiness, Host/Admin/Student MFE runtime loading, and 3-identity authorization boundaries', async ({
    browser,
    request,
  }) => {
    const identities = getE2eIdentities();

    const healthRes = await request.get('http://127.0.0.1:8080/api/health/ready');
    expect(healthRes.status()).toBe(200);
    expect(await healthRes.json()).toMatchObject({
      status: 'ready',
      databases: { postgres: 'connected' },
    });

    // 1. Host shell runtime loads cleanly
    const hostCtx = await browser.newContext();
    const hostPage = await hostCtx.newPage();
    const hostMonitor = attachInfraMonitors(hostPage);
    await hostPage.goto('/');
    await expect(hostPage.getByRole('heading', { name: 'Explore Subjects' })).toBeVisible();
    hostMonitor.assertClean();
    await hostCtx.close();

    // 2. Student context loads Student MFE (:5002), accesses social profile API, denied admin & moderation
    const studentCtx = await browser.newContext();
    const studentPage = await studentCtx.newPage();
    const studentMonitor = attachInfraMonitors(studentPage);
    await studentPage.goto('/student');
    await expect
      .poll(() =>
        [...studentMonitor.remoteEntriesLoaded].some((u) => u.includes(':5002/assets/remoteEntry.js'))
      )
      .toBe(true);

    await studentPage.locator('input[name="username"]').fill(identities.student.username);
    await studentPage.locator('input[name="password"]').fill(identities.student.password);
    await studentPage.getByRole('button', { name: 'Sign in' }).nth(1).click();
    await expect(studentPage.getByText('Connected to API')).toBeVisible();

    const studentChecks = await studentPage.evaluate(async () => {
      const [me, social, adminUsers, modQueue] = await Promise.all([
        fetch('http://localhost:8080/api/auth/me', { credentials: 'include' }).then((r) => r.json()),
        fetch('http://localhost:8080/api/social/profiles/me', { credentials: 'include' }).then((r) => r.status),
        fetch('http://localhost:8080/api/admin/students', { credentials: 'include' }).then((r) => r.status),
        fetch('http://localhost:8080/api/admin/moderation/reports', { credentials: 'include' }).then((r) => r.status),
      ]);
      return { me, social, adminUsers, modQueue };
    });
    expect(studentChecks.me.role).toBe('STUDENT');
    expect(studentChecks.me.canModerateSocial).toBeUndefined();
    expect(studentChecks.social).toBe(200);
    expect(studentChecks.adminUsers).toBe(403);
    expect(studentChecks.modQueue).toBe(403);
    studentMonitor.assertClean();

    // 3. Ordinary ADMIN context loads Admin MFE (:5001), has no Moderation nav, denied /admin/moderation & moderation/social APIs
    const adminCtx = await browser.newContext();
    const adminPage = await adminCtx.newPage();
    const adminMonitor = attachInfraMonitors(adminPage);
    await adminPage.goto('/admin');
    await expect
      .poll(() =>
        [...adminMonitor.remoteEntriesLoaded].some((u) => u.includes(':5001/assets/remoteEntry.js'))
      )
      .toBe(true);

    await adminPage.locator('input[name="username"]').fill(identities.admin.username);
    await adminPage.locator('input[name="password"]').fill(identities.admin.password);
    await adminPage.getByRole('button', { name: 'Sign in' }).click();
    await expect(adminPage.getByRole('heading', { name: 'A clear view of your learning content' })).toBeVisible();
    await expect(adminPage.getByRole('link', { name: 'Moderation', exact: true })).toHaveCount(0);

    const adminChecks = await adminPage.evaluate(async () => {
      const [me, adminUsers, modQueue, social] = await Promise.all([
        fetch('http://localhost:8080/api/auth/me', { credentials: 'include' }).then((r) => r.json()),
        fetch('http://localhost:8080/api/admin/students', { credentials: 'include' }).then((r) => r.status),
        fetch('http://localhost:8080/api/admin/moderation/reports', { credentials: 'include' }).then((r) => r.status),
        fetch('http://localhost:8080/api/social/profiles/me', { credentials: 'include' }).then((r) => r.status),
      ]);
      return { me, adminUsers, modQueue, social };
    });
    expect(adminChecks.me.role).toBe('ADMIN');
    expect(adminChecks.me.canModerateSocial).toBe(false);
    expect(adminChecks.adminUsers).toBe(200);
    expect(adminChecks.modQueue).toBe(403);
    expect(adminChecks.social).toBe(403);

    await adminPage.goto('/admin/moderation');
    await expect(adminPage.getByText(/Designated Social Moderator permissions required/i)).toBeVisible();
    adminMonitor.assertClean();

    // 4. Designated Moderator context sees Moderation nav, accesses moderation queue/audit APIs, denied student social APIs
    const modCtx = await browser.newContext();
    const modPage = await modCtx.newPage();
    const modMonitor = attachInfraMonitors(modPage);
    await modPage.goto('/admin');
    await modPage.locator('input[name="username"]').fill(identities.moderator.username);
    await modPage.locator('input[name="password"]').fill(identities.moderator.password);
    await modPage.getByRole('button', { name: 'Sign in' }).click();
    await expect(modPage.getByRole('link', { name: 'Moderation', exact: true })).toBeVisible();

    const modChecks = await modPage.evaluate(async () => {
      const [me, modQueue, modAudit, socialMe, socialReport] = await Promise.all([
        fetch('http://localhost:8080/api/auth/me', { credentials: 'include' }).then((r) => r.json()),
        fetch('http://localhost:8080/api/admin/moderation/reports', { credentials: 'include' }).then((r) => r.status),
        fetch('http://localhost:8080/api/admin/moderation/audit-logs', { credentials: 'include' }).then((r) => r.status),
        fetch('http://localhost:8080/api/social/profiles/me', { credentials: 'include' }).then((r) => r.status),
        fetch('http://localhost:8080/api/social/reports', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        }).then((r) => r.status),
      ]);
      return { me, modQueue, modAudit, socialMe, socialReport };
    });
    expect(modChecks.me.role).toBe('ADMIN');
    expect(modChecks.me.canModerateSocial).toBe(true);
    expect(modChecks.modQueue).toBe(200);
    expect(modChecks.modAudit).toBe(200);
    expect(modChecks.socialMe).toBe(403);
    expect(modChecks.socialReport).toBe(403);

    modMonitor.assertClean();

    await studentCtx.close();
    await adminCtx.close();
    await modCtx.close();
  });
});
