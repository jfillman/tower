import { useState, useEffect } from 'react';
import { useApi, discoveryApiRef, fetchApiRef } from '@backstage/core-plugin-api';
import { pageHidden } from './livePoll.esm.js';
import { parseReleaseTimings } from './releaseTimingData.esm.js';

const POLL_MS = 6e4;
function useReleaseDurations(appName) {
  const discoveryApi = useApi(discoveryApiRef);
  const fetchApi = useApi(fetchApiRef);
  const [timings, setTimings] = useState({});
  useEffect(() => {
    setTimings({});
    if (!appName) return void 0;
    const query = new URLSearchParams({ appName }).toString();
    let cancelled = false;
    let timer;
    let loaded = false;
    async function read() {
      if (pageHidden() && loaded) {
        timer = setTimeout(read, POLL_MS);
        return;
      }
      try {
        const baseUrl = await discoveryApi.getBaseUrl("glidepath");
        const res = await fetchApi.fetch(`${baseUrl}/release-timing?${query}`);
        if (res.status === 404) {
          if (!cancelled) setTimings({});
          return;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const entries = parseReleaseTimings(await res.json());
        if (!entries) throw new Error("unexpected answer");
        loaded = true;
        if (!cancelled) setTimings({ entries, updatedAt: Date.now() });
      } catch (e) {
        if (!cancelled) setTimings((prev) => ({ ...prev, error: e instanceof Error ? e.message : String(e) }));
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

export { useReleaseDurations };
//# sourceMappingURL=useReleaseDurations.esm.js.map
