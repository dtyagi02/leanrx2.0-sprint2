import { useAuth } from '@shared/useAuth.js';

export function useAdminAuth() {
  const auth = useAuth();
  return {
    ...auth,
    signedIn: auth.user?.role === 'ADMIN',
    canModerateSocial: auth.user?.role === 'ADMIN' && auth.user?.canModerateSocial === true,
  };
}
