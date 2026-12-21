import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { useAuth } from './useAuth.js';

vi.mock('./services/authService.js', () => ({
  authService: {
    currentUser: vi.fn(),
    login: vi.fn(),
    logout: vi.fn(),
  },
}));

import { authService } from './services/authService.js';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('useAuth', () => {
  it('starts in a loading state and resolves to the current user on mount', async () => {
    authService.currentUser.mockResolvedValue({ id: '1', username: 'ada', role: 'STUDENT' });

    const { result } = renderHook(() => useAuth());
    expect(result.current.loading).toBe(true);

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.user).toEqual({ id: '1', username: 'ada', role: 'STUDENT' });
  });

  it('leaves the user signed out when there is no session', async () => {
    authService.currentUser.mockRejectedValue(new Error('401'));

    const { result } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.user).toBeNull();
  });

  it('signIn stores the authenticated user returned by the service', async () => {
    authService.currentUser.mockRejectedValue(new Error('401'));
    authService.login.mockResolvedValue({ id: '2', username: 'grace', role: 'STUDENT' });

    const { result } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.signIn('grace', 'secret');
    });

    expect(authService.login).toHaveBeenCalledWith('grace', 'secret');
    expect(result.current.user).toEqual({ id: '2', username: 'grace', role: 'STUDENT' });
  });

  it('signOut clears the user even if the logout request fails', async () => {
    authService.currentUser.mockResolvedValue({ id: '1', username: 'ada', role: 'STUDENT' });
    authService.logout.mockRejectedValue(new Error('network down'));

    const { result } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.signOut();
    });

    expect(result.current.user).toBeNull();
  });

  it('signs the user out when a learnx:unauthorized event fires elsewhere in the app', async () => {
    authService.currentUser.mockResolvedValue({ id: '1', username: 'ada', role: 'STUDENT' });

    const { result } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.user).not.toBeNull());

    act(() => {
      window.dispatchEvent(new Event('learnx:unauthorized'));
    });

    expect(result.current.user).toBeNull();
  });
});
