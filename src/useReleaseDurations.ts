import { useEffect, useState } from 'react';
import { discoveryApiRef, fetchApiRef, useApi } from '@backstage/core-plugin-api';
import { pageHidden } from './livePoll';
import { parseReleaseTimings, type ReleaseTimingEntry } from './releaseTimingData';

// A running rollout's timing changes; a finished one's does not.
const POLL_MS = 60_000;

export interface ReleaseDurations {
  /** Undefined until read, and after a 404 (no such route, or an app glidepath-api does not know). */
  entries?: ReleaseTimingEntry[];
  /** Epoch ms of the last successful read. */
  updatedAt?: number;
  /** Why the last read failed; `entries` then holds the last answer, if there was one. */
  error?: string;
}

/**
 * The app's release timings (RO-6): glidepath-api's release records, through the Tower backend's /release-timing. Not
 * the committed release records: those exist for Flight releases only, and timing is per environment. A 404 is not an
 * error: the backend has no such route, or glidepath-api does not know the app, and no timing is shown. A failed read is
 * one (ReleaseTimingNote says it), and keeps the last answer.
 */
export function useReleaseDurations(appName: string | undefined): ReleaseDurations {
  const discoveryApi = useApi(discoveryApiRef);
  const fetchApi = useApi(fetchApiRef);
  const [timings, setTimings] = useState<ReleaseDurations>({});
  useEffect(() => {
    setTimings({});
    if (!appName) return undefined;
    const query = new URLSearchParams({ appName }).toString();
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let loaded = false;
    async function read() {
      if (pageHidden() && loaded) {
        timer = setTimeout(read, POLL_MS);
        return;
      }
      try {
        const baseUrl = await discoveryApi.getBaseUrl('glidepath');
        const res = await fetchApi.fetch(`${baseUrl}/release-timing?${query}`);
        if (res.status === 404) {
          // No such route, or an app glidepath-api does not know: asking again will not help.
          if (!cancelled) setTimings({});
          return;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const entries = parseReleaseTimings(await res.json());
        if (!entries) throw new Error('unexpected answer');
        loaded = true;
        if (!cancelled) setTimings({ entries, updatedAt: Date.now() });
      } catch (e) {
        if (!cancelled) setTimings(prev => ({ ...prev, error: e instanceof Error ? e.message : String(e) }));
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
