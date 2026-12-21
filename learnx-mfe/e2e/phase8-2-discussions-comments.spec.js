import { expect, test } from '@playwright/test';
import { createRunToken, importApiModule, resolveValidatedE2eEnvironment } from './helpers/e2eInfra.mjs';
import {
  API_BASE_URL,
  DEFAULT_ORIGIN,
  apiLogin,
  createStudentFixture,
  createSubjectFixture,
  enrollStudentWithStatus,
  signInStudentInBrowser,
} from './helpers/socialE2eHelpers.mjs';

test.describe('Phase 8.2: General Discussions, Subject Authorization, Archival & Comment Threads (S2, S3, S4, S5, S10, S11)', () => {
  test.beforeAll(() => {
    process.env.NODE_ENV = 'test';
    process.env.PG_TEST_DATABASE = resolveValidatedE2eEnvironment(process.env);
  });

  test.afterAll(async () => {
    const { closePgPool } = await importApiModule('config/postgres.js');
    await closePgPool();
  });

  test('covers General post CRUD + cross-student authorization AND comments, 1-level replies, edit, reply delete vs placeholder-free parent thread delete', async ({
    browser,
    request,
  }) => {
    const tok = createRunToken('p82_disc');
    const alice = await createStudentFixture({ prefix: 'p82_da', name: 'Alice Thread' });
    const bob = await createStudentFixture({ prefix: 'p82_db', name: 'Bob Thread' });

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
      // 1. Alice creates a GENERAL discussion post + reload persistence
      await alicePage.getByRole('link', { name: 'Community', exact: true }).click();
      const postTitle = `General Topic ${tok}`;
      const postBody = `Initial general post body ${tok}`;
      await alicePage.getByLabel('Title').fill(postTitle);
      await alicePage.getByLabel('Body').fill(postBody);
      await alicePage.getByRole('button', { name: 'Publish Post' }).click();

      const aliceCard = alicePage.locator('.card', { hasText: postTitle }).first();
      await expect(aliceCard).toBeVisible();
      await alicePage.reload();
      await expect(alicePage.locator('.card', { hasText: postTitle }).first()).toBeVisible();

      // Open PostDetail to get exact postId
      await alicePage.locator('.card', { hasText: postTitle }).getByRole('link', { name: postTitle }).click();
      await expect(alicePage).toHaveURL(/\/student\/posts\/([0-9a-f-]+)$/);
      const postId = alicePage.url().split('/').pop();

      // 2. Bob views post -> cannot see Edit/Delete and receives 403 on direct PATCH/DELETE API
      await bobPage.goto(`/student/posts/${postId}`);
      await expect(bobPage.getByRole('heading', { level: 1, name: postTitle })).toBeVisible();
      await expect(bobPage.locator('.card', { hasText: postTitle }).getByRole('button', { name: 'Edit' })).toHaveCount(0);
      await expect(bobPage.locator('.card', { hasText: postTitle }).getByRole('button', { name: 'Delete' })).toHaveCount(0);

      const { cookies: bobCookies } = await apiLogin(request, {
        username: bob.username,
        password: bob.password,
      });
      const { cookies: aliceCookies } = await apiLogin(request, {
        username: alice.username,
        password: alice.password,
      });

      expect(
        (
          await request.patch(`${API_BASE_URL}/api/social/posts/${postId}`, {
            data: { title: 'Bob Hijack' },
            headers: { Origin: DEFAULT_ORIGIN, Cookie: bobCookies },
          })
        ).status()
      ).toBe(403);
      expect(
        (
          await request.delete(`${API_BASE_URL}/api/social/posts/${postId}`, {
            headers: { Origin: DEFAULT_ORIGIN, Cookie: bobCookies },
          })
        ).status()
      ).toBe(403);

      // 3. Alice edits her post & verifies server-backed persistence across reload
      const updatedTitle = `Edited Topic ${tok}`;
      const updatedBody = `Updated general post body ${tok}`;
      await alicePage.getByRole('button', { name: 'Edit' }).first().click();
      await alicePage.locator(`#edit-title-${postId}`).fill(updatedTitle);
      await alicePage.locator(`#edit-body-${postId}`).fill(updatedBody);
      await alicePage.getByRole('button', { name: 'Save Changes' }).click();

      await expect(alicePage.getByRole('heading', { level: 1, name: updatedTitle })).toBeVisible();
      await expect(alicePage.getByText(updatedBody)).toBeVisible();
      await alicePage.reload();
      await expect(alicePage.getByRole('heading', { level: 1, name: updatedTitle })).toBeVisible();
      await expect(alicePage.getByText(updatedBody)).toBeVisible();

      // 4. Comments & 1-level replies lifecycle: Alice creates C1 & C_keep; Bob creates R1 & R_temp
      const c1Body = `Parent C1 ${tok}`;
      const cKeepBody = `Unrelated C2 ${tok}`;
      await alicePage.getByLabel('Add a comment').fill(c1Body);
      await alicePage.getByRole('button', { name: 'Post Comment' }).click();
      await expect(alicePage.locator('.card p', { hasText: c1Body })).toBeVisible();

      await alicePage.getByLabel('Add a comment').fill(cKeepBody);
      await alicePage.getByRole('button', { name: 'Post Comment' }).click();
      await expect(alicePage.locator('.card p', { hasText: cKeepBody })).toBeVisible();

      // Bob reloads to view both comments, replies to C1 with R1 and R_temp
      await bobPage.reload();
      const bobC1Card = bobPage.locator('.card', { hasText: c1Body }).first();
      await expect(bobC1Card).toBeVisible();

      const r1Body = `Reply R1 ${tok}`;
      await bobC1Card.getByRole('button', { name: 'Reply' }).click();
      await bobC1Card.getByLabel('Write a reply').fill(r1Body);
      await bobC1Card.getByRole('button', { name: 'Post Reply' }).click();
      await expect(bobC1Card.locator('[aria-label="Replies"]', { hasText: r1Body })).toBeVisible();

      const rTempBody = `Temp Reply R2 ${tok}`;
      await bobC1Card.getByRole('button', { name: 'Reply' }).click();
      await bobC1Card.getByLabel('Write a reply').fill(rTempBody);
      await bobC1Card.getByRole('button', { name: 'Post Reply' }).click();
      await expect(bobC1Card.locator('[aria-label="Replies"]', { hasText: rTempBody })).toBeVisible();

      // Confirm 1-level cap: zero Reply buttons inside [aria-label="Replies"]
      await expect(bobC1Card.locator('[aria-label="Replies"]').getByRole('button', { name: 'Reply' })).toHaveCount(0);

      // Verify Bob & Alice can edit their own items, while cross-user edit API returns 403
      const r1Edited = `Edited Reply R1 ${tok}`;
      const r1Box = bobC1Card.locator('[aria-label="Replies"] > div', { hasText: r1Body });
      await r1Box.getByRole('button', { name: 'Edit' }).click();
      await r1Box.getByLabel('Edit comment').fill(r1Edited);
      await r1Box.getByRole('button', { name: 'Save' }).click();
      await expect(bobC1Card.locator('[aria-label="Replies"]', { hasText: r1Edited })).toBeVisible();

      await alicePage.reload();
      const aliceC1Card = alicePage.locator('.card', { hasText: c1Body }).first();
      const c1Edited = `Edited Parent C1 ${tok}`;
      await aliceC1Card.getByRole('button', { name: 'Edit' }).first().click();
      await aliceC1Card.getByLabel('Edit comment').first().fill(c1Edited);
      await aliceC1Card.getByRole('button', { name: 'Save' }).click();
      await expect(alicePage.locator('.card', { hasText: c1Edited })).toBeVisible();

      // Reload & check comment IDs + unauthorized edit denial
      await bobPage.reload();
      const commentsJson = await (
        await request.get(`${API_BASE_URL}/api/social/posts/${postId}/comments`, {
          headers: { Origin: DEFAULT_ORIGIN, Cookie: aliceCookies },
        })
      ).json();
      const c1Obj = commentsJson.items.find((c) => c.body === c1Edited);
      const r1Obj = c1Obj.replies.find((r) => r.body === r1Edited);
      expect(c1Obj).toBeTruthy();
      expect(r1Obj).toBeTruthy();

      expect(
        (
          await request.patch(`${API_BASE_URL}/api/social/comments/${c1Obj.id}`, {
            data: { body: 'Bob Illegal Edit' },
            headers: { Origin: DEFAULT_ORIGIN, Cookie: bobCookies },
          })
        ).status()
      ).toBe(403);
      expect(
        (
          await request.patch(`${API_BASE_URL}/api/social/comments/${r1Obj.id}`, {
            data: { body: 'Alice Illegal Edit' },
            headers: { Origin: DEFAULT_ORIGIN, Cookie: aliceCookies },
          })
        ).status()
      ).toBe(403);

      // 5. Individual reply deletion (R_temp) leaves Parent C1 & R1 intact
      const bobC1AfterEdit = bobPage.locator('.card', { hasText: c1Edited }).first();
      const rTempBox = bobC1AfterEdit.locator('[aria-label="Replies"] > div', { hasText: rTempBody });
      await rTempBox.getByRole('button', { name: 'Delete' }).click();
      await rTempBox.getByRole('button', { name: 'Confirm Delete' }).click();
      await expect(bobPage.getByText(rTempBody)).toHaveCount(0);
      await expect(bobC1AfterEdit).toBeVisible();
      await expect(bobPage.getByText(r1Edited)).toBeVisible();

      // 6. Deleting Parent C1 hides BOTH C1 & child R1 without placeholders while C_keep survives
      await alicePage.reload();
      const aliceC1Final = alicePage.locator('.card', { hasText: c1Edited }).first();
      await aliceC1Final.getByRole('button', { name: 'Delete' }).first().click();
      await aliceC1Final.getByRole('button', { name: 'Confirm Delete' }).click();

      await expect(alicePage.getByText(c1Edited)).toHaveCount(0);
      await expect(alicePage.getByText(r1Edited)).toHaveCount(0);
      await expect(alicePage.getByText(/\[deleted\]|\[removed\]/i)).toHaveCount(0);
      await expect(alicePage.getByText(cKeepBody)).toBeVisible();

      // Reload & API confirm persistence and reply-to-deleted rejection
      await alicePage.reload();
      await expect(alicePage.getByText(c1Edited)).toHaveCount(0);
      await expect(alicePage.getByText(r1Edited)).toHaveCount(0);
      await expect(alicePage.getByText(/\[deleted\]|\[removed\]/i)).toHaveCount(0);
      await expect(alicePage.getByText(cKeepBody)).toBeVisible();

      const commentsAfterParentDel = await (
        await request.get(`${API_BASE_URL}/api/social/posts/${postId}/comments`, {
          headers: { Origin: DEFAULT_ORIGIN, Cookie: bobCookies },
        })
      ).json();
      expect(commentsAfterParentDel.items.map((c) => c.body)).toEqual([cKeepBody]);

      expect(
        (
          await request.post(`${API_BASE_URL}/api/social/comments/${c1Obj.id}/replies`, {
            data: { body: 'Reply to deleted parent' },
            headers: { Origin: DEFAULT_ORIGIN, Cookie: bobCookies },
          })
        ).status()
      ).toBe(400);
      expect(
        (
          await request.post(`${API_BASE_URL}/api/social/comments/${r1Obj.id}/replies`, {
            data: { body: 'Reply under deleted parent thread' },
            headers: { Origin: DEFAULT_ORIGIN, Cookie: bobCookies },
          })
        ).status()
      ).toBe(404);

      // 7. Create a second general post and delete it cleanly as author
      await alicePage.getByRole('link', { name: 'Community', exact: true }).click();
      const tempTitle = `Disposable Post ${tok}`;
      await alicePage.getByLabel('Title').fill(tempTitle);
      await alicePage.getByLabel('Body').fill('Delete me cleanly');
      await alicePage.getByRole('button', { name: 'Publish Post' }).click();
      const tempCard = alicePage.locator('.card', { hasText: tempTitle }).first();
      await expect(tempCard).toBeVisible();

      const tempPostHref = await tempCard.getByRole('link', { name: tempTitle }).getAttribute('href');
      await tempCard.getByRole('button', { name: 'Delete' }).click();
      await tempCard.getByRole('button', { name: 'Confirm Delete' }).click();
      await expect(alicePage.locator('.card', { hasText: tempTitle })).toHaveCount(0);

      await alicePage.reload();
      await expect(alicePage.locator('.card', { hasText: tempTitle })).toHaveCount(0);
      await alicePage.goto(tempPostHref);
      await expect(
        alicePage.getByRole('heading', { level: 1, name: 'Post not found' })
      ).toBeVisible();

      aliceMonitor.assertClean();
      bobMonitor.assertClean();
    } finally {
      await aliceSession.context.close();
      await bobSession.context.close();
    }
  });

  test('covers Subject Discussion authorization across ENROLLED/IN_PROGRESS/COMPLETED vs unenrolled 403 and Archived Subject read-only 409', async ({
    browser,
    request,
  }) => {
    const tok = createRunToken('p82_subj');
    const enrolledStudent = await createStudentFixture({ prefix: 'p82_enr', name: 'Enrolled Learner' });
    const inProgressStudent = await createStudentFixture({
      prefix: 'p82_inp',
      name: 'InProgress Learner',
    });
    const completedStudent = await createStudentFixture({
      prefix: 'p82_cmp',
      name: 'Completed Learner',
    });
    const outsiderStudent = await createStudentFixture({
      prefix: 'p82_out',
      name: 'Outsider Learner',
    });

    const subject = await createSubjectFixture(request, { name: `Social Subject ${tok}` });
    await enrollStudentWithStatus(request, {
      student: enrolledStudent,
      subject,
      status: 'ENROLLED',
    });
    await enrollStudentWithStatus(request, {
      student: inProgressStudent,
      subject,
      status: 'IN_PROGRESS',
    });
    await enrollStudentWithStatus(request, {
      student: completedStudent,
      subject,
      status: 'COMPLETED',
    });

    const enrolledSession = await signInStudentInBrowser(browser, {
      username: enrolledStudent.username,
      password: enrolledStudent.password,
    });
    const inProgSession = await signInStudentInBrowser(browser, {
      username: inProgressStudent.username,
      password: inProgressStudent.password,
    });
    const completedSession = await signInStudentInBrowser(browser, {
      username: completedStudent.username,
      password: completedStudent.password,
    });
    const outsiderSession = await signInStudentInBrowser(browser, {
      username: outsiderStudent.username,
      password: outsiderStudent.password,
    });

    try {
      // 1. ENROLLED opens Subject -> Course Discussions -> creates post & comment -> persists on reload
      await enrolledSession.page.goto(`/student/subjects/${subject.id}`);
      await enrolledSession.page.getByRole('link', { name: 'Course Discussions' }).click();
      await expect(enrolledSession.page).toHaveURL(
        new RegExp(`/student/subjects/${subject.id}/discussions$`)
      );

      const subPostTitle = `Course Help ${tok}`;
      const subPostBody = `Question on subject topic ${tok}`;
      await enrolledSession.page.getByLabel('Title').fill(subPostTitle);
      await enrolledSession.page.getByLabel('Body').fill(subPostBody);
      await enrolledSession.page.getByRole('button', { name: 'Post to Course' }).click();
      await expect(
        enrolledSession.page.locator('.card', { hasText: subPostTitle }).first()
      ).toBeVisible();

      await enrolledSession.page.reload();
      await expect(
        enrolledSession.page.locator('.card', { hasText: subPostTitle }).first()
      ).toBeVisible();

      const postHref = await enrolledSession.page
        .locator('.card', { hasText: subPostTitle })
        .first()
        .getByRole('link', { name: subPostTitle })
        .getAttribute('href');
      const subjectPostId = postHref.split('/').pop();

      // Add comment on subject post as ENROLLED
      await enrolledSession.page.goto(postHref);
      const subComment = `Subject comment ${tok}`;
      await enrolledSession.page.getByLabel('Add a comment').fill(subComment);
      await enrolledSession.page.getByRole('button', { name: 'Post Comment' }).click();
      await expect(enrolledSession.page.locator('.card p', { hasText: subComment })).toBeVisible();

      // 2. IN_PROGRESS & COMPLETED students view discussions & reply
      await inProgSession.page.goto(`/student/subjects/${subject.id}/discussions`);
      await expect(inProgSession.page.locator('.card', { hasText: subPostTitle }).first()).toBeVisible();

      await completedSession.page.goto(postHref);
      await expect(completedSession.page.locator('.card p', { hasText: subComment })).toBeVisible();
      const completedReply = `Completed learner reply ${tok}`;
      const commentCard = completedSession.page.locator('.card', { hasText: subComment }).first();
      await commentCard.getByRole('button', { name: 'Reply' }).click();
      await commentCard.getByLabel('Write a reply').fill(completedReply);
      await commentCard.getByRole('button', { name: 'Post Reply' }).click();
      await expect(
        completedSession.page.locator('[aria-label="Replies"]', { hasText: completedReply })
      ).toBeVisible();

      await completedSession.page.reload();
      await expect(
        completedSession.page.locator('[aria-label="Replies"]', { hasText: completedReply })
      ).toBeVisible();

      // 3. Unenrolled student denied on direct UI URLs and all Subject discussion APIs (403, zero metadata leaked)
      await outsiderSession.page.goto(`/student/subjects/${subject.id}/discussions`);
      await expect(
        outsiderSession.page.getByRole('heading', { level: 2, name: 'Enrollment required' })
      ).toBeVisible();
      await expect(outsiderSession.page.getByText(subPostTitle)).toHaveCount(0);

      await outsiderSession.page.goto(postHref);
      await expect(
        outsiderSession.page.getByRole('heading', { level: 1, name: 'Enrollment required' })
      ).toBeVisible();
      await expect(outsiderSession.page.getByText(subPostBody)).toHaveCount(0);
      await expect(outsiderSession.page.getByText(subComment)).toHaveCount(0);

      const { cookies: outsiderCookies } = await apiLogin(request, {
        username: outsiderStudent.username,
        password: outsiderStudent.password,
      });
      const { cookies: enrolledCookies } = await apiLogin(request, {
        username: enrolledStudent.username,
        password: enrolledStudent.password,
      });

      for (const forbiddenReq of [
        request.get(
          `${API_BASE_URL}/api/social/posts?feed=subject&subjectId=${subject.id}`,
          { headers: { Origin: DEFAULT_ORIGIN, Cookie: outsiderCookies } }
        ),
        request.post(`${API_BASE_URL}/api/social/posts`, {
          data: { scope: 'SUBJECT', subjectId: subject.id, title: 'Leak', body: 'Denied' },
          headers: { Origin: DEFAULT_ORIGIN, Cookie: outsiderCookies },
        }),
        request.get(`${API_BASE_URL}/api/social/posts/${subjectPostId}`, {
          headers: { Origin: DEFAULT_ORIGIN, Cookie: outsiderCookies },
        }),
        request.get(`${API_BASE_URL}/api/social/posts/${subjectPostId}/comments`, {
          headers: { Origin: DEFAULT_ORIGIN, Cookie: outsiderCookies },
        }),
      ]) {
        const res = await forbiddenReq;
        expect(res.status()).toBe(403);
      }

      // 4. Archive Subject -> eligible student keeps read-only access (200) while mutations fail (409); unenrolled still gets 403
      expect(
        (
          await request.patch(`${API_BASE_URL}/api/admin/subjects/${subject.id}/archive`, {
            data: { archived: true },
            headers: { Origin: DEFAULT_ORIGIN, Cookie: subject.adminCookies },
          })
        ).status()
      ).toBe(200);

      await enrolledSession.page.goto(`/student/subjects/${subject.id}/discussions`);
      await expect(enrolledSession.page.getByText(/Archived Subject \(Read-only\)/i)).toBeVisible();
      await expect(
        enrolledSession.page.locator('.card', { hasText: subPostTitle }).first()
      ).toBeVisible();
      await expect(enrolledSession.page.getByRole('button', { name: 'Post to Course' })).toHaveCount(0);

      await enrolledSession.page.goto(postHref);
      await expect(
        enrolledSession.page.getByText(/Commenting and replying are disabled for archived subjects/i)
      ).toBeVisible();

      for (const conflictReq of [
        request.post(`${API_BASE_URL}/api/social/posts`, {
          data: { scope: 'SUBJECT', subjectId: subject.id, title: 'Blocked', body: 'Archived' },
          headers: { Origin: DEFAULT_ORIGIN, Cookie: enrolledCookies },
        }),
        request.patch(`${API_BASE_URL}/api/social/posts/${subjectPostId}`, {
          data: { title: 'Blocked Edit' },
          headers: { Origin: DEFAULT_ORIGIN, Cookie: enrolledCookies },
        }),
        request.delete(`${API_BASE_URL}/api/social/posts/${subjectPostId}`, {
          headers: { Origin: DEFAULT_ORIGIN, Cookie: enrolledCookies },
        }),
        request.post(`${API_BASE_URL}/api/social/posts/${subjectPostId}/comments`, {
          data: { body: 'Blocked Comment' },
          headers: { Origin: DEFAULT_ORIGIN, Cookie: enrolledCookies },
        }),
        request.put(`${API_BASE_URL}/api/social/posts/${subjectPostId}/like`, {
          headers: { Origin: DEFAULT_ORIGIN, Cookie: enrolledCookies },
        }),
      ]) {
        expect((await conflictReq).status()).toBe(409);
      }

      // Unenrolled student remains 403 on archived subject discussions
      expect(
        (
          await request.get(
            `${API_BASE_URL}/api/social/posts?feed=subject&subjectId=${subject.id}`,
            { headers: { Origin: DEFAULT_ORIGIN, Cookie: outsiderCookies } }
          )
        ).status()
      ).toBe(403);

      enrolledSession.monitor.assertClean();
      inProgSession.monitor.assertClean();
      completedSession.monitor.assertClean();
      outsiderSession.monitor.assertClean();
    } finally {
      await enrolledSession.context.close();
      await inProgSession.context.close();
      await completedSession.context.close();
      await outsiderSession.context.close();
    }
  });
});
