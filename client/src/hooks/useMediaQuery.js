import { useState, useEffect } from 'react';

/**
 * React hook that tracks whether a CSS media query currently matches.
 *
 * Initialises its state synchronously from the current match (avoiding a
 * flash of incorrect layout on first render), then subscribes to the
 * media query's `change` event to stay in sync, cleaning up the listener
 * on unmount or when `query` changes.
 *
 * @param {string} query - A CSS media query string, e.g. '(max-width: 1023px)'.
 * @returns {boolean} Whether the media query currently matches.
 */
export function useMediaQuery(query) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);

  useEffect(() => {
    const mql = window.matchMedia(query);
    const handler = (e) => setMatches(e.matches);

    mql.addEventListener('change', handler);
    return () => mql.removeEventListener('change', handler);
  }, [query]);

  return matches;
}
