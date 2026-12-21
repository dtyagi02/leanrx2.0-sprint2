// Pings the backend's health endpoint so the shell can show a small,
// honest "Connected" / "Offline" indicator instead of failing silently
// when the backend isn't running.

import { useEffect, useState } from 'react';
import { API_BASE_URL } from './services/apiClient.js';

const HEALTH_URL = `${API_BASE_URL}/health`;
const RECHECK_MS = 15000;

export function useApiStatus() {
  const [online, setOnline] = useState(null); // null = checking

  useEffect(() => {
    let cancelled = false;

    async function check() {
      try {
        const response = await fetch(HEALTH_URL);
        if (!cancelled) setOnline(response.ok);
      } catch {
        if (!cancelled) setOnline(false);
      }
    }

    check();
    const interval = setInterval(check, RECHECK_MS);
    return () => { cancelled = true; clearInterval(interval); };
  }, []);

  return online;
}
