import { useCallback, useSyncExternalStore } from 'react';

function getMediaQuery(query) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null;
  return window.matchMedia(query);
}

export function useMediaQuery(query) {
  const subscribe = useCallback((notify) => {
    const mql = getMediaQuery(query);
    if (!mql) return () => {};
    mql.addEventListener('change', notify);
    return () => mql.removeEventListener('change', notify);
  }, [query]);

  return useSyncExternalStore(
    subscribe,
    () => getMediaQuery(query)?.matches ?? false,
    () => false,
  );
}
