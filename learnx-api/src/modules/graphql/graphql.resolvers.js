import { GraphQLError, GraphQLScalarType, Kind } from 'graphql';
import { computeStudentAnalytics } from '../analytics/analytics.service.js';
import { ROLES } from '../identity/identity.constants.js';
import { listStudentEnrollments } from '../enrollments/enrollment.service.js';
import { getAllStudentProgress } from '../progress/progress.service.js';
import { listQuestions } from '../questions/question.service.js';
import { queryQuizAttempts } from '../quizzes/quizAttempt.service.js';
import { listResources } from '../resources/resource.service.js';
import { listSubjects } from '../subjects/subject.service.js';
import { listTopics } from '../topics/topic.service.js';

function toPlainList(docs = []) {
  return docs.map((doc) => (doc && typeof doc.toJSON === 'function' ? doc.toJSON() : doc));
}

function assertStudentContext(context) {
  if (!context?.user) {
    throw new GraphQLError('Authentication required', {
      extensions: { code: 'UNAUTHENTICATED', http: { status: 401 } },
    });
  }
  if (context.user.blocked) {
    throw new GraphQLError('access denied from the admin', {
      extensions: { code: 'FORBIDDEN', http: { status: 403 } },
    });
  }
  if (context.user.role !== ROLES.STUDENT) {
    throw new GraphQLError('Insufficient permissions', {
      extensions: { code: 'FORBIDDEN', http: { status: 403 } },
    });
  }
}

const DateTimeScalar = new GraphQLScalarType({
  name: 'DateTime',
  description: 'ISO-8601 date-time string matching LearnX REST JSON serialization',
  serialize(value) {
    if (value == null) return null;
    if (value instanceof Date) {
      return Number.isNaN(value.getTime()) ? null : value.toISOString();
    }
    if (typeof value === 'string' || typeof value === 'number') {
      const parsed = new Date(value);
      return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
    }
    return String(value);
  },
  parseValue(value) {
    if (value == null) return null;
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      throw new GraphQLError(`Invalid DateTime value: ${value}`, {
        extensions: { code: 'BAD_USER_INPUT' },
      });
    }
    return parsed.toISOString();
  },
  parseLiteral(ast) {
    if (ast.kind === Kind.NULL) return null;
    if (ast.kind === Kind.STRING) {
      const parsed = new Date(ast.value);
      if (Number.isNaN(parsed.getTime())) {
        throw new GraphQLError(`Invalid DateTime literal: ${ast.value}`, {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }
      return parsed.toISOString();
    }
    throw new GraphQLError('DateTime must be a valid ISO-8601 string', {
      extensions: { code: 'BAD_USER_INPUT' },
    });
  },
});

export const resolvers = {
  DateTime: DateTimeScalar,

  Query: {
    studentWorkspace(_parent, _args, context) {
      assertStudentContext(context);
      // Returning a lightweight scoped handle lets Apollo execute only the
      // requested StudentWorkspace field resolvers in parallel.
      return {
        studentId: context.user.id,
        role: context.user.role,
      };
    },
  },

  StudentWorkspace: {
    async subjects() {
      const result = await listSubjects();
      return toPlainList(result.items);
    },

    async enrollments(workspace) {
      return listStudentEnrollments(workspace.studentId);
    },

    async topics(workspace, _args, context) {
      const enrolledSubjectIds = await context.loaders.getEnrolledSubjectIds(workspace.studentId);
      const docs = await listTopics({ enrolledSubjectIds });
      return toPlainList(docs);
    },

    async questions(workspace, _args, context) {
      const enrolledSubjectIds = await context.loaders.getEnrolledSubjectIds(workspace.studentId);
      // Always enforce STUDENT projection so correctAnswer and explanation are never exposed.
      return listQuestions({ enrolledSubjectIds }, ROLES.STUDENT);
    },

    async resources(workspace, _args, context) {
      const enrolledSubjectIds = await context.loaders.getEnrolledSubjectIds(workspace.studentId);
      const docs = await listResources({ enrolledSubjectIds });
      return toPlainList(docs);
    },

    async progress(workspace) {
      const report = await getAllStudentProgress(workspace.studentId);
      return report?.topics || [];
    },

    async attempts(workspace) {
      const result = await queryQuizAttempts({ studentId: workspace.studentId });
      return result?.items || [];
    },

    async analytics(workspace) {
      return computeStudentAnalytics(workspace.studentId);
    },
  },
};

