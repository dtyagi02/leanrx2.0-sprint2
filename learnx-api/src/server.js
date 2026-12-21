import { createApp } from './app.js';
import { env } from './config/env.js';
import { checkPostgresReadiness, closePgPool, getPgPool } from './config/postgres.js';
import { seedDemoAccounts } from './seed/adminSeeder.js';
import { seedCurriculum } from './seed/curriculumSeeder.js';

async function bootstrap() {
  getPgPool();
  const pgHealth = await checkPostgresReadiness();
  if (!pgHealth.ready) {
    throw new Error('PostgreSQL connection check failed during startup');
  }

  const accountSeedResult = await seedDemoAccounts();
  if (!accountSeedResult.skipped && accountSeedResult.created.length > 0) {
    console.log(`[learnx-api] Seeded demo accounts: ${accountSeedResult.created.join(', ')}`);
  }

  const curriculumSeedResult = await seedCurriculum();
  if (!curriculumSeedResult.skipped && curriculumSeedResult.createdSubjects.length > 0) {
    console.log(`[learnx-api] Seeded subjects: ${curriculumSeedResult.createdSubjects.join(', ')}`);
  }

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    console.log(
      `[learnx-api] Listening on http://localhost:${env.PORT} (${env.NODE_ENV}) | PostgreSQL=${pgHealth.status}`
    );
  });

  async function shutdown(signal) {
    console.log(`[learnx-api] Received ${signal}, shutting down...`);
    server.close(async () => {
      await closePgPool();
      process.exit(0);
    });
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  console.error('[learnx-api] Startup failed:', err);
  process.exit(1);
});
