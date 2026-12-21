import { expect, test } from '@playwright/test';
import {
  capturePgAuditBaseline,
  createRunToken,
  fetchRunAuditLogsViaApi,
  importApiModule,
  resolveValidatedE2eEnvironment,
} from './helpers/e2eInfra.mjs';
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

test.describe('Phase 8.2: Feeds, Search, Pagination, Privacy & Browser/Redux Session Isolation (S7, S8, S9, S13)', () => {
  test.beforeAll(() => {
    process.env.NODE_ENV = 'test';
    process.env.PG_TEST_DATABASE = resolveValidatedE2eEnvironment(process.env);
  });

  test.afterAll(async () => {
    const { closePgPool } = await importApiModule('config/postgres.js');
    await closePgPool();
  });

  test('covers General/Following/Subject/Author feeds, submit-only search, hidden/removed exclusion from results & counts, cursor stability across mid-pagination inserts, and unfollow invalidation', async ({
    browser,
    request,
  }) => {
    const feedTok = createRunToken('p82_feed');
    const visTok = createRunToken('p82_vis');

    const alice = await createStudentFixture({ prefix: 'p82_fa', name: 'Alice Feed' });
    const bob = await createStudentFixture({ prefix: 'p82_fb', name: 'Bob Feed' });
    const carol = await createStudentFixture({ prefix: 'p82_fc', name: 'Carol Feed' });

    const subjectX = await createSubjectFixture(request, { name: `Private Course ${feedTok}` });
    await enrollStudentWithStatus(request, { student: alice, subject: subjectX, status: 'ENROLLED' });
    await enrollStudentWithStatus(request, { student: carol, subject: subjectX, status: 'ENROLLED' });

    const { socialDiscussionRepository } = await importApiModule(
      'modules/social-discussions/socialDiscussion.repository.js'
    );
    const { getPgPool } = await importApiModule('config/postgres.js');
    const pool = getPgPool();

    // Seed 23 ACTIVE general posts matching feedTok authored by Carol, plus 2 that become HIDDEN and REMOVED
    const createdActivePosts = [];
    for (let i = 1; i <= 23; i += 1) {
      const label = String(i).padStart(2, '0');
      const created = await socialDiscussionRepository.createPost({
        authorPgId: carol.pgId,
        scope: 'GENERAL',
        title: `Carol Entry ${label} ${feedTok}`,
        body: `Active general feed content ${label} ${feedTok}`,
      });
      createdActivePosts.push(created);
    }

    // Seed 2 posts tagged with both feedTok and visTok (so we verify visibility-filtered pagination/counts too)
    const visActivePost = await socialDiscussionRepository.createPost({
      authorPgId: carol.pgId,
      scope: 'GENERAL',
      title: `Vis Active 01 ${visTok}`,
      body: `Should appear in vis search ${visTok}`,
    });
    const hiddenPost = await socialDiscussionRepository.createPost({
      authorPgId: carol.pgId,
      scope: 'GENERAL',
      title: `Secret Hidden ${feedTok} ${visTok}`,
      body: `Never visible in search or counts ${feedTok} ${visTok}`,
    });
    const removedPost = await socialDiscussionRepository.createPost({
      authorPgId: carol.pgId,
      scope: 'GENERAL',
      title: `Secret Removed ${feedTok} ${visTok}`,
      body: `Never visible once removed ${feedTok} ${visTok}`,
    });
    const subjectPost = await socialDiscussionRepository.createPost({
      authorPgId: carol.pgId,
      scope: 'SUBJECT',
      subjectPgId: subjectX.pgId,
      title: `Subject Secret ${feedTok}`,
      body: `Only enrolled students can see ${feedTok}`,
    });

    // Moderate the 2 non-active posts cleanly with baseline audit tracking
    const auditBaselineIds = await capturePgAuditBaseline(pool);
    const { cookies: modCookies } = await apiLoginDesignatedModerator(request);

    expect(
      (
        await request.patch(`${API_BASE_URL}/api/admin/moderation/posts/${hiddenPost.id}`, {
          data: { action: 'HIDE_CONTENT', reason: `Hide fixture ${feedTok}` },
          headers: { Origin: DEFAULT_ORIGIN, Cookie: modCookies },
        })
      ).status()
    ).toBe(200);
    expect(
      (
        await request.patch(`${API_BASE_URL}/api/admin/moderation/posts/${removedPost.id}`, {
          data: { action: 'REMOVE_CONTENT', reason: `Remove fixture ${feedTok}` },
          headers: { Origin: DEFAULT_ORIGIN, Cookie: modCookies },
        })
      ).status()
    ).toBe(200);

    const runAudits = await fetchRunAuditLogsViaApi({
      request,
      cookies: modCookies,
      baselineIds: auditBaselineIds,
      runToken: feedTok,
      pageLimit: 20,
      stopWhenFound: false,
    });
    expect(runAudits.items).toHaveLength(2);

    const { cookies: aliceCookies } = await apiLogin(request, {
      username: alice.username,
      password: alice.password,
    });
    const { cookies: bobCookies } = await apiLogin(request, {
      username: bob.username,
      password: bob.password,
    });

    // Alice and Bob follow Carol (Alice also enrolled in Subject X; Bob is NOT)
    expect(
      (
        await request.post(`${API_BASE_URL}/api/social/follows/${carol.id}`, {
          headers: { Origin: DEFAULT_ORIGIN, Cookie: aliceCookies },
        })
      ).status()
    ).toBe(200);
    expect(
      (
        await request.post(`${API_BASE_URL}/api/social/follows/${carol.id}`, {
          headers: { Origin: DEFAULT_ORIGIN, Cookie: bobCookies },
        })
      ).status()
    ).toBe(200);

    // 1. Visibility-filtered hasNextPage & postsCount checks via API (enrollee Alice vs unenrolled Bob)
    const visPage = await (
      await request.get(`${API_BASE_URL}/api/social/posts?feed=general&q=${visTok}&limit=1`, {
        headers: { Origin: DEFAULT_ORIGIN, Cookie: aliceCookies },
      })
    ).json();
    expect(visPage.items.map((p) => p.id)).toEqual([visActivePost.id]);
    expect(visPage.hasNextPage).toBe(false);
    expect(visPage.nextCursor).toBeNull();

    const carolForAlice = await (
      await request.get(`${API_BASE_URL}/api/social/profiles/${carol.id}`, {
        headers: { Origin: DEFAULT_ORIGIN, Cookie: aliceCookies },
      })
    ).json();
    const carolForBob = await (
      await request.get(`${API_BASE_URL}/api/social/profiles/${carol.id}`, {
        headers: { Origin: DEFAULT_ORIGIN, Cookie: bobCookies },
      })
    ).json();
    expect(carolForAlice.postsCount).toBe(25); // 23 feedTok general + 1 visActive + 1 subjectX (excludes hidden & removed)
    expect(carolForBob.postsCount).toBe(24); // excludes hidden, removed, AND unshared subjectX!

    // Negative privacy assertions: unenrolled Bob denied Subject X discussions/likes/comments; hidden/removed return 404
    expect(
      (
        await request.get(`${API_BASE_URL}/api/social/posts/${subjectPost.id}`, {
          headers: { Origin: DEFAULT_ORIGIN, Cookie: bobCookies },
        })
      ).status()
    ).toBe(403);
    expect(
      (
        await request.put(`${API_BASE_URL}/api/social/posts/${subjectPost.id}/like`, {
          headers: { Origin: DEFAULT_ORIGIN, Cookie: bobCookies },
        })
      ).status()
    ).toBe(403);
    expect(
      (
        await request.get(`${API_BASE_URL}/api/social/posts/${hiddenPost.id}`, {
          headers: { Origin: DEFAULT_ORIGIN, Cookie: aliceCookies },
        })
      ).status()
    ).toBe(404);
    expect(
      (
        await request.get(`${API_BASE_URL}/api/social/posts/${removedPost.id}`, {
          headers: { Origin: DEFAULT_ORIGIN, Cookie: aliceCookies },
        })
      ).status()
    ).toBe(404);

    // 2. Real-browser submit-only search, multi-page pagination stability under mid-page insert, & Clear
    const aliceSession = await signInStudentInBrowser(browser, {
      username: alice.username,
      password: alice.password,
    });
    const bobSession = await signInStudentInBrowser(browser, {
      username: bob.username,
      password: bob.password,
    });

    const { page: alicePage, monitor: aliceMonitor } = aliceSession;
    const { page: bobPage, monitor: bobMonitor } = bobSession;

    try {
      await alicePage.getByRole('link', { name: 'Community', exact: true }).click();
      await expect(alicePage.getByLabel('Search discussions')).toBeVisible();

      let postSearchRequestsDuringTyping = 0;
      const trackSearchReq = (req) => {
        if (req.method() === 'GET' && req.url().includes('/api/social/posts')) {
          postSearchRequestsDuringTyping += 1;
        }
      };

      // Type into search input -> confirm ZERO API requests fired before submitting
      alicePage.on('request', trackSearchReq);
      await alicePage.getByLabel('Search discussions').fill(feedTok);
      await expect(alicePage.getByLabel('Search discussions')).toHaveValue(feedTok);
      expect(postSearchRequestsDuringTyping).toBe(0);
      alicePage.off('request', trackSearchReq);

      // Submit search -> Page 1 renders 20 active posts (23..04), excludes Hidden & Removed
      await alicePage.getByRole('button', { name: 'Search' }).click();
      await expect(alicePage.getByRole('button', { name: 'Load more' })).toBeVisible();
      await expect(alicePage.locator('.card', { hasText: 'Carol Entry 23' }).first()).toBeVisible();
      await expect(alicePage.locator('.card', { hasText: 'Carol Entry 04' }).first()).toBeVisible();
      await expect(alicePage.getByText(hiddenPost.title)).toHaveCount(0);
      await expect(alicePage.getByText(removedPost.title)).toHaveCount(0);

      // Collect page 1 post hrefs & card count before Load more
      await expect(alicePage.locator('.card', { hasText: feedTok })).toHaveCount(20);
      const page1Hrefs = await alicePage
        .locator(`.card a[href^="/student/posts/"]`)
        .evaluateAll((els) => [...new Set(els.map((el) => el.getAttribute('href')))]);
      expect(page1Hrefs).toHaveLength(20);

      // Insert a brand-new post matching feedTok AFTER Page 1 loaded -> verify Page 2 does not duplicate Page 1
      await request.post(`${API_BASE_URL}/api/social/posts`, {
        data: {
          scope: 'GENERAL',
          title: `Mid-Pagination New Post ${feedTok}`,
          body: `Inserted while page 1 is open ${feedTok}`,
        },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: bobCookies },
      });

      await alicePage.getByRole('button', { name: 'Load more' }).click();
      await expect(alicePage.locator('.card', { hasText: 'Carol Entry 01' }).first()).toBeVisible();
      await expect(alicePage.getByRole('button', { name: 'Load more' })).toHaveCount(0);
      await expect(alicePage.getByText(hiddenPost.title)).toHaveCount(0);
      await expect(alicePage.getByText(removedPost.title)).toHaveCount(0);

      await expect(alicePage.locator('.card', { hasText: feedTok })).toHaveCount(23);
      const allCombinedHrefs = await alicePage
        .locator(`.card a[href^="/student/posts/"]`)
        .evaluateAll((els) => {
          const uniquePerCard = new Set();
          for (const el of els) {
            uniquePerCard.add(el.getAttribute('href'));
          }
          return [...uniquePerCard];
        });
      // Every rendered post across Page 1 + Page 2 equals the 23 active posts matching feedTok (no duplicates, no mid-page leak)
      expect(allCombinedHrefs).toHaveLength(23);
      for (const p of createdActivePosts) {
        expect(allCombinedHrefs).toContain(`/student/posts/${p.id}`);
      }

      // Verify Clear search restores unfiltered feed
      await alicePage.getByRole('button', { name: 'Clear', exact: true }).click();
      await expect(alicePage.getByLabel('Search discussions')).toHaveValue('');
      await expect(
        alicePage.locator('.card', { hasText: `Mid-Pagination New Post ${feedTok}` }).first()
      ).toBeVisible();

      // 3. Following feed scope, Subject X exclusion on Bob's peer profile & Following feed, and Unfollow invalidation
      await bobPage.getByRole('link', { name: 'Community', exact: true }).click();
      await bobPage.getByRole('tab', { name: 'Following' }).click();
      await expect(bobPage.locator('.card', { hasText: 'Carol Entry 23' }).first()).toBeVisible();
      await expect(bobPage.getByText(subjectPost.title)).toHaveCount(0);
      await expect(bobPage.getByText(`Mid-Pagination New Post ${feedTok}`)).toHaveCount(0);

      // Search inside Following tab only matches followed students' visible posts
      await bobPage.getByLabel('Search discussions').fill('Subject Secret');
      await bobPage.getByRole('button', { name: 'Search' }).click();
      await expect(bobPage.getByRole('heading', { name: 'No matching posts' })).toBeVisible();
      await bobPage.getByRole('button', { name: 'Clear search' }).click();

      // Bob opens Carol's profile -> sees 24 Posts (general active only), not Subject X post, not Hidden/Removed
      await bobPage.goto(`/student/profile/${carol.id}`);
      await expect(bobPage.locator('span', { hasText: '24 Posts' })).toBeVisible();
      await expect(bobPage.getByText(subjectPost.title)).toHaveCount(0);
      await expect(bobPage.getByText(hiddenPost.title)).toHaveCount(0);
      await expect(bobPage.getByText(removedPost.title)).toHaveCount(0);

      // Bob unfollows Carol -> Following feed invalidates cleanly
      await bobPage.getByRole('button', { name: 'Following' }).click();
      await expect(bobPage.getByRole('button', { name: 'Follow' })).toHaveAttribute(
        'aria-pressed',
        'false'
      );
      await bobPage.getByRole('link', { name: 'Community', exact: true }).click();
      await bobPage.getByRole('tab', { name: 'Following' }).click();
      await expect(
        bobPage.getByRole('heading', { name: 'No posts from followed students yet' })
      ).toBeVisible();

      // Enrolled Alice views Subject X feed & sees subjectPost
      await alicePage.goto(`/student/subjects/${subjectX.id}/discussions`);
      await expect(alicePage.locator('.card', { hasText: subjectPost.title }).first()).toBeVisible();

      aliceMonitor.assertClean();
      bobMonitor.assertClean();
    } finally {
      await aliceSession.context.close();
      await bobSession.context.close();
    }
  });

  test('enforces independent browser contexts, unaffected concurrent logout, and clean Redux reset across user switches (S13)', async ({
    browser,
    request,
  }) => {
    const tok = createRunToken('p82_sess');
    const studentOne = await createStudentFixture({
      prefix: 'p82_s1',
      name: 'Session Student One',
      bio: 'Student One Bio',
    });
    const studentTwo = await createStudentFixture({
      prefix: 'p82_s2',
      name: 'Session Student Two',
      bio: 'Student Two Bio',
    });
    const studentThree = await createStudentFixture({
      prefix: 'p82_s3',
      name: 'Session Student Three',
      bio: 'Student Three Bio',
    });

    const subject = await createSubjectFixture(request, { name: `Session Subject ${tok}` });
    await enrollStudentWithStatus(request, { student: studentOne, subject, status: 'ENROLLED' });
    await enrollStudentWithStatus(request, { student: studentThree, subject, status: 'ENROLLED' });

    const { cookies: cookies1 } = await apiLogin(request, {
      username: studentOne.username,
      password: studentOne.password,
    });
    const { cookies: cookies3 } = await apiLogin(request, {
      username: studentThree.username,
      password: studentThree.password,
    });

    // Student One posts in Subject and General and follows Student Two
    await request.post(`${API_BASE_URL}/api/social/posts`, {
      data: {
        scope: 'GENERAL',
        title: `One General ${tok}`,
        body: `Exclusive post by Student One ${tok}`,
      },
      headers: { Origin: DEFAULT_ORIGIN, Cookie: cookies1 },
    });
    await request.post(`${API_BASE_URL}/api/social/posts`, {
      data: {
        scope: 'SUBJECT',
        subjectId: subject.id,
        title: `Subject Discussion ${tok}`,
        body: `Shared subject post ${tok}`,
      },
      headers: { Origin: DEFAULT_ORIGIN, Cookie: cookies1 },
    });
    await request.post(`${API_BASE_URL}/api/social/follows/${studentTwo.id}`, {
      headers: { Origin: DEFAULT_ORIGIN, Cookie: cookies1 },
    });
    // Student Three creates no posts and follows nobody
    expect(cookies3).toBeTruthy();

    const session1 = await signInStudentInBrowser(browser, {
      username: studentOne.username,
      password: studentOne.password,
    });
    const session2 = await signInStudentInBrowser(browser, {
      username: studentTwo.username,
      password: studentTwo.password,
    });

    try {
      // 1. Both sessions hold independent profile & following state
      await session1.page.getByRole('link', { name: 'Profile', exact: true }).click();
      await expect(
        session1.page.getByRole('heading', { level: 1, name: 'Session Student One' })
      ).toBeVisible();
      await expect(session1.page.locator('a[href$="/following"]', { hasText: '1' })).toBeVisible();
      await expect(session1.page.locator('span', { hasText: '2 Posts' })).toBeVisible();

      await session2.page.getByRole('link', { name: 'Profile', exact: true }).click();
      await expect(
        session2.page.getByRole('heading', { level: 1, name: 'Session Student Two' })
      ).toBeVisible();
      await expect(session2.page.locator('a[href$="/following"]', { hasText: '0' })).toBeVisible();
      await expect(session2.page.locator('span', { hasText: '0 Posts' })).toBeVisible();

      // Cache Community & Subject discussions in Session 1 Redux store
      await session1.page.getByRole('link', { name: 'Community', exact: true }).click();
      await expect(
        session1.page.locator('.card', { hasText: `One General ${tok}` }).first()
      ).toBeVisible();
      await session1.page.goto(`/student/subjects/${subject.id}/discussions`);
      await expect(
        session1.page.locator('.card', { hasText: `Subject Discussion ${tok}` }).first()
      ).toBeVisible();

      // 2. Log out Session 1 -> Session 2 stays authenticated and unaffected!
      await session1.page.getByRole('button', { name: /Sign out/i }).click();
      await expect(session1.page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();

      await session2.page.reload();
      await expect(
        session2.page.getByRole('heading', { level: 1, name: 'Session Student Two' })
      ).toBeVisible();
      const s2Me = await session2.page.evaluate(() =>
        fetch('http://localhost:8080/api/auth/me', { credentials: 'include' }).then((r) => r.json())
      );
      expect(s2Me.username).toBe(studentTwo.username);

      // 3. Sign in as Student Three in the SAME browser context as logged-out Session 1
      await session1.page.locator('input[name="username"]').fill(studentThree.username);
      await session1.page.locator('input[name="password"]').fill(studentThree.password);
      await session1.page.getByRole('button', { name: 'Sign in' }).nth(1).click();
      await expect(session1.page.getByText('Connected to API')).toBeVisible();

      // Navigate across Profile, Community Following, and Subject without stale Session 1 Redux state
      await session1.page.getByRole('link', { name: 'Profile', exact: true }).click();
      await expect(
        session1.page.getByRole('heading', { level: 1, name: 'Session Student Three' })
      ).toBeVisible();
      await expect(
        session1.page.getByRole('heading', { level: 1, name: 'Session Student One' })
      ).toHaveCount(0);
      await expect(session1.page.locator('span', { hasText: '0 Posts' })).toBeVisible();
      await expect(session1.page.locator('a[href$="/following"]', { hasText: '0' })).toBeVisible();
      await expect(session1.page.getByText(`One General ${tok}`)).toHaveCount(0);

      await session1.page.getByRole('link', { name: 'Community', exact: true }).click();
      await session1.page.getByRole('tab', { name: 'Following' }).click();
      await expect(
        session1.page.getByRole('heading', { name: 'No posts from followed students yet' })
      ).toBeVisible();

      await session1.page.goto(`/student/subjects/${subject.id}/discussions`);
      await expect(
        session1.page.locator('.card', { hasText: `Subject Discussion ${tok}` }).first()
      ).toBeVisible();

      session1.monitor.assertClean();
      session2.monitor.assertClean();
    } finally {
      await session1.context.close();
      await session2.context.close();
    }
  });
});
