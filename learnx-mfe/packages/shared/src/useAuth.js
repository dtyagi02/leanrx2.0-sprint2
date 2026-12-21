import { useEffect, useState } from 'react';
import { authService } from './services/authService.js';

export function useAuth() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    authService.currentUser().then(setUser).catch(() => setUser(null)).finally(() => setLoading(false));
    const handleUnauthorized = () => setUser(null);
    window.addEventListener('learnx:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('learnx:unauthorized', handleUnauthorized);
  }, []);

  async function signIn(username, password) {
    const authenticatedUser = await authService.login(username, password);
    setUser(authenticatedUser);
    return authenticatedUser;
  }

  async function signOut() {
    await authService.logout().catch(() => {});
    setUser(null);
  }

  return { user, loading, signIn, signOut };
}