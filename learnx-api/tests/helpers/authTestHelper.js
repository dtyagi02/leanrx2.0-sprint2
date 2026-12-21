import request from 'supertest';
import { ROLES } from '../../src/modules/identity/identity.constants.js';
import { createPgUser } from './pgIdentityTestHelper.js';

export async function createAuthenticatedAgent(
  app,
  { username, password = 'Password123!', role = ROLES.STUDENT, name = 'Test User' }
) {
  const normalizedUsername = username.trim().toLowerCase();
  const user = await createPgUser({
    username: normalizedUsername,
    name,
    password,
    role,
  });

  const agent = request.agent(app);
  const loginRes = await agent.post('/api/auth/login').send({
    username: normalizedUsername,
    password,
  });

  if (loginRes.status !== 200) {
    throw new Error(`Failed to authenticate test user ${normalizedUsername}: ${loginRes.status}`);
  }

  return { agent, user };
}
