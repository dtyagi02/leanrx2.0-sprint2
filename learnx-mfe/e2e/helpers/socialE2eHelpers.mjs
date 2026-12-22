import crypto from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect } from '@playwright/test';
import { API_DIR, createRunToken, getE2eIdentities, importApiModule } from './e2eInfra.mjs';

export const API_BASE_URL = 'http://127.0.0.1:8080';
export const DEFAULT_ORIGIN = 'http://localhost:5000';

export function attachRuntimeMonitors(page) {
  const pageErrors = [];
  const serverErrors = [];

  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('response', (res) => {
    if (res.status() >= 500) {
      serverErrors.push(`${res.status()} ${res.url()}`);
    }
  });

  return {
    pageErrors,
    serverErrors,
    assertClean() {
      expect(pageErrors, `Unexpected page errors: ${pageErrors.join('; ')}`).toEqual([]);
      expect(serverErrors, `Unexpected 5xx responses: ${serverErrors.join('; ')}`).toEqual([]);
    },
  };
}

export async function createStudentFixture({
  prefix = 'p82_stu',
  name = 'Phase 8.2 Student',
  bio = '',
  password = 'Password@123',
  blocked = false,
} = {}) {
  const rawPrefix = prefix.replace(/[^a-z0-9_]/gi, '').slice(0, 12) || 'p82';
  const username = `${rawPrefix}_${String(Date.now()).slice(-6)}_${crypto.randomUUID().slice(0, 8)}`.toLowerCase();
  const [
    { BCRYPT_ROUNDS, ROLES },
    { getExternalUserId },
    { identityRepository },
    { allocateTransitionalMongoId },
    { getPgPool },
  ] = await Promise.all([
    importApiModule('modules/identity/identity.constants.js'),
    importApiModule('modules/identity/identity.mapper.js'),
    importApiModule('modules/identity/identity.repository.js'),
    importApiModule('modules/identity/identity.service.js'),
    importApiModule('config/postgres.js'),
  ]);

  const bcryptModule = await import(
    pathToFileURL(path.join(API_DIR, 'node_modules', 'bcryptjs', 'index.js')).href
  );
  const bcrypt = bcryptModule.default || bcryptModule;
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  const created = await identityRepository.createUser({
    username,
    name,
    passwordHash,
    role: ROLES.STUDENT,
    blocked,
    legacyMongoId: allocateTransitionalMongoId(),
  });

  if (bio) {
    await getPgPool().query('UPDATE users SET bio = $1 WHERE id = $2::uuid', [bio, created.id]);
  }

  return {
    pgId: created.id,
    id: getExternalUserId(created),
    username: created.username,
    name,
    bio,
    password,
    blocked,
  };
}

export async function apiLogin(request, { username, password }) {
  const res = await request.post(`${API_BASE_URL}/api/auth/login`, {
    data: { username, password },
    headers: { Origin: DEFAULT_ORIGIN },
  });
  expect(res.status()).toBe(200);
  return {
    cookies: res.headers()['set-cookie'],
    user: await res.json(),
  };
}

export async function apiLoginDesignatedModerator(request) {
  const { moderator } = getE2eIdentities();
  return apiLogin(request, { username: moderator.username, password: moderator.password });
}

export async function apiLoginOrdinaryAdmin(request) {
  const { admin } = getE2eIdentities();
  return apiLogin(request, { username: admin.username, password: admin.password });
}

export async function signInStudentInBrowser(browser, { username, password, route = '/student' }) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const monitor = attachRuntimeMonitors(page);

  await page.goto(route);
  await page.locator('input[name="username"]').fill(username);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).nth(1).click();
  await expect(page.getByText('Connected to API')).toBeVisible();

  return { context, page, monitor };
}

export async function createSubjectFixture(
  request,
  { name, difficulty = 'Intermediate', description = 'Phase 8.2 isolated subject' } = {}
) {
  const { cookies: adminCookies } = await apiLoginOrdinaryAdmin(request);
  const subjectName = name || `Sub ${createRunToken('p82sub')}`;

  const subRes = await request.post(`${API_BASE_URL}/api/subjects`, {
    data: { name: subjectName, difficulty, description },
    headers: { Origin: DEFAULT_ORIGIN, Cookie: adminCookies },
  });
  expect(subRes.status()).toBe(201);
  const subject = await subRes.json();

  const { getPgPool } = await importApiModule('config/postgres.js');
  const pool = getPgPool();
  const pgRow = (
    await pool.query('SELECT id FROM subjects WHERE legacy_mongo_id = $1 LIMIT 1', [subject.id])
  ).rows[0];

  return {
    ...subject,
    pgId: pgRow.id,
    adminCookies,
  };
}

export async function enrollStudentWithStatus(request, { student, subject, status = 'ENROLLED' }) {
  const { cookies } = await apiLogin(request, {
    username: student.username,
    password: student.password,
  });
  const res = await request.post(`${API_BASE_URL}/api/enrollments`, {
    data: { subjectId: subject.id },
    headers: { Origin: DEFAULT_ORIGIN, Cookie: cookies },
  });
  expect(res.status()).toBe(201);
  const enrollment = await res.json();

  if (status !== 'ENROLLED') {
    const { getPgPool } = await importApiModule('config/postgres.js');
    await getPgPool().query('UPDATE enrollments SET status = $1 WHERE student_id = $2::uuid AND subject_id = $3::uuid', [
      status,
      student.pgId,
      subject.pgId,
    ]);
  }

  return { enrollment, cookies };
}

export async function signInAdminInBrowser(browser, { username, password, route = '/admin' }) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const monitor = attachRuntimeMonitors(page);

  await page.goto(route);
  await page.locator('input[name="username"]').fill(username);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: /Sign out/i })).toBeVisible();

  return { context, page, monitor };
}

export async function signInOrdinaryAdminInBrowser(browser, { route = '/admin' } = {}) {
  const { admin } = getE2eIdentities();
  return signInAdminInBrowser(browser, {
    username: admin.username,
    password: admin.password,
    route,
  });
}

export async function signInModeratorInBrowser(browser, { route = '/admin' } = {}) {
  const { moderator } = getE2eIdentities();
  return signInAdminInBrowser(browser, {
    username: moderator.username,
    password: moderator.password,
    route,
  });
}

/**
 * Finds a specific report card inside ModerationQueuePage (advancing cursor pagination if needed)
 * and opens its ReportDetailModal. Never assumes reports land on page 1.
 */
export async function openReportDetailInQueue(modPage, reportId, { maxPages = 20 } = {}) {
  // Wait for ModerationQueuePage initial fetch to settle before scanning rendered report cards
  await expect(
    modPage
      .getByRole('button', { name: 'Inspect Report' })
      .first()
      .or(modPage.getByRole('heading', { name: 'No reports match your filters' }))
  ).toBeVisible();

  const targetCard = modPage.locator('.card', { hasText: `Report ${reportId}` }).first();

  for (let pageIndex = 0; pageIndex < maxPages; pageIndex += 1) {
    if ((await targetCard.count()) > 0 && (await targetCard.isVisible())) {
      await targetCard.getByRole('button', { name: 'Inspect Report' }).click();
      const modal = modPage.getByRole('dialog');
      await expect(
        modal.getByRole('heading', { name: 'Report Details & Moderation' })
      ).toBeVisible();
      await expect(modal.getByText(`Report ID: ${reportId}`)).toBeVisible();
      return modal;
    }

    const loadMoreBtn = modPage.getByRole('button', { name: 'Load more reports' });
    if ((await loadMoreBtn.count()) === 0) {
      break;
    }
    await loadMoreBtn.click();
    await expect(modPage.getByRole('button', { name: 'Loading...' })).toHaveCount(0);
  }

  throw new Error(`Report ${reportId} was not found in ModerationQueuePage after exhausting pages`);
}
