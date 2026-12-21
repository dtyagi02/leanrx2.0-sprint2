import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { apiClient } from './apiClient.js';

describe('apiClient id mapping', () => {
  it('toFrontend converts id fields to strings', () => {
    const backendItem = { id: 42, name: 'Java Basics' };
    expect(apiClient.toFrontend(backendItem)).toEqual({ id: '42', name: 'Java Basics' });
  });

  it('toFrontend converts multiple named id fields', () => {
    const backendQuestion = { id: 7, subjectId: 1, topicId: 3, question: 'What is a JVM?' };
    expect(apiClient.toFrontend(backendQuestion, ['id', 'subjectId', 'topicId'])).toEqual({
      id: '7',
      subjectId: '1',
      topicId: '3',
      question: 'What is a JVM?',
    });
  });

  it('toFrontend leaves a missing id field untouched instead of introducing one', () => {
    const draft = { name: 'New topic' }; // no id yet
    expect(apiClient.toFrontend(draft)).toEqual({ name: 'New topic' });
  });

  it('toBackend preserves string ObjectIds without Number() conversion', () => {
    const frontendItem = { id: '65f1a2b3c4d5e6f7a8b9c0d1', name: 'Java Basics' };
    expect(apiClient.toBackend(frontendItem)).toEqual({
      id: '65f1a2b3c4d5e6f7a8b9c0d1',
      name: 'Java Basics',
    });
  });

  it('toFrontendList maps every item in a collection', () => {
    const list = [{ id: 1 }, { id: 2 }, { id: 3 }];
    expect(apiClient.toFrontendList(list)).toEqual([{ id: '1' }, { id: '2' }, { id: '3' }]);
  });

  it('round-trips MongoDB ObjectId fields without loss (frontend -> backend -> frontend)', () => {
    const original = {
      id: '65f1a2b3c4d5e6f7a8b9c0d1',
      subjectId: '65f1a2b3c4d5e6f7a8b9c0d2',
      topicId: '65f1a2b3c4d5e6f7a8b9c0d3',
    };
    const roundTripped = apiClient.toFrontend(
      apiClient.toBackend(original, ['id', 'subjectId', 'topicId']),
      ['id', 'subjectId', 'topicId'],
    );
    expect(roundTripped).toEqual(original);
  });
});

describe('apiClient.request', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    global.fetch = vi.fn();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('dispatches a learnx:unauthorized event on a 401 response', async () => {
    const listener = vi.fn();
    window.addEventListener('learnx:unauthorized', listener);

    global.fetch.mockResolvedValue({
      ok: false,
      status: 401,
      json: () => Promise.resolve({ message: 'Not signed in' }),
    });

    await expect(apiClient.request('/questions')).rejects.toThrow('Not signed in');
    expect(listener).toHaveBeenCalledTimes(1);

    window.removeEventListener('learnx:unauthorized', listener);
  });

  it('returns null for a 204 No Content response without parsing a body', async () => {
    global.fetch.mockResolvedValue({ ok: true, status: 204 });
    await expect(apiClient.request('/questions/1', { method: 'DELETE' })).resolves.toBeNull();
  });
});
