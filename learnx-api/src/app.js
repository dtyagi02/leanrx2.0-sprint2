import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { verifyAllowedOrigin } from './middleware/csrfOriginMiddleware.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { sanitizeRequest } from './middleware/sanitizeMiddleware.js';
import { adminRouter } from './modules/admin/admin.routes.js';
import { analyticsRouter } from './modules/analytics/analytics.routes.js';
import { createIdentityRouter } from './modules/identity/identity.routes.js';
import { adminEnrollmentRouter, enrollmentRouter } from './modules/enrollments/enrollment.routes.js';
import { createGraphqlRouter } from './modules/graphql/graphql.routes.js';
import { healthRouter } from './modules/health/health.routes.js';
import { createSocialFollowRouter } from './modules/social-follows/socialFollow.routes.js';
import {
  createSocialCommentRouter,
  createSocialPostRouter,
} from './modules/social-discussions/socialDiscussion.routes.js';
import {
  createAdminModerationRouter,
  createSocialReportRouter,
} from './modules/social-moderation/socialModeration.routes.js';
import { createSocialProfileRouter } from './modules/social-profiles/socialProfile.routes.js';
import { progressRouter } from './modules/progress/progress.routes.js';
import { questionRouter } from './modules/questions/question.routes.js';
import { quizAttemptRouter } from './modules/quizzes/quizAttempt.routes.js';
import { resourceRouter } from './modules/resources/resource.routes.js';
import { subjectRouter } from './modules/subjects/subject.routes.js';
import { topicRouter } from './modules/topics/topic.routes.js';

/**
 * Builds and configures the Express application without binding a network port,
 * allowing reuse across both production startup and Supertest integration suites.
 */
export function createApp(options = {}) {
  const app = express();
  const allowedOrigins = options.allowedOrigins ?? env.allowedOrigins;

  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    })
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use(sanitizeRequest);
  app.use(verifyAllowedOrigin(allowedOrigins));

  app.use('/api/health', healthRouter);
  app.use('/api/auth', createIdentityRouter({ authRateLimitMax: options.authRateLimitMax }));
  app.use('/api/subjects', subjectRouter);
  app.use('/api/topics', topicRouter);
  app.use('/api/questions', questionRouter);
  app.use('/api/resources', resourceRouter);
  app.use('/api/enrollments', enrollmentRouter);
  app.use('/api/progress', progressRouter);
  app.use('/api/quiz-attempts', quizAttemptRouter);
  app.use('/api/analytics', analyticsRouter);
  app.use('/api/graphql', createGraphqlRouter());
  app.use(
    '/api/social/profiles',
    createSocialProfileRouter({ socialWriteRateLimitMax: options.socialWriteRateLimitMax })
  );
  app.use(
    '/api/social/follows',
    createSocialFollowRouter({ socialWriteRateLimitMax: options.socialWriteRateLimitMax })
  );
  app.use(
    '/api/social/posts',
    createSocialPostRouter({ socialWriteRateLimitMax: options.socialWriteRateLimitMax })
  );
  app.use(
    '/api/social/comments',
    createSocialCommentRouter({ socialWriteRateLimitMax: options.socialWriteRateLimitMax })
  );
  app.use(
    '/api/social/reports',
    createSocialReportRouter({ socialWriteRateLimitMax: options.socialWriteRateLimitMax })
  );
  app.use(
    '/api/admin/moderation',
    createAdminModerationRouter({
      moderationWriteRateLimitMax:
        options.moderationWriteRateLimitMax ?? options.socialWriteRateLimitMax,
    })
  );
  app.use('/api/admin', adminEnrollmentRouter);
  app.use('/api/admin', adminRouter);

  if (typeof options.registerExtraRoutes === 'function') {
    options.registerExtraRoutes(app);
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
