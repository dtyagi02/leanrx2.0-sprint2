import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { buildPostgresPoolConfig, buildTestPostgresPoolConfig } from '../../config/postgres.js';
import { ROLES } from '../../modules/identity/identity.constants.js';
import { identityRepository } from '../../modules/identity/identity.repository.js';

const __filename = fileURLToPath(import.meta.url);

/**
 * Controlled administrative procedure for assigning or revoking the single
 * designated social moderator capability (`users.can_moderate_social`).
 * Never exposes public HTTP endpoints, hardcodes accounts, grants STUDENTs
 * moderation rights, or prints sensitive environment values.
 */
export async function configureSocialModerator({
  username,
  revoke = false,
  transfer = false,
  useTestDatabase = false,
  poolConfig,
} = {}) {
  const normalizedUsername = String(username ?? '').trim().toLowerCase();
  if (!normalizedUsername) {
    throw new Error('Target ADMIN username is required (--username <username>)');
  }

  const databaseConfig =
    poolConfig ?? (useTestDatabase ? buildTestPostgresPoolConfig() : buildPostgresPoolConfig());
  const client = new pg.Client(databaseConfig);
  await client.connect();

  try {
    await client.query('BEGIN');

    const targetResult = await client.query(
      'SELECT id, username, role, can_moderate_social, blocked FROM users WHERE LOWER(username) = $1 LIMIT 1 FOR UPDATE',
      [normalizedUsername]
    );
    const target = targetResult.rows[0];

    if (!target) {
      throw new Error(`User "${normalizedUsername}" does not exist`);
    }

    if (revoke) {
      if (!target.can_moderate_social) {
        await client.query('COMMIT');
        return {
          action: 'noop',
          database: databaseConfig.database,
          moderatorId: target.id,
          username: target.username,
          canModerateSocial: false,
        };
      }
      const revoked = await identityRepository.setSocialModeratorById(target.id, false, {
        executor: client,
      });
      await client.query('COMMIT');
      return {
        action: 'revoked',
        database: databaseConfig.database,
        moderatorId: revoked.id,
        username: revoked.username,
        canModerateSocial: revoked.canModerateSocial,
      };
    }

    if (target.role !== ROLES.ADMIN) {
      throw new Error(
        `User "${normalizedUsername}" has role "${target.role}"; only non-blocked ADMIN accounts can hold social moderation privileges`
      );
    }
    if (target.blocked) {
      throw new Error(`ADMIN user "${normalizedUsername}" is blocked and cannot be assigned social moderation privileges`);
    }

    if (target.can_moderate_social) {
      await client.query('COMMIT');
      return {
        action: 'already_assigned',
        database: databaseConfig.database,
        moderatorId: target.id,
        username: target.username,
        canModerateSocial: true,
      };
    }

    const currentModerator = await identityRepository.findCurrentSocialModerator({
      executor: client,
      forUpdate: true,
    });

    if (currentModerator && currentModerator.id !== target.id) {
      if (!transfer) {
        throw new Error(
          `ADMIN "${currentModerator.username}" already holds social moderation privileges. Pass --transfer to explicitly reassign.`
        );
      }
      await identityRepository.setSocialModeratorById(currentModerator.id, false, {
        executor: client,
      });
    }

    const updated = await identityRepository.setSocialModeratorById(target.id, true, {
      executor: client,
    });

    await client.query('COMMIT');
    return {
      action: currentModerator && transfer ? 'transferred' : 'assigned',
      database: databaseConfig.database,
      moderatorId: updated.id,
      username: updated.username,
      previousModeratorUsername: currentModerator?.username ?? null,
      canModerateSocial: updated.canModerateSocial,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    await client.end();
  }
}

function parseCliArgs(argv) {
  let username = '';
  let transfer = false;
  let revoke = false;
  let useTestDatabase = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--transfer') {
      transfer = true;
    } else if (arg === '--revoke') {
      revoke = true;
    } else if (arg === '--test') {
      useTestDatabase = true;
    } else if (arg === '--username') {
      username = argv[i + 1] ?? '';
      i += 1;
    } else if (arg.startsWith('--username=')) {
      username = arg.slice('--username='.length);
    }
  }

  return { username, transfer, revoke, useTestDatabase };
}

async function main() {
  const options = parseCliArgs(process.argv.slice(2));
  const result = await configureSocialModerator(options);
  console.log(
    `[social-moderator] ${result.action} on "${result.database}": user="${result.username}" (id=${result.moderatorId}, canModerateSocial=${result.canModerateSocial})`
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main().catch((err) => {
    console.error(`[social-moderator] Failed: ${err?.message || 'unknown error'}`);
    process.exit(1);
  });
}
