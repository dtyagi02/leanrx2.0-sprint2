import { ApolloServer } from '@apollo/server';
import { ApolloServerPluginLandingPageDisabled } from '@apollo/server/plugin/disabled';
import { expressMiddleware } from '@as-integrations/express4';
import { Router } from 'express';
import { env } from '../../config/env.js';
import { requireAuth, requireRole } from '../../middleware/authMiddleware.js';
import { getEnrolledSubjectIds } from '../../middleware/enrollmentMiddleware.js';
import { ROLES } from '../identity/identity.constants.js';
import { resolvers } from './graphql.resolvers.js';
import { typeDefs } from './graphql.schema.js';
import {
  MAX_GRAPHQL_ALIASES,
  MAX_GRAPHQL_COMPLEXITY,
  MAX_GRAPHQL_DEPTH,
  createComplexityLimitRule,
  createDepthLimitRule,
  createReadOnlyOperationRule,
} from './graphql.validation.js';

function createRequestLoaders(userId) {
  let enrolledSubjectIdsPromise = null;
  return {
    getEnrolledSubjectIds(targetUserId = userId) {
      if (!enrolledSubjectIdsPromise) {
        enrolledSubjectIdsPromise = getEnrolledSubjectIds(targetUserId);
      }
      return enrolledSubjectIdsPromise;
    },
  };
}

export function createGraphqlRouter() {
  const router = Router();

  const server = new ApolloServer({
    typeDefs,
    resolvers,
    introspection: env.NODE_ENV !== 'production',
    validationRules: [
      createReadOnlyOperationRule(),
      createDepthLimitRule(MAX_GRAPHQL_DEPTH),
      createComplexityLimitRule(MAX_GRAPHQL_COMPLEXITY, MAX_GRAPHQL_ALIASES),
    ],
    plugins: [ApolloServerPluginLandingPageDisabled()],
    formatError(formattedError) {
      const code = formattedError.extensions?.code;
      if (code === 'INTERNAL_SERVER_ERROR') {
        return {
          message: 'Internal server error',
          extensions: { code },
        };
      }
      return formattedError;
    },
  });

  // Start Apollo Server eagerly while keeping createApp() synchronous for Express/Supertest.
  const middlewarePromise = server.start().then(() =>
    expressMiddleware(server, {
      context: async ({ req }) => ({
        user: req.user,
        loaders: createRequestLoaders(req.user?.id),
      }),
    })
  );

  // Read-only GraphQL endpoint over POST /api/graphql.
  // Reuses existing JWT/cookie/tokenVersion/blocked checks and STUDENT role enforcement.
  router.post('/', requireAuth, requireRole(ROLES.STUDENT), (req, res, next) => {
    middlewarePromise
      .then((apolloMiddleware) => apolloMiddleware(req, res, next))
      .catch(next);
  });

  return router;
}
