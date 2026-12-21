import { Router } from 'express';
import { checkPostgresReadiness } from '../../config/postgres.js';

const router = Router();

// Application liveness + PostgreSQL database status (preserving /api/health contract).
router.get('/', async (_req, res) => {
  const pgResult = await checkPostgresReadiness();
  res.status(200).json({
    status: 'ok',
    service: 'LearnX API',
    database: pgResult.ready ? 'connected' : 'disconnected',
  });
});

// Readiness probe verifying PostgreSQL connectivity only.
router.get('/ready', async (_req, res) => {
  const pgResult = await checkPostgresReadiness();

  res.status(pgResult.ready ? 200 : 503).json({
    status: pgResult.ready ? 'ready' : 'not_ready',
    service: 'LearnX API',
    databases: {
      postgres: pgResult.status,
    },
  });
});

export const healthRouter = router;
