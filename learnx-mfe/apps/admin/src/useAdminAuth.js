import { useAuth } from '@shared/useAuth.js';

export function useAdminAuth() {
  const auth = useAuth();
  return { ...auth, signedIn: auth.user?.role === 'ADMIN' };
}
