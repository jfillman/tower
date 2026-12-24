import { useEffect, useState } from 'react';
import { discoveryApiRef, fetchApiRef, useApi } from '@backstage/core-plugin-api';
import { parseReleaseTimings, type ReleaseTimingEntry } from './releaseTiming';

// A running rollout's timing changes; a finished one's does not.
const POLL_MS = 60_000;

/**
 * The app's release timings (RO-6): glidepath-api's release records, through the Tower backend's /release-timing. Not
 * the committed release records: those exist for Flight releases only, and timing is per environment. Undefined until
 * read, and while the backend does not serve the route: no timing is shown rather than a wrong one. A failed re-read
 * keeps the last answer.
 */
export function useReleaseDurations(appName: string | undefined): ReleaseTimingEntry[] | undefined {
  const discoveryApi = useApi(discoveryApiRef);
  const fetchApi = useApi(fetchApiRef);
  const [timings, setTimings] = useState<ReleaseTimingEntry[] | undefined>(undefined);
  useEffect(() => {
    setTimings(undefined);
    if (!appName) return undefined;
    const query = new URLSearchParams({ appName }).toString();
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function read() {
      try {
        const baseUrl = await discoveryApi.getBaseUrl('glidepath');
        const res = await fetchApi.fetch(`${baseUrl}/release-timing?${query}`);
        // A backend without the route: asking again will not help.
        if (res.status === 404) return;
        if (res.ok) {
          const parsed = parseReleaseTimings(await res.json());
          if (!cancelled && parsed) setTimings(parsed);
        }
      } catch {
        // No timing rather than a wrong one.
      }
      if (!cancelled) timer = setTimeout(read, POLL_MS);
    }
    read();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [appName, discoveryApi, fetchApi]);
  return timings;
}
