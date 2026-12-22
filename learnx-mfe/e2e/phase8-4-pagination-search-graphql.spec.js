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
  apiLoginDesignatedModerator,
  apiLoginOrdinaryAdmin,
  createStudentFixture,
  createSubjectFixture,
  enrollStudentWithStatus,
  signInStudentInBrowser,
} from './helpers/socialE2eHelpers.mjs';

test.describe('Phase 8.4: Comment Pagination, Literal Wildcard Search (% / _) & GraphQL Isolation (G1)', () => {
  test.beforeAll(() => {
    process.env.NODE_ENV = 'test';
    process.env.PG_TEST_DATABASE = resolveValidatedE2eEnvironment(process.env);
  });

  test.afterAll(async () => {
    const { closePgPool } = await importApiModule('config/postgres.js');
    await closePgPool();
  });

  test('covers comment Load more pagination with replies, identical timestamps, deleted/hidden/removed exclusions & archived read', async ({
    browser,
    request,
  }) => {
    const tok = createRunToken('p84_cpag');
    const author = await createStudentFixture({ prefix: 'p84_ca', name: 'Comment Host' });
    const reader = await createStudentFixture({ prefix: 'p84_cr', name: 'Comment Reader' });

    const subject = await createSubjectFixture(request, { name: `Comment Pag ${tok}` });
    await enrollStudentWithStatus(request, { student: author, subject, status: 'ENROLLED' });
    await enrollStudentWithStatus(request, { student: reader, subject, status: 'IN_PROGRESS' });

    const { getPgPool } = await importApiModule('config/postgres.js');
    const { socialDiscussionRepository } = await importApiModule(
      'modules/social-discussions/socialDiscussion.repository.js'
    );
    const { socialCommentRepository } = await importApiModule(
      'modules/social-discussions/socialComment.repository.js'
    );
    const pool = getPgPool();

    const post = await socialDiscussionRepository.createPost({
      authorPgId: author.pgId,
      scope: 'SUBJECT',
      subjectPgId: subject.pgId,
      title: `Pagination Thread Post ${tok}`,
      body: `Testing >20 comment cursor pages ${tok}`,
    });

    // Insert 22 ACTIVE top-level comments (including 3 sharing identical timestamp) + 3 excluded (deleted, hidden, removed)
    const activeCommentTexts = [];
    const baseTime = new Date('2026-01-10T10:00:00.000Z');
    const sharedStamp = new Date('2026-01-10T10:00:05.000Z');

    for (let i = 1; i <= 22; i += 1) {
      const label = String(i).padStart(2, '0');
      const body = `Active C${label} ${tok}`;
      activeCommentTexts.push(body);
      const created = await socialCommentRepository.createComment({
        postPgId: post.id,
        authorPgId: author.pgId,
        body,
      });

      const ts = i >= 19 && i <= 21 ? sharedStamp : new Date(baseTime.getTime() + i * 1000);
      await pool.query('UPDATE discussion_comments SET created_at = $1 WHERE id = $2::uuid', [
        ts,
        created.id,
      ]);

      // Attach an active reply on page 1 (C01) and page 2 (C22)
      if (i === 1 || i === 22) {
        await socialCommentRepository.createComment({
          postPgId: post.id,
          parentCommentPgId: created.id,
          authorPgId: reader.pgId,
          body: `Reply on C${label} ${tok}`,
        });
      }
    }

    // Create 1 soft-deleted parent + reply, 1 HIDDEN comment, and 1 REMOVED parent + reply
    const deletedParent = await socialCommentRepository.createComment({
      postPgId: post.id,
      authorPgId: author.pgId,
      body: `Deleted Parent Leak ${tok}`,
    });
    await socialCommentRepository.createComment({
      postPgId: post.id,
      parentCommentPgId: deletedParent.id,
      authorPgId: reader.pgId,
      body: `Deleted Reply Leak ${tok}`,
    });
    await socialCommentRepository.softDeleteCommentById(deletedParent.id, author.pgId);

    const hiddenComment = await socialCommentRepository.createComment({
      postPgId: post.id,
      authorPgId: author.pgId,
      body: `Hidden Comment Leak ${tok}`,
    });
    const removedParent = await socialCommentRepository.createComment({
      postPgId: post.id,
      authorPgId: author.pgId,
      body: `Removed Parent Leak ${tok}`,
    });
    await socialCommentRepository.createComment({
      postPgId: post.id,
      parentCommentPgId: removedParent.id,
      authorPgId: reader.pgId,
      body: `Removed Reply Leak ${tok}`,
    });

    const { cookies: modCookies } = await apiLoginDesignatedModerator(request);
    expect(
      (
        await request.patch(`${API_BASE_URL}/api/admin/moderation/comments/${hiddenComment.id}`, {
          data: { action: 'HIDE_CONTENT', reason: `Hide comment ${tok}` },
          headers: { Origin: DEFAULT_ORIGIN, Cookie: modCookies },
        })
      ).status()
    ).toBe(200);
    expect(
      (
        await request.patch(`${API_BASE_URL}/api/admin/moderation/comments/${removedParent.id}`, {
          data: { action: 'REMOVE_CONTENT', reason: `Remove comment ${tok}` },
          headers: { Origin: DEFAULT_ORIGIN, Cookie: modCookies },
        })
      ).status()
    ).toBe(200);

    // Archive subject -> eligible reader keeps paginated read access
    expect(
      (
        await request.patch(`${API_BASE_URL}/api/admin/subjects/${subject.id}/archive`, {
          data: { archived: true },
          headers: { Origin: DEFAULT_ORIGIN, Cookie: subject.adminCookies },
        })
      ).status()
    ).toBe(200);

    const readerSession = await signInStudentInBrowser(browser, {
      username: reader.username,
      password: reader.password,
    });

    try {
      const { page } = readerSession;
      await page.goto(`/student/posts/${post.id}`);
      await expect(page.getByText(`Active C01 ${tok}`)).toBeVisible();
      await expect(page.getByText(`Reply on C01 ${tok}`)).toBeVisible();

      // Comments count reflects 22 active top-level + 2 active replies = 24
      await expect(page.getByRole('heading', { name: 'Comments (24)' })).toBeVisible();
      await expect(page.getByText('Commenting and replying are disabled for archived subjects.')).toBeVisible();

      // Page 1 shows 20 top-level comments; C21 & C22 sit on page 2
      await expect(page.getByText(`Active C20 ${tok}`)).toBeVisible();
      await expect(page.getByText(`Active C22 ${tok}`)).toHaveCount(0);

      const loadMoreCommentsBtn = page.getByRole('button', { name: 'Load more comments' });
      await expect(loadMoreCommentsBtn).toBeVisible();
      await loadMoreCommentsBtn.click();

      await expect(page.getByText(`Active C22 ${tok}`)).toBeVisible();
      await expect(page.getByText(`Reply on C22 ${tok}`)).toBeVisible();
      await expect(loadMoreCommentsBtn).toHaveCount(0);

      // Zero duplicates or skipped items across all 22 top-level comments
      const renderedBodies = await page
        .locator('p')
        .filter({ hasText: `Active C` })
        .evaluateAll((els) => els.map((el) => el.textContent.trim()));
      const activeOnly = renderedBodies.filter((t) => t.endsWith(tok));
      expect(activeOnly).toHaveLength(22);
      expect(new Set(activeOnly).size).toBe(22);
      for (const expectedText of activeCommentTexts) {
        expect(activeOnly).toContain(expectedText);
      }

      // Deleted, hidden, and removed comments/replies & placeholders never appear
      await expect(page.getByText(`Deleted Parent Leak ${tok}`)).toHaveCount(0);
      await expect(page.getByText(`Hidden Comment Leak ${tok}`)).toHaveCount(0);
      await expect(page.getByText(`Removed Parent Leak ${tok}`)).toHaveCount(0);
      await expect(page.getByText(`Removed Reply Leak ${tok}`)).toHaveCount(0);
      await expect(page.getByText(/\[deleted\]|\[removed\]/i)).toHaveCount(0);

      readerSession.monitor.assertClean();
    } finally {
      await readerSession.context.close();
    }
  });

  test('covers literal % and _ wildcard search escaping in Student UI & API while excluding moderated content', async ({
    browser,
    request,
  }) => {
    const tok = createRunToken('p84_wild');
    const author = await createStudentFixture({ prefix: 'p84_wa', name: 'Wildcard Author' });
    const viewer = await createStudentFixture({ prefix: 'p84_wv', name: 'Wildcard Viewer' });

    const { cookies: authorCookies } = await apiLogin(request, {
      username: author.username,
      password: author.password,
    });
    const { cookies: viewerCookies } = await apiLogin(request, {
      username: viewer.username,
      password: viewer.password,
    });
    const { cookies: modCookies } = await apiLoginDesignatedModerator(request);

    const pPercent = await (
      await request.post(`${API_BASE_URL}/api/social/posts`, {
        data: { scope: 'GENERAL', title: `Literal 100% Match ${tok}`, body: `Percent target ${tok}` },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: authorCookies },
      })
    ).json();
    const pUnderscore = await (
      await request.post(`${API_BASE_URL}/api/social/posts`, {
        data: {
          scope: 'GENERAL',
          title: `Snake_Case Match ${tok}`,
          body: `Underscore target ${tok}`,
        },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: authorCookies },
      })
    ).json();
    const pDecoy = await (
      await request.post(`${API_BASE_URL}/api/social/posts`, {
        data: {
          scope: 'GENERAL',
          title: `SnakeXCase Decoy ${tok}`,
          body: `Normal Alpha Decoy ${tok}`,
        },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: authorCookies },
      })
    ).json();
    const pHidden = await (
      await request.post(`${API_BASE_URL}/api/social/posts`, {
        data: {
          scope: 'GENERAL',
          title: `Hidden 100% Snake_Case ${tok}`,
          body: `Should never appear ${tok}`,
        },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: authorCookies },
      })
    ).json();

    expect(
      (
        await request.patch(`${API_BASE_URL}/api/admin/moderation/posts/${pHidden.id}`, {
          data: { action: 'HIDE_CONTENT', reason: `Hide wildcard ${tok}` },
          headers: { Origin: DEFAULT_ORIGIN, Cookie: modCookies },
        })
      ).status()
    ).toBe(200);

    // Direct API check on % and _
    const apiPercent = await (
      await request.get(`${API_BASE_URL}/api/social/posts?feed=general&q=${encodeURIComponent(`100%`)}`, {
        headers: { Origin: DEFAULT_ORIGIN, Cookie: viewerCookies },
      })
    ).json();
    expect(apiPercent.items.filter((i) => i.title.includes(tok)).map((i) => i.id)).toEqual([
      pPercent.id,
    ]);

    const apiUnderscore = await (
      await request.get(
        `${API_BASE_URL}/api/social/posts?feed=general&q=${encodeURIComponent(`Snake_Case`)}`,
        { headers: { Origin: DEFAULT_ORIGIN, Cookie: viewerCookies } }
      )
    ).json();
    expect(apiUnderscore.items.filter((i) => i.title.includes(tok)).map((i) => i.id)).toEqual([
      pUnderscore.id,
    ]);

    const viewerSession = await signInStudentInBrowser(browser, {
      username: viewer.username,
      password: viewer.password,
    });

    try {
      const { page } = viewerSession;
      await page.getByRole('link', { name: 'Community', exact: true }).click();

      // Search literal % via UI
      await page.getByLabel('Search discussions').fill('100%');
      await page.getByRole('button', { name: 'Search' }).click();
      await expect(page.locator('.card', { hasText: pPercent.title }).first()).toBeVisible();
      await expect(page.getByText(pDecoy.title)).toHaveCount(0);
      await expect(page.getByText(pHidden.title)).toHaveCount(0);

      // Search literal _ via UI (matches Snake_Case, NOT SnakeXCase!)
      await page.getByLabel('Search discussions').fill('Snake_Case');
      await page.getByRole('button', { name: 'Search' }).click();
      await expect(page.locator('.card', { hasText: pUnderscore.title }).first()).toBeVisible();
      await expect(page.getByText(pDecoy.title)).toHaveCount(0);
      await expect(page.getByText(pHidden.title)).toHaveCount(0);

      // Ordinary text search matches pDecoy
      await page.getByLabel('Search discussions').fill(`Normal Alpha Decoy ${tok}`);
      await page.getByRole('button', { name: 'Search' }).click();
      await expect(page.locator('.card', { hasText: pDecoy.title }).first()).toBeVisible();

      viewerSession.monitor.assertClean();
    } finally {
      await viewerSession.context.close();
    }
  });

  test('covers GraphQL StudentWorkspace security, social/moderation exclusion, blocked/admin/moderator denial, and REST coexistence (G1)', async ({
    playwright,
    request,
  }) => {
    const tok = createRunToken('p84_gql');
    const stuEnrolled = await createStudentFixture({ prefix: 'p84_ge', name: 'GQL Enrolled' });
    const stuOutsider = await createStudentFixture({ prefix: 'p84_go', name: 'GQL Outsider' });
    const stuBlocked = await createStudentFixture({
      prefix: 'p84_gb',
      name: 'GQL Blocked',
      blocked: true,
    });

    const activeSubject = await createSubjectFixture(request, { name: `GQL Active ${tok}` });
    const archivedSubject = await createSubjectFixture(request, { name: `GQL Archived ${tok}` });
    const hiddenUnenrolledSubject = await createSubjectFixture(request, {
      name: `GQL Private ${tok}`,
    });

    await enrollStudentWithStatus(request, {
      student: stuEnrolled,
      subject: activeSubject,
      status: 'ENROLLED',
    });
    await enrollStudentWithStatus(request, {
      student: stuEnrolled,
      subject: archivedSubject,
      status: 'COMPLETED',
    });

    const { cookies: adminCookies } = await apiLoginOrdinaryAdmin(request);
    const { cookies: modCookies } = await apiLoginDesignatedModerator(request);
    const { cookies: enrolledCookies } = await apiLogin(request, {
      username: stuEnrolled.username,
      password: stuEnrolled.password,
    });
    const { cookies: outsiderCookies } = await apiLogin(request, {
      username: stuOutsider.username,
      password: stuOutsider.password,
    });

    // Seed topic & question inside private subject that outsider is NOT enrolled in
    const topicRes = await request.post(`${API_BASE_URL}/api/topics`, {
      data: {
        subjectId: hiddenUnenrolledSubject.id,
        name: `Secret GQL Topic ${tok}`,
        difficulty: 'Beginner',
        estimatedMinutes: 15,
        description: 'Gated topic',
      },
      headers: { Origin: DEFAULT_ORIGIN, Cookie: adminCookies },
    });
    expect(topicRes.status()).toBe(201);
    const privateTopic = await topicRes.json();

    expect(
      (
        await request.patch(`${API_BASE_URL}/api/admin/subjects/${archivedSubject.id}/archive`, {
          data: { archived: true },
          headers: { Origin: DEFAULT_ORIGIN, Cookie: adminCookies },
        })
      ).status()
    ).toBe(200);

    // Unblock briefly to mint cookie then re-block blocked student
    const { getPgPool } = await importApiModule('config/postgres.js');
    const pool = getPgPool();
    await pool.query('UPDATE users SET blocked = FALSE WHERE id = $1::uuid', [stuBlocked.pgId]);
    const { cookies: blockedCookies } = await apiLogin(request, {
      username: stuBlocked.username,
      password: stuBlocked.password,
    });
    await pool.query('UPDATE users SET blocked = TRUE WHERE id = $1::uuid', [stuBlocked.pgId]);

    const gqlWorkspaceQuery = `
      query StudentWorkspace {
        studentWorkspace {
          subjects { id name isArchived }
          enrollments { id status subjectId subject { id name isArchived } }
          topics { id subjectId name }
          questions { id subjectId question options }
        }
      }
    `;

    // 1. Authorized student gets workspace cleanly; active subjects omit archivedSubject while enrollments keep archived enrollment
    const stuRes = await request.post(`${API_BASE_URL}/api/graphql`, {
      data: { query: gqlWorkspaceQuery },
      headers: { Origin: DEFAULT_ORIGIN, Cookie: enrolledCookies },
    });
    expect(stuRes.status()).toBe(200);
    const stuJson = await stuRes.json();
    expect(stuJson.errors).toBeUndefined();
    const workspace = stuJson.data.studentWorkspace;
    expect(workspace.subjects.some((s) => s.id === activeSubject.id)).toBe(true);
    expect(workspace.subjects.some((s) => s.id === archivedSubject.id)).toBe(false);
    expect(
      workspace.enrollments.some((e) => e.subjectId === archivedSubject.id && e.subject?.isArchived)
    ).toBe(true);
    expect(workspace.topics.some((t) => t.id === privateTopic.id)).toBe(false);

    // 2. Unenrolled outsider never sees hiddenUnenrolledSubject topics in GraphQL
    const outsiderRes = await request.post(`${API_BASE_URL}/api/graphql`, {
      data: { query: gqlWorkspaceQuery },
      headers: { Origin: DEFAULT_ORIGIN, Cookie: outsiderCookies },
    });
    expect(outsiderRes.status()).toBe(200);
    const outsiderJson = await outsiderRes.json();
    expect(outsiderJson.data.studentWorkspace.topics.some((t) => t.id === privateTopic.id)).toBe(
      false
    );

    // 3. Schema rejects social, moderation, quiz-answer, and mutation probes cleanly (400 GRAPHQL_VALIDATION_FAILED)
    for (const badQuery of [
      '{ studentWorkspace { posts { id } } }',
      '{ studentWorkspace { contentReports { id } } }',
      '{ moderationAuditLogs { id } }',
      '{ studentWorkspace { questions { correctAnswer explanation } } }',
      'mutation { fakeSocialWrite }',
    ]) {
      const probe = await request.post(`${API_BASE_URL}/api/graphql`, {
        data: { query: badQuery },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: enrolledCookies },
      });
      expect([400, 405]).toContain(probe.status());
      const probeBody = await probe.json();
      expect(probeBody.data).toBeUndefined();
      expect(JSON.stringify(probeBody)).not.toMatch(/sql|stack|passwordHash|pg_/i);
    }

    // 4. Unauthenticated (fresh cookie-free request context), blocked student, ordinary ADMIN, and designated moderator all denied
    const unauthRequest = await playwright.request.newContext();
    try {
      expect(
        (
          await unauthRequest.post(`${API_BASE_URL}/api/graphql`, {
            data: { query: gqlWorkspaceQuery },
            headers: { Origin: DEFAULT_ORIGIN },
          })
        ).status()
      ).toBe(401);
    } finally {
      await unauthRequest.dispose();
    }
    expect(
      (
        await request.post(`${API_BASE_URL}/api/graphql`, {
          data: { query: gqlWorkspaceQuery },
          headers: { Origin: DEFAULT_ORIGIN, Cookie: blockedCookies },
        })
      ).status()
    ).toBe(403);
    expect(
      (
        await request.post(`${API_BASE_URL}/api/graphql`, {
          data: { query: gqlWorkspaceQuery },
          headers: { Origin: DEFAULT_ORIGIN, Cookie: adminCookies },
        })
      ).status()
    ).toBe(403);
    expect(
      (
        await request.post(`${API_BASE_URL}/api/graphql`, {
          data: { query: gqlWorkspaceQuery },
          headers: { Origin: DEFAULT_ORIGIN, Cookie: modCookies },
        })
      ).status()
    ).toBe(403);

    // 5. Existing REST endpoints work independently alongside GraphQL
    expect(
      (
        await request.get(`${API_BASE_URL}/api/social/profiles/me`, {
          headers: { Origin: DEFAULT_ORIGIN, Cookie: enrolledCookies },
        })
      ).status()
    ).toBe(200);
    expect(
      (
        await request.get(`${API_BASE_URL}/api/admin/moderation/reports`, {
          headers: { Origin: DEFAULT_ORIGIN, Cookie: modCookies },
        })
      ).status()
    ).toBe(200);
    expect(getE2eIdentities().moderator.username).toBeTruthy();
  });
});
