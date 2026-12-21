import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';
import { BCRYPT_ROUNDS, ROLES } from '../modules/identity/identity.constants.js';
import { identityRepository } from '../modules/identity/identity.repository.js';
import { allocateTransitionalMongoId } from '../modules/identity/identity.service.js';

async function ensureAccountIfMissing({ username, password, role, name }) {
  const normalizedUsername = username.trim().toLowerCase();
  const existing = await identityRepository.existsByUsername(normalizedUsername);
  if (existing) {
    return false;
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  await identityRepository.createUser({
    username: normalizedUsername,
    name,
    passwordHash,
    role,
    legacyMongoId: allocateTransitionalMongoId(),
  });
  return true;
}

export async function seedDemoAccounts(options = {}) {
  const enabled = options.enabled ?? env.shouldSeedDemoAccounts;
  if (!enabled) {
    return { skipped: true, created: [] };
  }

  const created = [];

  if (
    await ensureAccountIfMissing({
      username: env.DEMO_ADMIN_USERNAME,
      password: env.DEMO_ADMIN_PASSWORD,
      role: ROLES.ADMIN,
      name: 'Platform Admin',
    })
  ) {
    created.push('admin');
  }

  if (
    await ensureAccountIfMissing({
      username: env.DEMO_STUDENT_USERNAME,
      password: env.DEMO_STUDENT_PASSWORD,
      role: ROLES.STUDENT,
      name: 'Demo Student',
    })
  ) {
    created.push('student');
  }

  return { skipped: false, created };
}
