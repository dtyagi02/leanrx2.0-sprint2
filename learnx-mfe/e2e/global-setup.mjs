import { execSync, spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const mfeDir = process.cwd();
const rootDir = path.resolve(mfeDir, '..');
const apiDir = path.join(rootDir, 'learnx-api');
const viteBin = path.join(mfeDir, 'node_modules', 'vite', 'bin', 'vite.js');

async function waitForUrl(url, timeoutMs = 30_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Retry until ready
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function killChildTree(proc) {
  if (!proc || proc.killed || !proc.pid) return;
  try {
    if (process.platform === 'win32') {
      execSync(`taskkill /pid ${proc.pid} /T /F`, { stdio: 'ignore' });
    } else {
      proc.kill('SIGTERM');
    }
  } catch {
    // Ignore already exited processes
  }
}

export default async function globalSetup() {
  process.env.NODE_ENV = 'test';
  process.env.PG_TEST_DATABASE = process.env.PG_TEST_DATABASE || 'learnx_test';
  process.env.JWT_SECRET = 'phase6-e2e-jwt-secret-key-at-least-32-chars-long';
  process.env.CORS_ALLOWED_ORIGINS = 'http://localhost:5000,http://localhost:5001,http://localhost:5002';
  process.env.SEED_DEMO_ACCOUNTS = 'true';

  const { checkPostgresReadiness, closePgPool, getPgPool } = await import(
    pathToFileURL(path.join(apiDir, 'src', 'config', 'postgres.js')).href
  );
  const { runMigrations } = await import(
    pathToFileURL(path.join(apiDir, 'src', 'database', 'scripts', 'migrate.js')).href
  );
  const { seedDemoAccounts } = await import(
    pathToFileURL(path.join(apiDir, 'src', 'seed', 'adminSeeder.js')).href
  );
  const { seedCurriculum } = await import(
    pathToFileURL(path.join(apiDir, 'src', 'seed', 'curriculumSeeder.js')).href
  );
  const { createApp } = await import(
    pathToFileURL(path.join(apiDir, 'src', 'app.js')).href
  );

  await runMigrations({ direction: 'up', useTestDatabase: true, logger: null });
  const readiness = await checkPostgresReadiness();
  if (!readiness.ready) {
    throw new Error('PostgreSQL test database is unavailable for E2E globalSetup');
  }
  const pool = getPgPool();
  await pool.query(
    'TRUNCATE TABLE quiz_attempt_question_results, quiz_attempt_topic_scores, quiz_attempts, lesson_resource_completions, lesson_progress, enrollments, resources, questions, topic_prerequisites, topics, subjects, users RESTART IDENTITY CASCADE'
  );
  await seedDemoAccounts({ enabled: true });
  await seedCurriculum({ enabled: true });

  const app = createApp({ authRateLimitMax: 1000 });
  const apiServer = http.createServer(app);
  await new Promise((resolve, reject) => {
    apiServer.once('error', reject);
    apiServer.listen(8080, '127.0.0.1', resolve);
  });

  await waitForUrl('http://localhost:8080/api/health/ready');

  // Spawn real Vite preview servers for Admin (5001), Student (5002), and Host (5000)
  // so Module Federation remoteEntry.js loading executes identically to production.
  const previewProcs = [
    spawn(process.execPath, [viteBin, 'preview', '--configLoader', 'native', '--config', 'vite.admin.config.js', '--host', '127.0.0.1'], {
      cwd: mfeDir,
      stdio: 'ignore',
    }),
    spawn(process.execPath, [viteBin, 'preview', '--configLoader', 'native', '--config', 'vite.student.config.js', '--host', '127.0.0.1'], {
      cwd: mfeDir,
      stdio: 'ignore',
    }),
    spawn(process.execPath, [viteBin, 'preview', '--configLoader', 'native', '--config', 'vite.host.config.js', '--host', '127.0.0.1'], {
      cwd: mfeDir,
      stdio: 'ignore',
    }),
  ];

  await Promise.all([
    waitForUrl('http://localhost:5001/assets/remoteEntry.js'),
    waitForUrl('http://localhost:5002/assets/remoteEntry.js'),
    waitForUrl('http://localhost:5000/'),
  ]);

  return async function globalTeardown() {
    for (const proc of previewProcs) {
      killChildTree(proc);
    }
    await new Promise((resolve) => apiServer.close(resolve));
    await closePgPool();
  };
}
