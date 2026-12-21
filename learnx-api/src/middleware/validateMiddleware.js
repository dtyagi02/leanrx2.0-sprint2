import { ApiError } from '../utils/ApiError.js';
import { assertObjectId } from '../utils/objectId.js';
import { assertUuid } from '../utils/uuid.js';

/**
 * Formats Zod validation issues into the flat ApiError fieldErrors map
 * ({ fieldPath: message }) expected by the frontend.
 */
function formatZodIssues(issues) {
  const fieldErrors = {};
  for (const issue of issues) {
    const path = issue.path.length > 0 ? issue.path.join('.') : 'body';
    if (!fieldErrors[path]) {
      fieldErrors[path] = issue.message;
    }
  }
  return fieldErrors;
}

/**
 * Middleware factory validating req.body with a Zod schema.
 */
export function validateBody(schema) {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      return next(new ApiError(400, 'Validation failed', formatZodIssues(result.error.issues)));
    }
    req.body = result.data;
    return next();
  };
}

/**
 * Middleware factory validating req.query with a Zod schema.
 */
export function validateQuery(schema) {
  return (req, _res, next) => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      return next(new ApiError(400, 'Validation failed', formatZodIssues(result.error.issues)));
    }
    req.validatedQuery = result.data;
    return next();
  };
}

/**
 * Middleware factory validating a route param as a MongoDB ObjectId.
 */
export function validateObjectIdParam(paramName = 'id') {
  return (req, _res, next) => {
    try {
      assertObjectId(req.params[paramName], paramName);
      next();
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Middleware factory validating a route param as a PostgreSQL UUID.
 */
export function validateUuidParam(paramName = 'id') {
  return (req, _res, next) => {
    try {
      assertUuid(req.params[paramName], paramName);
      next();
    } catch (err) {
      next(err);
    }
  };
}
