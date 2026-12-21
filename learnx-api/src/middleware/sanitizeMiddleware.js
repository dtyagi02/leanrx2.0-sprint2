/**
 * Recursively strips MongoDB operator keys (starting with '$' or containing '.')
 * from objects to prevent NoSQL operator injection in body, query, and params.
 */
function stripUnsafeKeys(value) {
  if (Array.isArray(value)) {
    return value.map(stripUnsafeKeys);
  }
  if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
    const clean = {};
    for (const [key, entry] of Object.entries(value)) {
      if (key.startsWith('$') || key.includes('.')) continue;
      clean[key] = stripUnsafeKeys(entry);
    }
    return clean;
  }
  return value;
}

export function sanitizeRequest(req, _res, next) {
  if (req.body && typeof req.body === 'object') req.body = stripUnsafeKeys(req.body);
  if (req.query && typeof req.query === 'object') req.query = stripUnsafeKeys(req.query);
  if (req.params && typeof req.params === 'object') req.params = stripUnsafeKeys(req.params);
  next();
}
