import { execSync, spawn } from 'node:child_process';
import http from 'node:http';
import {
  MFE_DIR,
  VITE_BIN,
  assertSafeE2eDatabaseTarget,
  ensureE2eModeratorAndDemoFixtures,
  importApiModule,
  verifyBuiltDistArtifacts,
} from './helpers/e2eInfra.mjs';

async function waitForEndpoint(url, { timeoutMs = 30_000, validateResponse, checkExited } = {}) {
  const start = Date.now();
  let lastError = 'no response';

  while (Date.now() - start < timeoutMs) {
    if (typeof checkExited === 'function') {
      const exited = checkExited();
      if (exited) {
        throw new Error(`Process serving ${url} exited early: ${exited}`);
      }
    }

    try {
      const res = await fetch(url);
      if (res.ok) {
        if (!validateResponse || (await validateResponse(res))) {
          return;
        }
        lastError = `unexpected payload from ${url}`;
      } else {
        lastError = `HTTP ${res.status} from ${url}`;
      }
    } catch (err) {
      lastError = err?.message || 'connection failed';
    }

    await new Promise((r) => setTimeout(r, 250));
  }

  throw new Error(`Timed out after ${timeoutMs}ms waiting for ${url} (${lastError})`);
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
    // Ignore already-exited child processes
  }
}

function spawnPreviewServer(label, configFile) {
  const stderrChunks = [];
  let exitedMessage = null;

  const proc = spawn(
    process.execPath,
    [VITE_BIN, 'preview', '--configLoader', 'native', '--config', configFile, '--host', '127.0.0.1'],
    {
      cwd: MFE_DIR,
      stdio: ['ignore', 'ignore', 'pipe'],
    }
  );

  proc.stderr?.on('data', (chunk) => {
    stderrChunks.push(chunk.toString());
    if (stderrChunks.length > 20) stderrChunks.shift();
  });

  proc.once('exit', (code, signal) => {
    if (code !== 0 && code !== null) {
      const errText = stderrChunks.join('').trim();
      exitedMessage = `${label} exited with code ${code}${signal ? ` (${signal})` : ''}${errText ? `: ${errText}` : ''}`;
    }
  });

  return {
    proc,
    getExitedMessage: () => exitedMessage,
  };
}

export default async function globalSetup() {
  // Reject explicit unsafe production or non-test environments before any database mutation
  const safeTestDb = assertSafeE2eDatabaseTarget({
    nodeEnv: process.env.NODE_ENV,
    pgDatabase: process.env.PGDATABASE,
    pgTestDatabase: process.env.PG_TEST_DATABASE || 'learnx_test',
  });

  process.env.NODE_ENV = 'test';
  process.env.PG_TEST_DATABASE = safeTestDb;
  process.env.JWT_SECRET =
    process.env.JWT_SECRET || 'phase6-e2e-jwt-secret-key-at-least-32-chars-long';
  process.env.CORS_ALLOWED_ORIGINS =
    process.env.CORS_ALLOWED_ORIGINS ||
    'http://localhost:5000,http://localhost:5001,http://localhost:5002';
  process.env.SEED_DEMO_ACCOUNTS = 'true';

  verifyBuiltDistArtifacts();

  const [{ createApp }, { closePgPool }] = await Promise.all([
    importApiModule('app.js'),
    importApiModule('config/postgres.js'),
  ]);

  let apiServer = null;
  const previews = [];

  async function cleanupAll() {
    for (const entry of previews) {
      killChildTree(entry.proc);
    }
    if (apiServer) {
      await new Promise((resolve) => {
        apiServer.close(() => resolve());
      }).catch(() => {});
      apiServer = null;
    }
    await closePgPool().catch(() => {});
  }

  try {
    await ensureE2eModeratorAndDemoFixtures({ resetMutableData: true });

    const app = createApp({ authRateLimitMax: 1000 });
    apiServer = http.createServer(app);
    await new Promise((resolve, reject) => {
      apiServer.once('error', (err) => {
        reject(new Error(`Failed to start LearnX API on 127.0.0.1:8080: ${err?.message || err}`));
      });
      apiServer.listen(8080, '127.0.0.1', resolve);
    });

    await waitForEndpoint('http://127.0.0.1:8080/api/health/ready', {
      validateResponse: async (res) => {
        const body = await res.json();
        return body?.status === 'ready' && body?.databases?.postgres === 'connected';
      },
    });

    const adminPreview = spawnPreviewServer('admin preview (:5001)', 'vite.admin.config.js');
    const studentPreview = spawnPreviewServer('student preview (:5002)', 'vite.student.config.js');
    const hostPreview = spawnPreviewServer('host preview (:5000)', 'vite.host.config.js');
    previews.push(adminPreview, studentPreview, hostPreview);

    await Promise.all([
      waitForEndpoint('http://127.0.0.1:5001/assets/remoteEntry.js', {
        checkExited: adminPreview.getExitedMessage,
        validateResponse: async (res) => (await res.text()).includes('AdminApp'),
      }),
      waitForEndpoint('http://127.0.0.1:5002/assets/remoteEntry.js', {
        checkExited: studentPreview.getExitedMessage,
        validateResponse: async (res) => (await res.text()).includes('StudentApp'),
      }),
      waitForEndpoint('http://127.0.0.1:5000/', {
        checkExited: hostPreview.getExitedMessage,
        validateResponse: async (res) => (await res.text()).includes('id="root"'),
      }),
    ]);

    return async function globalTeardown() {
      await cleanupAll();
    };
  } catch (err) {
    await cleanupAll();
    throw err;
  }
}
