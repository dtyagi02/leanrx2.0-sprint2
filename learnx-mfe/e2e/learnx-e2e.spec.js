import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';

const SCREENSHOT_DIR = path.join(process.cwd(), 'e2e-artifacts');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

function attachRuntimeMonitors(page) {
  const pageErrors = [];
  const consoleErrors = [];
  const serverErrors = [];
  const remoteEntriesLoaded = new Set();

  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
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
    consoleErrors,
    serverErrors,
    remoteEntriesLoaded,
    assertClean() {
      expect(pageErrors, `Unexpected page errors: ${pageErrors.join('; ')}`).toEqual([]);
      expect(serverErrors, `Unexpected 5xx responses: ${serverErrors.join('; ')}`).toEqual([]);
    },
  };
}

test.describe.serial('LearnX LMS Phase 6 Real-Browser E2E & Module Federation Suite', () => {
  const uniqueSuffix = Date.now();
  const studentAUsername = `e2e_alice_${uniqueSuffix}`;
  const studentBUsername = `e2e_bob_${uniqueSuffix}`;
  const password = 'Password@123';
  const adminCreatedSubjectName = `Cloud Architecture ${uniqueSuffix}`;
  const adminEditedSubjectName = `Cloud Architecture Pro ${uniqueSuffix}`;
  let javaSubjectId;
  let firstJavaTopicId;
  let studentAEnrollmentId;

  test('Scenario A & D: Public catalog search/filter, course detail, registration, enrollment, lesson & topic completion, server-graded quiz, refresh, logout, and unknown routes', async ({ page }) => {
    const monitor = attachRuntimeMonitors(page);

    // Track student-facing questions responses (GraphQL studentWorkspace.questions or REST GET /api/questions)
    // to assert correctAnswer/explanation are NEVER exposed pre-submission
    const studentQuestionPayloads = [];
    page.on('response', async (res) => {
      if (res.status() !== 200) return;
      try {
        if (res.url().includes('/api/graphql') && res.request().method() === 'POST') {
          const payload = await res.json();
          const gqlQuestions = payload?.data?.studentWorkspace?.questions;
          if (Array.isArray(gqlQuestions) && gqlQuestions.length > 0) {
            studentQuestionPayloads.push(gqlQuestions);
          }
        } else if (res.url().includes('/api/questions') && res.request().method() === 'GET') {
          studentQuestionPayloads.push(await res.json());
        }
      } catch {
        // Ignore non-JSON
      }
    });

    // 1. Open Host app
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Explore Subjects' })).toBeVisible();

    // 2-4. Search & filter public catalog
    const searchInput = page.getByLabel('Search public courses');
    await searchInput.fill('Java');
    const diffSelect = page.getByLabel('Filter public courses by difficulty');
    await diffSelect.selectOption('Beginner');

    const javaCard = page.locator('.lx-subject-card', { hasText: 'Java Programming' }).first();
    await expect(javaCard).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '01-host-catalog.png') });

    // 5. Open public course details
    await javaCard.click();
    await expect(page).toHaveURL(/\/subjects\/[a-f0-9]{24}/);
    javaSubjectId = page.url().split('/').pop();
    await expect(page.getByRole('heading', { level: 1, name: 'Java Programming' })).toBeVisible();
    await expect(page.getByText('Beginner')).toBeVisible();

    // 6. Navigate to Student remote (Module Federation on port 5002) & register Student A
    await page.getByRole('link', { name: /Sign in or Register to Enroll/i }).click();
    await expect(page).toHaveURL(new RegExp(`/student/subjects/${javaSubjectId}`));
    await expect.poll(() => [...monitor.remoteEntriesLoaded].some((u) => u.includes(':5002/assets/remoteEntry.js'))).toBe(true);

    await page.getByRole('button', { name: 'Create account' }).click();
    await page.locator('input[name="name"]').fill('Alice E2E');
    await page.locator('input[name="username"]').fill(studentAUsername);
    await page.locator('input[name="password"]').fill(password);
    await page.getByRole('button', { name: 'Create account' }).nth(1).click();

    await expect(page.getByText('Account created. Sign in to continue.')).toBeVisible();

    // 7. Sign in as newly registered Student A
    await page.locator('input[name="username"]').fill(studentAUsername);
    await page.locator('input[name="password"]').fill(password);
    await page.getByRole('button', { name: 'Sign in' }).nth(1).click();

    await expect(page.getByText('Connected to API')).toBeVisible();
    await expect(page.getByText(/Enroll in this subject to unlock its topics/i)).toBeVisible();

    // 8. Navigate to Student dashboard (empty state check)
    await page.getByRole('link', { name: 'Home', exact: true }).click();
    await expect(page).toHaveURL(/\/student$/);
    await expect(page.getByText("You haven't attempted a quiz yet.")).toBeVisible();

    // 9-10. Enroll in Java Programming from Subjects page
    await page.getByRole('link', { name: 'Subjects', exact: true }).click();
    await expect(page).toHaveURL(/\/student\/subjects$/);

    const javaCourseCard = page.locator('.card', { hasText: 'Java Programming' }).first();
    await javaCourseCard.getByRole('button', { name: 'Enroll' }).click();
    await expect(javaCourseCard.getByRole('link', { name: 'Open Course' })).toBeVisible();

    // Capture Student A's enrollment ID via session fetch for IDOR test in Scenario B
    const myEnrollments = await page.evaluate(async () => {
      const r = await fetch('http://localhost:8080/api/enrollments/me', { credentials: 'include' });
      return r.json();
    });
    studentAEnrollmentId = myEnrollments[0].id;
    expect(studentAEnrollmentId).toBeTruthy();

    // 11-12. Open course, access topic 1 and its resources
    await javaCourseCard.getByRole('link', { name: 'Open Course' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Java Programming' })).toBeVisible();

    const firstTopicLink = page.locator('.list a').first();
    firstJavaTopicId = (await firstTopicLink.getAttribute('href')).split('/').pop();
    await firstTopicLink.click();
    await expect(page).toHaveURL(new RegExp(`/student/topics/${firstJavaTopicId}`));

    // 13. Mark all resources on Topic 1 completed
    const markCompleteButtons = page.getByRole('button', { name: 'Mark Complete' });
    await expect(markCompleteButtons.first()).toBeVisible();
    const count = await markCompleteButtons.count();
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i += 1) {
      await page.getByRole('button', { name: 'Mark Complete' }).first().click();
      await expect(page.getByRole('button', { name: 'Mark Complete' })).toHaveCount(count - i - 1);
    }

    // 14. Attempt premature Mark Topic Complete before passing quiz -> expect explicit requirement error
    const prematureCompleteBtn = page.getByRole('button', { name: 'Mark Topic Complete' });
    if (await prematureCompleteBtn.isVisible()) {
      await prematureCompleteBtn.click();
      await expect(page.getByRole('alert')).toBeVisible();
    }

    // 15-17. Take topic quiz, assert NO correctAnswer/explanation exposed in GET /api/questions, submit & verify graded feedback
    await page.getByRole('link', { name: /Start your first quiz|Take a quiz/i }).click();
    await expect(page).toHaveURL(new RegExp(`/student/quiz/${firstJavaTopicId}`));

    expect(studentQuestionPayloads.length).toBeGreaterThan(0);
    for (const list of studentQuestionPayloads) {
      for (const q of list) {
        expect('correctAnswer' in q).toBe(false);
        expect('explanation' in q).toBe(false);
      }
    }

    while (true) {
      await page.getByRole('radio').first().click();
      const submitBtn = page.getByRole('button', { name: 'Submit quiz' });
      if (await submitBtn.isVisible()) {
        await submitBtn.click();
        break;
      }
      await page.getByRole('button', { name: 'Next' }).click();
    }

    await page.getByRole('button', { name: 'Submit and view results' }).click();
    await expect(page.getByText('Quiz complete')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Answer review' })).toBeVisible();
    await expect(page.getByText(/Correct answer:/).first()).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '02-student-quiz-results.png') });

    // 18-20. Verify Progress & Quiz History persist across browser reload & direct navigation
    await page.getByRole('link', { name: 'Progress', exact: true }).click();
    await expect(page).toHaveURL(/\/student\/progress$/);
    await expect(page.getByText('Java Programming')).toBeVisible();
    await page.reload();
    await expect(page.getByText('Java Programming')).toBeVisible();

    await page.getByRole('link', { name: 'Quiz History', exact: true }).click();
    await expect(page).toHaveURL(/\/student\/quiz-history$/);
    await expect(page.getByRole('heading', { name: 'Java Programming' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Java Programming' })).toBeVisible();

    // Unknown nested route displays Not Found page
    await page.goto('http://localhost:5000/student/nonexistent-route-test');
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();

    // 21. Logout invalidates session and protected access is denied
    await page.goto('http://localhost:5000/student');
    await page.getByRole('button', { name: /Sign out/i }).click();
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();

    const postLogoutMeStatus = await page.evaluate(async () => {
      const r = await fetch('http://localhost:8080/api/auth/me', { credentials: 'include' });
      return r.status;
    });
    expect(postLogoutMeStatus).toBe(401);

    // Host top-level unknown route
    await page.goto('http://localhost:5000/completely-unknown-page');
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();

    monitor.assertClean();
  });

  test('Scenario B: Unenrolled topic/lesson restriction, duplicate enrollment 409, cross-student IDOR 403, and student-to-admin RBAC denial', async ({ browser }) => {
    // Context 1: Student A signs in
    const contextA = await browser.newContext();
    const pageA = await contextA.newPage();
    const monitorA = attachRuntimeMonitors(pageA);

    await pageA.goto('http://localhost:5000/student');
    await pageA.locator('input[name="username"]').fill(studentAUsername);
    await pageA.locator('input[name="password"]').fill(password);
    await pageA.getByRole('button', { name: 'Sign in' }).nth(1).click();
    await expect(pageA.getByText('Connected to API')).toBeVisible();

    // Duplicate enrollment using Student A returns 409 Conflict
    const dupStatus = await pageA.evaluate(async (subjectId) => {
      const r = await fetch('http://localhost:8080/api/enrollments', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subjectId }),
      });
      return { status: r.status, body: await r.json() };
    }, javaSubjectId);
    expect(dupStatus.status).toBe(409);

    // Context 2: Register and sign in as Student B (unenrolled in Java Programming)
    const contextB = await browser.newContext();
    const pageB = await contextB.newPage();
    const monitorB = attachRuntimeMonitors(pageB);

    await pageB.goto('http://localhost:5000/student');
    await pageB.getByRole('button', { name: 'Create account' }).click();
    await pageB.locator('input[name="name"]').fill('Bob Unenrolled');
    await pageB.locator('input[name="username"]').fill(studentBUsername);
    await pageB.locator('input[name="password"]').fill(password);
    await pageB.getByRole('button', { name: 'Create account' }).nth(1).click();
    await expect(pageB.getByText('Account created. Sign in to continue.')).toBeVisible();

    await pageB.locator('input[name="username"]').fill(studentBUsername);
    await pageB.locator('input[name="password"]').fill(password);
    await pageB.getByRole('button', { name: 'Sign in' }).nth(1).click();
    await expect(pageB.getByText('Connected to API')).toBeVisible();

    // Student B visiting protected topic directly sees Enrollment required (403 on /api/topics/:id)
    const forbiddenStatuses = [];
    pageB.on('response', (res) => {
      if (res.status() === 403) forbiddenStatuses.push(res.url());
    });

    await pageB.goto(`http://localhost:5000/student/topics/${firstJavaTopicId}`);
    await expect(pageB.getByRole('heading', { level: 1, name: 'Enrollment required' })).toBeVisible();
    expect(forbiddenStatuses.some((u) => u.includes(`/api/topics/${firstJavaTopicId}`))).toBe(true);

    // Cross-student IDOR: Student B requests Student A's enrollment & admin endpoints -> 403
    const crossAccess = await pageB.evaluate(async (enrollmentId) => {
      const e = await fetch(`http://localhost:8080/api/enrollments/${enrollmentId}`, { credentials: 'include' });
      const a = await fetch('http://localhost:8080/api/admin/students', { credentials: 'include' });
      return { enrollmentStatus: e.status, adminStatus: a.status };
    }, studentAEnrollmentId);
    expect(crossAccess.enrollmentStatus).toBe(403);
    expect(crossAccess.adminStatus).toBe(403);

    // Student B navigating to Admin MFE sees Access Denied
    await pageB.goto('http://localhost:5000/admin');
    await expect(pageB.getByRole('heading', { name: 'Access denied' })).toBeVisible();
    await expect(pageB.getByText(/Admin permissions required/i)).toBeVisible();

    monitorA.assertClean();
    monitorB.assertClean();
    await contextA.close();
    await contextB.close();
  });

  test('Scenario C: Admin Module Federation load, Subject/Topic/Resource/Question CRUD, Student Detail, Block/Unblock live session revocation, and Reports', async ({ browser }) => {
    // Context 1: Student A active session
    const studentCtx = await browser.newContext();
    const studentPage = await studentCtx.newPage();
    await studentPage.goto('http://localhost:5000/student');
    await studentPage.locator('input[name="username"]').fill(studentAUsername);
    await studentPage.locator('input[name="password"]').fill(password);
    await studentPage.getByRole('button', { name: 'Sign in' }).nth(1).click();
    await expect(studentPage.getByText('Connected to API')).toBeVisible();

    // Context 2: Admin browser context
    const adminCtx = await browser.newContext();
    const adminPage = await adminCtx.newPage();
    const monitor = attachRuntimeMonitors(adminPage);

    await adminPage.goto('http://localhost:5000/admin');
    await expect.poll(() => [...monitor.remoteEntriesLoaded].some((u) => u.includes(':5001/assets/remoteEntry.js'))).toBe(true);

    await adminPage.locator('input[name="username"]').fill('admin');
    await adminPage.locator('input[name="password"]').fill('Admin@123');
    await adminPage.getByRole('button', { name: 'Sign in' }).click();

    await expect(adminPage.getByRole('heading', { name: 'A clear view of your learning content' })).toBeVisible();
    await pageScreenshot(adminPage, '03-admin-overview.png');

    // Create & edit subject
    await adminPage.getByRole('link', { name: 'Subjects', exact: true }).click();
    await adminPage.getByRole('button', { name: 'Add Subject' }).click();
    const subjectDialog = adminPage.getByRole('dialog');
    await subjectDialog.getByLabel(/Subject name/i).fill(adminCreatedSubjectName);
    await subjectDialog.getByLabel(/Difficulty/i).selectOption('Intermediate');
    await subjectDialog.getByLabel(/Description/i).fill('Distributed systems fundamentals');
    await subjectDialog.getByRole('button', { name: 'Save changes' }).click();

    await expect(adminPage.getByText(adminCreatedSubjectName)).toBeVisible();
    await adminPage.getByRole('button', { name: `Edit ${adminCreatedSubjectName}` }).click();
    const editDialog = adminPage.getByRole('dialog');
    await editDialog.getByLabel(/Subject name/i).fill(adminEditedSubjectName);
    await editDialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(adminPage.getByText(adminEditedSubjectName)).toBeVisible();

    // Open Subject Detail -> create Topic, Question, Resource
    await adminPage.getByRole('link', { name: new RegExp(adminEditedSubjectName) }).click();
    await adminPage.getByRole('button', { name: 'Add Topic' }).click();
    const topicDialog = adminPage.getByRole('dialog');
    await topicDialog.getByLabel(/Topic name/i).fill('Load Balancing');
    await topicDialog.getByLabel(/Difficulty/i).selectOption('Intermediate');
    await topicDialog.getByLabel(/Estimated minutes/i).fill('20');
    await topicDialog.getByLabel(/Description/i).fill('L4 and L7 load balancers');
    await topicDialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(adminPage.getByText('Load Balancing')).toBeVisible();

    await adminPage.getByRole('tab', { name: 'Questions' }).click();
    await adminPage.getByRole('button', { name: 'Add Question' }).click();
    const qDialog = adminPage.getByRole('dialog');
    await qDialog.getByLabel(/^Question/i).fill('Which layer routes HTTP paths?');
    await qDialog.getByLabel(/Difficulty/i).selectOption('Medium');
    await qDialog.getByRole('textbox', { name: 'Option A' }).fill('Layer 2');
    await qDialog.getByRole('textbox', { name: 'Option B' }).fill('Layer 7');
    await qDialog.getByRole('textbox', { name: 'Option C' }).fill('Layer 1');
    await qDialog.getByRole('textbox', { name: 'Option D' }).fill('Layer 3');
    await qDialog.getByRole('combobox', { name: /Correct answer/i }).selectOption('1');
    await qDialog.getByLabel(/Explanation/i).fill('Application load balancers operate at Layer 7.');
    await qDialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(adminPage.getByText('Which layer routes HTTP paths?')).toBeVisible();

    await adminPage.getByRole('tab', { name: 'Resources' }).click();
    await adminPage.getByRole('button', { name: 'Add Resource' }).first().click();
    const resDialog = adminPage.getByRole('dialog');
    await resDialog.getByLabel(/Title/i).fill('NGINX Load Balancing Guide');
    await resDialog.getByLabel(/Type/i).selectOption('Article');
    await resDialog.getByLabel(/Estimated minutes/i).fill('10');
    await resDialog.getByLabel(/URL/i).fill('https://learnx.test/nginx');
    await resDialog.getByLabel(/Description/i).fill('Guide to HTTP balancing');
    await resDialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(adminPage.getByText('NGINX Load Balancing Guide')).toBeVisible();

    // Open Students -> view Student A detail -> inspect enrollments & quiz history -> Block & verify active session rejection -> Unblock
    await adminPage.getByRole('link', { name: 'Students', exact: true }).click();
    const aliceRow = adminPage.locator('.card', { hasText: studentAUsername }).first();
    await aliceRow.getByRole('link', { name: 'View' }).click();
    await expect(adminPage.getByRole('heading', { name: 'Alice E2E' })).toBeVisible();
    await expect(adminPage.getByText('Course Enrollments & Progress')).toBeVisible();
    await expect(adminPage.getByText('Java Programming').first()).toBeVisible();

    // Block Alice -> verify Student A's active browser session is rejected on next protected call
    await adminPage.getByRole('button', { name: 'Block Student' }).click();
    await expect(adminPage.getByText('Blocked', { exact: true })).toBeVisible();

    await studentPage.reload();
    await expect(studentPage.getByRole('heading', { name: 'Welcome back' })).toBeVisible();

    // Unblock Alice
    await adminPage.getByRole('button', { name: 'Unblock Student' }).click();
    await expect(adminPage.getByRole('button', { name: 'Block Student' })).toBeVisible();

    // Open Reports page -> verify live aggregated backend metrics
    await adminPage.getByRole('link', { name: 'Reports', exact: true }).click();
    await expect(adminPage).toHaveURL(/\/admin\/reports$/);
    await expect(adminPage.getByRole('heading', { name: 'Subject Enrollment & Performance' })).toBeVisible();
    await expect(adminPage.getByText('Java Programming').first()).toBeVisible();
    await adminPage.screenshot({ path: path.join(SCREENSHOT_DIR, '04-admin-reports.png') });

    // Unknown Admin route displays Not Found page
    await adminPage.goto('http://localhost:5000/admin/unknown-admin-route');
    await expect(adminPage.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();

    monitor.assertClean();
    await studentCtx.close();
    await adminCtx.close();
  });

  test('Social Phase 5: Community post like, detail sync, reload persistence, and unlike', async ({ page }) => {
    const monitor = attachRuntimeMonitors(page);

    await page.goto('http://localhost:5000/student');
    await page.locator('input[name="username"]').fill(studentAUsername);
    await page.locator('input[name="password"]').fill(password);
    await page.getByRole('button', { name: 'Sign in' }).nth(1).click();
    await expect(page.getByText('Connected to API')).toBeVisible();

    await page.getByRole('link', { name: 'Community', exact: true }).click();
    await expect(page).toHaveURL(/\/student\/community$/);

    const postTitle = `Phase 5 Like E2E ${uniqueSuffix}`;
    await page.getByLabel(/Title/i).fill(postTitle);
    await page.getByLabel(/Content|Body/i).fill('Verifying post like persistence across feed, detail, and reload.');
    await page.getByRole('button', { name: 'Publish Post' }).click();

    const feedCard = page.locator('.card', { hasText: postTitle }).first();
    await expect(feedCard).toBeVisible();

    const feedLikeBtn = feedCard.getByRole('button', { name: /Like\s*0/i });
    await expect(feedLikeBtn).toHaveAttribute('aria-pressed', 'false');
    await feedLikeBtn.click();

    const feedLikedBtn = feedCard.getByRole('button', { name: /Liked\s*1/i });
    await expect(feedLikedBtn).toBeVisible();
    await expect(feedLikedBtn).toHaveAttribute('aria-pressed', 'true');

    // Open Post Detail view and confirm like persists both before and after reload
    await feedCard.getByRole('link', { name: postTitle }).click();
    await expect(page).toHaveURL(/\/student\/posts\/[0-9a-f-]+$/);

    const detailLikedBtn = page.getByRole('button', { name: /Liked\s*1/i });
    await expect(detailLikedBtn).toBeVisible();
    await expect(detailLikedBtn).toHaveAttribute('aria-pressed', 'true');

    await page.reload();
    await expect(page.getByRole('button', { name: /Liked\s*1/i })).toHaveAttribute('aria-pressed', 'true');

    // Unlike from Post Detail view and confirm sync back on Community feed
    await page.getByRole('button', { name: /Liked\s*1/i }).click();
    const detailUnlikedBtn = page.getByRole('button', { name: /Like\s*0/i });
    await expect(detailUnlikedBtn).toBeVisible();
    await expect(detailUnlikedBtn).toHaveAttribute('aria-pressed', 'false');

    await page.getByRole('link', { name: 'Back to Community' }).click();
    await expect(page).toHaveURL(/\/student\/community$/);
    const updatedFeedCard = page.locator('.card', { hasText: postTitle }).first();
    await expect(updatedFeedCard.getByRole('button', { name: /Like\s*0/i })).toHaveAttribute('aria-pressed', 'false');

    monitor.assertClean();
  });

  test('Social Phase 6: Community tabs, submit-only search, Following isolation, and own/peer profile posts & postsCount', async ({ browser, page }) => {
    const monitor = attachRuntimeMonitors(page);

    // Bob creates a general post so Alice can discover, follow, and view it in Following & peer profile
    const bobCtx = await browser.newContext();
    const bobPage = await bobCtx.newPage();
    const bobMonitor = attachRuntimeMonitors(bobPage);
    await bobPage.goto('http://localhost:5000/student');
    await bobPage.locator('input[name="username"]').fill(studentBUsername);
    await bobPage.locator('input[name="password"]').fill(password);
    await bobPage.getByRole('button', { name: 'Sign in' }).nth(1).click();
    await expect(bobPage.getByText('Connected to API')).toBeVisible();

    await bobPage.getByRole('link', { name: 'Community', exact: true }).click();
    const bobPostTitle = `Bob E2E Note ${uniqueSuffix}`;
    await bobPage.getByLabel('Title').fill(bobPostTitle);
    await bobPage.getByLabel('Body').fill('Studying PostgreSQL indexing and CTE filters.');
    await bobPage.getByRole('button', { name: 'Publish Post' }).click();
    await expect(bobPage.locator('.card', { hasText: bobPostTitle }).first()).toBeVisible();
    bobMonitor.assertClean();
    await bobCtx.close();

    // Alice logs in and inspects own profile, peer profile, and Community tabs/search
    await page.goto('http://localhost:5000/student');
    await page.locator('input[name="username"]').fill(studentAUsername);
    await page.locator('input[name="password"]').fill(password);
    await page.getByRole('button', { name: 'Sign in' }).nth(1).click();
    await expect(page.getByText('Connected to API')).toBeVisible();

    await page.getByRole('link', { name: 'Profile', exact: true }).click();
    await expect(page).toHaveURL(/\/student\/profile$/);
    await expect(page.getByRole('heading', { name: 'Your Posts' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Find Students' })).toBeVisible();
    const alicePostTitle = `Phase 5 Like E2E ${uniqueSuffix}`;
    await expect(page.locator('.card', { hasText: alicePostTitle }).first()).toBeVisible();

    // Discover Bob -> open peer profile (Find Students hidden, Bob's posts visible) -> Follow Bob
    await page.getByLabel('Search students').fill(studentBUsername);
    await page.getByRole('button', { name: 'Search' }).click();
    await page.getByRole('link', { name: 'Bob Unenrolled' }).first().click();
    await expect(page).toHaveURL(/\/student\/profile\/[a-f0-9]{24}$/);
    await expect(page.getByRole('heading', { name: 'Find Students' })).toHaveCount(0);
    await expect(page.locator('.card', { hasText: bobPostTitle }).first()).toBeVisible();

    await page.getByRole('button', { name: 'Follow' }).click();
    await expect(page.getByRole('button', { name: 'Following' })).toHaveAttribute('aria-pressed', 'true');

    // Community: submit-only search + General / Following tab switching
    await page.getByRole('link', { name: 'Community', exact: true }).click();
    await expect(page).toHaveURL(/\/student\/community$/);
    await expect(page.locator('.card', { hasText: alicePostTitle }).first()).toBeVisible();
    await expect(page.locator('.card', { hasText: bobPostTitle }).first()).toBeVisible();

    const searchInput = page.getByLabel('Search discussions');
    await searchInput.fill('PostgreSQL indexing');
    // Before Search is submitted, Alice's post remains visible (no live search-on-type)
    await expect(page.locator('.card', { hasText: alicePostTitle }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Search' }).click();
    await expect(page.locator('.card', { hasText: bobPostTitle }).first()).toBeVisible();
    await expect(page.locator('.card', { hasText: alicePostTitle })).toHaveCount(0);

    // Clear resets search
    await page.getByRole('button', { name: 'Clear' }).click();
    await expect(page.locator('.card', { hasText: alicePostTitle }).first()).toBeVisible();

    // Following tab shows Bob's posts cleanly
    await page.getByRole('tab', { name: 'Following' }).click();
    await expect(page.locator('.card', { hasText: bobPostTitle }).first()).toBeVisible();
    await expect(page.locator('.card', { hasText: alicePostTitle })).toHaveCount(0);

    // Delete Alice's own post from her profile and confirm postsCount updates cleanly
    await page.getByRole('link', { name: 'Profile', exact: true }).click();
    const ownPostCard = page.locator('.card', { hasText: alicePostTitle }).first();
    await expect(ownPostCard).toBeVisible();
    await ownPostCard.getByRole('button', { name: 'Delete' }).click();
    await ownPostCard.getByRole('button', { name: 'Confirm Delete' }).click();
    await expect(page.locator('.card', { hasText: alicePostTitle })).toHaveCount(0);
    await expect(page.getByText('0 Posts')).toBeVisible();

    monitor.assertClean();
  });

  test('Phase 6D Error Handling: Nonexistent course displays not-found and backend unreachable displays ApiErrorState', async ({ page }) => {
    await page.goto('http://localhost:5000/subjects/65f1a2b3c4d5e6f7a8b9c0d1');
    await expect(page.getByRole('heading', { level: 1, name: 'Course not found' })).toBeVisible();

    await page.route('**/api/subjects/**', (route) => route.abort('failed'));
    await page.goto('http://localhost:5000/subjects/65f1a2b3c4d5e6f7a8b9c0d1');
    await expect(page.getByRole('heading', { name: 'Unable to connect to LearnX API' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  });
});

async function pageScreenshot(page, fileName) {
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, fileName) });
}
