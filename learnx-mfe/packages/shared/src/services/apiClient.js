// The one place that knows how to talk to the LearnX Express/PostgreSQL backend.
// Every entity service (subjectService, topicService, ...) calls `request`
// instead of touching fetch() directly.
//
// External API identifiers use 24-character hex strings end-to-end across the
// frontend (React Router params, form values, comparisons) and backend JSON
// payloads. `mapIds` normalizes id fields to strings at both boundaries so
// no numeric conversions corrupt string IDs.

export const API_BASE_URL = (import.meta.env?.VITE_API_BASE_URL || 'http://localhost:8080/api').replace(/\/$/, '');

function extractErrorMessage(body, path, status) {
  const baseMessage = body?.message || body?.detail || '';
  const fieldErrors = body?.fieldErrors;
  let fieldMessages = [];

  if (Array.isArray(fieldErrors)) {
    fieldMessages = fieldErrors.map((err) => err?.message || String(err)).filter(Boolean);
  } else if (fieldErrors && typeof fieldErrors === 'object') {
    fieldMessages = Object.values(fieldErrors).flat().filter(Boolean).map(String);
  }

  if (fieldMessages.length > 0 && (!baseMessage || baseMessage === 'Validation failed')) {
    return `${baseMessage ? `${baseMessage}: ` : ''}${fieldMessages.join(', ')}`;
  }

  return baseMessage || `Request to ${path} failed (${status})`;
}

async function request(path, options = {}) {
  const { suppressUnauthorizedEvent = false, headers: customHeaders, ...fetchOptions } = options;

  const response = await fetch(`${API_BASE_URL}${path}`, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...customHeaders },
    ...fetchOptions,
  });

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const isBlockedRevocation = response.status === 403 && body?.message === 'access denied from the admin';

    if (!suppressUnauthorizedEvent && (response.status === 401 || isBlockedRevocation)) {
      window.dispatchEvent(new Event('learnx:unauthorized'));
    }

    const error = new Error(extractErrorMessage(body, path, response.status));
    error.status = response.status;
    error.fieldErrors = body?.fieldErrors ?? null;
    throw error;
  }

  if (response.status === 204) return null; // no content, e.g. DELETE
  return response.json();
}

// Normalizes `fields` on `item` using `transform`. Only touches fields that
// are actually present and non-null, so brand-new drafts without an id stay clean.
function mapIds(item, fields, transform) {
  if (!item) return item;
  const copy = { ...item };
  fields.forEach((field) => {
    if (copy[field] != null) copy[field] = transform(copy[field]);
  });
  return copy;
}

function toStringId(value) {
  return String(value);
}

// backend to frontend data transfer
export const apiClient = {
  API_BASE_URL,
  request,

  // Response coming from the backend -> ids stay plain strings.
  toFrontend(item, fields = ['id']) {
    return mapIds(item, fields, toStringId);
  },
  toFrontendList(items, fields = ['id']) {
    return (items || []).map((item) => apiClient.toFrontend(item, fields));
  },

  // Payload going to the backend -> preserve string ObjectIds without Number() conversion.
  toBackend(item, fields = ['id']) {
    return mapIds(item, fields, toStringId);
  },
};
