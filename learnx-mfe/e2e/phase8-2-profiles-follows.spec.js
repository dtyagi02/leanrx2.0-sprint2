import { expect, test } from '@playwright/test';
import { importApiModule, resolveValidatedE2eEnvironment } from './helpers/e2eInfra.mjs';
import {
  API_BASE_URL,
  DEFAULT_ORIGIN,
  apiLogin,
  createStudentFixture,
  signInStudentInBrowser,
} from './helpers/socialE2eHelpers.mjs';

test.describe('Phase 8.2: Student Profiles, Discovery & Follow Workflows (S1, S7)', () => {
  test.beforeAll(() => {
    process.env.NODE_ENV = 'test';
    process.env.PG_TEST_DATABASE = resolveValidatedE2eEnvironment(process.env);
  });

  test.afterAll(async () => {
    const { closePgPool } = await importApiModule('config/postgres.js');
    await closePgPool();
  });

  test('covers profile edit validation/persistence, peer privacy, discovery, follow/unfollow, connection lists, self-follow denial, and blocked exclusion', async ({
    browser,
    request,
  }) => {
    const alice = await createStudentFixture({
      prefix: 'p82_alice',
      name: 'Alice Profile',
      bio: 'Initial Alice Bio',
    });
    const bob = await createStudentFixture({
      prefix: 'p82_bob',
      name: 'Bob Peer',
      bio: 'Distributed DB Learner',
    });
    const carol = await createStudentFixture({
      prefix: 'p82_carol',
      name: 'Carol Peer',
      bio: 'GraphQL Explorer',
    });
    const blockedStudent = await createStudentFixture({
      prefix: 'p82_blk',
      name: 'Blocked User Hidden',
      bio: 'Should never be discoverable',
      blocked: true,
    });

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
      // 1. Own profile view & validation + permitted edit + reload persistence
      await alicePage.getByRole('link', { name: 'Profile', exact: true }).click();
      await expect(alicePage).toHaveURL(/\/student\/profile$/);
      await expect(
        alicePage.getByRole('heading', { level: 1, name: 'Alice Profile' })
      ).toBeVisible();
      await expect(
        alicePage.getByRole('paragraph').filter({ hasText: `@${alice.username}` })
      ).toBeVisible();
      await expect(
        alicePage.getByRole('paragraph').filter({ hasText: 'Initial Alice Bio' })
      ).toBeVisible();
      await expect(alicePage.getByRole('button', { name: 'Edit Profile' })).toBeVisible();

      await alicePage.getByRole('button', { name: 'Edit Profile' }).click();
      const profileDialog = alicePage.getByRole('dialog');
      await expect(profileDialog.locator('#profile-username-readonly')).toBeDisabled();

      // Invalid empty name is rejected cleanly without saving
      await profileDialog.getByLabel('Name', { exact: true }).fill('   ');
      await profileDialog.getByRole('button', { name: 'Save Profile' }).click();
      await expect(profileDialog.getByRole('alert')).toHaveText('Name is required');

      const updatedAliceName = 'Alice Updated Profile';
      const updatedAliceBio = 'Exploring SQL and React MFEs in Phase 8.2';
      await profileDialog.getByLabel('Name', { exact: true }).fill(updatedAliceName);
      await profileDialog.getByLabel('Bio').fill(updatedAliceBio);
      await profileDialog.getByRole('button', { name: 'Save Profile' }).click();

      await expect(profileDialog).toHaveCount(0);
      await expect(
        alicePage.getByRole('heading', { level: 1, name: updatedAliceName })
      ).toBeVisible();
      await expect(
        alicePage.getByRole('paragraph').filter({ hasText: updatedAliceBio })
      ).toBeVisible();

      // Reload confirms PostgreSQL persistence
      await alicePage.reload();
      await expect(
        alicePage.getByRole('heading', { level: 1, name: updatedAliceName })
      ).toBeVisible();
      await expect(
        alicePage.getByRole('paragraph').filter({ hasText: updatedAliceBio })
      ).toBeVisible();

      // API validation check for invalid profile payload / username tampering
      const { cookies: aliceCookies } = await apiLogin(request, {
        username: alice.username,
        password: alice.password,
      });
      const invalidPatch = await request.patch(`${API_BASE_URL}/api/social/profiles/me`, {
        data: { name: updatedAliceName, username: 'tampered_handle' },
        headers: { Origin: DEFAULT_ORIGIN, Cookie: aliceCookies },
      });
      expect(invalidPatch.status()).toBe(400);

      // 2. Discovery excludes blocked users and exposes eligible students
      await alicePage.getByLabel('Search students').fill(blockedStudent.username);
      await alicePage.getByRole('button', { name: 'Search' }).click();
      await expect(alicePage.getByText(blockedStudent.name)).toHaveCount(0);
      await expect(alicePage.getByText(`@${blockedStudent.username}`)).toHaveCount(0);

      // Direct API access & follow on blocked student denied
      expect(
        (
          await request.get(`${API_BASE_URL}/api/social/profiles/${blockedStudent.id}`, {
            headers: { Origin: DEFAULT_ORIGIN, Cookie: aliceCookies },
          })
        ).status()
      ).toBe(404);
      expect(
        (
          await request.post(`${API_BASE_URL}/api/social/follows/${blockedStudent.id}`, {
            headers: { Origin: DEFAULT_ORIGIN, Cookie: aliceCookies },
          })
        ).status()
      ).toBe(404);

      // Self-follow denial via API
      expect(
        (
          await request.post(`${API_BASE_URL}/api/social/follows/${alice.id}`, {
            headers: { Origin: DEFAULT_ORIGIN, Cookie: aliceCookies },
          })
        ).status()
      ).toBe(400);

      // Discover Bob and open Bob's profile
      await alicePage.getByLabel('Search students').fill(bob.username);
      await alicePage.getByRole('button', { name: 'Search' }).click();
      await alicePage.getByRole('link', { name: 'Bob Peer' }).first().click();
      await expect(alicePage).toHaveURL(new RegExp(`/student/profile/${bob.id}$`));

      // Peer profile hides own edit & discovery controls and matches API counts
      await expect(alicePage.getByRole('button', { name: 'Edit Profile' })).toHaveCount(0);
      await expect(alicePage.getByRole('heading', { name: 'Find Students' })).toHaveCount(0);

      const bobApiBefore = await (
        await request.get(`${API_BASE_URL}/api/social/profiles/${bob.id}`, {
          headers: { Origin: DEFAULT_ORIGIN, Cookie: aliceCookies },
        })
      ).json();
      expect(bobApiBefore.followersCount).toBe(0);
      expect(bobApiBefore.followingCount).toBe(0);
      expect(bobApiBefore.postsCount).toBe(0);
      expect(bobApiBefore.isFollowing).toBe(false);

      // 3. Follow Bob -> counts & connection lists update -> Bob follows Carol independently
      await alicePage.getByRole('button', { name: 'Follow', exact: true }).click();
      await expect(alicePage.getByRole('button', { name: 'Following', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true'
      );
      await expect(alicePage.locator('a[href$="/followers"]', { hasText: '1' })).toBeVisible();

      // Reload confirms follow persisted in DB
      await alicePage.reload();
      await expect(alicePage.getByRole('button', { name: 'Following', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true'
      );
      await expect(alicePage.locator('a[href$="/followers"]', { hasText: '1' })).toBeVisible();

      // Bob in a separate context follows Carol -> verify counts stay viewer-specific across Alice & Bob
      await bobPage.getByRole('link', { name: 'Profile', exact: true }).click();
      await expect(bobPage.locator('a[href$="/followers"]', { hasText: '1' })).toBeVisible();
      await bobPage.getByLabel('Search students').fill(carol.username);
      await bobPage.getByRole('button', { name: 'Search' }).click();
      await bobPage.getByRole('link', { name: 'Carol Peer' }).first().click();
      await bobPage.getByRole('button', { name: 'Follow', exact: true }).click();
      await expect(bobPage.getByRole('button', { name: 'Following', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true'
      );

      // Verify Bob's profile in Alice's browser reflects 1 Followers and 1 Following cleanly
      await alicePage.reload();
      await expect(alicePage.locator('a[href$="/followers"]', { hasText: '1' })).toBeVisible();
      await expect(alicePage.locator('a[href$="/following"]', { hasText: '1' })).toBeVisible();

      // Open Followers & Following connection lists on Bob's profile
      await alicePage.locator('a[href$="/followers"]').click();
      await expect(alicePage).toHaveURL(new RegExp(`/student/profile/${bob.id}/followers$`));
      await expect(alicePage.getByRole('link', { name: updatedAliceName }).first()).toBeVisible();

      await alicePage.getByRole('link', { name: /Following \(1\)/ }).click();
      await expect(alicePage).toHaveURL(new RegExp(`/student/profile/${bob.id}/following$`));
      await expect(alicePage.getByRole('link', { name: 'Carol Peer' }).first()).toBeVisible();

      // Confirm Alice's own profile still shows 0 Followers / 1 Following (viewer counts never confused with Bob's!)
      await alicePage.getByRole('link', { name: 'Profile', exact: true }).click();
      await expect(alicePage.locator('a[href$="/followers"]', { hasText: '0' })).toBeVisible();
      await expect(alicePage.locator('a[href$="/following"]', { hasText: '1' })).toBeVisible();

      // 4. Unfollow Bob -> counts revert and persist on reload
      await alicePage.locator('a[href$="/following"]').click();
      await expect(alicePage.getByRole('link', { name: 'Bob Peer' }).first()).toBeVisible();
      await alicePage.getByRole('button', { name: 'Following', exact: true }).first().click();
      await expect(
        alicePage.getByRole('button', { name: 'Follow', exact: true }).first()
      ).toHaveAttribute('aria-pressed', 'false');

      await alicePage.getByRole('link', { name: 'Profile', exact: true }).click();
      await expect(alicePage.locator('a[href$="/following"]', { hasText: '0' })).toBeVisible();
      await alicePage.reload();
      await expect(alicePage.locator('a[href$="/following"]', { hasText: '0' })).toBeVisible();

      const { cookies: bobCookies } = await apiLogin(request, {
        username: bob.username,
        password: bob.password,
      });
      const bobOwnAfterUnfollow = await (
        await request.get(`${API_BASE_URL}/api/social/profiles/me`, {
          headers: { Origin: DEFAULT_ORIGIN, Cookie: bobCookies },
        })
      ).json();
      expect(bobOwnAfterUnfollow.followersCount).toBe(0);
      expect(bobOwnAfterUnfollow.followingCount).toBe(1);

      aliceMonitor.assertClean();
      bobMonitor.assertClean();
    } finally {
      await aliceSession.context.close();
      await bobSession.context.close();
    }
  });
});
