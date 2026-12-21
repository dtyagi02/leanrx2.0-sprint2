import { apiClient } from './apiClient.js';

export const authService = {
  async login(username, password) {
    const user = await apiClient.request('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
      suppressUnauthorizedEvent: true,
    });
    return apiClient.toFrontend(user);
  },

  async register(name, username, password) {
    const user = await apiClient.request('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, username, password }),
      suppressUnauthorizedEvent: true,
    });
    return apiClient.toFrontend(user);
  },

  async currentUser() {
    const user = await apiClient.request('/auth/me', {
      suppressUnauthorizedEvent: true,
    });
    return apiClient.toFrontend(user);
  },

  async logout() {
    return apiClient.request('/auth/logout', {
      method: 'POST',
      suppressUnauthorizedEvent: true,
    });
  },
};
