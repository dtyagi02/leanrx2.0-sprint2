import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';

const DEFAULT_MONGOD_PATH = 'C:\\Program Files\\MongoDB\\Server\\9.0\\bin\\mongod.exe';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Starts an ephemeral single-node MongoDB replica set (rs0) for transaction tests
 * unless MONGO_REPLICA_URI is already provided.
 */
export async function startTestReplicaSet({ port = 27018, dbName = 'learnx_test_phase2_tx' } = {}) {
  if (process.env.MONGO_REPLICA_URI) {
    return {
      uri: process.env.MONGO_REPLICA_URI,
      async stop() {},
    };
  }

  const mongodExe = process.env.MONGOD_PATH || DEFAULT_MONGOD_PATH;
  if (!fs.existsSync(mongodExe)) {
    throw new Error(`Cannot find mongod binary at ${mongodExe}. Set MONGO_REPLICA_URI or MONGOD_PATH.`);
  }

  const dbPath = fs.mkdtempSync(path.join(os.tmpdir(), 'learnx-rs0-'));
  const proc = spawn(
    mongodExe,
    ['--port', String(port), '--dbpath', dbPath, '--replSet', 'rs0', '--bind_ip', '127.0.0.1'],
    { stdio: 'ignore' }
  );

  // Wait for mongod socket & initiate single-node rs0
  const adminConn = mongoose.createConnection();
  try {
    let connected = false;
    for (let attempt = 0; attempt < 30; attempt += 1) {
      try {
        await adminConn.openUri(`mongodb://127.0.0.1:${port}/admin`, {
          directConnection: true,
          serverSelectionTimeoutMS: 1000,
        });
        connected = true;
        break;
      } catch {
        await sleep(300);
      }
    }

    if (!connected) {
      throw new Error(`Timed out waiting for temporary replica set mongod on port ${port}`);
    }

    try {
      await adminConn.db.admin().command({
        replSetInitiate: {
          _id: 'rs0',
          members: [{ _id: 0, host: `127.0.0.1:${port}` }],
        },
      });
    } catch (err) {
      if (!/already initialized/i.test(err.message)) {
        throw err;
      }
    }

    let primaryReady = false;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const hello = await adminConn.db.admin().command({ hello: 1 });
      if (hello.isWritablePrimary && hello.setName === 'rs0') {
        primaryReady = true;
        break;
      }
      await sleep(250);
    }

    if (!primaryReady) {
      throw new Error('Replica set rs0 failed to elect a primary in time');
    }
  } finally {
    await adminConn.close().catch(() => {});
  }

  return {
    uri: `mongodb://127.0.0.1:${port}/${dbName}?replicaSet=rs0`,
    async stop() {
      const shutdownConn = mongoose.createConnection();
      try {
        await shutdownConn.openUri(`mongodb://127.0.0.1:${port}/admin`, {
          directConnection: true,
          serverSelectionTimeoutMS: 2000,
        });
        await shutdownConn.db.admin().command({ shutdown: 1, force: true }).catch(() => {});
      } catch {
        // Fallback to process termination below
      } finally {
        await shutdownConn.close().catch(() => {});
      }

      if (!proc.killed) {
        proc.kill();
      }
      await sleep(400);
      fs.rmSync(dbPath, { recursive: true, force: true });
    },
  };
}
